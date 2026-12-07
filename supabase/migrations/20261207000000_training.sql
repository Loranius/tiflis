-- «Навчання»: the establishment's own rules (written by admins in the portal) and
-- each person's course progress. The general service and table-setting lessons
-- ship with the app; only their pass marks are stored here.

create table if not exists public.training_rules (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 120),
  body text not null default '' check (char_length(body) <= 8000),
  -- [{ "q": "…", "options": ["…", "…"], "answer": 0 }, …] — a short check after the rule.
  quiz jsonb not null default '[]'::jsonb check (jsonb_typeof(quiz) = 'array'),
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  updated_by text
);

comment on table public.training_rules is 'Establishment rules shown as lessons in the training course; edited by admins.';

create table if not exists public.training_progress (
  legacy_user_id text not null,
  -- A built-in lesson id (e.g. "service-greeting") or "rule:<training_rules.id>".
  lesson_id text not null check (lesson_id ~ '^([a-z0-9-]{1,40}|rule:[0-9a-f-]{36})$'),
  score smallint not null check (score >= 0),
  total smallint not null check (total >= 0 and score <= total),
  passed_at timestamptz not null default now(),
  primary key (legacy_user_id, lesson_id)
);

create index if not exists training_progress_lesson_idx on public.training_progress (lesson_id);

-- Only the training edge function (service role) reads and writes these tables.
alter table public.training_rules enable row level security;
alter table public.training_progress enable row level security;
revoke all on public.training_rules from anon, authenticated;
revoke all on public.training_progress from anon, authenticated;
