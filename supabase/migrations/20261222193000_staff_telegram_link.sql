-- Admins link a colleague's Telegram on the «Персонал» page, and that link
-- signs the person in without a password. So one Telegram must belong to one
-- account at most, and removing a link must also close what it opened.
begin;

create unique index if not exists users_tg_id_unique on public.users (tg_id) where tg_id is not null;

-- Removes the link and everything it gave access to, all or nothing: unused
-- password reset codes were sent to that Telegram, and sessions outlive the
-- link. tiflis_session_profile() checks that the session row exists, so the
-- edge functions refuse the old tokens at once. p_keep_session is the caller's
-- own session when an admin unlinks themselves.
create or replace function public.tiflis_unlink_telegram(p_legacy_user_id text, p_keep_session uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.users set tg_id = null, chat_id = null where id = p_legacy_user_id;

  delete from public.password_reset_requests
  where legacy_user_id = p_legacy_user_id and consumed_at is null;

  delete from auth.sessions s
  using public.staff_profiles sp
  where sp.legacy_user_id = p_legacy_user_id
    and s.user_id = sp.user_id
    and (p_keep_session is null or s.id <> p_keep_session);
end;
$$;

revoke all on function public.tiflis_unlink_telegram(text, uuid) from public, anon, authenticated;
grant execute on function public.tiflis_unlink_telegram(text, uuid) to service_role;

commit;
