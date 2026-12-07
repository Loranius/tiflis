-- Old-portal passwords of accounts that have not signed in to the new portal
-- yet were still stored as plain text in public.users.password. Replace each
-- with a bcrypt hash: tiflis-auth-migrate checks them through
-- tiflis_check_legacy_password (20261208000000_atomic_rate_limits), so these
-- people still sign in with the password they know, and on that first sign-in
-- the value becomes an AUTH_ONLY marker as before.
--
-- Run after tiflis-auth-migrate uses tiflis_check_legacy_password.

begin;

update public.users
set password = 'BCRYPT:' || extensions.crypt(password, extensions.gen_salt('bf', 10))
where credential_source = 'legacy'
  and password is not null
  and password <> ''
  and password not like 'AUTH_ONLY:%'
  and password not like 'BCRYPT:%';

comment on column public.users.password is
  'Legacy migration credential only: a bcrypt hash (BCRYPT: prefix) checked by tiflis_check_legacy_password, or an unusable AUTH_ONLY marker once Supabase Auth is the source of truth. Never plain text.';

commit;
