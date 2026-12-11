-- The Tiflis group bot answers questions with an AI (Groq, free plan). Each
-- question is counted here so one person or one chat cannot spend the day's
-- free requests. Only who asked and when: never the question or the answer.
-- Service-role only.
begin;

create table if not exists public.telegram_ai_requests (
  id bigint generated always as identity primary key,
  chat_id bigint not null references public.telegram_chats (chat_id) on delete cascade,
  tg_id bigint not null,
  day date not null,
  created_at timestamptz not null default now()
);

create index if not exists telegram_ai_requests_chat_day on public.telegram_ai_requests (chat_id, day, tg_id);

comment on table public.telegram_ai_requests is 'Questions to the group bot''s AI, counted per Kyiv day for the daily limits (no text stored).';

alter table public.telegram_ai_requests enable row level security;
revoke all on table public.telegram_ai_requests from public, anon, authenticated;
grant select, insert, delete on table public.telegram_ai_requests to service_role;

commit;
