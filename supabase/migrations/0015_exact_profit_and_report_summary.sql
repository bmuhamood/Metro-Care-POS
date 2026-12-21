-- 0015: exact profit on returns, server-side report summary.
-- (New migration, because 0013 is already applied in production.)

-- Per-item cost snapshot (per BASE unit), visible only to people who may see costs.
create table if not exists public.sale_item_costs (
  tenant_id uuid not null references public.businesses(id) on delete restrict,
  sale_item_id text not null,
  unit_cost_base numeric(18,4) not null default 0,
  primary key (tenant_id, sale_item_id)
);
alter table public.sale_item_costs enable row level security;
drop policy if exists sale_item_costs_sel on public.sale_item_costs;
create policy sale_item_costs_sel on public.sale_item_costs for select to authenticated using (app.has_perm(tenant_id, 'costs.view'));
revoke all on public.sale_item_costs from anon, authenticated;
grant select on public.sale_item_costs to authenticated;

create or replace function app._snapshot_item_cost() returns trigger
language plpgsql security definer set search_path = public as $$
declare br text; c numeric;
begin
  select branch_id into br from public.sales where id = new.sale_id and tenant_id = new.tenant_id;
  select coalesce((select buying_price from public.product_costs where tenant_id = new.tenant_id and product_id = new.product_id and branch_id = coalesce(br, '')),
                  (select buying_price from public.product_costs where tenant_id = new.tenant_id and product_id = new.product_id and branch_id = ''), 0) into c;
  insert into public.sale_item_costs (tenant_id, sale_item_id, unit_cost_base) values (new.tenant_id, new.id, coalesce(c, 0)) on conflict do nothing;
  return new;
end $$;
drop trigger if exists trg_snapshot_item_cost on public.sale_items;
create trigger trg_snapshot_item_cost after insert on public.sale_items for each row execute function app._snapshot_item_cost();

create or replace function public.return_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  biz uuid := (p->>'tenant_id')::uuid; sid text := p->>'sale_id'; ref text := nullif(p->>'client_ref', '');
  s public.sales%rowtype; actor text; prior jsonb; rid text := 'ret-' || gen_random_uuid()::text; it record; want jsonb;
  qty numeric; ic numeric; ret_cost numeric := 0; ret_net numeric := 0; left_qty numeric; refund numeric; tot_refund numeric := 0; all_back boolean; reqs jsonb := p->'items';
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
    -- exact profit give-back: the ex-VAT value refunded minus the cost of the units that came back
    select unit_cost_base into ic from public.sale_item_costs where tenant_id = biz and sale_item_id = it.id;
    ret_cost := ret_cost + round(coalesce(ic, 0) * qty * coalesce(it.conversion_factor, 1), 2);
    ret_net := ret_net + case when it.total > 0 then round(refund * (it.total - it.vat_amount) / it.total, 2) else 0 end;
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
  update public.sale_profits set cost_total = greatest(cost_total - ret_cost, 0), profit = profit - (ret_net - ret_cost)
    where tenant_id = biz and sale_id = sid;
  perform app._audit(biz, 'return', 'sales', 'Return for ' || s.invoice_number || ', refund ' || tot_refund, s.branch_id, actor, jsonb_build_object('return_id', rid));
  prior := jsonb_build_object('returnId', rid, 'saleId', sid, 'totalRefund', tot_refund, 'fullyReturned', coalesce(all_back, false), 'duplicate', false);
  perform app.idem_end(biz, ref, prior);
  return prior;
end $$;

revoke execute on function public.return_sale(jsonb) from public, anon;
grant execute on function public.return_sale(jsonb) to authenticated;

-- Report summary computed in SQL, so it stays fast with years of history.
-- Money is net of refunds. Profit appears only for people with costs.view.
create or replace function public.report_summary(p_business uuid, p_from date, p_to date, p_branch text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tz text; f timestamptz; t timestamptz; can_cost boolean; res jsonb;
begin
  if not app.is_member(p_business) then raise exception 'not allowed' using errcode = '42501'; end if;
  if not app.has_perm(p_business, 'reports.view') then raise exception 'not allowed: reports.view' using errcode = '42501'; end if;
  if p_to < p_from or p_to - p_from > 800 then raise exception 'choose a date range of up to 800 days' using errcode = '22023'; end if;
  select coalesce(nullif(timezone, ''), 'Africa/Kampala') into tz from public.businesses where id = p_business;
  f := (p_from::timestamp) at time zone tz; t := ((p_to + 1)::timestamp) at time zone tz;
  can_cost := app.has_perm(p_business, 'costs.view');
  with s as (
    select * from public.sales x where x.tenant_id = p_business and x.created_at >= f and x.created_at < t
      and app.can_branch(x.tenant_id, x.branch_id) and (p_branch is null or x.branch_id = p_branch)
  ), r as (
    select sr.sale_id, sr.total_refund, sr.created_at, s2.branch_id from public.sale_returns sr join public.sales s2 on s2.id = sr.sale_id and s2.tenant_id = sr.tenant_id
    where sr.tenant_id = p_business and sr.created_at >= f and sr.created_at < t
      and app.can_branch(s2.tenant_id, s2.branch_id) and (p_branch is null or s2.branch_id = p_branch)
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'canSeeCosts', can_cost,
    'sales', (select count(*) from s),
    'grossSales', coalesce((select sum(total_amount) from s), 0),
    'refunds', coalesce((select sum(total_refund) from r), 0),
    'netSales', coalesce((select sum(total_amount) from s), 0) - coalesce((select sum(total_refund) from r), 0),
    'discounts', coalesce((select sum(total_discount) from s), 0),
    'vat', coalesce((select sum(total_vat) from s), 0),
    'creditGiven', coalesce((select sum(balance) from s), 0),
    'byMethod', coalesce((select jsonb_object_agg(method, amt) from (select sp.method, sum(sp.amount) amt from public.sale_payments sp join s on s.id = sp.sale_id where sp.tenant_id = p_business group by sp.method) m), '{}'::jsonb),
    'byDay', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'sales', n, 'amount', a) order by d) from
        (select (created_at at time zone tz)::date d, count(*) n, sum(total_amount) a from s group by 1) q), '[]'::jsonb),
    'byBranch', coalesce((select jsonb_agg(jsonb_build_object('branchId', branch_id, 'sales', n, 'amount', a)) from
        (select branch_id, count(*) n, sum(total_amount) a from s group by 1) q), '[]'::jsonb),
    'topProducts', coalesce((select jsonb_agg(jsonb_build_object('productId', product_id, 'name', name, 'baseQty', qty, 'amount', amt) order by amt desc) from
        (select si.product_id, max(pr.name) name, sum(si.base_quantity - si.returned_qty * coalesce(si.conversion_factor, 1)) qty, sum(si.total) amt
           from public.sale_items si join s on s.id = si.sale_id join public.products pr on pr.id = si.product_id and pr.tenant_id = si.tenant_id
          where si.tenant_id = p_business group by si.product_id order by sum(si.total) desc limit 10) q), '[]'::jsonb),
    'profit', case when can_cost then coalesce((select sum(sp.profit) from public.sale_profits sp join s on s.id = sp.sale_id where sp.tenant_id = p_business), 0) else null end
  ) into res;
  return res;
end $$;
revoke execute on function public.report_summary(uuid, date, date, text) from public, anon;
grant execute on function public.report_summary(uuid, date, date, text) to authenticated;
