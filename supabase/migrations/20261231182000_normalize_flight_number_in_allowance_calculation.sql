-- Keep SQL allowance calculation aligned with the UI's EK / leading-zero normalization.
CREATE OR REPLACE FUNCTION public.calculate_rotation_allowances(p_roster_id uuid, p_rotation_id uuid)
 RETURNS TABLE(flight_rows integer, meal_rows integer, pending_rate_rows integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_sector record;
  v_layover record;
  v_local_start timestamp;
  v_local_end timestamp;
  v_day date;
  v_meal text;
  v_window_start timestamp;
  v_window_end timestamp;
  v_rate_id uuid;
  v_rate numeric(14,6);
  v_local_amount numeric(14,4); v_currency char(3); v_fx_id uuid; v_fx_rate numeric; v_hotel_profile_id uuid;
  v_seconds numeric;
  v_minutes integer;
  v_flight_count integer := 0;
  v_meal_count integer := 0;
  v_pending integer := 0;
  v_amount numeric(16,2);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '28000';
  END IF;

  IF p_roster_id IS NULL
     OR NOT public.is_roster_owner(p_roster_id) THEN
    RAISE EXCEPTION 'Roster owner permission required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.flight_rotations r
    WHERE r.id = p_rotation_id
      AND r.roster_id = p_roster_id
  ) THEN
    RAISE EXCEPTION 'Rotation not found'
      USING ERRCODE = 'P0002';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_rotation_id::text, 4949)
  );

  -- Do not recalculate a rotation with a validated snapshot.
  IF EXISTS (
    SELECT 1
    FROM public.financial_snapshots s
    WHERE s.rotation_id = p_rotation_id
      AND s.roster_id = p_roster_id
      AND s.status = 'validated'
  ) THEN
    RAISE EXCEPTION
      'Validated financial snapshot exists; request a reviewed adjustment'
      USING ERRCODE = '55000';
  END IF;

  -- Flight allowances: exact UTC seconds determine the amount.
  FOR v_sector IN
    SELECT fs.*
    FROM public.flight_sectors fs
    WHERE fs.roster_id = p_roster_id
      AND fs.rotation_id = p_rotation_id
      AND fs.status = 'completed_auto'
    ORDER BY fs.scheduled_departure_utc
  LOOP
    v_seconds := extract(epoch FROM (
      v_sector.scheduled_arrival_utc
      - v_sector.scheduled_departure_utc
    ))::numeric;

    IF v_seconds <= 0 THEN
      RAISE EXCEPTION 'Invalid flight sector duration'
        USING ERRCODE = '22023';
    END IF;

    -- Retained as a display/reporting value only.
    v_minutes := floor(v_seconds / 60)::integer;

    v_rate_id := NULL;
    v_rate := NULL;

    SELECT ar.id, ar.rate_aed
    INTO v_rate_id, v_rate
    FROM public.allowance_rates ar
    WHERE ar.roster_id = p_roster_id
      AND ar.allowance_type = 'flight_hour'
      AND ar.effective_from <= v_sector.scheduled_departure_utc
      AND (
        ar.effective_to IS NULL
        OR ar.effective_to > v_sector.scheduled_departure_utc
      )
    ORDER BY ar.effective_from DESC
    LIMIT 1;

    IF v_rate_id IS NULL THEN
      INSERT INTO public.allowances (
        roster_id,
        rotation_id,
        sector_id,
        allowance_type,
        destination,
        period_start_utc,
        period_end_utc,
        duration_minutes,
        calculation_status,
        calculation_data
      )
      VALUES (
        p_roster_id,
        p_rotation_id,
        v_sector.id,
        'flight',
        v_sector.destination,
        v_sector.scheduled_departure_utc,
        v_sector.scheduled_arrival_utc,
        v_minutes,
        'pending_rate',
        jsonb_build_object(
          'reason', 'missing_flight_hour_rate',
          'duration_seconds', v_seconds,
          'duration_minutes_display', v_minutes
        )
      )
      ON CONFLICT DO NOTHING;

      v_pending := v_pending + 1;
    ELSE
      -- Exact seconds / 3600 * hourly rate.
      -- Round only the final monetary amount.
      v_amount := round(
        (v_seconds / 3600::numeric) * v_rate,
        2
      );

      INSERT INTO public.allowances (
        roster_id,
        rotation_id,
        sector_id,
        allowance_type,
        destination,
        period_start_utc,
        period_end_utc,
        duration_minutes,
        rate_id,
        rate_aed,
        amount_aed,
        calculation_status,
        calculation_data
      )
      VALUES (
        p_roster_id,
        p_rotation_id,
        v_sector.id,
        'flight',
        v_sector.destination,
        v_sector.scheduled_departure_utc,
        v_sector.scheduled_arrival_utc,
        v_minutes,
        v_rate_id,
        v_rate,
        v_amount,
        'calculated',
        jsonb_build_object(
          'duration_seconds', v_seconds,
          'duration_minutes_display', v_minutes,
          'rate_aed_per_hour', v_rate,
          'calculation_method', 'exact_seconds_final_amount_rounded'
        )
      )
      ON CONFLICT DO NOTHING;

      v_flight_count := v_flight_count + 1;
    END IF;
  END LOOP;


  -- Meal allowances: eligibility is based exclusively on scheduled STA/STD
  -- converted to the destination's local timezone. Actual arrival and hotel
  -- pickup are deliberately excluded from normal meal eligibility.
  FOR v_layover IN
    SELECT l.*, fs.destination_timezone
    FROM public.layovers l
    JOIN public.flight_sectors fs ON fs.id = l.from_sector_id AND fs.roster_id = l.roster_id
    WHERE l.roster_id = p_roster_id AND fs.rotation_id = p_rotation_id
  LOOP
    v_hotel_profile_id := NULL;     SELECT hp.id INTO v_hotel_profile_id FROM public.flight_hotel_profiles hp     WHERE hp.roster_id = p_roster_id AND (hp.flight_number = '*' OR ltrim(regexp_replace(upper(hp.flight_number), '^EK', ''), '0') = ltrim(regexp_replace(upper(v_layover.flight_number), '^EK', ''), '0'))       AND hp.destination = v_layover.airport_code     ORDER BY CASE WHEN upper(hp.flight_number) = upper(v_layover.flight_number) THEN 0 WHEN hp.flight_number <> '*' THEN 1 ELSE 2 END, hp.current_version DESC, hp.updated_at DESC LIMIT 1;     v_local_start := v_layover.arrival_at AT TIME ZONE v_layover.destination_timezone;
    v_local_end := v_layover.departure_at AT TIME ZONE v_layover.destination_timezone;
    IF v_local_end <= v_local_start THEN CONTINUE; END IF;

    FOR v_day IN
      SELECT generate_series(v_local_start::date, v_local_end::date, interval '1 day')::date
    LOOP
      FOREACH v_meal IN ARRAY ARRAY['breakfast', 'lunch', 'dinner']
      LOOP
        IF v_meal = 'breakfast' THEN
          v_window_start := v_day + time '07:30'; v_window_end := v_day + time '09:30';
        ELSIF v_meal = 'lunch' THEN
          v_window_start := v_day + time '12:30'; v_window_end := v_day + time '14:30';
        ELSE
          v_window_start := v_day + time '19:30'; v_window_end := v_day + time '21:30';
        END IF;

        IF v_local_start < v_window_end AND v_local_end > v_window_start THEN
          v_rate_id := NULL; v_rate := NULL;
          v_rate_id := NULL; v_rate := NULL; v_local_amount := NULL; v_currency := NULL; v_fx_id := NULL; v_fx_rate := NULL;
          SELECT x.meal_rate_id,x.local_amount,x.local_currency,x.fx_id,x.fx_rate,x.amount_aed
          INTO v_rate_id,v_local_amount,v_currency,v_fx_id,v_fx_rate,v_rate
          FROM public.resolve_destination_meal_rate(p_roster_id,v_hotel_profile_id,v_meal,v_day) x;

          INSERT INTO public.allowances (
            roster_id, rotation_id, sector_id, allowance_type, destination,
            local_service_date, period_start_utc, period_end_utc,
            destination_meal_rate_id, rate_aed, amount_aed, original_amount, original_currency, exchange_rate_id,
            calculation_status, calculation_data
          ) VALUES (
            p_roster_id, p_rotation_id, v_layover.from_sector_id, v_meal,
            v_layover.airport_code, v_day, v_layover.arrival_at, v_layover.departure_at,
            v_rate_id, v_rate, v_rate, v_local_amount, v_currency, v_fx_id,
            CASE WHEN v_rate IS NULL THEN 'pending_rate' ELSE 'calculated' END,
            jsonb_build_object(
              'eligibility_rule', 'scheduled_sta_std_local_overlap',
              'local_timezone', v_layover.destination_timezone,
              'scheduled_sta_local', v_local_start,
              'scheduled_std_local', v_local_end,
              'meal_window_start_local', v_window_start,
              'meal_window_end_local', v_window_end,
              'actual_arrival_used', false,
              'hotel_pickup_used', false,
              'original_amount',v_local_amount,'original_currency',v_currency,
              'exchange_rate_id',v_fx_id,'exchange_rate',v_fx_rate,
              'departure_delay_exception', 'requires separately recorded review'
            )
          ) ON CONFLICT DO NOTHING;

          v_meal_count := v_meal_count + 1;
          IF v_rate IS NULL THEN v_pending := v_pending + 1; END IF;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;

  RETURN QUERY
  SELECT v_flight_count, v_meal_count, v_pending;
END;
$function$
;
