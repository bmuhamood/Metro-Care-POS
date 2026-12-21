-- =====================================================================
-- 0011 AUTH + EMPLOYEE FUNCTIONS  (additive)
-- Login = mobile number (or simple username) + password, no email sending.
-- Each login maps to a Supabase Auth user with a synthetic address
-- <normalized-login>@login.metrocare.com (see app.login_email) that is
-- pre-confirmed, so supabase.auth.signInWithPassword() works without email.
-- Passwords are stored by GoTrue (bcrypt). Nothing here touches public.users.password_hash.
-- =====================================================================

create or replace function app.is_privileged() returns boolean
language sql stable as $$ select current_user in ('postgres','supabase_admin','service_role') $$;

-- Internal: create (or find) an Auth user. NOT callable by app users.
create or replace function app.create_auth_user(p_login text, p_password text) returns uuid
language plpgsql security definer set search_path = public, extensions, auth as $$
declare uid uuid; em text := app.login_email(p_login);
begin
  if app.normalize_login(p_login) = '' then raise exception 'login (mobile number) is required'; end if;
  select id into uid from auth.users where email = em;
  if uid is not null then return uid; end if;
  if length(coalesce(p_password, '')) < 4 then raise exception 'password must be at least 4 characters'; end if;
  uid := gen_random_uuid();
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      confirmation_token, recovery_token, email_change, email_change_token_new,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', em,
      crypt(p_password, gen_salt('bf')), now(), '', '', '', '',
      '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (uid::text, uid, jsonb_build_object('sub', uid::text, 'email', em, 'email_verified', true, 'phone_verified', false),
      'email', now(), now(), now());
  return uid;
end $$;

-- ---------- Keep public.users (profile) and business_memberships (authority) in step ----------
create or replace function app.guard_users_write() returns trigger
language plpgsql as $$
begin
  if app.is_privileged() then return new; end if;
  if tg_op = 'INSERT' then
    if new.auth_user_id is not null then raise exception 'auth_user_id cannot be set directly' using errcode = '42501'; end if;
    if new.tenant_role = 'owner' then raise exception 'cannot assign owner' using errcode = '42501'; end if;
  else
    if new.auth_user_id is distinct from old.auth_user_id or new.tenant_id <> old.tenant_id then
      raise exception 'auth_user_id / tenant_id are immutable' using errcode = '42501'; end if;
    if new.tenant_role = 'owner' and old.tenant_role is distinct from 'owner' then
      raise exception 'cannot assign owner' using errcode = '42501'; end if;
  end if;
  return new;
end $$;

create or replace function app.sync_membership() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text; existing text; perms text[];
begin
  if new.auth_user_id is null then return new; end if;
  perms := coalesce(array(select jsonb_array_elements_text(
            case when jsonb_typeof(new.permissions) = 'array' then new.permissions else '[]'::jsonb end)), '{}');
  select role into existing from public.business_memberships
    where business_id = new.tenant_id and user_id = new.auth_user_id;
  r := coalesce(new.tenant_role, case when new.role = 'admin' then 'admin' else 'cashier' end);
  if existing = 'owner' then
    if r not in ('owner','admin') then raise exception 'the business owner cannot be demoted' using errcode = '42501'; end if;
    r := 'owner';
  end if;
  insert into public.business_memberships (business_id, user_id, role, branch_ids, permissions, is_active)
  values (new.tenant_id, new.auth_user_id, r,
          case when new.branch_id is null then '{}'::text[] else array[new.branch_id] end, perms, new.is_active)
  on conflict (business_id, user_id) do update
    set role = excluded.role, permissions = excluded.permissions, is_active = excluded.is_active,
        branch_ids = case when tg_op = 'UPDATE' and old.branch_id is not distinct from new.branch_id
                          then public.business_memberships.branch_ids else excluded.branch_ids end;
  return new;
end $$;

drop trigger if exists trg_users_guard on public.users;
create trigger trg_users_guard before insert or update on public.users
  for each row execute function app.guard_users_write();
drop trigger if exists trg_users_sync on public.users;
create trigger trg_users_sync after insert or update on public.users
  for each row execute function app.sync_membership();

-- ---------- Plan limits enforced in the database (not only the UI) ----------
create or replace function app.enforce_plan_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim integer; cur integer; biz uuid;
begin
  if tg_table_name = 'branches' then
    biz := new.tenant_id;
    select p.max_branches into lim from public.subscriptions s join public.subscription_plans p on p.id = s.plan_id
      where s.business_id = biz and s.status in ('trial','active','past_due','suspended') limit 1;
    select count(*) into cur from public.branches where tenant_id = biz and is_active;
    if lim is not null and coalesce(new.is_active, true) and cur >= lim then
      raise exception 'Plan limit reached: your package allows % branch(es). Upgrade to add more.', lim using errcode = 'P0001'; end if;
  else
    biz := new.business_id;
    select p.max_users into lim from public.subscriptions s join public.subscription_plans p on p.id = s.plan_id
      where s.business_id = biz and s.status in ('trial','active','past_due','suspended') limit 1;
    select count(*) into cur from public.business_memberships where business_id = biz and is_active;
    if lim is not null and new.is_active and cur >= lim then
      raise exception 'Plan limit reached: your package allows % user(s). Upgrade to add more.', lim using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_branch_limit on public.branches;
create trigger trg_branch_limit before insert on public.branches for each row execute function app.enforce_plan_limit();
drop trigger if exists trg_member_limit on public.business_memberships;
create trigger trg_member_limit before insert on public.business_memberships for each row execute function app.enforce_plan_limit();

-- ---------- RPCs called by the apps (public schema, security definer, explicit grants) ----------
create or replace function public.my_businesses() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'business_id', b.id, 'name', b.name, 'slug', b.slug, 'logo_url', b.logo_url,
      'currency', b.currency, 'timezone', b.timezone, 'role', m.role, 'branch_ids', m.branch_ids,
      'permissions', m.permissions, 'is_default', m.is_default,
      'plan_id', s.plan_id, 'subscription_status', s.status,
      'period_end', coalesce(s.current_period_end, s.trial_ends_at),
      'writable', app.tenant_writable(b.id)) order by m.is_default desc, b.name), '[]'::jsonb)
  from public.business_memberships m
  join public.businesses b on b.id = m.business_id and b.is_active
  left join public.subscriptions s on s.business_id = b.id and s.status in ('trial','active','past_due','suspended','expired')
  where m.user_id = auth.uid() and m.is_active $$;

create or replace function public.create_employee(
  p_business uuid, p_login text, p_password text, p_first text, p_last text,
  p_role text default 'cashier', p_branch_ids text[] default '{}', p_permissions text[] default '{}')
returns text
language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid; lg text := app.normalize_login(p_login); new_id text := 'user-' || gen_random_uuid()::text;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if not app.has_perm(p_business, 'users.manage') then raise exception 'not allowed to manage users' using errcode = '42501'; end if;
  if not app.tenant_writable(p_business) then raise exception 'subscription is not active' using errcode = '42501'; end if;
  if p_role not in ('admin','branch_manager','supervisor','cashier','inventory_manager','accountant') then
    raise exception 'invalid role %', p_role using errcode = '22023'; end if;
  if p_role = 'admin' and not app.is_owner(p_business) then raise exception 'only the owner can create administrators' using errcode = '42501'; end if;
  if exists (select 1 from public.users where tenant_id = p_business and lower(username) = lg) then
    raise exception 'that mobile number / username is already used in this business' using errcode = '23505'; end if;
  uid := app.create_auth_user(lg, p_password);
  insert into public.users (id, tenant_id, username, email, password_hash, first_name, last_name, role, tenant_role,
                            branch_id, is_active, created_at, auth_user_id, phone, permissions)
  values (new_id, p_business, lg, '', '!', p_first, p_last,
          case when p_role = 'admin' then 'admin' else 'cashier' end, p_role,
          (p_branch_ids)[1], true, now(), uid, case when lg ~ '^[0-9]+$' then lg end, to_jsonb(coalesce(p_permissions, '{}')));
  update public.business_memberships set branch_ids = coalesce(p_branch_ids, '{}')
    where business_id = p_business and user_id = uid;
  return new_id;
end $$;

-- Change a password. Self: needs the current password. Admin: needs users.manage AND the
-- target must belong to this one business only (otherwise an admin of shop A could take over
-- an account that also works in shop B).
create or replace function public.set_user_password(p_user_id text, p_new_password text, p_old_password text default null)
returns void
language plpgsql security definer set search_path = public, extensions, auth as $$
declare u public.users; ok boolean;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if length(coalesce(p_new_password, '')) < 4 then raise exception 'password must be at least 4 characters' using errcode = '22023'; end if;
  select * into u from public.users where id = p_user_id;
  if not found or u.auth_user_id is null then raise exception 'user not found' using errcode = 'P0002'; end if;
  if u.auth_user_id = auth.uid() then
    select (encrypted_password = crypt(coalesce(p_old_password, ''), encrypted_password)) into ok from auth.users where id = u.auth_user_id;
    if not coalesce(ok, false) then raise exception 'current password is incorrect' using errcode = '28P01'; end if;
  else
    if not app.has_perm(u.tenant_id, 'users.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
    if exists (select 1 from public.business_memberships where user_id = u.auth_user_id and role = 'owner')
       and not app.is_owner(u.tenant_id) then raise exception 'only the owner can reset the owner password' using errcode = '42501'; end if;
    if (select count(*) from public.business_memberships where user_id = u.auth_user_id and is_active) > 1 then
      raise exception 'this person belongs to several businesses; they must change their own password' using errcode = '42501'; end if;
  end if;
  update auth.users set encrypted_password = crypt(p_new_password, gen_salt('bf')), updated_at = now() where id = u.auth_user_id;
end $$;

-- Change the login (mobile number). Same single-business restriction for admins.
create or replace function public.set_user_login(p_user_id text, p_new_login text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare u public.users; lg text := app.normalize_login(p_new_login);
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if lg = '' then raise exception 'login is required' using errcode = '22023'; end if;
  select * into u from public.users where id = p_user_id;
  if not found or u.auth_user_id is null then raise exception 'user not found' using errcode = 'P0002'; end if;
  if u.auth_user_id <> auth.uid() then
    if not app.has_perm(u.tenant_id, 'users.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
    if (select count(*) from public.business_memberships where user_id = u.auth_user_id and is_active) > 1 then
      raise exception 'this person belongs to several businesses' using errcode = '42501'; end if;
  end if;
  if exists (select 1 from auth.users where email = app.login_email(lg) and id <> u.auth_user_id) then
    raise exception 'that login is already taken' using errcode = '23505'; end if;
  update auth.users set email = app.login_email(lg), updated_at = now() where id = u.auth_user_id;
  update auth.identities set identity_data = identity_data || jsonb_build_object('email', app.login_email(lg)), updated_at = now()
    where user_id = u.auth_user_id and provider = 'email';
  update public.users set username = lg, phone = case when lg ~ '^[0-9]+$' then lg else phone end where id = p_user_id;
end $$;

-- Owner lets a platform administrator look (read-only) at this business for a limited time.
create or replace function public.grant_support_access(p_business uuid, p_platform_admin uuid, p_reason text, p_hours integer default 24)
returns uuid
language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  if not app.is_owner(p_business) then raise exception 'only the business owner can grant support access' using errcode = '42501'; end if;
  if not exists (select 1 from public.platform_admins where user_id = p_platform_admin) then
    raise exception 'not a platform administrator' using errcode = '22023'; end if;
  insert into public.support_access_grants (business_id, platform_admin_id, reason, granted_by, expires_at)
    values (p_business, p_platform_admin, p_reason, auth.uid(), now() + make_interval(hours => least(greatest(p_hours, 1), 168)))
    returning id into gid;
  return gid;
end $$;

create or replace function public.revoke_support_access(p_grant uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.support_access_grants set revoked_at = now()
    where id = p_grant and revoked_at is null and app.is_owner(business_id);
end $$;

-- ---------- One-off: give every existing JJ Fresh user a login (run by YOU, not by the app) ----------
-- usage:  select app.migrate_legacy_users('1234');       -- everyone starts with this password
-- login id = users.phone if set, otherwise users.username (admin can later set the mobile number).
create or replace function app.migrate_legacy_users(p_default_password text) returns integer
language plpgsql security definer set search_path = public, extensions as $$
declare r record; uid uuid; n integer := 0; lg text;
begin
  if not app.is_privileged() then raise exception 'run as postgres/service_role only' using errcode = '42501'; end if;
  for r in select id, tenant_id, username, phone from public.users where auth_user_id is null order by created_at loop
    lg := app.normalize_login(coalesce(nullif(r.phone, ''), r.username));
    uid := app.create_auth_user(lg, p_default_password);
    update public.users set auth_user_id = uid, phone = case when lg ~ '^[0-9]+$' then lg else phone end where id = r.id;
    n := n + 1;
  end loop;
  -- Promote the earliest administrator of each business to owner when none exists.
  update public.business_memberships m set role = 'owner'
  where m.id in (
    select distinct on (mm.business_id) mm.id from public.business_memberships mm
    where mm.role = 'admin' and not exists (select 1 from public.business_memberships o where o.business_id = mm.business_id and o.role = 'owner')
    order by mm.business_id, mm.created_at);
  return n;
end $$;

revoke all on function app.create_auth_user(text,text), app.migrate_legacy_users(text) from public, anon, authenticated;
revoke all on function public.my_businesses(), public.create_employee(uuid,text,text,text,text,text,text[],text[]),
  public.set_user_password(text,text,text), public.set_user_login(text,text),
  public.grant_support_access(uuid,uuid,text,integer), public.revoke_support_access(uuid) from public, anon;
grant execute on function public.my_businesses(), public.create_employee(uuid,text,text,text,text,text,text[],text[]),
  public.set_user_password(text,text,text), public.set_user_login(text,text),
  public.grant_support_access(uuid,uuid,text,integer), public.revoke_support_access(uuid) to authenticated;
