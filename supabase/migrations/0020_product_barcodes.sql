-- Multiple barcodes per product: a 500ml bottle and the carton it comes in are
-- different physical items with different barcodes, but both should ring up the
-- same product at the right unit, price and stock conversion. products.barcode
-- keeps working as the "primary"/default barcode for backward compatibility;
-- this table lets a product carry any number of additional package barcodes,
-- each pointing at one of that product's selling units.

create table if not exists public.product_barcodes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.businesses(id) on delete cascade,
  product_id text not null references public.products(id) on delete cascade,
  barcode text not null,
  symbology text not null default 'code128',
  unit_id text, -- matches an id inside products.selling_units, or null for the base unit
  unit_label text, -- a readable copy of the unit label at the time it was assigned, for display without a join
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists product_barcodes_tenant_code_uq
  on public.product_barcodes (tenant_id, barcode);
create index if not exists product_barcodes_product_idx
  on public.product_barcodes (tenant_id, product_id);

drop trigger if exists trg_00_default_tenant on public.product_barcodes;
create trigger trg_00_default_tenant before insert on public.product_barcodes
  for each row execute function app.default_tenant();

alter table public.product_barcodes enable row level security;
drop policy if exists product_barcodes_sel on public.product_barcodes;
create policy product_barcodes_sel on public.product_barcodes for select to authenticated
  using (app.is_member(tenant_id) or app.support_read(tenant_id));
drop policy if exists product_barcodes_ins on public.product_barcodes;
create policy product_barcodes_ins on public.product_barcodes for insert to authenticated
  with check (app.tenant_writable(tenant_id) and app.has_perm(tenant_id, 'products.manage'));
drop policy if exists product_barcodes_upd on public.product_barcodes;
create policy product_barcodes_upd on public.product_barcodes for update to authenticated
  using (app.tenant_writable(tenant_id) and app.has_perm(tenant_id, 'products.manage'))
  with check (app.tenant_writable(tenant_id) and app.has_perm(tenant_id, 'products.manage'));
drop policy if exists product_barcodes_del on public.product_barcodes;
create policy product_barcodes_del on public.product_barcodes for delete to authenticated
  using (app.tenant_writable(tenant_id) and app.has_perm(tenant_id, 'products.manage'));

grant select, insert, update, delete on public.product_barcodes to authenticated;
revoke all on public.product_barcodes from anon;

-- A product can have only one *primary* barcode: enforce it the same way as
-- a default selling unit (partial unique index rather than a trigger).
create unique index if not exists product_barcodes_one_primary_uq
  on public.product_barcodes (tenant_id, product_id) where is_primary;

-- Looks a scanned code up for a tenant: product_barcodes first (any package
-- barcode), then the product's own primary `barcode` column (legacy/simple
-- single-barcode products). Returns zero or one row. SECURITY INVOKER is fine:
-- it only reads tables the caller can already read under RLS.
create or replace function app.lookup_barcode(p_business uuid, p_code text)
returns table (
  product_id text,
  unit_id text,
  unit_label text,
  source text
)
language sql stable as $$
  select pb.product_id, pb.unit_id, pb.unit_label, 'package'::text as source
  from public.product_barcodes pb
  where pb.tenant_id = p_business and pb.barcode = p_code
  union all
  select p.id, null::text, null::text, 'primary'::text
  from public.products p
  where p.tenant_id = p_business and p.barcode = p_code
    and not exists (
      select 1 from public.product_barcodes pb2
      where pb2.tenant_id = p_business and pb2.barcode = p_code
    )
  limit 1;
$$;

revoke all on function app.lookup_barcode(uuid, text) from public;
grant execute on function app.lookup_barcode(uuid, text) to authenticated;
