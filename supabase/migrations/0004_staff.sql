-- LARA Admin — staff logins, roles and activity log
-- Run in the Supabase SQL editor after 0001–0003. TAKE A BACKUP FIRST.
-- Run this BEFORE deploying the code that uses it. It only adds new tables and
-- functions; nothing existing is changed. Safe to run again.
--
-- Access model (same as public.leads): Row Level Security is on with NO
-- policies, and anon/authenticated have no grants, so neither the public key
-- nor a signed-in AI Lab member can reach any of this. Only the website server
-- (service-role key) can, and it checks the person's role first. The functions
-- below check the role a second time.
--
-- After running it, create your own owner login (see docs/ADMIN.md):
--   select public.staff_first_owner_link('you@example.com', 'Your Name');

-- ── Tables ───────────────────────────────────────────────────────────────

-- One row per person with admin access. No row = no access.
-- "on delete restrict": the login of someone who is staff can't be deleted
-- (for example with "Delete my account" in the AI Lab) until an owner removes them.
create table if not exists public.staff_members (
  user_id uuid primary key references auth.users (id) on delete restrict,
  email text not null check (email = lower(email)),
  full_name text not null check (char_length(full_name) between 2 and 100),
  role text not null check (role in ('owner', 'admin', 'accounts', 'viewer')),
  factor_id uuid, -- the authenticator that must be used; null while a reset is waiting
  created_at timestamptz not null default now(),
  last_sign_in_at timestamptz
);
create unique index if not exists staff_members_email_idx on public.staff_members (email);

-- One-time links: to join, or to set up a new authenticator. Only a hash of the link is stored.
create table if not exists public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (char_length(token_hash) = 64),
  purpose text not null check (purpose in ('invite', 'reset')),
  email text not null check (email = lower(email)),
  full_name text not null check (char_length(full_name) between 2 and 100),
  role text not null check (role in ('owner', 'admin', 'accounts', 'viewer')),
  user_id uuid, -- resets only: whose authenticator
  created_by uuid, -- null = created in the Supabase SQL editor
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  cancelled_at timestamptz
);
create index if not exists staff_invites_email_idx on public.staff_invites (email);

-- Signed-in sessions. Only a hash of the cookie is stored. Removing someone deletes theirs.
create table if not exists public.staff_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (char_length(token_hash) = 64),
  user_id uuid not null references public.staff_members (user_id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ip text,
  user_agent text
);
create index if not exists staff_sessions_user_idx on public.staff_sessions (user_id);

-- Sign-in attempts, for limiting guesses.
create table if not exists public.staff_login_attempts (
  id bigint generated always as identity primary key,
  key text not null,
  created_at timestamptz not null default now()
);
create index if not exists staff_login_attempts_key_idx on public.staff_login_attempts (key, created_at);

-- Who did what, and when. Names are copied in, so entries outlive the staff row.
create table if not exists public.staff_activity (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor_id uuid,
  actor_name text,
  actor_role text,
  action text not null,
  target text,
  details jsonb not null default '{}'::jsonb,
  ip text
);
create index if not exists staff_activity_target_idx on public.staff_activity (target);

alter table public.staff_members enable row level security;
alter table public.staff_invites enable row level security;
alter table public.staff_sessions enable row level security;
alter table public.staff_login_attempts enable row level security;
alter table public.staff_activity enable row level security;

-- Intentionally no policies. The activity log can be read and added to, never changed.
revoke all on public.staff_members, public.staff_invites, public.staff_sessions, public.staff_login_attempts, public.staff_activity from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.staff_members, public.staff_invites, public.staff_sessions, public.staff_login_attempts to service_role;
grant select, insert on public.staff_activity to service_role;

-- ── Rules that hold whatever the caller does ─────────────────────────────

create or replace function public.staff_activity_locked() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'ACTIVITY_LOG_IS_READ_ONLY';
end $$;

drop trigger if exists staff_activity_no_change on public.staff_activity;
create trigger staff_activity_no_change before update or delete on public.staff_activity
  for each row execute function public.staff_activity_locked();
drop trigger if exists staff_activity_no_truncate on public.staff_activity;
create trigger staff_activity_no_truncate before truncate on public.staff_activity
  for each statement execute function public.staff_activity_locked();

-- There is always at least one owner. The lock makes two removals at the same moment take turns.
create or replace function public.staff_keep_one_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    perform pg_advisory_xact_lock(hashtext('public.staff_members'));
    if not exists (select 1 from public.staff_members where role = 'owner' and user_id <> old.user_id) then
      raise exception 'LAST_OWNER';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

drop trigger if exists staff_members_keep_one_owner on public.staff_members;
create trigger staff_members_keep_one_owner before update or delete on public.staff_members
  for each row execute function public.staff_keep_one_owner();

-- ── Functions the website calls ──────────────────────────────────────────

-- Add a log entry. The person's name and role are looked up here, not taken from the caller.
create or replace function public.staff_log(p_actor uuid, p_action text, p_target text default null, p_details jsonb default '{}'::jsonb, p_ip text default null)
returns void language sql set search_path = '' as $$
  insert into public.staff_activity (actor_id, actor_name, actor_role, action, target, details, ip)
  select p_actor, s.full_name, s.role, p_action, p_target, coalesce(p_details, '{}'::jsonb), nullif(p_ip, '')
  from (select 1) one left join public.staff_members s on s.user_id = p_actor;
$$;

-- Take turns on staff changes, then check the person making the change is still an owner.
create or replace function public.staff_assert_owner(p_actor uuid)
returns void language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('public.staff_members'));
  if not exists (select 1 from public.staff_members where user_id = p_actor and role = 'owner') then
    raise exception 'NOT_OWNER';
  end if;
end $$;

-- Who a session belongs to, with their role as it is right now.
create or replace function public.staff_session_lookup(p_token_hash text)
returns table (user_id uuid, email text, full_name text, role text)
language sql stable set search_path = '' as $$
  select m.user_id, m.email, m.full_name, m.role
  from public.staff_sessions s join public.staff_members m on m.user_id = s.user_id
  where s.token_hash = p_token_hash and s.expires_at > now();
$$;

create or replace function public.staff_start_session(p_user uuid, p_token_hash text, p_ttl_seconds integer, p_ip text, p_user_agent text)
returns void language plpgsql set search_path = '' as $$
begin
  update public.staff_members set last_sign_in_at = now() where user_id = p_user and factor_id is not null;
  if not found then raise exception 'NOT_STAFF'; end if;
  delete from public.staff_sessions where expires_at < now();
  insert into public.staff_sessions (token_hash, user_id, expires_at, ip, user_agent)
  values (p_token_hash, p_user, now() + make_interval(secs => p_ttl_seconds), nullif(p_ip, ''), left(nullif(p_user_agent, ''), 300));
  perform public.staff_log(p_user, 'session.signed_in', null, '{}'::jsonb, p_ip);
end $$;

create or replace function public.staff_end_session(p_token_hash text, p_ip text)
returns void language plpgsql set search_path = '' as $$
declare v_user uuid;
begin
  delete from public.staff_sessions where token_hash = p_token_hash returning user_id into v_user;
  if v_user is not null then perform public.staff_log(v_user, 'session.signed_out', null, '{}'::jsonb, p_ip); end if;
end $$;

-- Count an attempt. False once the limit inside the window is reached.
create or replace function public.staff_attempt(p_key text, p_limit integer, p_window_seconds integer)
returns boolean language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('staff_attempt:' || p_key));
  delete from public.staff_login_attempts where created_at < now() - interval '1 day';
  if (select count(*) from public.staff_login_attempts where key = p_key and created_at > now() - make_interval(secs => p_window_seconds)) >= p_limit then
    return false;
  end if;
  insert into public.staff_login_attempts (key) values (p_key);
  return true;
end $$;

create or replace function public.staff_clear_attempts(p_key text)
returns void language sql set search_path = '' as $$
  delete from public.staff_login_attempts where key = p_key;
$$;

create or replace function public.staff_create_invite(p_actor uuid, p_token_hash text, p_email text, p_name text, p_role text)
returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid; v_email text := lower(trim(p_email));
begin
  perform public.staff_assert_owner(p_actor);
  if exists (select 1 from public.staff_members where email = v_email) then raise exception 'ALREADY_STAFF'; end if;
  update public.staff_invites set cancelled_at = now() where email = v_email and used_at is null and cancelled_at is null;
  insert into public.staff_invites (token_hash, purpose, email, full_name, role, created_by, expires_at)
  values (p_token_hash, 'invite', v_email, trim(p_name), p_role, p_actor, now() + interval '48 hours')
  returning id into v_id;
  perform public.staff_log(p_actor, 'staff.invited', v_email, jsonb_build_object('name', trim(p_name), 'role', p_role));
  return v_id;
end $$;

create or replace function public.staff_cancel_invite(p_actor uuid, p_invite uuid)
returns void language plpgsql set search_path = '' as $$
declare v_email text;
begin
  perform public.staff_assert_owner(p_actor);
  update public.staff_invites set cancelled_at = now()
  where id = p_invite and used_at is null and cancelled_at is null returning email into v_email;
  if v_email is null then raise exception 'INVITE_INVALID'; end if;
  perform public.staff_log(p_actor, 'staff.invite_cancelled', v_email);
end $$;

-- New authenticator for an existing member. Anyone else is signed out and can't
-- sign in until they use the link; owners resetting their own stay signed in.
create or replace function public.staff_create_reset(p_actor uuid, p_user uuid, p_token_hash text)
returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid; v_member public.staff_members;
begin
  perform public.staff_assert_owner(p_actor);
  select * into v_member from public.staff_members where user_id = p_user;
  if not found then raise exception 'NOT_STAFF'; end if;
  update public.staff_invites set cancelled_at = now() where email = v_member.email and used_at is null and cancelled_at is null;
  insert into public.staff_invites (token_hash, purpose, email, full_name, role, user_id, created_by, expires_at)
  values (p_token_hash, 'reset', v_member.email, v_member.full_name, v_member.role, p_user, p_actor, now() + interval '48 hours')
  returning id into v_id;
  if p_user <> p_actor then
    update public.staff_members set factor_id = null where user_id = p_user;
    delete from public.staff_sessions where user_id = p_user;
  end if;
  perform public.staff_log(p_actor, 'staff.authenticator_reset', v_member.email);
  return v_id;
end $$;

create or replace function public.staff_invite_lookup(p_token_hash text)
returns table (purpose text, email text, full_name text, role text, user_id uuid)
language sql stable set search_path = '' as $$
  select i.purpose, i.email, i.full_name, i.role, i.user_id from public.staff_invites i
  where i.token_hash = p_token_hash and i.used_at is null and i.cancelled_at is null and i.expires_at > now();
$$;

-- Finish an invite or reset, after the server has checked the password and the authenticator code.
create or replace function public.staff_accept_invite(p_token_hash text, p_user uuid, p_email text, p_factor uuid, p_ip text)
returns void language plpgsql set search_path = '' as $$
declare v_inv public.staff_invites;
begin
  if p_factor is null then raise exception 'INVITE_INVALID'; end if;
  perform pg_advisory_xact_lock(hashtext('public.staff_members'));
  update public.staff_invites set used_at = now()
  where token_hash = p_token_hash and used_at is null and cancelled_at is null and expires_at > now()
    and email = lower(trim(p_email)) and (purpose = 'invite' or user_id = p_user)
  returning * into v_inv;
  if not found then raise exception 'INVITE_INVALID'; end if;

  if v_inv.purpose = 'invite' then
    insert into public.staff_members (user_id, email, full_name, role, factor_id)
    values (p_user, v_inv.email, v_inv.full_name, v_inv.role, p_factor);
    perform public.staff_log(p_user, 'staff.joined', v_inv.email, jsonb_build_object('role', v_inv.role), p_ip);
  else
    update public.staff_members set factor_id = p_factor where user_id = p_user;
    if not found then raise exception 'INVITE_INVALID'; end if;
    delete from public.staff_sessions where user_id = p_user;
    perform public.staff_log(p_user, 'staff.authenticator_set', v_inv.email, '{}'::jsonb, p_ip);
  end if;
end $$;

create or replace function public.staff_set_role(p_actor uuid, p_user uuid, p_role text)
returns void language plpgsql set search_path = '' as $$
declare v_member public.staff_members;
begin
  perform public.staff_assert_owner(p_actor);
  select * into v_member from public.staff_members where user_id = p_user;
  if not found then raise exception 'NOT_STAFF'; end if;
  if v_member.role = p_role then return; end if;
  perform public.staff_log(p_actor, 'staff.role_changed', v_member.email, jsonb_build_object('from', v_member.role, 'to', p_role));
  update public.staff_members set role = p_role where user_id = p_user;
  if v_member.role = 'owner' then
    update public.staff_invites set cancelled_at = now() where created_by = p_user and used_at is null and cancelled_at is null;
  end if;
end $$;

create or replace function public.staff_remove(p_actor uuid, p_user uuid)
returns void language plpgsql set search_path = '' as $$
declare v_member public.staff_members;
begin
  perform public.staff_assert_owner(p_actor);
  select * into v_member from public.staff_members where user_id = p_user;
  if not found then raise exception 'NOT_STAFF'; end if;
  perform public.staff_log(p_actor, 'staff.removed', v_member.email, jsonb_build_object('name', v_member.full_name, 'role', v_member.role));
  update public.staff_invites set cancelled_at = now()
  where (created_by = p_user or user_id = p_user) and used_at is null and cancelled_at is null;
  delete from public.staff_members where user_id = p_user; -- their sessions go with it
end $$;

-- ── Commands for the Supabase SQL editor only (not callable by the website) ──

-- Your first owner login. Works only while there is no owner. Open the link it returns.
create or replace function public.staff_first_owner_link(p_email text, p_name text, p_site text default 'https://larasolutions.co.in')
returns text language plpgsql set search_path = '' as $$
declare v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_email text := lower(trim(p_email));
begin
  perform pg_advisory_xact_lock(hashtext('public.staff_members'));
  if exists (select 1 from public.staff_members where role = 'owner') then raise exception 'There is already an owner. Ask them to invite you, or use staff_owner_recovery_link.'; end if;
  update public.staff_invites set cancelled_at = now() where used_at is null and cancelled_at is null;
  insert into public.staff_invites (token_hash, purpose, email, full_name, role, expires_at)
  values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), 'invite', v_email, trim(p_name), 'owner', now() + interval '48 hours');
  perform public.staff_log(null, 'staff.invited', v_email, jsonb_build_object('name', trim(p_name), 'role', 'owner', 'via', 'Supabase SQL editor'));
  return p_site || '/admin/invite#' || v_token;
end $$;

-- An owner who lost their phone, when no other owner can reset it for them.
create or replace function public.staff_owner_recovery_link(p_email text, p_site text default 'https://larasolutions.co.in')
returns text language plpgsql set search_path = '' as $$
declare v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_member public.staff_members;
begin
  perform pg_advisory_xact_lock(hashtext('public.staff_members'));
  select * into v_member from public.staff_members where email = lower(trim(p_email)) and role = 'owner';
  if not found then raise exception 'No owner has that email.'; end if;
  update public.staff_invites set cancelled_at = now() where email = v_member.email and used_at is null and cancelled_at is null;
  insert into public.staff_invites (token_hash, purpose, email, full_name, role, user_id, expires_at)
  values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), 'reset', v_member.email, v_member.full_name, 'owner', v_member.user_id, now() + interval '48 hours');
  update public.staff_members set factor_id = null where user_id = v_member.user_id;
  delete from public.staff_sessions where user_id = v_member.user_id;
  perform public.staff_log(null, 'staff.authenticator_reset', v_member.email, jsonb_build_object('via', 'Supabase SQL editor'));
  return p_site || '/admin/invite#' || v_token;
end $$;

-- ── Who may call them ────────────────────────────────────────────────────
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'staff\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
    if f.proname not in ('staff_first_owner_link', 'staff_owner_recovery_link') then
      execute format('grant execute on function %s to service_role', f.sig);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
