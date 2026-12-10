-- The Tiflis group bot: answer each Telegram update once, and stop asking
-- Telegram about the same absent people on every command. Service-role only.
begin;

-- Telegram resends an update it thinks was not delivered; the bot records each
-- update_id first and skips one it has already seen. Rows older than two days
-- are removed by the bot itself.
create table if not exists public.telegram_processed_updates (
  update_id bigint primary key,
  created_at timestamptz not null default now()
);

-- Portal users with a linked Telegram whom Telegram reported as not in a chat.
-- Kept apart from telegram_chat_members, whose left_at also means «removed by
-- an admin»; a mark older than a day is checked again.
create table if not exists public.telegram_member_checks (
  chat_id bigint not null references public.telegram_chats (chat_id) on delete cascade,
  tg_id bigint not null,
  absent_at timestamptz not null default now(),
  primary key (chat_id, tg_id)
);

comment on table public.telegram_processed_updates is 'Telegram update ids the group bot has handled (deduplication of webhook retries).';
comment on table public.telegram_member_checks is 'Linked portal users Telegram reported as absent from a chat; rechecked after a day.';

alter table public.telegram_processed_updates enable row level security;
alter table public.telegram_member_checks enable row level security;
revoke all on table public.telegram_processed_updates from public, anon, authenticated;
revoke all on table public.telegram_member_checks from public, anon, authenticated;
grant select, insert, update, delete on table public.telegram_processed_updates to service_role;
grant select, insert, update, delete on table public.telegram_member_checks to service_role;

commit;
