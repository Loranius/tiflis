-- «Банкети»: a menu put together with guests at the admin's laptop
-- (owner, December 2026). Each line keeps the dish's name, category and
-- price as they were when the order was saved, so a later menu change does
-- not rewrite what was agreed with the guests.

create table if not exists public.banquet_menus (
  id uuid primary key default gen_random_uuid(),
  client_name text not null check (char_length(trim(client_name)) between 1 and 120),
  phone text not null default '' check (char_length(phone) <= 40),
  event_name text not null default '' check (char_length(event_name) <= 120),
  event_date date not null,
  event_time time not null,
  guests smallint check (guests is null or guests between 1 and 1000),
  note text not null default '' check (char_length(note) <= 2000),
  -- [{ "item_id": 12, "name": "…", "section": "main", "category": "…", "price": 250, "weight": "300 г", "qty": 4 }, …]
  lines jsonb not null default '[]'::jsonb check (jsonb_typeof(lines) = 'array'),
  total numeric(12, 2) not null default 0,
  created_by text not null,
  updated_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists banquet_menus_event_idx on public.banquet_menus (event_date, event_time);

-- Only the banquet edge function (service role) reads and writes it.
alter table public.banquet_menus enable row level security;
revoke all on public.banquet_menus from anon, authenticated;
