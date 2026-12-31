CREATE OR REPLACE FUNCTION public.verify_fx_cron_secret(p_secret text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT p_secret IS NOT NULL AND EXISTS (
    SELECT 1
    FROM vault.decrypted_secrets
    WHERE name = 'FX_CRON_SECRET'
      AND decrypted_secret = p_secret
  );
$function$;

REVOKE ALL ON FUNCTION public.verify_fx_cron_secret(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_fx_cron_secret(text)
  TO service_role;
