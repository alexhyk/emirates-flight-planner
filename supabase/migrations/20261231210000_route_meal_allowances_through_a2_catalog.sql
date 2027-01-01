-- Route meal-rate resolution through the A2 catalogue without changing historical rows.
-- Explicit flight+destination selection wins. Automatic matching is allowed only
-- for one uniquely matching named A2 hotel. Ambiguous/unmatched cases retain
-- the legacy destination_meal_rates fallback.
DROP FUNCTION IF EXISTS public.resolve_destination_meal_rate(uuid, uuid, text, date);

CREATE FUNCTION public.resolve_destination_meal_rate(
  p_roster_id uuid,
  p_hotel_profile_id uuid,
  p_meal_type text,
  p_service_date date
)
RETURNS TABLE(
  meal_rate_id uuid,
  local_amount numeric,
  local_currency text,
  fx_id uuid,
  fx_rate numeric,
  amount_aed numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_flight_number text;
  v_destination text;
  v_catalog_id uuid;
  v_match_count integer := 0;
  v_local_amount numeric;
  v_currency character(3);
  v_fx_id uuid;
  v_fx_rate numeric;
BEGIN
  IF p_roster_id IS NULL OR NOT public.can_read_roster(p_roster_id) THEN
    RAISE EXCEPTION 'Roster read permission required' USING ERRCODE = '42501';
  END IF;

  IF p_meal_type NOT IN ('breakfast','lunch','dinner') OR p_service_date IS NULL THEN
    RAISE EXCEPTION 'Invalid meal type or service date' USING ERRCODE = '22023';
  END IF;

  SELECT hp.flight_number, hp.destination
    INTO v_flight_number, v_destination
  FROM public.flight_hotel_profiles hp
  WHERE hp.id = p_hotel_profile_id
    AND hp.roster_id = p_roster_id;

  -- Explicit selection is scoped to this exact flight number and destination.
  IF v_flight_number IS NOT NULL AND v_destination IS NOT NULL THEN
    SELECT s.catalog_id
      INTO v_catalog_id
    FROM public.a2_hotel_selections s
    JOIN public.a2_hotel_catalog c ON c.id = s.catalog_id
    WHERE s.roster_id = p_roster_id
      AND s.flight_number = v_flight_number
      AND upper(s.destination) = upper(v_destination)
      AND upper(c.iata_code) = upper(v_destination)
    LIMIT 1;
  END IF;

  -- Without a saved selection, permit only a unique match against a named A2 hotel.
  IF v_catalog_id IS NULL AND v_flight_number IS NOT NULL AND v_destination IS NOT NULL THEN
    SELECT count(*), (array_agg(q.id))[1]
      INTO v_match_count, v_catalog_id
    FROM (
      SELECT c.id
      FROM public.a2_hotel_catalog c
      JOIN public.flight_hotel_profiles hp
        ON hp.id = p_hotel_profile_id AND hp.roster_id = p_roster_id
      WHERE upper(c.iata_code) = upper(v_destination)
        AND nullif(btrim(c.hotel_name), '') IS NOT NULL
        AND length(regexp_replace(lower(c.hotel_name), '[^a-z0-9]', '', 'g')) >= 4
        AND (
          regexp_replace(lower(hp.hotel_name), '[^a-z0-9]', '', 'g')
            = regexp_replace(lower(c.hotel_name), '[^a-z0-9]', '', 'g')
          OR
          regexp_replace(lower(hp.hotel_name), '[^a-z0-9]', '', 'g')
            LIKE '%' || regexp_replace(lower(c.hotel_name), '[^a-z0-9]', '', 'g') || '%'
        )
      GROUP BY c.id
    ) q;
    IF v_match_count <> 1 THEN
      v_catalog_id := NULL;
    END IF;
  END IF;

  IF v_catalog_id IS NOT NULL THEN
    SELECT
      CASE p_meal_type
        WHEN 'breakfast' THEN c.breakfast
        WHEN 'lunch' THEN c.lunch
        WHEN 'dinner' THEN c.dinner
      END,
      c.currency
    INTO v_local_amount, v_currency
    FROM public.a2_hotel_catalog c
    WHERE c.id = v_catalog_id
      AND c.effective_from <= p_service_date;

    IF v_local_amount IS NOT NULL AND v_currency IS NOT NULL THEN
      IF v_currency = 'AED' THEN
        v_fx_id := NULL;
        v_fx_rate := 1;
      ELSE
        SELECT er.id, er.rate
          INTO v_fx_id, v_fx_rate
        FROM public.exchange_rates er
        WHERE er.base_currency = v_currency
          AND er.quote_currency = 'AED'
          AND er.rate_date <= p_service_date
        ORDER BY er.rate_date DESC, er.retrieved_at DESC, er.provider ASC, er.id ASC
        LIMIT 1;
      END IF;

      RETURN QUERY SELECT
        NULL::uuid,
        v_local_amount,
        v_currency::text,
        v_fx_id,
        v_fx_rate,
        CASE
          WHEN v_currency = 'AED' THEN v_local_amount
          WHEN v_fx_rate IS NOT NULL THEN round(v_local_amount * v_fx_rate, 2)
          ELSE NULL
        END;
      RETURN;
    END IF;
  END IF;

  -- Safe fallback for unresolved A2 matches; preserve the existing legacy resolver.
  RETURN QUERY
  SELECT mr.id, mr.amount_local, mr.currency::text, fx.id,
         CASE WHEN mr.currency = 'AED' THEN 1::numeric ELSE fx.rate END,
         CASE WHEN mr.currency = 'AED' THEN mr.amount_local
              WHEN fx.rate IS NOT NULL THEN round(mr.amount_local * fx.rate, 2)
              ELSE NULL END
  FROM public.destination_meal_rates mr
  LEFT JOIN LATERAL (
    SELECT er.id, er.rate
    FROM public.exchange_rates er
    WHERE er.base_currency = mr.currency
      AND er.quote_currency = 'AED'
      AND er.rate_date <= p_service_date
    ORDER BY er.rate_date DESC, er.retrieved_at DESC, er.provider ASC, er.id ASC
    LIMIT 1
  ) fx ON true
  WHERE mr.roster_id = p_roster_id
    AND mr.hotel_profile_id = p_hotel_profile_id
    AND mr.meal_type = p_meal_type
    AND mr.effective_from <= p_service_date
    AND (mr.effective_to IS NULL OR mr.effective_to > p_service_date)
  ORDER BY mr.effective_from DESC
  LIMIT 1;
END;
$function$;

REVOKE ALL ON FUNCTION public.resolve_destination_meal_rate(uuid, uuid, text, date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_destination_meal_rate(uuid, uuid, text, date)
  TO authenticated;
