-- The daily horoscope broadcast (pg_cron → quick-responder cron_horoscope) is
-- switched off at the owner's request (December 2026). The horoscope stays
-- available on demand: the /horoscope command in tiflis-telegram-bot.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'tiflis-horoscope') then
    perform cron.unschedule('tiflis-horoscope');
  end if;
end;
$$;
