-- Apply the canonical Emirates flight-number match in meal allowance profile lookup.
-- Keep '*' as fallback and prefer an exact canonical flight match over wildcard.
DO $migration$
DECLARE v_def text; v_old_filter text; v_old_order text;
BEGIN
 SELECT pg_get_functiondef('public.calculate_rotation_allowances(uuid,uuid)'::regprocedure) INTO v_def;
 v_old_filter := 'hp.flight_number IN (v_layover.flight_number, ' || chr(39) || '*' || chr(39) || ')';
 v_old_order := 'CASE WHEN hp.flight_number = v_layover.flight_number THEN 0 ELSE 1 END';
 IF position(v_old_filter in v_def)=0 OR position(v_old_order in v_def)=0 THEN
   IF position('normalize_emirates_flight_number(hp.flight_number)' in v_def)>0 THEN
     RETURN;
   END IF;
   RAISE EXCEPTION 'Expected hotel profile lookup not found; aborting migration safely';
 END IF;
 v_def := replace(v_def, v_old_filter,
   '(public.normalize_emirates_flight_number(hp.flight_number)=public.normalize_emirates_flight_number(v_layover.flight_number) OR hp.flight_number=' || chr(39) || '*' || chr(39) || ')');
 v_def := replace(v_def, v_old_order,
   'CASE WHEN public.normalize_emirates_flight_number(hp.flight_number)=public.normalize_emirates_flight_number(v_layover.flight_number) THEN 0 ELSE 1 END');
 EXECUTE v_def;
END;
$migration$;
