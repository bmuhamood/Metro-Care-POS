
-- COMPAT BRIDGE (initial migration on DB that has old business_id multi-tenant schema)
-- Adds tenant_id mirror columns + minimal app helpers so SaaS migrations 0013/0014 can apply.
begin;

create extension if not exists pgcrypto;
create schema if not exists app;

-- Mirror business_id -> tenant_id for all public tables that have business_id.
do $$
declare r record;
begin
  for r in
    select table_name
    from information_schema.columns
    where table_schema='public' and column_name='business_id'
    order by table_name
  loop
    execute format('alter table public.%I add column if not exists tenant_id uuid', r.table_name);
    execute format('update public.%I set tenant_id = business_id where tenant_id is null and business_id is not null', r.table_name);
    execute format('create index if not exists %I on public.%I (tenant_id)', left(r.table_name,35) || '_tenant_compat_idx', r.table_name);
  end loop;
end $$;

-- Also ensure users.auth_user_id exists (SaaS expects it; old schema may not)
alter table public.users add column if not exists auth_user_id uuid;
alter table public.users add column if not exists tenant_id uuid;
update public.users set tenant_id = business_id where tenant_id is null and business_id is not null;

-- Minimal helper functions (compatible with old business_memberships schema).
create or replace function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.users u
    where (u.id::text = auth.uid()::text or coalesce(u.auth_user_id::text,'') = auth.uid()::text)
      and u.role = 'super_admin' and coalesce(u.is_active, true) = true
  );
$$;

create or replace function app.is_member(biz uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.business_memberships m
    where m.business_id = biz
      and m.user_id::text = auth.uid()::text
      and coalesce(m.is_active, true) = true
  ) or exists (
    select 1 from public.users u
    where u.business_id = biz
      and (u.id::text = auth.uid()::text or coalesce(u.auth_user_id::text,'') = auth.uid()::text)
      and coalesce(u.is_active, true) = true
  );
$$;

create or replace function app.is_owner(biz uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.business_memberships m
    where m.business_id = biz and m.user_id::text = auth.uid()::text
      and coalesce(m.is_active,true)=true and m.role in ('admin','owner')
  ) or exists (
    select 1 from public.users u
    where u.business_id = biz and (u.id::text = auth.uid()::text or coalesce(u.auth_user_id::text,'') = auth.uid()::text)
      and coalesce(u.is_active,true)=true and u.role in ('admin','owner','super_admin')
  );
$$;

create or replace function app.role_permissions(r text) returns text[]
language sql immutable as $$
  select case r
    when 'owner' then array['*']
    when 'admin' then array['*']
    when 'branch_manager' then array['products.manage','customers.manage','suppliers.manage','expenses.manage','stock.manage','stock.transfer','credit.manage','reports.view','sales.delete','costs.view','sales.discount','sales.credit']
    when 'supervisor' then array['customers.manage','credit.manage','reports.view','sales.discount','sales.credit']
    when 'inventory_manager' then array['products.manage','categories.manage','suppliers.manage','stock.manage','stock.transfer','costs.view']
    when 'accountant' then array['expenses.manage','capital.manage','credit.manage','reports.view','audit.view','costs.view']
    else array[]::text[]
  end $$;

create or replace function app.has_perm(biz uuid, perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select app.is_owner(biz) or exists (
    select 1 from public.business_memberships m
    where m.business_id = biz and m.user_id::text = auth.uid()::text and coalesce(m.is_active,true)=true
      and (
        coalesce(m.permissions,'[]'::jsonb) ? perm
        or coalesce(m.permissions,'[]'::jsonb) ? '*'
        or coalesce(array_to_json(app.role_permissions(m.role))::jsonb, '[]'::jsonb) ? perm
        or m.role in ('admin','owner')
      )
  ) or exists (
    select 1 from public.users u
    where u.business_id = biz and (u.id::text = auth.uid()::text or coalesce(u.auth_user_id::text,'') = auth.uid()::text)
      and coalesce(u.is_active,true)=true
      and (u.role in ('admin','owner','super_admin') or coalesce(u.permissions,'[]'::jsonb) ? perm or coalesce(u.permissions,'[]'::jsonb) ? '*')
  );
$$;

create or replace function app.can_branch(biz uuid, branch text) returns boolean
language sql stable security definer set search_path = public as $$
  select app.is_owner(biz) or exists (
    select 1 from public.business_memberships m
    where m.business_id = biz and m.user_id::text = auth.uid()::text and coalesce(m.is_active,true)=true
      and (m.branch_id is null or m.branch_id = branch)
  ) or exists (
    select 1 from public.users u
    where u.business_id = biz and (u.id::text = auth.uid()::text or coalesce(u.auth_user_id::text,'') = auth.uid()::text)
      and coalesce(u.is_active,true)=true
      and (u.branch_id is null or u.branch_id = branch or u.role in ('admin','owner','super_admin'))
  );
$$;

create or replace function app.tenant_writable(biz uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select b.is_active from public.businesses b where b.id = biz), true)
    and not exists (
      select 1 from public.subscriptions s
      where s.business_id = biz and s.status in ('suspended','expired','cancelled')
    );
$$;

create or replace function app.support_read(biz uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.is_platform_admin();
$$;

create or replace function app.normalize_login(p text) returns text
language sql immutable as $$ select lower(trim(coalesce(p,''))) $$;

create or replace function app.login_email(p text) returns text
language sql immutable as $$
  select case when position('@' in app.normalize_login(p)) > 0 then app.normalize_login(p)
         else app.normalize_login(p) || '@users.metrocare.local' end
$$;

create or replace function app.is_privileged() returns boolean
language sql stable as $$
  select coalesce(current_setting('request.jwt.claim.role', true), '') in ('service_role')
      or current_user in ('postgres','supabase_admin')
$$;

create or replace function app.create_auth_user(p_login text, p_password text) returns uuid
language plpgsql security definer set search_path = public, auth, extensions as $$
declare uid uuid;
begin
  -- Fallback: if auth schema extensions aren't available in this context, raise clearly.
  uid := gen_random_uuid();
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', app.login_email(p_login), crypt(p_password, gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());
  insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, jsonb_build_object('sub', uid::text, 'email', app.login_email(p_login)), 'email', uid::text, now(), now(), now());
  return uid;
exception when others then
  raise exception 'Could not create auth user via SQL bridge: %', SQLERRM;
end $$;

-- placeholders; later migrations may replace
create or replace function app.migrate_legacy_users(p_default_password text) returns integer
language plpgsql security definer set search_path = public as $$ begin return 0; end $$;

commit;
