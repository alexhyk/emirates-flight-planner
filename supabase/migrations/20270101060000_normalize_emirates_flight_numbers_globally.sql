-- Canonical Emirates flight-number matching without rewriting historical identifiers.
-- EK71, EK071, EK0071 and EK00071 resolve to the same canonical key.
CREATE OR REPLACE FUNCTION public.normalize_emirates_flight_number(p_flight_number text)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN upper(btrim(p_flight_number)) = '*' THEN '*'
    WHEN upper(btrim(p_flight_number)) ~ '^EK[0-9]+$'
      THEN 'EK' || COALESCE(NULLIF(ltrim(substring(upper(btrim(p_flight_number)) FROM 3), '0'), ''), '0')
    ELSE upper(btrim(p_flight_number))
  END;
$function$;

REVOKE ALL ON FUNCTION public.normalize_emirates_flight_number(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.normalize_emirates_flight_number(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_flight_hotel_profile(
  p_roster_id uuid, p_flight_number text, p_destination text, p_hotel_name text,
  p_address text DEFAULT '', p_phone text DEFAULT '',
  p_wake_time time without time zone DEFAULT NULL,
  p_pickup_time time without time zone DEFAULT NULL,
  p_pickup_place text DEFAULT '', p_notes text DEFAULT '',
  p_change_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.flight_hotel_profiles%ROWTYPE;
  v_profile_id uuid;
  v_version_id uuid;
  v_canonical text;
  v_match_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE='28000';
  END IF;
  IF p_roster_id IS NULL OR NOT public.is_roster_owner(p_roster_id) THEN
    RAISE EXCEPTION 'Roster owner permission required' USING ERRCODE='42501';
  END IF;
  IF nullif(btrim(p_flight_number),'') IS NULL
     OR p_destination !~ '^[A-Z]{3}$'
     OR p_hotel_name IS NULL THEN
    RAISE EXCEPTION 'Flight number, IATA destination and hotel name are required'
      USING ERRCODE='22023';
  END IF;

  v_canonical := public.normalize_emirates_flight_number(p_flight_number);
  PERFORM pg_advisory_xact_lock(hashtextextended(
    p_roster_id::text || ':' || v_canonical || ':' || p_destination,4912));

  SELECT count(*) INTO v_match_count
  FROM public.flight_hotel_profiles hp
  WHERE hp.roster_id=p_roster_id
    AND public.normalize_emirates_flight_number(hp.flight_number)=v_canonical
    AND hp.destination=p_destination;

  IF v_match_count > 1 THEN
    RAISE EXCEPTION 'Multiple historical hotel profiles resolve to the same flight and destination; Admin review required'
      USING ERRCODE='23505';
  END IF;

  SELECT * INTO v_profile
  FROM public.flight_hotel_profiles hp
  WHERE hp.roster_id=p_roster_id
    AND public.normalize_emirates_flight_number(hp.flight_number)=v_canonical
    AND hp.destination=p_destination
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.flight_hotel_profiles
    SET hotel_name=p_hotel_name,
        address=COALESCE(p_address,''),
        phone=COALESCE(p_phone,''),
        wake_time=p_wake_time,
        pickup_time=p_pickup_time,
        pickup_place=COALESCE(p_pickup_place,''),
        notes=COALESCE(p_notes,''),
        current_version=current_version+1,
        updated_by=v_uid,
        updated_at=now()
    WHERE id=v_profile.id AND roster_id=p_roster_id
    RETURNING id INTO v_profile_id;

    INSERT INTO public.flight_hotel_profile_versions(
      profile_id,roster_id,version_no,flight_number,destination,
      hotel_name,address,phone,wake_time,pickup_time,pickup_place,notes,
      change_reason,changed_by
    ) VALUES (
      v_profile_id,p_roster_id,v_profile.current_version+1,v_profile.flight_number,
      p_destination,p_hotel_name,COALESCE(p_address,''),COALESCE(p_phone,''),
      p_wake_time,p_pickup_time,COALESCE(p_pickup_place,''),COALESCE(p_notes,''),
      COALESCE(p_change_reason,'profile_updated'),v_uid
    ) RETURNING id INTO v_version_id;
  ELSE
    INSERT INTO public.flight_hotel_profiles(
      roster_id,flight_number,destination,hotel_name,address,phone,
      wake_time,pickup_time,pickup_place,notes,created_by,updated_by
    ) VALUES (
      p_roster_id,v_canonical,p_destination,p_hotel_name,
      COALESCE(p_address,''),COALESCE(p_phone,''),p_wake_time,p_pickup_time,
      COALESCE(p_pickup_place,''),COALESCE(p_notes,''),v_uid,v_uid
    ) RETURNING id INTO v_profile_id;

    INSERT INTO public.flight_hotel_profile_versions(
      profile_id,roster_id,version_no,flight_number,destination,
      hotel_name,address,phone,wake_time,pickup_time,pickup_place,notes,
      change_reason,changed_by
    ) VALUES (
      v_profile_id,p_roster_id,1,v_canonical,p_destination,p_hotel_name,
      COALESCE(p_address,''),COALESCE(p_phone,''),p_wake_time,p_pickup_time,
      COALESCE(p_pickup_place,''),COALESCE(p_notes,''),
      COALESCE(p_change_reason,'profile_created'),v_uid
    ) RETURNING id INTO v_version_id;
  END IF;

  RETURN v_profile_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.save_flight_hotel_profile(uuid,text,text,text,text,text,time without time zone,time without time zone,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_flight_hotel_profile(uuid,text,text,text,text,text,time without time zone,time without time zone,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.capture_layover_hotel_snapshot(p_roster_id uuid, p_layover_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_layover public.layovers%ROWTYPE;
  v_profile public.flight_hotel_profiles%ROWTYPE;
  v_version_id uuid;
  v_snapshot_id uuid;
  v_match_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE='28000';
  END IF;
  IF p_roster_id IS NULL OR NOT public.is_roster_owner(p_roster_id) THEN
    RAISE EXCEPTION 'Roster owner permission required' USING ERRCODE='42501';
  END IF;

  SELECT * INTO v_layover
  FROM public.layovers
  WHERE id=p_layover_id AND roster_id=p_roster_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Layover not found' USING ERRCODE='P0002';
  END IF;

  SELECT count(*) INTO v_match_count
  FROM public.flight_hotel_profiles hp
  WHERE hp.roster_id=p_roster_id
    AND public.normalize_emirates_flight_number(hp.flight_number)=
        public.normalize_emirates_flight_number(v_layover.flight_number)
    AND hp.destination=v_layover.airport_code;

  IF v_match_count > 1 THEN
    RAISE EXCEPTION 'Multiple hotel profiles resolve to this flight and destination; Admin review required'
      USING ERRCODE='23505';
  END IF;

  SELECT * INTO v_profile
  FROM public.flight_hotel_profiles hp
  WHERE hp.roster_id=p_roster_id
    AND public.normalize_emirates_flight_number(hp.flight_number)=
        public.normalize_emirates_flight_number(v_layover.flight_number)
    AND hp.destination=v_layover.airport_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No permanent hotel profile for flight and destination' USING ERRCODE='P0002';
  END IF;
  IF nullif(btrim(v_profile.hotel_name),'') IS NULL THEN
    RAISE EXCEPTION 'Hotel name must be configured before snapshot capture' USING ERRCODE='22023';
  END IF;

  SELECT hv.id INTO v_version_id
  FROM public.flight_hotel_profile_versions hv
  WHERE hv.profile_id=v_profile.id AND hv.roster_id=p_roster_id
  ORDER BY hv.version_no DESC LIMIT 1;
  IF v_version_id IS NULL THEN
    RAISE EXCEPTION 'Hotel profile has no immutable version record' USING ERRCODE='23514';
  END IF;

  INSERT INTO public.layover_hotel_snapshots(
    roster_id,layover_id,profile_id,profile_version_id,
    flight_number,destination,hotel_name,address,phone,
    wake_time,pickup_time,pickup_place,notes
  ) VALUES (
    p_roster_id,v_layover.id,v_profile.id,v_version_id,
    v_profile.flight_number,v_profile.destination,v_profile.hotel_name,
    v_profile.address,v_profile.phone,v_profile.wake_time,
    v_profile.pickup_time,v_profile.pickup_place,v_profile.notes
  )
  ON CONFLICT (layover_id) DO NOTHING
  RETURNING id INTO v_snapshot_id;

  IF v_snapshot_id IS NULL THEN
    SELECT id INTO v_snapshot_id FROM public.layover_hotel_snapshots
    WHERE layover_id=v_layover.id;
  END IF;
  RETURN v_snapshot_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.capture_layover_hotel_snapshot(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.capture_layover_hotel_snapshot(uuid,uuid) TO authenticated;
