-- =====================================================================
-- 0013 ATOMIC OPERATIONS  (additive; safe to run before the RLS cut-over)
--  * Uganda units: base unit + purchase units + selling units per product
--  * create_sale / return_sale / receive_stock / adjust_stock / complete_transfer RPCs
--    (one transaction each: sale + payments + stock + ledger together, idempotent on retry)
--  * tenant-scoped invoice numbers
--  * cost prices and profit moved to permission-controlled tables (cashiers cannot read them)
-- Every function re-checks membership, branch, permission and subscription on the SERVER.
-- =====================================================================

-- ---------- columns ----------
alter table public.products   add column if not exists purchase_units jsonb not null default '[]'::jsonb;
alter table public.sale_items add column if not exists returned_qty numeric not null default 0;
alter table public.sales      add column if not exists idempotency_key text;
alter table public.sales      add column if not exists change_given numeric not null default 0;
alter table public.sales      add column if not exists notes text;
create unique index if not exists sales_tenant_idem_uq on public.sales (tenant_id, idempotency_key) where idempotency_key is not null;

do $$ begin
  create unique index if not exists branch_stock_tenant_branch_product_uq on public.branch_stock (tenant_id, branch_id, product_id);
exception when unique_violation then
  raise notice 'branch_stock has duplicate (branch, product) rows; resolve them, then create branch_stock_tenant_branch_product_uq';
end $$;

-- ---------- performance indexes (tenant first: every query is tenant scoped) ----------
create index if not exists sales_tenant_branch_created_idx on public.sales (tenant_id, branch_id, created_at desc);
create index if not exists sale_items_tenant_sale_idx on public.sale_items (tenant_id, sale_id);
create index if not exists sale_items_tenant_product_idx on public.sale_items (tenant_id, product_id);
create index if not exists stock_movements_tenant_prod_idx on public.stock_movements (tenant_id, branch_id, product_id, created_at desc);
create index if not exists products_tenant_barcode_idx on public.products (tenant_id, barcode) where barcode is not null and barcode <> '';
create index if not exists notifications_tenant_created_idx on public.notifications (tenant_id, created_at desc);
create index if not exists audit_logs_tenant_created_idx on public.audit_logs (tenant_id, created_at desc);

-- ---------- new tables ----------
create table if not exists public.invoice_counters (
  tenant_id uuid not null references public.businesses(id) on delete cascade,
  scope text not null default 'sale',
  last_no bigint not null default 0,
  primary key (tenant_id, scope)
);
alter table public.invoice_counters enable row level security;      -- no policies: only the RPCs touch it

create table if not exists public.idempotency_keys (
  tenant_id uuid not null references public.businesses(id) on delete cascade,
  key text not null,
  op text not null,
  result jsonb,
  created_at timestamptz not null default now(),
  primary key (tenant_id, key)
);
alter table public.idempotency_keys enable row level security;      -- no policies: only the RPCs touch it

create table if not exists public.sale_payments (
  id text primary key,
  tenant_id uuid not null references public.businesses(id) on delete restrict,
  sale_id text not null,
  method text not null check (method in ('cash','mtn_momo','airtel_money','bank','card','credit','refund')),
  amount numeric(14,2) not null,
  reference text,
  status text not null default 'recorded' check (status in ('recorded','verified','failed')), -- never "verified" by us: mobile money is recorded, not confirmed by an API
  recorded_by text,
  created_at timestamptz not null default now()
);
create index if not exists sale_payments_tenant_sale_idx on public.sale_payments (tenant_id, sale_id);
alter table public.sale_payments enable row level security;

create table if not exists public.product_costs (
  tenant_id uuid not null references public.businesses(id) on delete restrict,
  product_id text not null,
  branch_id text not null default '',                  -- '' = business-wide cost, otherwise a branch-specific cost
  buying_price numeric(14,4) not null default 0,       -- per BASE unit
  updated_at timestamptz not null default now(),
  primary key (tenant_id, product_id, branch_id)
);
alter table public.product_costs enable row level security;

create table if not exists public.sale_profits (
  tenant_id uuid not null references public.businesses(id) on delete restrict,
  sale_id text not null,
  cost_total numeric(14,2) not null default 0,
  profit numeric(14,2) not null default 0,
  primary key (tenant_id, sale_id)
);
alter table public.sale_profits enable row level security;

-- ---------- permissions: add costs.view, sales.discount, sales.credit ----------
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

-- cost + profit visibility policies (writes happen through definer functions or by costs.view holders)
drop policy if exists product_costs_all on public.product_costs;
create policy product_costs_all on public.product_costs for all to authenticated
  using (app.has_perm(tenant_id, 'costs.view'))
  with check (app.tenant_writable(tenant_id) and app.has_perm(tenant_id, 'costs.view'));
drop policy if exists sale_profits_sel on public.sale_profits;
create policy sale_profits_sel on public.sale_profits for select to authenticated
  using (app.has_perm(tenant_id, 'costs.view'));
drop policy if exists sale_payments_sel on public.sale_payments;
create policy sale_payments_sel on public.sale_payments for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id and s.tenant_id = sale_payments.tenant_id and app.can_branch(s.tenant_id, s.branch_id)));

grant select, insert, update, delete on public.product_costs to authenticated;
grant select on public.sale_profits, public.sale_payments to authenticated;
revoke all on public.invoice_counters, public.idempotency_keys from anon, authenticated;
revoke all on public.product_costs, public.sale_profits, public.sale_payments from anon;

-- Copy existing cost/profit data (idempotent). The cut-over blanks the legacy columns afterwards.
create or replace function app.sync_costs_from_legacy() returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.product_costs (tenant_id, product_id, branch_id, buying_price)
    select tenant_id, id, '', coalesce(buying_price, 0) from public.products
    on conflict (tenant_id, product_id, branch_id) do update set buying_price = excluded.buying_price
      where excluded.buying_price <> 0 or public.product_costs.buying_price = 0;
  insert into public.product_costs (tenant_id, product_id, branch_id, buying_price)
    select tenant_id, product_id, branch_id, buying_price from public.branch_stock where buying_price is not null
    on conflict (tenant_id, product_id, branch_id) do update set buying_price = excluded.buying_price
      where excluded.buying_price <> 0;
  insert into public.sale_profits (tenant_id, sale_id, cost_total, profit)
    select tenant_id, id, greatest(coalesce(subtotal,0) - coalesce(total_discount,0) - coalesce(profit,0), 0), coalesce(profit, 0) from public.sales
    on conflict (tenant_id, sale_id) do update set profit = excluded.profit where excluded.profit <> 0;
end $$;
revoke all on function app.sync_costs_from_legacy() from public, anon, authenticated;
select app.sync_costs_from_legacy();

-- ---------- internal helpers ----------
create or replace function app._actor(biz uuid) returns text
language sql stable security definer set search_path = public as $$
  select id from public.users where tenant_id = biz and auth_user_id = auth.uid() and is_active limit 1 $$;

-- Returns the stored result of an earlier identical request, or NULL when this call owns the key.
create or replace function app.idem_begin(biz uuid, k text, p_op text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int; r jsonb;
begin
  if k is null or k = '' then return null; end if;
  insert into public.idempotency_keys (tenant_id, key, op) values (biz, k, p_op) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 1 then return null; end if;
  select result into r from public.idempotency_keys where tenant_id = biz and key = k;
  return coalesce(r, jsonb_build_object('error', 'request in progress, retry'));
end $$;
create or replace function app.idem_end(biz uuid, k text, res jsonb) returns void
language sql security definer set search_path = public as $$
  update public.idempotency_keys set result = res where tenant_id = biz and key = k $$;

create or replace function app._guard(biz uuid, branch text, perm text default null) returns text
language plpgsql stable security definer set search_path = public as $$
declare actor text;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if not app.is_member(biz) then raise exception 'not a member of this business' using errcode = '42501'; end if;
  if not app.tenant_writable(biz) then raise exception 'Your subscription is not active. Renew to continue.' using errcode = '42501'; end if;
  if branch is not null and not app.can_branch(biz, branch) then raise exception 'you do not have access to this branch' using errcode = '42501'; end if;
  if perm is not null and not app.has_perm(biz, perm) then raise exception 'not allowed: %', perm using errcode = '42501'; end if;
  actor := app._actor(biz);
  return actor;
end $$;

create or replace function app._audit(biz uuid, p_action text, p_module text, p_desc text, p_branch text, p_actor text, p_meta jsonb default null) returns void
language sql security definer set search_path = public as $$
  insert into public.audit_logs (id, tenant_id, action, module, description, user_id, branch_id, metadata, created_at)
  values ('audit-' || gen_random_uuid()::text, biz, p_action, p_module, p_desc, p_actor, p_branch, p_meta, now()) $$;

-- Moves stock for one product/branch and writes the ledger row (previous/new balance). Locks the row.
create or replace function app._move_stock(biz uuid, p_branch text, p_product text, p_type text, p_delta numeric,
                                           p_reason text, p_actor text, p_ref text, p_allow_negative boolean default false,
                                           p_set_to numeric default null) returns numeric
language plpgsql security definer set search_path = public as $$
declare prev numeric; nxt numeric; bs_id text; pname text;
begin
  select id, quantity into bs_id, prev from public.branch_stock
    where tenant_id = biz and branch_id = p_branch and product_id = p_product for update;
  if bs_id is null then
    prev := 0;
    bs_id := 'bs-' || gen_random_uuid()::text;
    insert into public.branch_stock (id, tenant_id, product_id, branch_id, quantity, last_updated)
      values (bs_id, biz, p_product, p_branch, 0, now());
  end if;
  nxt := coalesce(p_set_to, prev + p_delta);
  if nxt < 0 and not p_allow_negative then
    select name into pname from public.products where id = p_product and tenant_id = biz;
    raise exception 'Not enough stock for %: available %, needed %', coalesce(pname, p_product), prev, abs(p_delta) using errcode = 'P0001';
  end if;
  update public.branch_stock set quantity = nxt, last_updated = now() where id = bs_id;
  insert into public.stock_movements (id, tenant_id, product_id, branch_id, movement_type, quantity, previous_stock, new_stock, reason, user_id, reference_id, created_at)
    values ('sm-' || gen_random_uuid()::text, biz, p_product, p_branch, p_type, abs(nxt - prev), prev, nxt, p_reason, p_actor, p_ref, now());
  return nxt;
end $$;

create or replace function app._next_invoice(biz uuid) returns text
language plpgsql security definer set search_path = public as $$
declare n bigint; pfx text;
begin
  insert into public.invoice_counters (tenant_id, scope, last_no) values (biz, 'sale', 1)
    on conflict (tenant_id, scope) do update set last_no = public.invoice_counters.last_no + 1 returning last_no into n;
  select upper(regexp_replace(coalesce(nullif(invoice_prefix, ''), 'INV'), '[^A-Za-z0-9]', '', 'g')) into pfx from public.system_settings where tenant_id = biz;
  return coalesce(nullif(pfx, ''), 'INV') || '-' || lpad(n::text, 6, '0');
end $$;

-- ---------- CREATE SALE ----------
-- payload: { tenant_id, branch_id, client_ref, customer_id?, due_date?, notes?,
--            items: [{ product_id, unit_id?, qty, discount? }], payments: [{ method, amount, reference? }] }
-- The server prices everything itself (unit price, VAT, totals); the browser's numbers are never trusted.
create or replace function public.create_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  biz uuid := (p->>'tenant_id')::uuid; br text := p->>'branch_id'; ref text := nullif(p->>'client_ref', '');
  actor text; prior jsonb; sid text := 'sale-' || gen_random_uuid()::text; inv text;
  allow_neg boolean := false; it jsonb; pr public.products%rowtype; su jsonb; unit_label text; factor numeric;
  qty numeric; base_qty numeric; base_price numeric; uprice numeric; gross numeric; disc numeric; net numeric; vat numeric;
  line_total numeric; sub numeric := 0; tdisc numeric := 0; tvat numeric := 0; grand numeric := 0; cost_total numeric := 0;
  unit_cost numeric; pay jsonb; paid numeric := 0; non_credit numeric := 0; credit_amt numeric := 0; change numeric := 0;
  meth text; pm text; first_m text; n_m int := 0; item_id text; has_disc boolean := false; customer text := nullif(p->>'customer_id','');
  items jsonb := coalesce(p->'items', '[]'::jsonb); pays jsonb := coalesce(p->'payments', '[]'::jsonb); out_items jsonb := '[]'::jsonb;
  pids text[]; created timestamptz := now();
begin
  if ref is null then raise exception 'client_ref is required (idempotency key)' using errcode = '22023'; end if;
  actor := app._guard(biz, br);
  prior := app.idem_begin(biz, ref, 'create_sale');
  if prior is not null then return prior || jsonb_build_object('duplicate', true); end if;

  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 then raise exception 'the cart is empty' using errcode = '22023'; end if;
  select coalesce(allow_negative_stock, false) into allow_neg from public.system_settings where tenant_id = biz;

  -- lock every stock row in a fixed order first (no deadlocks between two cashiers)
  select array_agg(distinct (e->>'product_id') order by (e->>'product_id')) into pids from jsonb_array_elements(items) e;
  perform 1 from public.branch_stock where tenant_id = biz and branch_id = br and product_id = any(pids) order by product_id for update;

  inv := app._next_invoice(biz);
  insert into public.sales (id, tenant_id, invoice_number, branch_id, customer_id, user_id, subtotal, total_discount, total_vat, total_amount,
                            amount_paid, balance, payment_method, profit, created_at, is_returned, idempotency_key, notes)
    values (sid, biz, inv, br, customer, actor, 0, 0, 0, 0, 0, 0, 'cash', 0, created, false, ref, nullif(p->>'notes',''));

  for it in select * from jsonb_array_elements(items) loop
    select * into pr from public.products where id = it->>'product_id' and tenant_id = biz and is_active;
    if not found then raise exception 'product not found or inactive: %', it->>'product_id' using errcode = '22023'; end if;
    qty := round((it->>'qty')::numeric, 4);
    if qty is null or qty <= 0 then raise exception 'quantity must be greater than zero for %', pr.name using errcode = '22023'; end if;

    -- unit resolution: a defined selling unit, otherwise a custom quantity in the base unit
    su := null; unit_label := coalesce(nullif(pr.base_unit, ''), 'piece'); factor := 1;
    if nullif(it->>'unit_id', '') is not null and (it->>'unit_id') <> 'custom' then
      select e into su from jsonb_array_elements(coalesce(pr.selling_units, '[]'::jsonb)) e where e->>'id' = it->>'unit_id' limit 1;
      if su is null then raise exception 'unknown selling unit for %', pr.name using errcode = '22023'; end if;
      unit_label := su->>'label'; factor := (su->>'factorToBase')::numeric;
      if factor is null or factor <= 0 then raise exception 'bad unit factor for %', pr.name using errcode = '22023'; end if;
    end if;
    base_qty := round(qty * factor, 4);

    select coalesce(bs.selling_price, pr.selling_price) into base_price from (select 1) x
      left join public.branch_stock bs on bs.tenant_id = biz and bs.branch_id = br and bs.product_id = pr.id;
    uprice := case when su is not null and su->>'price' is not null and (su->>'price') <> '' then (su->>'price')::numeric
                   else round(base_price * factor, 2) end;
    gross := round(uprice * qty, 2);
    disc := round(coalesce((it->>'discount')::numeric, 0), 2);
    if disc < 0 or disc > gross then raise exception 'invalid discount for %', pr.name using errcode = '22023'; end if;
    if disc > 0 then has_disc := true; end if;
    net := gross - disc;
    vat := round(net * coalesce(pr.vat_percent, 0) / 100, 0);
    line_total := net + vat;

    perform app._move_stock(biz, br, pr.id, 'sale', -base_qty, 'Sale ' || inv || ' (' || qty || ' ' || unit_label || ')', actor, sid, allow_neg);

    select coalesce((select buying_price from public.product_costs where tenant_id = biz and product_id = pr.id and branch_id = br),
                    (select buying_price from public.product_costs where tenant_id = biz and product_id = pr.id and branch_id = ''), 0) into unit_cost;
    cost_total := cost_total + round(unit_cost * base_qty, 2);

    item_id := 'si-' || gen_random_uuid()::text;
    insert into public.sale_items (id, tenant_id, sale_id, product_id, quantity, unit_price, discount, vat_amount, total,
                                   unit_label, base_quantity, base_unit, conversion_factor)
      values (item_id, biz, sid, pr.id, qty, uprice, disc, vat, line_total, unit_label, base_qty, coalesce(nullif(pr.base_unit, ''), 'piece'), factor);
    sub := sub + gross; tdisc := tdisc + disc; tvat := tvat + vat; grand := grand + line_total;
    out_items := out_items || jsonb_build_object('id', item_id, 'productId', pr.id, 'quantity', qty, 'unitPrice', uprice, 'discount', disc,
                   'vatAmount', vat, 'total', line_total, 'unitLabel', unit_label, 'baseQuantity', base_qty, 'baseUnit', coalesce(nullif(pr.base_unit, ''), 'piece'), 'conversionFactor', factor);
  end loop;

  if has_disc and not app.has_perm(biz, 'sales.discount') then raise exception 'you are not allowed to give discounts' using errcode = '42501'; end if;

  -- payments (quick sales ask the server to take the exact total in cash)
  if coalesce(p->>'pay_in_full', 'false') = 'true' then pays := jsonb_build_array(jsonb_build_object('method', 'cash', 'amount', grand)); end if;
  for pay in select * from jsonb_array_elements(pays) loop
    meth := pay->>'method';
    if meth not in ('cash','mtn_momo','airtel_money','bank','card','credit') then raise exception 'unknown payment method %', meth using errcode = '22023'; end if;
    if coalesce((pay->>'amount')::numeric, 0) < 0 then raise exception 'negative payment' using errcode = '22023'; end if;
    if meth <> 'credit' then non_credit := non_credit + coalesce((pay->>'amount')::numeric, 0); end if;
  end loop;
  if non_credit > grand then change := non_credit - grand; paid := grand; else paid := non_credit; end if;
  credit_amt := grand - paid;
  if credit_amt > 0 then
    if customer is null then raise exception 'choose a customer to sell on credit or take a part payment' using errcode = '22023'; end if;
    if not exists (select 1 from public.customers where id = customer and tenant_id = biz) then raise exception 'customer not found' using errcode = '22023'; end if;
    if not app.has_perm(biz, 'sales.credit') and not app.has_perm(biz, 'credit.manage') then raise exception 'you are not allowed to sell on credit' using errcode = '42501'; end if;
  end if;
  if change > 0 and not exists (select 1 from jsonb_array_elements(pays) e where e->>'method' = 'cash') then
    raise exception 'change can only be given on cash payments' using errcode = '22023'; end if;

  for pay in select * from jsonb_array_elements(pays) loop
    meth := pay->>'method'; n_m := n_m + 1; first_m := coalesce(first_m, meth);
    if meth = 'credit' then continue; end if;
    insert into public.sale_payments (id, tenant_id, sale_id, method, amount, reference, status, recorded_by, created_at)
      values ('pay-' || gen_random_uuid()::text, biz, sid, meth,
              greatest((pay->>'amount')::numeric - case when meth = 'cash' then change else 0 end, 0), nullif(pay->>'reference', ''), 'recorded', actor, created);
  end loop;

  pm := case when credit_amt > 0 and paid = 0 then 'credit' when n_m > 1 then 'split'
             when first_m in ('mtn_momo','airtel_money') then 'mobile_money' else coalesce(first_m, 'cash') end;

  update public.sales set subtotal = sub, total_discount = tdisc, total_vat = tvat, total_amount = grand, amount_paid = paid,
         balance = credit_amt, payment_method = pm, profit = 0, change_given = change where id = sid;
  insert into public.sale_profits (tenant_id, sale_id, cost_total, profit) values (biz, sid, cost_total, (grand - tvat) - cost_total);

  if credit_amt > 0 then
    insert into public.credit_sales (id, tenant_id, sale_id, customer_id, branch_id, total_amount, amount_paid, balance, due_date, status, created_at, updated_at)
      values ('cs-' || gen_random_uuid()::text, biz, sid, customer, br, grand, paid, credit_amt, nullif(p->>'due_date',''),
              case when paid > 0 then 'partial' else 'pending' end, created, created);
  end if;

  perform app._audit(biz, 'sale', 'sales', 'Sale ' || inv || ' total ' || grand, br, actor, jsonb_build_object('sale_id', sid));
  prior := jsonb_build_object('id', sid, 'invoiceNumber', inv, 'branchId', br, 'customerId', customer, 'userId', actor, 'items', out_items,
      'subtotal', sub, 'totalDiscount', tdisc, 'totalVat', tvat, 'totalAmount', grand, 'amountPaid', paid, 'balance', credit_amt,
      'change', change, 'paymentMethod', pm, 'createdAt', created, 'isReturned', false, 'duplicate', false);
  perform app.idem_end(biz, ref, prior);
  return prior;
end $$;

-- ---------- RETURN SALE (partial or full; stock goes back in BASE units) ----------
-- payload: { tenant_id, sale_id, reason, client_ref, items: [{ sale_item_id, qty }] }  (omit items = return everything left)
create or replace function public.return_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  biz uuid := (p->>'tenant_id')::uuid; sid text := p->>'sale_id'; ref text := nullif(p->>'client_ref', '');
  s public.sales%rowtype; actor text; prior jsonb; rid text := 'ret-' || gen_random_uuid()::text; it record; want jsonb;
  qty numeric; left_qty numeric; refund numeric; tot_refund numeric := 0; all_back boolean; reqs jsonb := p->'items';
begin
  select * into s from public.sales where id = sid and tenant_id = biz for update;
  if not found then raise exception 'sale not found' using errcode = '22023'; end if;
  actor := app._guard(biz, s.branch_id, 'sales.delete');
  prior := app.idem_begin(biz, ref, 'return_sale');
  if prior is not null then return prior || jsonb_build_object('duplicate', true); end if;

  insert into public.sale_returns (id, tenant_id, sale_id, branch_id, reason, total_refund, processed_by, created_at)
    values (rid, biz, sid, s.branch_id, coalesce(nullif(p->>'reason',''), 'Return'), 0, actor, now());

  for it in select * from public.sale_items where sale_id = sid and tenant_id = biz order by id for update loop
    if reqs is null or jsonb_typeof(reqs) <> 'array' then qty := it.quantity - it.returned_qty;
    else
      select e into want from jsonb_array_elements(reqs) e where e->>'sale_item_id' = it.id limit 1;
      qty := case when want is null then 0 else round((want->>'qty')::numeric, 4) end;
    end if;
    continue when qty is null or qty <= 0;
    left_qty := it.quantity - it.returned_qty;
    if qty > left_qty then raise exception 'cannot return % of an item that only has % left', qty, left_qty using errcode = '22023'; end if;
    refund := round(it.total * qty / it.quantity, 2);
    tot_refund := tot_refund + refund;
    perform app._move_stock(biz, s.branch_id, it.product_id, 'return', round(qty * coalesce(it.conversion_factor, 1), 4),
                            'Return for ' || s.invoice_number || ': ' || coalesce(p->>'reason',''), actor, rid, true);
    update public.sale_items set returned_qty = returned_qty + qty where id = it.id;
    insert into public.return_items (id, tenant_id, return_id, sale_item_id, product_id, quantity, unit_price, refund_amount)
      values ('ri-' || gen_random_uuid()::text, biz, rid, it.id, it.product_id, qty, it.unit_price, refund);
  end loop;
  if tot_refund = 0 then raise exception 'nothing to return' using errcode = '22023'; end if;

  update public.sale_returns set total_refund = tot_refund where id = rid;
  insert into public.sale_payments (id, tenant_id, sale_id, method, amount, reference, recorded_by)
    values ('pay-' || gen_random_uuid()::text, biz, sid, 'refund', -tot_refund, rid, actor);
  select bool_and(returned_qty >= quantity) into all_back from public.sale_items where sale_id = sid and tenant_id = biz;
  update public.sales set is_returned = coalesce(all_back, false), return_id = rid where id = sid;
  if s.balance > 0 then
    update public.credit_sales set balance = greatest(balance - tot_refund, 0), total_amount = greatest(total_amount - tot_refund, 0),
           status = case when greatest(balance - tot_refund, 0) = 0 then 'paid' else status end, updated_at = now()
      where sale_id = sid and tenant_id = biz;
  end if;
  update public.sale_profits sp set profit = sp.profit - round(tot_refund * (case when s.total_amount > 0 then (s.total_amount - s.total_vat) / s.total_amount else 1 end), 2)
    where tenant_id = biz and sale_id = sid;
  perform app._audit(biz, 'return', 'sales', 'Return for ' || s.invoice_number || ', refund ' || tot_refund, s.branch_id, actor, jsonb_build_object('return_id', rid));
  prior := jsonb_build_object('returnId', rid, 'saleId', sid, 'totalRefund', tot_refund, 'fullyReturned', coalesce(all_back, false), 'duplicate', false);
  perform app.idem_end(biz, ref, prior);
  return prior;
end $$;

-- ---------- RECEIVE STOCK (purchase units -> base unit) ----------
-- payload: { tenant_id, branch_id, client_ref, supplier_id?, reference?, items: [{ product_id, unit_id?, qty, unit_cost? }] }
-- unit_cost is the price per PURCHASE unit (e.g. per 100 KG bag); stored per base unit when the caller may see costs.
create or replace function public.receive_stock(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  biz uuid := (p->>'tenant_id')::uuid; br text := p->>'branch_id'; ref text := nullif(p->>'client_ref','');
  actor text; prior jsonb; it jsonb; pr public.products%rowtype; pu jsonb; factor numeric; qty numeric; base_qty numeric;
  res jsonb := '[]'::jsonb; cost_per_base numeric; can_cost boolean; nstock numeric;
begin
  actor := app._guard(biz, br, 'stock.manage');
  prior := app.idem_begin(biz, ref, 'receive_stock');
  if prior is not null then return prior || jsonb_build_object('duplicate', true); end if;
  can_cost := app.has_perm(biz, 'costs.view');
  for it in select value from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) order by (value->>'product_id') loop
    select * into pr from public.products where id = it->>'product_id' and tenant_id = biz;
    if not found then raise exception 'product not found: %', it->>'product_id' using errcode = '22023'; end if;
    qty := round((it->>'qty')::numeric, 4);
    if qty is null or qty <= 0 then raise exception 'quantity must be greater than zero' using errcode = '22023'; end if;
    factor := 1;
    if nullif(it->>'unit_id','') is not null and (it->>'unit_id') <> 'base' then
      select e into pu from jsonb_array_elements(coalesce(pr.purchase_units, '[]'::jsonb)) e where e->>'id' = it->>'unit_id' limit 1;
      if pu is null then raise exception 'unknown purchase unit for %', pr.name using errcode = '22023'; end if;
      factor := (pu->>'factorToBase')::numeric;
      if factor is null or factor <= 0 then raise exception 'bad purchase unit factor' using errcode = '22023'; end if;
    end if;
    base_qty := round(qty * factor, 4);
    nstock := app._move_stock(biz, br, pr.id, 'manual_add', base_qty,
        'Stock received' || coalesce(' - ' || nullif(p->>'reference',''), '') || ' (' || qty || ' x ' || coalesce(pu->>'label', pr.base_unit, 'unit') || ')', actor, ref, true);
    if can_cost and nullif(it->>'unit_cost','') is not null then
      cost_per_base := round((it->>'unit_cost')::numeric / factor, 4);
      insert into public.product_costs (tenant_id, product_id, branch_id, buying_price) values (biz, pr.id, '', cost_per_base)
        on conflict (tenant_id, product_id, branch_id) do update set buying_price = excluded.buying_price, updated_at = now();
    end if;
    res := res || jsonb_build_object('productId', pr.id, 'addedBase', base_qty, 'newStock', nstock);
  end loop;
  perform app._audit(biz, 'stock_received', 'stock', 'Stock received (' || jsonb_array_length(res) || ' lines)', br, actor, p - 'items');
  prior := jsonb_build_object('items', res, 'duplicate', false);
  perform app.idem_end(biz, ref, prior);
  return prior;
end $$;

-- ---------- ADJUST STOCK (corrections create traceable movements; history is never overwritten) ----------
-- payload: { tenant_id, branch_id, product_id, mode: 'set'|'add'|'reduce'|'wastage'|'opening', qty, reason, client_ref }
create or replace function public.adjust_stock(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  biz uuid := (p->>'tenant_id')::uuid; br text := p->>'branch_id'; pid text := p->>'product_id'; ref text := nullif(p->>'client_ref','');
  mode text := p->>'mode'; qty numeric := round((p->>'qty')::numeric, 4); actor text; prior jsonb; nstock numeric; allow_neg boolean := false;
  reason text := coalesce(nullif(p->>'reason',''), mode);
begin
  actor := app._guard(biz, br, 'stock.manage');
  prior := app.idem_begin(biz, ref, 'adjust_stock');
  if prior is not null then return prior || jsonb_build_object('duplicate', true); end if;
  if not exists (select 1 from public.products where id = pid and tenant_id = biz) then raise exception 'product not found' using errcode = '22023'; end if;
  if qty is null or qty < 0 then raise exception 'quantity must be zero or more' using errcode = '22023'; end if;
  select coalesce(allow_negative_stock, false) into allow_neg from public.system_settings where tenant_id = biz;
  nstock := case mode
    when 'set'     then app._move_stock(biz, br, pid, 'adjustment', 0, reason, actor, ref, allow_neg, qty)
    when 'opening' then app._move_stock(biz, br, pid, 'adjustment', 0, 'Opening balance: ' || reason, actor, ref, allow_neg, qty)
    when 'add'     then app._move_stock(biz, br, pid, 'manual_add', qty, reason, actor, ref, true)
    when 'reduce'  then app._move_stock(biz, br, pid, 'manual_reduce', -qty, reason, actor, ref, allow_neg)
    when 'wastage' then app._move_stock(biz, br, pid, 'manual_reduce', -qty, 'Wastage: ' || reason, actor, ref, allow_neg)
    else null end;
  if nstock is null then raise exception 'unknown adjustment mode %', mode using errcode = '22023'; end if;
  perform app._audit(biz, 'stock_adjustment', 'stock', mode || ' ' || qty || ' (' || reason || ')', br, actor, p);
  prior := jsonb_build_object('productId', pid, 'newStock', nstock, 'duplicate', false);
  perform app.idem_end(biz, ref, prior);
  return prior;
end $$;

-- ---------- COMPLETE TRANSFER (dispatch + receipt with discrepancy handling) ----------
-- payload: { tenant_id, transfer_id, received: { "<product_id>": qty }, client_ref }
create or replace function public.complete_transfer(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  biz uuid := (p->>'tenant_id')::uuid; tid text := p->>'transfer_id'; ref text := nullif(p->>'client_ref','');
  t public.stock_transfers%rowtype; it record; actor text; prior jsonb; got numeric; disc jsonb := '[]'::jsonb;
begin
  select * into t from public.stock_transfers where id = tid and tenant_id = biz for update;
  if not found then raise exception 'transfer not found' using errcode = '22023'; end if;
  actor := app._guard(biz, null, 'stock.transfer');
  if not (app.can_branch(biz, t.from_branch_id) or app.can_branch(biz, t.to_branch_id)) then raise exception 'no access to this transfer' using errcode = '42501'; end if;
  prior := app.idem_begin(biz, ref, 'complete_transfer');
  if prior is not null then return prior || jsonb_build_object('duplicate', true); end if;
  if t.status <> 'pending' then raise exception 'transfer is already %', t.status using errcode = '22023'; end if;
  for it in select * from public.transfer_items where transfer_id = tid and tenant_id = biz order by product_id for update loop
    got := coalesce(round((p->'received'->>it.product_id)::numeric, 4), it.quantity);
    if got < 0 or got > it.quantity then raise exception 'received quantity must be between 0 and the quantity sent' using errcode = '22023'; end if;
    perform app._move_stock(biz, t.from_branch_id, it.product_id, 'transfer_out', -it.quantity, 'Transfer ' || tid || ' dispatched', actor, tid, false);
    if got > 0 then perform app._move_stock(biz, t.to_branch_id, it.product_id, 'transfer_in', got, 'Transfer ' || tid || ' received', actor, tid, true); end if;
    update public.transfer_items set received_quantity = got where id = it.id;
    if got <> it.quantity then disc := disc || jsonb_build_object('productId', it.product_id, 'sent', it.quantity, 'received', got); end if;
  end loop;
  update public.stock_transfers set status = 'completed', completed_at = now()::text where id = tid;
  perform app._audit(biz, 'transfer_completed', 'transfers', 'Transfer ' || tid || ' completed' || case when jsonb_array_length(disc) > 0 then ' WITH DISCREPANCY' else '' end,
                     t.to_branch_id, actor, jsonb_build_object('discrepancies', disc));
  prior := jsonb_build_object('transferId', tid, 'discrepancies', disc, 'duplicate', false);
  perform app.idem_end(biz, ref, prior);
  return prior;
end $$;

-- ---------- cost data for people allowed to see it ----------
create or replace function public.get_cost_data(p_business uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when app.has_perm(p_business, 'costs.view') then jsonb_build_object('allowed', true,
      'costs', coalesce((select jsonb_agg(jsonb_build_object('productId', product_id, 'branchId', branch_id, 'buyingPrice', buying_price)) from public.product_costs where tenant_id = p_business), '[]'::jsonb),
      'profits', coalesce((select jsonb_agg(jsonb_build_object('saleId', sale_id, 'profit', profit)) from public.sale_profits where tenant_id = p_business), '[]'::jsonb))
    else jsonb_build_object('allowed', false, 'costs', '[]'::jsonb, 'profits', '[]'::jsonb) end $$;

-- ---------- BRANCH PRICES (creates the branch_stock row with 0 quantity if the branch has none yet) ----------
-- payload: { tenant_id, product_id, prices: { "<branch_id>": { sellingPrice?, buyingPrice? } } }
create or replace function public.set_branch_prices(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare biz uuid := (p->>'tenant_id')::uuid; pid text := p->>'product_id'; e record; can_cost boolean;
begin
  perform app._guard(biz, null, 'products.manage');
  can_cost := app.has_perm(biz, 'costs.view');
  if not exists (select 1 from public.products where id = pid and tenant_id = biz) then raise exception 'product not found' using errcode = '22023'; end if;
  for e in select key as branch_id, value as pr from jsonb_each(coalesce(p->'prices', '{}'::jsonb)) loop
    if not app.can_branch(biz, e.branch_id) then raise exception 'you do not have access to this branch' using errcode = '42501'; end if;
    if not exists (select 1 from public.branch_stock where tenant_id = biz and branch_id = e.branch_id and product_id = pid) then
      insert into public.branch_stock (id, tenant_id, product_id, branch_id, quantity, last_updated) values ('bs-' || gen_random_uuid()::text, biz, pid, e.branch_id, 0, now());
    end if;
    if e.pr ? 'sellingPrice' then
      update public.branch_stock set selling_price = nullif(e.pr->>'sellingPrice', '')::numeric, last_updated = now() where tenant_id = biz and branch_id = e.branch_id and product_id = pid;
    end if;
    if can_cost and e.pr ? 'buyingPrice' and nullif(e.pr->>'buyingPrice', '') is not null then
      insert into public.product_costs (tenant_id, product_id, branch_id, buying_price) values (biz, pid, e.branch_id, (e.pr->>'buyingPrice')::numeric)
        on conflict (tenant_id, product_id, branch_id) do update set buying_price = excluded.buying_price, updated_at = now();
    end if;
  end loop;
end $$;
grant execute on function public.set_branch_prices(jsonb) to authenticated;
revoke execute on function public.set_branch_prices(jsonb) from anon, public;

grant execute on function public.create_sale(jsonb), public.return_sale(jsonb), public.receive_stock(jsonb), public.adjust_stock(jsonb),
      public.complete_transfer(jsonb), public.get_cost_data(uuid) to authenticated;
revoke execute on function public.create_sale(jsonb), public.return_sale(jsonb), public.receive_stock(jsonb), public.adjust_stock(jsonb),
      public.complete_transfer(jsonb), public.get_cost_data(uuid) from anon, public;
revoke all on function app._actor(uuid), app.idem_begin(uuid,text,text), app.idem_end(uuid,text,jsonb), app._guard(uuid,text,text),
      app._audit(uuid,text,text,text,text,text,jsonb), app._move_stock(uuid,text,text,text,numeric,text,text,text,boolean,numeric), app._next_invoice(uuid)
  from public, anon, authenticated;
