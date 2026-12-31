CREATE OR REPLACE FUNCTION public.fx_catalog_currencies()
RETURNS TABLE(currency text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT DISTINCT upper(btrim(c.currency::text))
  FROM public.a2_hotel_catalog c
  WHERE c.currency IS NOT NULL AND btrim(c.currency::text) <> '';
$function$;

CREATE OR REPLACE FUNCTION public.fx_upsert_exchange_rates(p_rows jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_count integer;
BEGIN
  IF jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'p_rows must be a JSON array';
  END IF;

  INSERT INTO public.exchange_rates (
    base_currency, quote_currency, rate_date, rate, provider, source_reference
  )
  SELECT x.base_currency, x.quote_currency, x.rate_date, x.rate,
         x.provider, x.source_reference
  FROM jsonb_to_recordset(p_rows) AS x(
    base_currency text, quote_currency text, rate_date date, rate numeric,
    provider text, source_reference text
  )
  ON CONFLICT (base_currency, quote_currency, rate_date, provider)
  DO NOTHING;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.fx_catalog_currencies() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fx_upsert_exchange_rates(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fx_catalog_currencies() TO service_role;
GRANT EXECUTE ON FUNCTION public.fx_upsert_exchange_rates(jsonb) TO service_role;
