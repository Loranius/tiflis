-- Cron jobs → quick-responder: the shared key lives only in Vault.
--
-- The four jobs (horoscope, lunch, cash-rating h1/h2) carried a plain-text
-- x-cron-key in their command (two of them under a misspelt header name with
-- a trailing space), and quick-responder compared it with a CRON_KEY function
-- secret that did not match, so since 51298a9 they got 401. Now a random key
-- is generated inside the database, stored in Vault, read by each job at run
-- time, and checked by quick-responder through tiflis_check_cron_key. Nobody
-- has to copy the value anywhere.

begin;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'tiflis_cron_key') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'tiflis_cron_key',
      'Shared key for pg_cron → quick-responder (x-cron-key)'
    );
  end if;
end;
$$;

create or replace function public.tiflis_check_cron_key(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    p_key is not null and length(p_key) >= 32 and p_key = (
      select decrypted_secret from vault.decrypted_secrets where name = 'tiflis_cron_key'
    ),
    false
  );
$$;

revoke all on function public.tiflis_check_cron_key(text) from public, anon, authenticated;
grant execute on function public.tiflis_check_cron_key(text) to service_role;

-- Rewrite the jobs so the key is read from Vault when they run.
do $$
declare
  j record;
begin
  for j in
    select jobid, substring(command from '"action"\s*:\s*"([a-z_]+)"') as action
    from cron.job
    where jobname in ('tiflis-horoscope', 'tiflis-lunch', 'cash-rating-h1', 'cash-rating-h2')
  loop
    perform cron.alter_job(
      j.jobid,
      command := format(
        $cmd$select net.http_post(
  url := 'https://duzfttrrzeqvxpfnyxfg.supabase.co/functions/v1/quick-responder',
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'x-cron-key', (select decrypted_secret from vault.decrypted_secrets where name = 'tiflis_cron_key')
  ),
  body := jsonb_build_object('action', %L),
  timeout_milliseconds := 30000
);$cmd$,
        j.action
      )
    );
  end loop;
end;
$$;

commit;
