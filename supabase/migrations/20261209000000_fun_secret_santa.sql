-- «Розваги» → Таємний Санта (власник, грудень 2026).
--
-- A round goes open → drawing → finished, and is archived when an admin
-- starts the next one. While it is open, everyone says whether they play.
-- When an admin closes enrolment, the pairs are fixed at once as one random
-- cycle (A → B → C → … → A): nobody gets themselves and nobody is left with
-- no one to draw. Each player then spins the wheel, which only reveals the
-- pair already fixed; the wheel shows the people nobody has drawn yet, so a
-- drawn colleague drops out of it, as in dodgeball.
--
-- The pairs stay secret: only the edge function (service role) reads these
-- tables, and it shows each player only their own receiver.

create table if not exists public.fun_santa_rounds (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 80),
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'open' check (status in ('open', 'drawing', 'finished', 'archived')),
  created_by text not null,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  finished_at timestamptz
);

-- At most one round that is not archived.
create unique index if not exists fun_santa_rounds_one_live
  on public.fun_santa_rounds ((true)) where status <> 'archived';

create table if not exists public.fun_santa_players (
  round_id uuid not null references public.fun_santa_rounds (id) on delete cascade,
  user_id text not null,
  joined boolean not null,
  wish text not null default '' check (char_length(wish) <= 300),
  receiver_id text,
  revealed_at timestamptz,
  answered_at timestamptz not null default now(),
  primary key (round_id, user_id),
  check (receiver_id is null or joined),
  check (receiver_id is null or receiver_id <> user_id)
);

create unique index if not exists fun_santa_players_receiver
  on public.fun_santa_players (round_id, receiver_id) where receiver_id is not null;

alter table public.fun_santa_rounds enable row level security;
alter table public.fun_santa_players enable row level security;
revoke all on public.fun_santa_rounds from anon, authenticated;
revoke all on public.fun_santa_players from anon, authenticated;

-- A player's answer while enrolment is open. The round row is locked, so an
-- answer can never slip in after the pairs were fixed.
create or replace function public.fun_santa_answer(p_round uuid, p_user text, p_joined boolean, p_wish text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  select status into v_status from fun_santa_rounds where id = p_round for update;
  if v_status is null then return 'not_found'; end if;
  if v_status <> 'open' then return 'closed'; end if;
  insert into fun_santa_players as p (round_id, user_id, joined, wish, answered_at)
  values (p_round, p_user, p_joined, case when p_joined then left(coalesce(p_wish, ''), 300) else '' end, now())
  on conflict (round_id, user_id) do update
    set joined = excluded.joined, wish = excluded.wish, answered_at = excluded.answered_at;
  return 'ok';
end;
$$;

-- Ends enrolment and fixes the pairs as one random cycle.
create or replace function public.fun_santa_close(p_round uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_count integer;
begin
  select status into v_status from fun_santa_rounds where id = p_round for update;
  if v_status is null then return 'not_found'; end if;
  if v_status <> 'open' then return 'closed'; end if;
  select count(*) into v_count from fun_santa_players where round_id = p_round and joined;
  if v_count < 3 then return 'too_few'; end if;

  with shuffled as (
    select user_id, row_number() over (order by random()) as n
    from fun_santa_players
    where round_id = p_round and joined
  ),
  pairs as (
    select giver.user_id as giver_id, receiver.user_id as receiver_id
    from shuffled giver
    join shuffled receiver on receiver.n = giver.n % v_count + 1
  )
  update fun_santa_players p
     set receiver_id = pairs.receiver_id
    from pairs
   where p.round_id = p_round and p.user_id = pairs.giver_id;

  update fun_santa_rounds set status = 'drawing', closed_at = now() where id = p_round;
  return 'ok';
end;
$$;

-- A player spins: their pair is revealed to them once, and the round ends
-- when the last player has spun. Returns the receiver, or null.
create or replace function public.fun_santa_reveal(p_round uuid, p_user text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_receiver text;
begin
  select status into v_status from fun_santa_rounds where id = p_round for update;
  if v_status is null or v_status not in ('drawing', 'finished') then return null; end if;
  update fun_santa_players
     set revealed_at = coalesce(revealed_at, now())
   where round_id = p_round and user_id = p_user and joined and receiver_id is not null
  returning receiver_id into v_receiver;
  if v_receiver is null then return null; end if;
  if v_status = 'drawing' and not exists (
    select 1 from fun_santa_players where round_id = p_round and joined and revealed_at is null
  ) then
    update fun_santa_rounds set status = 'finished', finished_at = now() where id = p_round;
  end if;
  return v_receiver;
end;
$$;

revoke all on function public.fun_santa_answer(uuid, text, boolean, text) from public, anon, authenticated;
revoke all on function public.fun_santa_close(uuid) from public, anon, authenticated;
revoke all on function public.fun_santa_reveal(uuid, text) from public, anon, authenticated;
grant execute on function public.fun_santa_answer(uuid, text, boolean, text) to service_role;
grant execute on function public.fun_santa_close(uuid) to service_role;
grant execute on function public.fun_santa_reveal(uuid, text) to service_role;
