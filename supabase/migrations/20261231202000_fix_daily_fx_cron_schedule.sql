SELECT cron.unschedule(jobid)
FROM cron.job
WHERE jobname = 'titou-finder-daily-fx-rates';

SELECT cron.schedule(
  'titou-finder-daily-fx-rates',
  '15 2 * * *',
  $job$
    SELECT net.http_post(
      url := 'https://fbcuuzacxofipqaopvly.supabase.co/functions/v1/daily-fx-rates',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret',
        (SELECT decrypted_secret
         FROM vault.decrypted_secrets
         WHERE name = 'FX_CRON_SECRET'
         LIMIT 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000
    );
  $job$
);
