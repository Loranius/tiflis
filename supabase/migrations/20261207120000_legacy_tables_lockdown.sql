-- Close the old portal's tables to the public API.
--
-- The previous portal talked to these tables straight from the browser with the
-- anon key, so they were left with RLS off and «allow all» policies: anyone who
-- copied the site's publishable key could read and change staff accounts, cash,
-- the schedule and settings. The current portal only reaches them through edge
-- functions with the service role (which bypasses RLS), cron jobs and
-- SECURITY DEFINER functions owned by postgres — none of those are affected.
-- Checked before applying (2026-12-07): every REST request to these tables in
-- the last 24 h used the secret key; quick-responder uses the service role too.

do $$
declare
  legacy text[] := array[
    'bot_messages', 'cash', 'cron_log', 'duties', 'event_log', 'extra_wages',
    'menu_items', 'notifications', 'pending_tg', 'rating_comments', 'ratings',
    'roles', 'schedule', 'sessions', 'settings', 'users'
  ];
  name text;
  policy record;
begin
  foreach name in array legacy loop
    if to_regclass(format('public.%I', name)) is null then
      continue;
    end if;

    for policy in
      select policyname from pg_policies where schemaname = 'public' and tablename = name
    loop
      execute format('drop policy %I on public.%I', policy.policyname, name);
    end loop;

    execute format('alter table public.%I enable row level security', name);
    execute format('revoke all on public.%I from anon, authenticated', name);
  end loop;

  -- Their id sequences: no use to the public roles either.
  for name in
    select format('%I.%I', s.schemaname, s.sequencename)
    from pg_sequences s
    join pg_depend d on d.objid = format('%I.%I', s.schemaname, s.sequencename)::regclass and d.deptype in ('a', 'i')
    join pg_class c on c.oid = d.refobjid
    where s.schemaname = 'public' and c.relname = any (legacy)
  loop
    execute format('revoke all on sequence %s from anon, authenticated', name);
  end loop;
end
$$;
