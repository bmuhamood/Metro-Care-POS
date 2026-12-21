-- Compatibility bridge for initial migration on a DB that already has
-- the older partial multi-tenant schema (business_id) from migrations 0009-0012 (old).
-- The deployed SaaS code expects tenant_id + SaaS RPCs. This bridge:
--  - adds tenant_id columns mirroring business_id (additive)
--  - backfills tenant_id from business_id
--  - adds minimal app schema/helpers expected by later migrations
-- Safe/additive; does not drop business_id.

begin;
create extension if not exists pgcrypto;
create schema if not exists app;

-- Mirror business_id -> tenant_id on all public tables that have business_id.
do $$
declare r record;
begin
  for r in
    select table_name
    from information_schema.columns
    where table_schema='public' and column_name='business_id'
  loop
    execute format('alter table public.%I add column if not exists tenant_id uuid', r.table_name);
    execute format('update public.%I set tenant_id = business_id where tenant_id is null and business_id is not null', r.table_name);
    execute format('create index if not exists %I on public.%I (tenant_id)', r.table_name || '_tenant_id_compat_idx', r.table_name);
  end loop;
end $$;

-- system_settings/businesses compatibility: some code paths use tenant_id/business_id interchangeably.
-- Ensure businesses row exists mapping.
-- No-op if already present.

-- Minimal app helpers used by SaaS migrations/RPCs (idempotent replacements).
create or replace function app.current_business_id()
returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb->>'business_id','')::uuid
$$;

create or replace function app.is_member(biz uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.business_memberships m
    where m.business_id = biz
      and (m.user_id::text = auth.uid()::text or m.user_id::text = current_setting('request.jwt.claim.sub', true))
      and coalesce(m.is_active, true) = true
  );
$$;

create or replace function app.has_role(biz uuid, roles text[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.business_memberships m
    where m.business_id = biz
      and (m.user_id::text = auth.uid()::text or m.user_id::text = current_setting('request.jwt.claim.sub', true))
      and coalesce(m.is_active, true) = true
      and m.role = any(roles)
  );
$$;

create or replace function app.is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.users u
    where (u.id::text = auth.uid()::text or u.auth_user_id::text = auth.uid()::text)
      and u.role = 'super_admin' and coalesce(u.is_active, true) = true
  );
$$;

commit;
