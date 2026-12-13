-- The Tiflis group bot keeps the staff chat's messages for 90 days, so it can
-- answer «/stats» (who writes how much, and when) and «/find» (search, with a
-- link to the message). Telegram's Bot API cannot read history: rows start
-- from the day this was deployed. Only the text or caption is kept, never
-- files. A nightly job forgets everything older than 90 days. Service-role only.
begin;

create table if not exists public.telegram_messages (
  chat_id bigint not null references public.telegram_chats (chat_id) on delete cascade,
  message_id bigint not null,
  tg_id bigint not null,
  sent_at timestamptz not null,
  kind text not null,
  text text,
  edited_at timestamptz,
  primary key (chat_id, message_id)
);

create index if not exists telegram_messages_chat_time on public.telegram_messages (chat_id, sent_at desc);
create index if not exists telegram_messages_chat_person on public.telegram_messages (chat_id, tg_id, sent_at desc);

comment on table public.telegram_messages is 'Staff chat messages seen by the group bot, kept 90 days for /stats and /find.';

alter table public.telegram_messages enable row level security;
revoke all on table public.telegram_messages from public, anon, authenticated;
grant select, insert, update, delete on table public.telegram_messages to service_role;

-- One round trip for /stats: counts per person, per Kyiv hour and per Kyiv weekday.
create or replace function public.telegram_chat_stats(p_chat bigint, p_since timestamptz)
returns jsonb
language sql
stable
set search_path = public
as $$
  with m as (
    select tg_id, sent_at at time zone 'Europe/Kyiv' as local_at
    from public.telegram_messages
    where chat_id = p_chat and (p_since is null or sent_at >= p_since)
  )
  select jsonb_build_object(
    'total', (select count(*) from m),
    'people', (select count(distinct tg_id) from m),
    'first', (select min(local_at) from m),
    'top', coalesce((select jsonb_agg(jsonb_build_object('tg_id', tg_id, 'count', n) order by n desc, tg_id)
                     from (select tg_id, count(*) n from m group by tg_id order by n desc, tg_id limit 10) t), '[]'::jsonb),
    'hours', coalesce((select jsonb_object_agg(h, n) from (select extract(hour from local_at)::int h, count(*) n from m group by 1) t), '{}'::jsonb),
    'weekdays', coalesce((select jsonb_object_agg(d, n) from (select extract(isodow from local_at)::int d, count(*) n from m group by 1) t), '{}'::jsonb)
  );
$$;

revoke all on function public.telegram_chat_stats(bigint, timestamptz) from public, anon, authenticated;
grant execute on function public.telegram_chat_stats(bigint, timestamptz) to service_role;

-- Forget messages after 90 days (03:17 UTC, away from the hour).
select cron.unschedule('tiflis-telegram-messages-retention')
where exists (select 1 from cron.job where jobname = 'tiflis-telegram-messages-retention');
select cron.schedule(
  'tiflis-telegram-messages-retention',
  '17 3 * * *',
  $job$delete from public.telegram_messages where sent_at < now() - interval '90 days'$job$
);

commit;
