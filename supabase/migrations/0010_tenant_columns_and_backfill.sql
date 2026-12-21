-- =====================================================================
-- 0010 TENANT COLUMNS + JJ FRESH BACKFILL
-- Adds tenant_id to every business-owned table, creates the first tenant for
-- the existing business, backfills EVERY existing row to it, then enforces
-- NOT NULL, tenant-scoped uniqueness and tenant-aware foreign keys.
-- No rows are deleted. No columns are dropped. Safe to re-run.
-- Existing open RLS policies are NOT touched here (see /supabase/cutover).
-- =====================================================================

-- 1) The first tenant (existing business) + its grandfathered subscription.
do $$
declare
  biz uuid;
  nm text;
  ph text; ad text; em text; lg text;
begin
  select id into biz from public.businesses where slug = 'jj-fresh';
  if biz is null then
    select business_name, business_phone, business_address, business_email, logo_url
      into nm, ph, ad, em, lg
      from public.system_settings order by id limit 1;
    insert into public.businesses (name, slug, phone, address, email, logo_url, business_type)
      values (coalesce(nm, 'JJ Fresh Chemicals'), 'jj-fresh', ph, ad, em, lg, 'retail')
      returning id into biz;
  end if;
  if not exists (select 1 from public.subscriptions where business_id = biz) then
    -- Grandfathered: Large plan, active, no end date. Platform admin can change later.
    insert into public.subscriptions (business_id, plan_id, status, current_period_start, current_period_end, grace_days)
      values (biz, 'large', 'active', now(), null, 30);
  end if;
end $$;

-- 2) tenant_id on every business-owned table (27), backfilled to the first tenant.
do $$
declare
  t text;
  biz uuid := (select id from public.businesses where slug = 'jj-fresh');
  tables text[] := array[
    'users','branches','categories','suppliers','customers','products','branch_stock',
    'stock_movements','stock_transfers','transfer_items','sales','sale_items','sale_returns',
    'return_items','notifications','audit_logs','expenses','credit_sales','account_balances',
    'capitals','stock_requests','stock_request_items','stock_additions','cash_credits',
    'cash_credit_repayments','quick_sale_buttons','system_settings'];
begin
  if biz is null then raise exception 'first tenant missing'; end if;
  foreach t in array tables loop
    execute format('alter table public.%I add column if not exists tenant_id uuid references public.businesses(id) on delete restrict', t);
    execute format('update public.%I set tenant_id = %L where tenant_id is null', t, biz);
    execute format('alter table public.%I alter column tenant_id set not null', t);
    execute format('create index if not exists %I on public.%I (tenant_id)', t || '_tenant_idx', t);
  end loop;
end $$;

-- 3) New columns used by the multi-tenant features (all nullable/defaulted = no data change).
alter table public.users
  add column if not exists auth_user_id uuid references auth.users(id) on delete set null,
  add column if not exists phone text,
  add column if not exists tenant_role text check (tenant_role in ('owner','admin','branch_manager','supervisor','cashier','inventory_manager','accountant'));
alter table public.system_settings
  add column if not exists invoice_prefix text,
  add column if not exists allow_negative_stock boolean not null default false,
  add column if not exists decimal_quantities boolean not null default true,
  add column if not exists default_branch_id text,
  add column if not exists receipt_format text not null default '80mm' check (receipt_format in ('58mm','80mm','a4')),
  add column if not exists theme text,
  add column if not exists country text default 'UG',
  add column if not exists timezone text default 'Africa/Kampala',
  add column if not exists tax_id text,
  add column if not exists unit_labels jsonb not null default '{}'::jsonb;

-- 4) Global uniques become tenant-scoped (two businesses can both have SKU "RICE-1").
do $$
declare r record;
begin
  for r in
    select c.conrelid::regclass::text as tbl, c.conname
    from pg_constraint c
    where c.contype = 'u' and c.connamespace = 'public'::regnamespace
      and (c.conrelid::regclass::text, (select array_agg(a.attname order by a.attnum) from pg_attribute a
                                         where a.attrelid = c.conrelid and a.attnum = any (c.conkey)))
          in (values ('products', array['sku']::name[]), ('sales', array['invoice_number']::name[]),
                     ('stock_requests', array['request_number']::name[]), ('branches', array['name']::name[]),
                     ('categories', array['name']::name[]), ('users', array['username']::name[]))
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;
create unique index if not exists products_tenant_sku_uq on public.products (tenant_id, sku);
create unique index if not exists sales_tenant_invoice_uq on public.sales (tenant_id, invoice_number);
create unique index if not exists stock_requests_tenant_number_uq on public.stock_requests (tenant_id, request_number);
create unique index if not exists branches_tenant_name_uq on public.branches (tenant_id, name);
create unique index if not exists categories_tenant_name_uq on public.categories (tenant_id, name);
create unique index if not exists users_tenant_username_uq on public.users (tenant_id, lower(username));
create unique index if not exists users_tenant_auth_uq on public.users (tenant_id, auth_user_id) where auth_user_id is not null;
create unique index if not exists system_settings_tenant_uq on public.system_settings (tenant_id);

-- 5) Parent keys for composite (tenant-aware) foreign keys.
do $$
declare t text;
begin
  foreach t in array array['branches','categories','suppliers','customers','products','sales','sale_returns',
                           'stock_transfers','stock_requests','cash_credits','users'] loop
    execute format('create unique index if not exists %I on public.%I (tenant_id, id)', t || '_tenant_id_uq', t);
  end loop;
end $$;

-- 6) Tenant-aware foreign keys. Created NOT VALID first (enforced for every new/changed row),
--    then validated. Legacy rows that already dangle are reported, never deleted or altered.
create table if not exists public.migration_orphan_report (
  constraint_name text primary key, child_table text, note text, reported_at timestamptz default now());
alter table public.migration_orphan_report enable row level security;  -- no policy: platform/db owner only
revoke all on public.migration_orphan_report from anon, authenticated;

do $$
declare
  fk record;
  fks text[][] := array[
    -- name, child, child cols, parent, parent col, on-delete clause
    ['products_category','products','category_id','categories','', 'set null (category_id)'],
    ['products_supplier','products','supplier_id','suppliers','', 'set null (supplier_id)'],
    ['branch_stock_product','branch_stock','product_id','products','', ''],
    ['branch_stock_branch','branch_stock','branch_id','branches','', ''],
    ['stock_movements_product','stock_movements','product_id','products','', ''],
    ['stock_movements_branch','stock_movements','branch_id','branches','', ''],
    ['stock_transfers_from','stock_transfers','from_branch_id','branches','', ''],
    ['stock_transfers_to','stock_transfers','to_branch_id','branches','', ''],
    ['transfer_items_transfer','transfer_items','transfer_id','stock_transfers','', 'cascade'],
    ['transfer_items_product','transfer_items','product_id','products','', ''],
    ['sales_branch','sales','branch_id','branches','', ''],
    ['sales_customer','sales','customer_id','customers','', 'set null (customer_id)'],
    ['sale_items_sale','sale_items','sale_id','sales','', 'cascade'],
    ['sale_items_product','sale_items','product_id','products','', ''],
    ['sale_returns_sale','sale_returns','sale_id','sales','', ''],
    ['sale_returns_branch','sale_returns','branch_id','branches','', ''],
    ['return_items_return','return_items','return_id','sale_returns','', 'cascade'],
    ['return_items_product','return_items','product_id','products','', ''],
    ['expenses_branch','expenses','branch_id','branches','', ''],
    ['credit_sales_sale','credit_sales','sale_id','sales','', ''],
    ['credit_sales_customer','credit_sales','customer_id','customers','', ''],
    ['credit_sales_branch','credit_sales','branch_id','branches','', ''],
    ['account_balances_branch','account_balances','branch_id','branches','', ''],
    ['capitals_branch','capitals','branch_id','branches','', ''],
    ['stock_requests_branch','stock_requests','branch_id','branches','', ''],
    ['stock_request_items_request','stock_request_items','request_id','stock_requests','', 'cascade'],
    ['stock_request_items_product','stock_request_items','product_id','products','', ''],
    ['stock_additions_branch','stock_additions','branch_id','branches','', ''],
    ['cash_credits_branch','cash_credits','branch_id','branches','', ''],
    ['cash_credit_repayments_credit','cash_credit_repayments','cash_credit_id','cash_credits','', 'cascade']
  ];
  i int;
  cname text;
begin
  for i in 1 .. array_length(fks, 1) loop
    cname := 'fk_' || fks[i][1];
    if not exists (select 1 from pg_constraint where conname = cname) then
      execute format(
        'alter table public.%I add constraint %I foreign key (tenant_id, %I) references public.%I (tenant_id, id) %s not valid',
        fks[i][2], cname, fks[i][3], fks[i][4],
        case when fks[i][6] = '' then '' else 'on delete ' || fks[i][6] end);
    end if;
    begin
      execute format('alter table public.%I validate constraint %I', fks[i][2], cname);
    exception when foreign_key_violation then
      insert into public.migration_orphan_report (constraint_name, child_table, note)
        values (cname, fks[i][2], 'legacy rows reference missing parents; constraint enforced for new rows only. Query child rows whose ' || fks[i][3] || ' does not exist.')
        on conflict (constraint_name) do update set reported_at = now();
      raise notice 'ORPHANS: % has legacy dangling rows (kept, constraint left NOT VALID)', cname;
    end;
  end loop;
end $$;

-- 7) New rows without a tenant_id (older app builds) get it from the caller's single membership.
--    With several memberships the caller MUST send tenant_id. The value is then checked by RLS,
--    so it is never trusted blindly.
create or replace function app.default_tenant() returns trigger
language plpgsql security definer set search_path = public as $$
declare ids uuid[];
begin
  if new.tenant_id is null then
    select array_agg(business_id) into ids from public.business_memberships where user_id = auth.uid() and is_active;
    if coalesce(array_length(ids, 1), 0) = 1 then new.tenant_id := ids[1];
    else raise exception 'tenant_id required (user belongs to % businesses)', coalesce(array_length(ids, 1), 0) using errcode = '23502';
    end if;
  end if;
  return new;
end $$;

-- 8) Append-only ledgers: history cannot be edited or deleted by app users.
create or replace function app.block_mutation() returns trigger
language plpgsql as $$
begin
  if current_user in ('postgres','supabase_admin','service_role') then
    return coalesce(new, old);
  end if;
  raise exception '% is append-only; create an adjustment entry instead', tg_table_name using errcode = '42501';
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'users','branches','categories','suppliers','customers','products','branch_stock','stock_movements',
    'stock_transfers','transfer_items','sales','sale_items','sale_returns','return_items','notifications',
    'audit_logs','expenses','credit_sales','account_balances','capitals','stock_requests',
    'stock_request_items','stock_additions','cash_credits','cash_credit_repayments','quick_sale_buttons','system_settings']
  loop
    -- name sorts first: it must run before any other BEFORE INSERT trigger (e.g. plan limits)
    execute format('drop trigger if exists trg_default_tenant on public.%I', t);
    execute format('drop trigger if exists trg_00_default_tenant on public.%I', t);
    execute format('create trigger trg_00_default_tenant before insert on public.%I for each row execute function app.default_tenant()', t);
  end loop;
end $$;

drop trigger if exists trg_stock_movements_immutable on public.stock_movements;
create trigger trg_stock_movements_immutable before update or delete on public.stock_movements
  for each row execute function app.block_mutation();
drop trigger if exists trg_audit_logs_immutable on public.audit_logs;
create trigger trg_audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function app.block_mutation();
