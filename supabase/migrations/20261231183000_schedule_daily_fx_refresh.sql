-- Schedule the daily FX refresh after the Vault secret "fx_cron_secret"
-- and Edge Function secret FX_CRON_SECRET have been configured to the same value.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM vault.decrypted_secrets WHERE name = 'fx_cron_secret'
  ) THEN
    RAISE EXCEPTION 'Create Vault secret fx_cron_secret before applying this migration';
  END IF;
END;
$$;

SELECT cron.unschedule(jobid)
FROM cron.job
WHERE jobname = 'titou-daily-fx-rates';

SELECT cron.schedule(
  'titou-daily-fx-rates',
  '25 1 * * *',
  $job$
    SELECT net.http_post(
      url := 'https://fbcuuzacxofipqaopvly.supabase.co/functions/v1/daily-fx-rates',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret',
        (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'fx_cron_secret' LIMIT 1)
      ),
      body := '{}'::jsonb
    );
  $job$
);
