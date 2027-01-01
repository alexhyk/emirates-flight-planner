CREATE OR REPLACE FUNCTION public.save_exchange_rate(
  p_roster_id uuid,
  p_currency text,
  p_rate_date date,
  p_rate numeric,
  p_provider text,
  p_source_reference text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_rate_id uuid;
  v_existing_rate numeric;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF p_roster_id IS NULL OR NOT public.is_roster_owner(p_roster_id) THEN
    RAISE EXCEPTION 'Roster owner permission required' USING ERRCODE = '42501';
  END IF;
  IF p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$' OR p_currency = 'AED'
     OR p_rate_date IS NULL OR p_rate IS NULL OR p_rate <= 0
     OR p_provider IS NULL OR btrim(p_provider) NOT IN
       ('ExchangeRate-API Open Access','Frankfurter','Wise','manual') THEN
    RAISE EXCEPTION 'Invalid exchange rate fields' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.exchange_rates(base_currency,quote_currency,rate_date,rate,provider,retrieved_at,source_reference)
  VALUES(p_currency,'AED',p_rate_date,p_rate,btrim(p_provider),now(),p_source_reference)
  ON CONFLICT(base_currency,quote_currency,rate_date,provider) DO NOTHING
  RETURNING id INTO v_rate_id;
  IF v_rate_id IS NOT NULL THEN RETURN v_rate_id; END IF;
  SELECT x.id,x.rate INTO v_rate_id,v_existing_rate
  FROM public.exchange_rates x
  WHERE x.base_currency=p_currency AND x.quote_currency='AED'
    AND x.rate_date=p_rate_date AND x.provider=btrim(p_provider)
  LIMIT 1;
  IF v_rate_id IS NULL THEN RAISE EXCEPTION 'Exchange rate could not be saved'; END IF;
  IF v_existing_rate IS DISTINCT FROM p_rate THEN
    RAISE EXCEPTION 'A different rate already exists for % on % from provider %; existing rate preserved',p_currency,p_rate_date,btrim(p_provider);
  END IF;
  RETURN v_rate_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.save_exchange_rate(uuid,text,date,numeric,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_exchange_rate(uuid,text,date,numeric,text,text) TO authenticated;