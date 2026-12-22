-- =====================================================================
-- 0019 CUSTOM / NEGOTIATED UNIT PRICE ON SALE LINES
-- Till may send optional unit_price per cart line. Server uses catalog
-- price when omitted. Override requires sales.custom_price or sales.discount.
-- =====================================================================

create or replace function public.create_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  biz uuid := (p->>'tenant_id')::uuid; br text := p->>'branch_id'; ref text := nullif(p->>'client_ref', '');
  actor text; prior jsonb; sid text := 'sale-' || gen_random_uuid()::text; inv text;
  allow_neg boolean := false; it jsonb; pr public.products%rowtype; su jsonb; unit_label text; factor numeric;
  qty numeric; base_qty numeric; base_price numeric; uprice numeric; gross numeric; disc numeric; net numeric; vat numeric;
  line_total numeric; sub numeric := 0; tdisc numeric := 0; tvat numeric := 0; grand numeric := 0; cost_total numeric := 0;
  unit_cost numeric; pay jsonb; paid numeric := 0; non_credit numeric := 0; credit_amt numeric := 0; change numeric := 0;
  meth text; pm text; first_m text; n_m int := 0; item_id text; has_disc boolean := false; has_custom_price boolean := false; catalog_price numeric; customer text := nullif(p->>'customer_id','');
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
    catalog_price := case when su is not null and su->>'price' is not null and (su->>'price') <> '' then (su->>'price')::numeric
                   else round(base_price * factor, 2) end;
    -- Optional negotiated unit price from the till (permission checked after the loop)
    if it ? 'unit_price' and nullif(it->>'unit_price', '') is not null then
      uprice := round((it->>'unit_price')::numeric, 2);
      if uprice < 0 then raise exception 'price cannot be negative for %', pr.name using errcode = '22023'; end if;
      if uprice <> catalog_price then has_custom_price := true; end if;
    else
      uprice := catalog_price;
    end if;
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
  if has_custom_price and not (app.has_perm(biz, 'sales.custom_price') or app.has_perm(biz, 'sales.discount')) then
    raise exception 'you are not allowed to change the selling price' using errcode = '42501';
  end if;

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


-- Allow negotiated prices for the same roles that can discount
create or replace function app.role_permissions(r text) returns text[]
language sql immutable as $$
  select case r
    when 'owner' then array['*']
    when 'admin' then array['*']
    when 'branch_manager' then array['products.manage','customers.manage','suppliers.manage','expenses.manage','stock.manage','stock.transfer','credit.manage','reports.view','sales.delete','costs.view','sales.discount','sales.credit','sales.custom_price']
    when 'supervisor' then array['customers.manage','credit.manage','reports.view','sales.discount','sales.credit','sales.custom_price']
    when 'inventory_manager' then array['products.manage','categories.manage','suppliers.manage','stock.manage','stock.transfer','costs.view']
    when 'accountant' then array['expenses.manage','capital.manage','credit.manage','reports.view','audit.view','costs.view']
    else array[]::text[]
  end $$;
