-- =====================================================================
-- 0009 TENANCY CORE  (ADDITIVE ONLY - creates new objects, changes nothing existing)
-- Tenant = public.businesses. Membership-based access. Subscription tables.
-- Safe to run on production: nothing existing is altered or dropped.
-- =====================================================================
create extension if not exists pgcrypto with schema extensions;
create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to anon, authenticated, service_role;

-- ---------- Businesses (tenants) ----------
create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  business_type text,
  phone text,
  address text,
  email text,
  country text not null default 'UG',
  currency text not null default 'UGX',
  timezone text not null default 'Africa/Kampala',
  language text not null default 'en',
  date_format text not null default 'DD/MM/YYYY',
  logo_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------- Memberships (a user can belong to many businesses) ----------
create table if not exists public.business_memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','admin','branch_manager','supervisor','cashier','inventory_manager','accountant')),
  branch_ids text[] not null default '{}',     -- empty = no branch access (owner/admin always have all)
  permissions text[] not null default '{}',    -- extra permission keys on top of role defaults
  is_active boolean not null default true,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  unique (business_id, user_id)
);
create index if not exists business_memberships_user_idx on public.business_memberships (user_id) where is_active;
create index if not exists business_memberships_business_idx on public.business_memberships (business_id);

-- ---------- Subscription plans (limits are DATA, editable by platform admin) ----------
create table if not exists public.subscription_plans (
  id text primary key,
  name text not null,
  price_ugx numeric(18,2) not null check (price_ugx >= 0),
  max_branches integer,        -- NULL = unlimited
  max_users integer,           -- NULL = unlimited
  features jsonb not null default '{}'::jsonb,
  grace_days integer not null default 7,
  is_active boolean not null default true,
  sort_order integer not null default 0
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  plan_id text not null references public.subscription_plans(id),
  status text not null check (status in ('trial','active','past_due','suspended','cancelled','expired')),
  trial_ends_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,   -- NULL on an active subscription = no end (grandfathered)
  grace_days integer not null default 7,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists subscriptions_one_current on public.subscriptions (business_id)
  where status in ('trial','active','past_due','suspended');

create table if not exists public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  subscription_id uuid references public.subscriptions(id),
  amount numeric(18,2) not null check (amount > 0),
  currency text not null default 'UGX',
  method text not null check (method in ('cash','mtn_momo','airtel_money','bank_transfer','card','other')),
  reference text,
  status text not null default 'pending' check (status in ('pending','verified','rejected')),
  paid_at timestamptz,
  period_start timestamptz,
  period_end timestamptz,
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  notes text,
  idempotency_key text unique,
  created_at timestamptz not null default now()
);

create table if not exists public.tenant_invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  login text not null,
  role text not null,
  branch_ids text[] not null default '{}',
  permissions text[] not null default '{}',
  token_hash text not null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.tenant_usage (
  business_id uuid not null references public.businesses(id) on delete cascade,
  period date not null,
  branches integer not null default 0,
  users integer not null default 0,
  products integer not null default 0,
  sales integer not null default 0,
  primary key (business_id, period)
);

-- ---------- Platform administration (kept apart from tenant roles) ----------
create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.support_access_grants (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  platform_admin_id uuid not null references auth.users(id),
  reason text not null,
  granted_by uuid references auth.users(id),     -- the tenant owner who approved
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------- Seed the three packages (idempotent; edit limits in admin later) ----------
insert into public.subscription_plans (id, name, price_ugx, max_branches, max_users, features, sort_order) values
 ('small',  'Small Business',  20000, 1,    2,    '{"stock_transfers":false,"expenses":false,"credit_sales":false,"advanced_reports":false}', 1),
 ('medium', 'Medium Business', 30000, 2,    5,    '{"stock_transfers":true,"expenses":true,"credit_sales":true,"advanced_reports":true}', 2),
 ('large',  'Large Business',  50000, null, null, '{"stock_transfers":true,"expenses":true,"credit_sales":true,"advanced_reports":true,"consolidated_reports":true,"priority_support":true}', 3)
on conflict (id) do nothing;

-- ---------- Access helper functions (security definer, search_path pinned) ----------
create or replace function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid()) $$;

create or replace function app.is_member(biz uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.business_memberships m join public.businesses b on b.id = m.business_id
    where m.business_id = biz and m.user_id = auth.uid() and m.is_active and b.is_active) $$;

create or replace function app.is_owner(biz uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.business_memberships m
    where m.business_id = biz and m.user_id = auth.uid() and m.is_active and m.role = 'owner') $$;

-- Default permission set per role. Owner/admin hold everything ('*').
create or replace function app.role_permissions(r text) returns text[]
language sql immutable as $$
  select case r
    when 'owner' then array['*']
    when 'admin' then array['*']
    when 'branch_manager' then array['products.manage','customers.manage','suppliers.manage','expenses.manage','stock.manage','stock.transfer','credit.manage','reports.view','sales.delete']
    when 'supervisor' then array['customers.manage','credit.manage','reports.view']
    when 'inventory_manager' then array['products.manage','categories.manage','suppliers.manage','stock.manage','stock.transfer']
    when 'accountant' then array['expenses.manage','capital.manage','credit.manage','reports.view','audit.view']
    else array[]::text[]            -- cashier: only explicit permissions
  end $$;

create or replace function app.has_perm(biz uuid, perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.business_memberships m join public.businesses b on b.id = m.business_id
    where m.business_id = biz and m.user_id = auth.uid() and m.is_active and b.is_active
      and ( m.role in ('owner','admin')
            or perm = any (app.role_permissions(m.role))
            or perm = any (m.permissions) )) $$;

create or replace function app.can_branch(biz uuid, branch text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.business_memberships m join public.businesses b on b.id = m.business_id
    where m.business_id = biz and m.user_id = auth.uid() and m.is_active and b.is_active
      and ( m.role in ('owner','admin') or branch = any (m.branch_ids) )) $$;

-- Writable while trial/active/past_due, up to the end date + grace. Suspended/cancelled/expired = read-only.
create or replace function app.tenant_writable(biz uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.subscriptions s
    where s.business_id = biz
      and s.status in ('trial','active','past_due')
      and ( coalesce(s.current_period_end, s.trial_ends_at) is null
            or coalesce(s.current_period_end, s.trial_ends_at) + make_interval(days => s.grace_days) >= now() )) $$;

-- Read-only support window granted by the tenant owner to a platform admin.
create or replace function app.support_read(biz uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.is_platform_admin() and exists (
    select 1 from public.support_access_grants g
    where g.business_id = biz and g.platform_admin_id = auth.uid()
      and g.revoked_at is null and g.expires_at > now()) $$;

-- Login identifiers: mobile numbers (Uganda 07xx -> 2567xx) or any simple username.
create or replace function app.normalize_login(p text) returns text
language plpgsql immutable as $$
declare d text; begin
  d := regexp_replace(coalesce(p,''), '[^0-9A-Za-z]', '', 'g');
  if d ~ '^[0-9]+$' then
    if d like '0%' and length(d) = 10 then d := '256' || substr(d, 2);
    elsif length(d) = 9 then d := '256' || d; end if;
    return d;
  end if;
  return lower(d);
end $$;

create or replace function app.login_email(p text) returns text
language sql immutable as $$ select app.normalize_login(p) || '@login.metrocare.pos' $$;

-- Lock down: tenancy tables are readable only through RLS policies (added in the cut-over).
alter table public.businesses enable row level security;
alter table public.business_memberships enable row level security;
alter table public.subscription_plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.subscription_payments enable row level security;
alter table public.tenant_invitations enable row level security;
alter table public.tenant_usage enable row level security;
alter table public.platform_admins enable row level security;
alter table public.support_access_grants enable row level security;
-- No policies yet => no access for anon/authenticated until the cut-over script adds them.
-- The existing app is unaffected because it never touches these new tables.
revoke all on public.businesses, public.business_memberships, public.subscription_plans, public.subscriptions,
  public.subscription_payments, public.tenant_invitations, public.tenant_usage, public.platform_admins,
  public.support_access_grants from anon;
revoke all on function app.is_platform_admin(), app.is_member(uuid), app.is_owner(uuid), app.has_perm(uuid,text),
  app.can_branch(uuid,text), app.tenant_writable(uuid), app.support_read(uuid) from public;
grant execute on function app.is_platform_admin(), app.is_member(uuid), app.is_owner(uuid), app.has_perm(uuid,text),
  app.can_branch(uuid,text), app.tenant_writable(uuid), app.support_read(uuid), app.role_permissions(text),
  app.normalize_login(text), app.login_email(text) to anon, authenticated, service_role;
