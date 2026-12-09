-- Who is on the portal right now (owner, December 2026: the sysadmin sees
-- who is online and when each person was last on the site, in Управління).
-- An open, visible portal tab calls tiflis_presence_ping() about once a minute;
-- each person can only stamp their own row (the session decides who).

create table if not exists public.staff_presence (
  user_id uuid primary key references auth.users (id) on delete cascade,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);

alter table public.staff_presence enable row level security;
revoke all on public.staff_presence from anon, authenticated;

create or replace function public.tiflis_presence_ping()
returns void
language sql
security definer
set search_path to ''
as $$
  insert into public.staff_presence (user_id, last_seen)
  select auth.uid(), now()
  where auth.uid() is not null
  on conflict (user_id) do update
    set last_seen = excluded.last_seen
    -- several open tabs must not write more often than twice a minute
    where public.staff_presence.last_seen < now() - interval '25 seconds';
$$;

revoke all on function public.tiflis_presence_ping() from public, anon;
grant execute on function public.tiflis_presence_ping() to authenticated;

-- For the admin API only (service role): every portal account with its last
-- activity and last sign-in.
create or replace function public.tiflis_presence_list()
returns table (
  user_id uuid,
  legacy_user_id text,
  display_name text,
  role text,
  role2 text,
  active boolean,
  avatar text,
  job_title text,
  last_seen timestamptz,
  last_sign_in timestamptz
)
language sql
stable
security definer
set search_path to ''
as $$
  select sp.user_id, sp.legacy_user_id, coalesce(u.display_name, sp.display_name), sp.role, sp.role2,
         sp.active and coalesce(u.fired, false) = false,
         u.avatar, u.display_role, p.last_seen, au.last_sign_in_at
  from public.staff_profiles sp
  left join public.users u on u.id = sp.legacy_user_id
  left join public.staff_presence p on p.user_id = sp.user_id
  left join auth.users au on au.id = sp.user_id
  order by p.last_seen desc nulls last, au.last_sign_in_at desc nulls last;
$$;

revoke all on function public.tiflis_presence_list() from public, anon, authenticated;
grant execute on function public.tiflis_presence_list() to service_role;
