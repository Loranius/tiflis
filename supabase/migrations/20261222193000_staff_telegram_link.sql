-- Admins link a colleague's Telegram on the «Персонал» page, and that link
-- signs the person in without a password. So one Telegram must belong to one
-- account at most, and removing a link must also close what it opened.
begin;

create unique index if not exists users_tg_id_unique on public.users (tg_id) where tg_id is not null;

-- Signs one employee out everywhere. tiflis_session_profile() checks that the
-- session row exists, so the edge functions refuse their old tokens at once.
create or replace function public.tiflis_end_staff_sessions(p_legacy_user_id text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.sessions s
  using public.staff_profiles sp
  where sp.legacy_user_id = p_legacy_user_id
    and s.user_id = sp.user_id;
$$;

revoke all on function public.tiflis_end_staff_sessions(text) from public, anon, authenticated;
grant execute on function public.tiflis_end_staff_sessions(text) to service_role;

commit;
