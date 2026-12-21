-- Tests for 0013: units, atomic sales, idempotency, returns, stock ops, transfers, cost secrecy, subscription lock.
-- Requires 40_admin_script.sql (creates 'Metro Care POS' owner 0700000000 and 'Mukasa General Shop' owner 0771234567).
create or replace function test.act(p_login text) returns void language plpgsql as $$
declare uid uuid;
begin
  reset role;
  if p_login is null then perform set_config('request.jwt.claims','',false); set role anon; return; end if;
  select id into uid from auth.users where email = app.login_email(p_login);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role','authenticated')::text, false);
  set role authenticated;
end $$;
create or replace function test.chk(p_name text, p_ok boolean, p_detail text default '') returns void language plpgsql as $$
declare v text := current_user;
begin reset role; insert into test.results(name, ok, detail) values (p_name, coalesce(p_ok,false), p_detail);
  if v <> session_user then execute format('set role %I', v); end if; end $$;
create or replace function test.fails(p_name text, p_sql text, p_expect_like text default '%') returns void language plpgsql as $$
declare m text; v text;
begin
  begin execute p_sql; m := null;
  exception when others then m := sqlerrm; end;
  v := current_user; reset role;
  insert into test.results(name, ok, detail) values (p_name, m is not null and m ilike p_expect_like, coalesce(left(m,90),'(no error!)'));
  if v <> session_user then execute format('set role %I', v); end if;
end $$;

grant usage on schema test to public;
grant execute on all functions in schema test to public;
grant all on all tables in schema test to public;

do $$
declare
  biz uuid := (select id from businesses where slug='metro-care-pos'); mk uuid := (select id from businesses where slug='mukasa-general');
  r jsonb; rep_ jsonb; s1 jsonb; stock numeric; item_half text; br text;

begin
  reset role;
  select id into br from branches where tenant_id = biz limit 1;
  insert into categories (id, tenant_id, name) values ('cat-food', biz, 'Food');
  insert into products (id, tenant_id, name, sku, category_id, buying_price, selling_price, vat_percent, minimum_stock, is_active, created_at, base_unit, selling_units, purchase_units)
  values ('rice', biz, 'Rice Super', 'RICE', 'cat-food', 0, 3500, 0, 10, true, now(), 'kg',
    '[{"id":"q","label":"Quarter KG","factorToBase":0.25,"price":875},{"id":"h","label":"Half KG","factorToBase":0.5,"price":1750},
      {"id":"tq","label":"Three-quarter KG","factorToBase":0.75,"price":2625},{"id":"k1","label":"1 KG","factorToBase":1},
      {"id":"k2","label":"2 KG","factorToBase":2},{"id":"k5","label":"5 KG","factorToBase":5,"price":17000}]'::jsonb,
    '[{"id":"bag100","label":"100 KG bag","factorToBase":100}]'::jsonb);

  -- 1. receive one 100 KG bag as the owner
  perform test.act('0700000000');
  r := public.receive_stock(jsonb_build_object('tenant_id', biz, 'branch_id', br, 'client_ref', 'rcv-1', 'reference','PO-1',
        'items', jsonb_build_array(jsonb_build_object('product_id','rice','unit_id','bag100','qty',1,'unit_cost',330000))));
  reset role;
  select quantity into stock from branch_stock where tenant_id=biz and product_id='rice' and branch_id=br;
  perform test.chk('receive: one 100 KG bag = exactly 100 KG', stock = 100, 'stock='||stock);
  perform test.chk('receive: cost stored per base unit (3300/kg)', (select buying_price from product_costs where tenant_id=biz and product_id='rice' and branch_id='') = 3300);

  -- 2. the PDF example: 5 KG + Half + Quarter + 2 KG  => 92.25 KG
  perform test.act('0700000000');
  s1 := public.create_sale(jsonb_build_object('tenant_id', biz, 'branch_id', br, 'client_ref','sale-ref-1',
     'items', jsonb_build_array(
        jsonb_build_object('product_id','rice','unit_id','k5','qty',1),
        jsonb_build_object('product_id','rice','unit_id','h','qty',1),
        jsonb_build_object('product_id','rice','unit_id','q','qty',1),
        jsonb_build_object('product_id','rice','unit_id','k2','qty',1)),
     'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',30000))));
  reset role;
  select quantity into stock from branch_stock where tenant_id=biz and product_id='rice' and branch_id=br;
  perform test.chk('sale: 100 - (5 + 0.5 + 0.25 + 2) = 92.25 KG exactly', stock = 92.25, 'stock='||stock);
  perform test.chk('sale: server priced total 17000+1750+875+7000 = 26625', (s1->>'totalAmount')::numeric = 26625, s1->>'totalAmount');
  perform test.chk('sale: change 3375 on 30000 cash', (s1->>'change')::numeric = 3375);
  perform test.chk('sale: invoice number is tenant-scoped sequence', s1->>'invoiceNumber' = 'INV-000001', s1->>'invoiceNumber');
  perform test.chk('sale: unit snapshots saved on every line', (select count(*) from sale_items where sale_id = s1->>'id' and unit_label is not null and base_quantity is not null and conversion_factor is not null) = 4);
  perform test.chk('sale: payment row records cash net of change', (select sum(amount) from sale_payments where sale_id = s1->>'id') = 26625);
  perform test.chk('ledger: previous/new balances chain correctly', (select count(*) from stock_movements where tenant_id=biz and product_id='rice' and reference_id = s1->>'id' and previous_stock - new_stock = quantity) = 4);
  perform test.chk('profit: computed on server (revenue - 3300/kg * 7.75)', (select profit from sale_profits where sale_id = s1->>'id') = 26625 - round(3300*7.75,2));

  -- 3. duplicate submit / retry
  perform test.act('0700000000');
  r := public.create_sale(jsonb_build_object('tenant_id', biz, 'branch_id', br, 'client_ref','sale-ref-1',
     'items', jsonb_build_array(jsonb_build_object('product_id','rice','unit_id','k5','qty',1)),
     'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',17000))));
  reset role;
  select quantity into stock from branch_stock where tenant_id=biz and product_id='rice' and branch_id=br;
  perform test.chk('idempotent: same client_ref returns the original sale, no second deduction', (r->>'duplicate')::boolean and r->>'id' = s1->>'id' and stock = 92.25);
  perform test.chk('idempotent: only one sale row', (select count(*) from sales where tenant_id=biz and idempotency_key='sale-ref-1') = 1);

  -- 4. custom quantity priced proportionally (no explicit unit price)
  perform test.act('0700000000');
  r := public.create_sale(jsonb_build_object('tenant_id', biz, 'branch_id', br, 'client_ref','sale-ref-2',
     'items', jsonb_build_array(jsonb_build_object('product_id','rice','unit_id','custom','qty',0.35)),
     'payments', jsonb_build_array(jsonb_build_object('method','mtn_momo','amount',1225,'reference','MP123'))));
  reset role;
  select quantity into stock from branch_stock where tenant_id=biz and product_id='rice' and branch_id=br;
  perform test.chk('custom 0.35 KG = 1225 and stock 91.9', (r->>'totalAmount')::numeric = 1225 and stock = 91.9, 'stock='||stock);
  perform test.chk('mobile money recorded as recorded, never verified', (select status from sale_payments where sale_id = r->>'id' and method='mtn_momo') = 'recorded');
  perform test.chk('sale payment_method reads mobile_money', (select payment_method from sales where id = r->>'id') = 'mobile_money');

  -- 5. stock rules
  perform test.act('0700000000');
  perform test.fails('negative stock blocked by default', format($q$select public.create_sale(%L::jsonb)$q$, jsonb_build_object('tenant_id', biz, 'branch_id', br, 'client_ref','sale-big',
     'items', jsonb_build_array(jsonb_build_object('product_id','rice','unit_id','k5','qty',50)), 'payments', '[]'::jsonb)), '%Not enough stock%');
  reset role;
  select quantity into stock from branch_stock where tenant_id=biz and product_id='rice' and branch_id=br;
  perform test.chk('failed sale rolled back completely (stock, invoice, idempotency key)', stock = 91.9 and (select count(*) from sales where tenant_id=biz) = 2 and not exists (select 1 from idempotency_keys where tenant_id=biz and key='sale-big'));
  perform test.act('0700000000');
  perform test.fails('empty cart rejected', format($q$select public.create_sale(%L::jsonb)$q$, jsonb_build_object('tenant_id', biz, 'branch_id', br, 'client_ref','sale-empty','items','[]'::jsonb)), '%empty%');
  perform test.fails('zero quantity rejected', format($q$select public.create_sale(%L::jsonb)$q$, jsonb_build_object('tenant_id', biz, 'branch_id', br, 'client_ref','sale-zero',
     'items', jsonb_build_array(jsonb_build_object('product_id','rice','qty',0)))), '%greater than zero%');

  -- 6. credit sale
  perform test.act('0700000000');
  perform test.fails('credit/part payment without customer rejected', format($q$select public.create_sale(%L::jsonb)$q$, jsonb_build_object('tenant_id', biz, 'branch_id', br, 'client_ref','sale-cr0',
     'items', jsonb_build_array(jsonb_build_object('product_id','rice','unit_id','k1','qty',1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',1000)))), '%customer%');
  reset role;
  insert into customers (id, tenant_id, name, phone, created_at) values ('cust1', biz, 'Nakato', '0771', now());
  perform test.act('0700000000');
  r := public.create_sale(jsonb_build_object('tenant_id', biz, 'branch_id', br, 'client_ref','sale-cr1', 'customer_id','cust1',
     'items', jsonb_build_array(jsonb_build_object('product_id','rice','unit_id','k1','qty',1)),
     'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',1000),jsonb_build_object('method','credit','amount',2500))));
  reset role;
  perform test.chk('part payment: balance 2500 and a credit_sales row', (r->>'balance')::numeric = 2500 and (select balance from credit_sales where sale_id = r->>'id') = 2500 and (select status from credit_sales where sale_id = r->>'id') = 'partial');

  -- 7. returns (partial)
  select id into item_half from sale_items where sale_id = s1->>'id' and unit_label = 'Half KG';
  reset role;
  create temp table pb as select profit, cost_total from sale_profits where tenant_id = biz and sale_id = s1->>'id';
  perform test.act('0700000000');
  r := public.return_sale(jsonb_build_object('tenant_id', biz, 'sale_id', s1->>'id', 'reason','damaged', 'client_ref','ret-1',
        'items', jsonb_build_array(jsonb_build_object('sale_item_id', item_half, 'qty', 1))));
  reset role;
  select quantity into stock from branch_stock where tenant_id=biz and product_id='rice' and branch_id=br;
  perform test.chk('return Half KG: +0.5 KG back, refund 1750, not fully returned', stock = 91.9 - 1 + 0.5 and (r->>'totalRefund')::numeric = 1750 and not (r->>'fullyReturned')::boolean, 'stock='||stock);
  perform test.chk('return: profit reduced by exactly refund minus cost (1750 - 0.5kg x 3300 = 100)',
     (select pb.profit - sp.profit from pb, sale_profits sp where sp.tenant_id = biz and sp.sale_id = s1->>'id') = 100 and
     (select pb.cost_total - sp.cost_total from pb, sale_profits sp where sp.tenant_id = biz and sp.sale_id = s1->>'id') = 1650,
     (select (pb.profit - sp.profit)::text from pb, sale_profits sp where sp.tenant_id = biz and sp.sale_id = s1->>'id'));
  perform test.chk('item cost snapshot exists', (select count(*) from sale_item_costs where sale_item_id = item_half) = 1);
  perform test.act('0700000000');
  -- Use the business's own calendar day (Africa/Kampala), not the test session's,
  -- so this doesn't flake for ~3 hours a day around the UTC/Kampala day boundary.
  rep_ := public.report_summary(biz, ((now() at time zone 'Africa/Kampala')::date) - 1, (now() at time zone 'Africa/Kampala')::date, null);
  perform test.chk('return: report_summary net = gross - refunds, profit visible to owner, top products present',
     (rep_->>'netSales')::numeric = (rep_->>'grossSales')::numeric - (rep_->>'refunds')::numeric and (rep_->>'refunds')::numeric = 1750
     and rep_->'profit' <> 'null'::jsonb and jsonb_array_length(rep_->'topProducts') >= 1, rep_::text);
  perform test.act('0700000000');
  perform test.fails('cannot return more than was sold', format($q$select public.return_sale(%L::jsonb)$q$, jsonb_build_object('tenant_id', biz, 'sale_id', s1->>'id','client_ref','ret-2',
        'items', jsonb_build_array(jsonb_build_object('sale_item_id', item_half, 'qty', 1)))), '%cannot return%');

  -- 8. adjustments are traceable
  perform test.act('0700000000');
  r := public.adjust_stock(jsonb_build_object('tenant_id', biz, 'branch_id', br, 'product_id','rice','mode','wastage','qty',0.4,'reason','spilled','client_ref','adj-1'));
  reset role;
  perform test.chk('wastage creates a ledger row and lowers stock', (r->>'newStock')::numeric = 91.0 and exists (select 1 from stock_movements where tenant_id=biz and reason like 'Wastage%' and previous_stock = 91.4 and new_stock = 91.0), r->>'newStock');

  -- 9. cashier restrictions
  perform test.act('0700000000');
  perform public.create_employee(biz, '0755000001', '1234', 'Cathy', 'Cashier', 'cashier', array[br]);
  reset role;
  perform test.act('0755000001');
  r := public.create_sale(jsonb_build_object('tenant_id', biz, 'branch_id', br, 'client_ref','sale-c1',
     'items', jsonb_build_array(jsonb_build_object('product_id','rice','unit_id','k1','qty',1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',3500))));
  perform test.chk('cashier can sell', r->>'id' is not null);
  perform test.chk('cashier cannot read cost prices or item cost snapshots', (select count(*) from product_costs) = 0 and (select count(*) from sale_item_costs) = 0);
  perform test.chk('cashier cannot read profits', (select count(*) from sale_profits) = 0);
  perform test.chk('cashier get_cost_data is empty', jsonb_array_length((public.get_cost_data(biz))->'costs') = 0 and jsonb_array_length((public.get_cost_data(biz))->'profits') = 0);
  perform test.fails('cashier cannot give discounts', format($q$select public.create_sale(%L::jsonb)$q$, jsonb_build_object('tenant_id', biz, 'branch_id', br, 'client_ref','sale-c2',
     'items', jsonb_build_array(jsonb_build_object('product_id','rice','unit_id','k1','qty',1,'discount',500)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',3000)))), '%discount%');
  perform test.fails('cashier cannot return sales', format($q$select public.return_sale(%L::jsonb)$q$, jsonb_build_object('tenant_id', biz, 'sale_id', s1->>'id','client_ref','ret-c')), '%not allowed%');
  perform test.fails('cashier cannot receive stock', format($q$select public.receive_stock(%L::jsonb)$q$, jsonb_build_object('tenant_id', biz, 'branch_id', br,'client_ref','rc-c',
     'items', jsonb_build_array(jsonb_build_object('product_id','rice','qty',1)))), '%not allowed%');
  perform test.fails('cashier cannot adjust stock', format($q$select public.adjust_stock(%L::jsonb)$q$, jsonb_build_object('tenant_id', biz, 'branch_id', br,'product_id','rice','mode','set','qty',5,'client_ref','ad-c')), '%not allowed%');
  perform test.fails('cashier cannot write stock directly (ledger/stock tables are RPC-only)', 'update branch_stock set quantity = 999', '%permission denied%');
  perform test.fails('cashier cannot insert fake sales directly', $q$insert into sales (id, tenant_id, invoice_number, branch_id, total_amount, payment_method, created_at) select 'fake', tenant_id, 'FAKE', id, 1, 'cash', now() from branches limit 1$q$, '%permission denied%');
  perform test.fails('cashier cannot rewrite the stock ledger', 'delete from stock_movements', '%permission denied%');
  reset role;
  select quantity into stock from branch_stock where tenant_id=biz and product_id='rice' and branch_id=br;
  perform test.chk('direct stock tampering by cashier changed nothing', stock = 90.0, 'stock='||stock);

  -- 10. other business cannot touch this one
  perform test.act('0771234567');
  perform test.fails('other business cannot sell in this business', format($q$select public.create_sale(%L::jsonb)$q$, jsonb_build_object('tenant_id', biz, 'branch_id', br, 'client_ref','x-1',
     'items', jsonb_build_array(jsonb_build_object('product_id','rice','qty',1)))), '%not a member%');
  perform test.fails('other business cannot receive stock here', format($q$select public.receive_stock(%L::jsonb)$q$, jsonb_build_object('tenant_id', biz, 'branch_id', br,'client_ref','x-2','items','[]'::jsonb)), '%not a member%');
  perform test.chk('other business sees no sales / payments / costs of this one', (select count(*) from sales where tenant_id = biz) = 0 and (select count(*) from sale_payments) = 0 and (select count(*) from product_costs) = 0);
  perform test.fails('reusing this business idempotency key cannot leak its sale', format($q$select public.create_sale(%L::jsonb)$q$, jsonb_build_object('tenant_id', mk, 'branch_id', br, 'client_ref','sale-ref-1',
     'items', jsonb_build_array(jsonb_build_object('product_id','rice','qty',1)))), '%branch%');
  perform test.act(null);
  perform test.fails('anonymous cannot call create_sale', format($q$select public.create_sale(%L::jsonb)$q$, jsonb_build_object('tenant_id', biz, 'branch_id', br, 'client_ref','anon-1','items','[]'::jsonb)), '%permission denied%');

  -- 11. transfers with discrepancy
  reset role;
  insert into branches (id, tenant_id, name, is_active, created_at) values ('br-2', biz, 'Wakiso', true, now());
  insert into stock_transfers (id, tenant_id, from_branch_id, to_branch_id, status, created_by, created_at) values ('tr1', biz, br, 'br-2', 'pending', 'x', now());
  insert into transfer_items (id, tenant_id, transfer_id, product_id, quantity) values ('ti1', biz, 'tr1', 'rice', 10);
  perform test.act('0700000000');
  r := public.complete_transfer(jsonb_build_object('tenant_id', biz, 'transfer_id','tr1','received', jsonb_build_object('rice', 9.5), 'client_ref','tr-1'));
  reset role;
  perform test.chk('transfer: source -10, destination +9.5, discrepancy reported',
     (select quantity from branch_stock where tenant_id=biz and branch_id=br and product_id='rice') = 80 and
     (select quantity from branch_stock where tenant_id=biz and branch_id='br-2' and product_id='rice') = 9.5 and jsonb_array_length(r->'discrepancies') = 1,
     (select quantity::text from branch_stock where tenant_id=biz and branch_id=br and product_id='rice'));
  perform test.act('0700000000');
  perform test.fails('transfer cannot be completed twice', format($q$select public.complete_transfer(%L::jsonb)$q$, jsonb_build_object('tenant_id', biz, 'transfer_id','tr1','client_ref','tr-2')), '%already%');

  -- 12. subscription lock: suspended business is read-only but keeps its data
  reset role;
  update subscriptions set status = 'suspended' where business_id = biz;
  perform test.act('0700000000');
  perform test.fails('suspended business cannot sell', format($q$select public.create_sale(%L::jsonb)$q$, jsonb_build_object('tenant_id', biz, 'branch_id', br, 'client_ref','sus-1',
     'items', jsonb_build_array(jsonb_build_object('product_id','rice','qty',1)))), '%subscription%');
  perform test.chk('suspended business can still READ its data', (select count(*) from sales where tenant_id = biz) >= 3);
  reset role;
  update subscriptions set status = 'active' where business_id = biz;
end $$;

select name, ok, detail from test.results where name ~ '^(receive|sale|ledger|profit|idempotent|custom|mobile|negative|failed|empty|zero|credit|part|return|cannot|wastage|cashier|direct|other|reusing|anonymous|transfer|suspended)' order by n;
