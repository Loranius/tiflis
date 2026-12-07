-- Rate limits and reset-code attempts counted in one statement.
--
-- The edge functions used to read a counter and write it back in a second
-- request, so many parallel requests all read the same old value and every one
-- of them got through: the login, registration and password-reset limits and
-- the five tries per reset code were soft under concurrency. These functions
-- do the check and the increment in a single row-locking statement.
--
-- tiflis_check_legacy_password lets the login bridge verify a not-yet-migrated
-- password inside the database, so the edge function never reads it and the
-- stored value can be a bcrypt hash (see 20261208000100_hash_legacy_passwords).

begin;

-- true while the key is within p_limit requests per window; the request that
-- goes over the limit locks the key for one window.
create or replace function public.tiflis_consume_rate(
  p_key text,
  p_limit integer,
  p_window_seconds integer default 900
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_window interval := make_interval(secs => p_window_seconds);
  v_attempts integer;
  v_locked timestamptz;
begin
  insert into public.auth_migration_attempts as a (key_hash, attempts, window_started, locked_until, updated_at)
  values (p_key, 1, now(), case when 1 > p_limit then now() + v_window end, now())
  on conflict (key_hash) do update set
    attempts = case
      when a.locked_until > now() then a.attempts
      when a.window_started < now() - v_window then 1
      else a.attempts + 1
    end,
    window_started = case
      when a.locked_until > now() then a.window_started
      when a.window_started < now() - v_window then now()
      else a.window_started
    end,
    locked_until = case
      when a.locked_until > now() then a.locked_until
      when a.window_started >= now() - v_window and a.attempts + 1 > p_limit then now() + v_window
      else null
    end,
    updated_at = now()
  returning a.attempts, a.locked_until into v_attempts, v_locked;

  return (v_locked is null or v_locked <= now()) and v_attempts <= p_limit;
end;
$$;

-- Takes one of the p_max tries of an open reset code; false when none are left
-- or the code is used up or expired. Call it before comparing the code.
create or replace function public.tiflis_claim_reset_attempt(p_id bigint, p_max integer default 5)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  with claimed as (
    update public.password_reset_requests
    set attempts = attempts + 1
    where id = p_id
      and attempts < p_max
      and consumed_at is null
      and expires_at > now()
    returning 1
  )
  select exists (select 1 from claimed);
$$;

-- Verifies the password of an account that still signs in with its old
-- portal credential: a bcrypt hash ('BCRYPT:' prefix) or, until the hashing
-- migration has run, the old plain value. Accounts already on Supabase Auth
-- never match here.
create or replace function public.tiflis_check_legacy_password(p_user_id text, p_password text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when u.credential_source <> 'legacy' or u.password is null or u.password = '' then false
      when u.password like 'AUTH_ONLY:%' then false
      when u.password like 'BCRYPT:%'
        then extensions.crypt(p_password, substr(u.password, 8)) = substr(u.password, 8)
      else u.password = p_password
    end
    from public.users u
    where u.id = p_user_id
  ), false);
$$;

revoke all on function public.tiflis_consume_rate(text, integer, integer) from public, anon, authenticated;
revoke all on function public.tiflis_claim_reset_attempt(bigint, integer) from public, anon, authenticated;
revoke all on function public.tiflis_check_legacy_password(text, text) from public, anon, authenticated;
grant execute on function public.tiflis_consume_rate(text, integer, integer) to service_role;
grant execute on function public.tiflis_claim_reset_attempt(bigint, integer) to service_role;
grant execute on function public.tiflis_check_legacy_password(text, text) to service_role;

commit;
