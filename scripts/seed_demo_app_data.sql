
-- App demo seed for Demo Fresh Mart (tenant) - covers main modules except subscription UI.
-- Safe/idempotent-ish: upserts known demo IDs. Temporarily lifts plan limit for seeding.

begin;
create extension if not exists pgcrypto;

do $$
declare
  biz uuid := '11111111-1111-4111-8111-111111111111';
  b1 text := 'demo-branch-main';
  b2 text := 'demo-branch-nakawa';
  admin_id text := 'demo-user-admin';
  cashier_id text := 'demo-user-cashier';
  manager_id text := 'demo-user-manager';
  nowts timestamptz := now();
  old_plan text;
  old_status text;
  old_period_end timestamptz;
  old_trial_end timestamptz;
begin
  if not exists (select 1 from public.businesses where id = biz) then
    raise exception 'Demo business Demo Fresh Mart not found';
  end if;

  select plan_id, status, current_period_end, trial_ends_at into old_plan, old_status, old_period_end, old_trial_end
  from public.subscriptions where business_id = biz limit 1;
  update public.subscriptions set plan_id = 'large', status = 'active', updated_at = now() where business_id = biz;

  insert into public.branches (id, tenant_id, name, address, phone, email, manager, is_active, created_at)
  values
    (b1, biz, 'Main Branch', 'Kampala - Main', '0701000100', 'main@demofresh.demo', 'Demo Admin', true, nowts - interval '30 days'),
    (b2, biz, 'Nakawa Branch', 'Nakawa, Kampala', '0701000200', 'nakawa@demofresh.demo', 'Demo Manager', true, nowts - interval '25 days')
  on conflict (id) do update set
    tenant_id=excluded.tenant_id, name=excluded.name, address=excluded.address, phone=excluded.phone,
    email=excluded.email, manager=excluded.manager, is_active=excluded.is_active;

  insert into public.users (id, tenant_id, username, email, password_hash, first_name, last_name, role, branch_id, is_active, created_at, permissions)
  values
    (admin_id, biz, 'demo_admin', 'demo_admin@demo.local', 'demo-seeded-no-login', 'Demo', 'Admin', 'admin', b1, true, nowts - interval '30 days', '[]'::jsonb),
    (cashier_id, biz, 'demo_cashier', 'demo_cashier@demo.local', 'demo-seeded-no-login', 'Demo', 'Cashier', 'cashier', b1, true, nowts - interval '20 days', '[]'::jsonb),
    (manager_id, biz, 'demo_manager', 'demo_manager@demo.local', 'demo-seeded-no-login', 'Demo', 'Manager', 'manager', b2, true, nowts - interval '18 days', '[]'::jsonb)
  on conflict (id) do update set
    tenant_id=excluded.tenant_id, username=excluded.username, email=excluded.email, first_name=excluded.first_name,
    last_name=excluded.last_name, role=excluded.role, branch_id=excluded.branch_id, is_active=excluded.is_active;

  insert into public.categories (id, tenant_id, name, description) values
    ('demo-cat-bev', biz, 'Beverages', 'Drinks and juices'),
    ('demo-cat-food', biz, 'Food', 'Packaged foods'),
    ('demo-cat-care', biz, 'Personal Care', 'Hygiene and care products')
  on conflict (id) do update set tenant_id=excluded.tenant_id, name=excluded.name, description=excluded.description;

  insert into public.suppliers (id, tenant_id, name, contact_person, phone, email, address, is_active, created_at) values
    ('demo-sup-1', biz, 'Kampala Distributors', 'John Doe', '0702000101', 'supplier1@demo.local', 'Kampala', true, nowts - interval '28 days'),
    ('demo-sup-2', biz, 'Fresh Source Ltd', 'Jane Doe', '0702000102', 'supplier2@demo.local', 'Mukono', true, nowts - interval '28 days')
  on conflict (id) do update set tenant_id=excluded.tenant_id, name=excluded.name, contact_person=excluded.contact_person,
    phone=excluded.phone, email=excluded.email, address=excluded.address, is_active=excluded.is_active;

  insert into public.customers (id, tenant_id, name, phone, email, address, credit_balance, total_purchases, is_active, created_at) values
    ('demo-cus-1', biz, 'Walk-in Customer', '0703000001', null, 'Kampala', 0, 4000, true, nowts - interval '27 days'),
    ('demo-cus-2', biz, 'Amina Traders', '0703000002', 'amina@demo.local', 'Nakawa', 120000, 2300, true, nowts - interval '20 days'),
    ('demo-cus-3', biz, 'Musa Retail', '0703000003', 'musa@demo.local', 'Ntinda', 0, 0, true, nowts - interval '15 days')
  on conflict (id) do update set tenant_id=excluded.tenant_id, name=excluded.name, phone=excluded.phone, email=excluded.email,
    address=excluded.address, credit_balance=excluded.credit_balance, total_purchases=excluded.total_purchases, is_active=excluded.is_active;

  insert into public.products (id, tenant_id, name, sku, barcode, category_id, supplier_id, description, buying_price, selling_price, vat_percent, minimum_stock, is_active, created_at, base_unit, selling_units, purchase_units)
  values
    ('demo-prod-rice', biz, 'Rice', 'DEMO-RICE-001', '100000000001', 'demo-cat-food', 'demo-sup-1', 'Premium rice sold by KG', 3500, 4500, 0, 20, true, nowts - interval '26 days', 'kg',
      '[{"id":"kg-quarter","name":"Quarter KG","unit":"kg","multiplier":0.25,"price":1200,"isDefault":false,"isActive":true},{"id":"kg-half","name":"Half KG","unit":"kg","multiplier":0.5,"price":2300,"isDefault":false,"isActive":true},{"id":"kg-1","name":"1 KG","unit":"kg","multiplier":1,"price":4500,"isDefault":true,"isActive":true}]'::jsonb,
      '[{"id":"sack-25","name":"Sack 25KG","unit":"kg","multiplier":25,"costPrice":85000,"isDefault":true,"isActive":true}]'::jsonb),
    ('demo-prod-sugar', biz, 'Sugar', 'DEMO-SUGAR-001', '100000000002', 'demo-cat-food', 'demo-sup-1', 'Sugar sold by KG', 3000, 4000, 0, 20, true, nowts - interval '26 days', 'kg',
      '[{"id":"kg-quarter","name":"Quarter KG","unit":"kg","multiplier":0.25,"price":1100,"isDefault":false,"isActive":true},{"id":"kg-half","name":"Half KG","unit":"kg","multiplier":0.5,"price":2100,"isDefault":false,"isActive":true},{"id":"kg-1","name":"1 KG","unit":"kg","multiplier":1,"price":4000,"isDefault":true,"isActive":true}]'::jsonb, '[]'::jsonb),
    ('demo-prod-soda', biz, 'Soda 500ml', 'DEMO-SODA-001', '100000000003', 'demo-cat-bev', 'demo-sup-2', 'Soft drink bottle', 1200, 2000, 0, 30, true, nowts - interval '26 days', 'piece',
      '[{"id":"pc-1","name":"Bottle","unit":"piece","multiplier":1,"price":2000,"isDefault":true,"isActive":true}]'::jsonb,
      '[{"id":"crate-24","name":"Crate (24)","unit":"piece","multiplier":24,"costPrice":28000,"isDefault":true,"isActive":true}]'::jsonb),
    ('demo-prod-soap', biz, 'Bath Soap', 'DEMO-SOAP-001', '100000000004', 'demo-cat-care', 'demo-sup-2', 'Bathing soap', 1800, 3000, 0, 25, true, nowts - interval '26 days', 'piece',
      '[{"id":"pc-1","name":"Piece","unit":"piece","multiplier":1,"price":3000,"isDefault":true,"isActive":true}]'::jsonb, '[]'::jsonb),
    ('demo-prod-oil', biz, 'Cooking Oil 1L', 'DEMO-OIL-001', '100000000005', 'demo-cat-food', 'demo-sup-1', 'Cooking oil bottle', 7000, 9500, 0, 15, true, nowts - interval '26 days', 'litre',
      '[{"id":"l-1","name":"1 Litre","unit":"litre","multiplier":1,"price":9500,"isDefault":true,"isActive":true},{"id":"ml-500","name":"500 ml","unit":"litre","multiplier":0.5,"price":5000,"isDefault":false,"isActive":true}]'::jsonb, '[]'::jsonb)
  on conflict (id) do update set
    tenant_id=excluded.tenant_id, name=excluded.name, sku=excluded.sku, barcode=excluded.barcode, category_id=excluded.category_id,
    supplier_id=excluded.supplier_id, description=excluded.description, buying_price=excluded.buying_price, selling_price=excluded.selling_price,
    vat_percent=excluded.vat_percent, minimum_stock=excluded.minimum_stock, is_active=excluded.is_active, base_unit=excluded.base_unit,
    selling_units=excluded.selling_units, purchase_units=excluded.purchase_units;

  insert into public.branch_stock (id, tenant_id, product_id, branch_id, quantity, last_updated, selling_price, buying_price) values
    ('demo-bs-1', biz, 'demo-prod-rice', b1, 120, nowts, 4500, 3500),
    ('demo-bs-2', biz, 'demo-prod-sugar', b1, 80, nowts, 4000, 3000),
    ('demo-bs-3', biz, 'demo-prod-soda', b1, 200, nowts, 2000, 1200),
    ('demo-bs-4', biz, 'demo-prod-soap', b1, 90, nowts, 3000, 1800),
    ('demo-bs-5', biz, 'demo-prod-oil', b1, 45, nowts, 9500, 7000),
    ('demo-bs-6', biz, 'demo-prod-rice', b2, 60, nowts, 4600, 3550),
    ('demo-bs-7', biz, 'demo-prod-soda', b2, 140, nowts, 2100, 1250),
    ('demo-bs-8', biz, 'demo-prod-soap', b2, 55, nowts, 3200, 1850)
  on conflict (id) do update set
    tenant_id=excluded.tenant_id, product_id=excluded.product_id, branch_id=excluded.branch_id, quantity=excluded.quantity,
    last_updated=excluded.last_updated, selling_price=excluded.selling_price, buying_price=excluded.buying_price;

  insert into public.stock_movements (id, tenant_id, product_id, branch_id, movement_type, quantity, reference_id, reason, user_id, created_at) values
    ('demo-sm-1', biz, 'demo-prod-rice', b1, 'stock_in', 120, 'demo-sa-1', 'Initial stock', admin_id, nowts - interval '5 days'),
    ('demo-sm-2', biz, 'demo-prod-sugar', b1, 'stock_in', 80, 'demo-sa-1', 'Initial stock', admin_id, nowts - interval '5 days'),
    ('demo-sm-3', biz, 'demo-prod-soda', b1, 'sale', -2, 'demo-sale-1', 'POS sale', cashier_id, nowts - interval '1 day'),
    ('demo-sm-4', biz, 'demo-prod-rice', b1, 'sale', -0.5, 'demo-sale-2', 'POS sale (Half KG)', cashier_id, nowts - interval '10 hours')
  on conflict (id) do update set tenant_id=excluded.tenant_id, product_id=excluded.product_id, branch_id=excluded.branch_id,
    movement_type=excluded.movement_type, quantity=excluded.quantity, reference_id=excluded.reference_id, reason=excluded.reason,
    user_id=excluded.user_id, created_at=excluded.created_at;

  insert into public.sales (id, tenant_id, invoice_number, branch_id, customer_id, user_id, subtotal, total_discount, total_vat, total_amount, amount_paid, balance, payment_method, profit, created_at, is_returned, idempotency_key, notes)
  values
    ('demo-sale-1', biz, 'DEMO-INV-0001', b1, 'demo-cus-1', cashier_id, 4000, 0, 0, 4000, 4000, 0, 'cash', 1600, nowts - interval '1 day', false, 'demo-sale-1', 'Demo cash sale'),
    ('demo-sale-2', biz, 'DEMO-INV-0002', b1, 'demo-cus-2', cashier_id, 2300, 0, 0, 2300, 0, 2300, 'credit', 550, nowts - interval '10 hours', false, 'demo-sale-2', 'Demo credit sale (Half KG rice)')
  on conflict (id) do update set tenant_id=excluded.tenant_id, invoice_number=excluded.invoice_number, branch_id=excluded.branch_id,
    customer_id=excluded.customer_id, user_id=excluded.user_id, subtotal=excluded.subtotal, total_discount=excluded.total_discount,
    total_vat=excluded.total_vat, total_amount=excluded.total_amount, amount_paid=excluded.amount_paid, balance=excluded.balance,
    payment_method=excluded.payment_method, profit=excluded.profit, created_at=excluded.created_at, notes=excluded.notes;

  insert into public.sale_items (id, tenant_id, sale_id, product_id, quantity, unit_price, discount, vat_amount, total, unit_label, base_quantity, base_unit, conversion_factor, returned_qty) values
    ('demo-si-1', biz, 'demo-sale-1', 'demo-prod-soda', 2, 2000, 0, 0, 4000, 'Bottle', 2, 'piece', 1, 0),
    ('demo-si-2', biz, 'demo-sale-2', 'demo-prod-rice', 0.5, 2300, 0, 0, 2300, 'Half KG', 0.5, 'kg', 0.5, 0)
  on conflict (id) do update set tenant_id=excluded.tenant_id, sale_id=excluded.sale_id, product_id=excluded.product_id, quantity=excluded.quantity,
    unit_price=excluded.unit_price, discount=excluded.discount, vat_amount=excluded.vat_amount, total=excluded.total,
    unit_label=excluded.unit_label, base_quantity=excluded.base_quantity, base_unit=excluded.base_unit, conversion_factor=excluded.conversion_factor;

  insert into public.expenses (id, tenant_id, branch_id, category, description, amount, date, recorded_by, created_at) values
    ('demo-exp-1', biz, b1, 'Utilities', 'Electricity tokens', 50000, to_char(nowts - interval '2 days','YYYY-MM-DD'), admin_id, nowts - interval '2 days'),
    ('demo-exp-2', biz, b2, 'Transport', 'Delivery fuel', 35000, to_char(nowts - interval '1 day','YYYY-MM-DD'), manager_id, nowts - interval '1 day')
  on conflict (id) do update set tenant_id=excluded.tenant_id, branch_id=excluded.branch_id, category=excluded.category,
    description=excluded.description, amount=excluded.amount, date=excluded.date, recorded_by=excluded.recorded_by;

  insert into public.credit_sales (id, tenant_id, sale_id, customer_id, branch_id, total_amount, amount_paid, balance, due_date, status, created_at, updated_at) values
    ('demo-credit-1', biz, 'demo-sale-2', 'demo-cus-2', b1, 2300, 0, 2300, to_char(nowts + interval '7 days','YYYY-MM-DD'), 'pending', nowts - interval '10 hours', nowts)
  on conflict (id) do update set tenant_id=excluded.tenant_id, sale_id=excluded.sale_id, customer_id=excluded.customer_id, branch_id=excluded.branch_id,
    total_amount=excluded.total_amount, amount_paid=excluded.amount_paid, balance=excluded.balance, due_date=excluded.due_date, status=excluded.status, updated_at=excluded.updated_at;

  insert into public.stock_requests (id, tenant_id, request_number, branch_id, requested_by, total_cost, status, notes, approved_by, approved_at, created_at, updated_at)
  values
    ('demo-sr-1', biz, 'DEMO-SR-0001', b2, manager_id, 140000, 'approved', 'Restock for Nakawa', admin_id, to_char(nowts - interval '1 day','YYYY-MM-DD"T"HH24:MI:SS"Z"'), nowts - interval '2 days', nowts - interval '1 day'),
    ('demo-sr-2', biz, 'DEMO-SR-0002', b2, manager_id, 60000, 'pending', 'Need soap and soda', null, null, nowts - interval '3 hours', nowts - interval '3 hours')
  on conflict (id) do update set tenant_id=excluded.tenant_id, request_number=excluded.request_number, branch_id=excluded.branch_id,
    requested_by=excluded.requested_by, total_cost=excluded.total_cost, status=excluded.status, notes=excluded.notes,
    approved_by=excluded.approved_by, approved_at=excluded.approved_at, updated_at=excluded.updated_at;

  insert into public.stock_request_items (id, tenant_id, request_id, product_id, requested_quantity, approved_quantity, unit_cost, total_cost) values
    ('demo-sri-1', biz, 'demo-sr-1', 'demo-prod-rice', 40, 40, 3500, 140000),
    ('demo-sri-2', biz, 'demo-sr-2', 'demo-prod-soap', 20, null, 1800, 36000),
    ('demo-sri-3', biz, 'demo-sr-2', 'demo-prod-soda', 12, null, 1200, 14400)
  on conflict (id) do update set tenant_id=excluded.tenant_id, request_id=excluded.request_id, product_id=excluded.product_id,
    requested_quantity=excluded.requested_quantity, approved_quantity=excluded.approved_quantity, unit_cost=excluded.unit_cost, total_cost=excluded.total_cost;

  insert into public.stock_transfers (id, tenant_id, from_branch_id, to_branch_id, status, notes, created_by, created_at, completed_at)
  values ('demo-tr-1', biz, b1, b2, 'completed', 'Transfer to Nakawa', admin_id, nowts - interval '1 day', nowts - interval '20 hours')
  on conflict (id) do update set tenant_id=excluded.tenant_id, from_branch_id=excluded.from_branch_id,
    to_branch_id=excluded.to_branch_id, status=excluded.status, notes=excluded.notes, created_by=excluded.created_by,
    completed_at=excluded.completed_at;

  insert into public.transfer_items (id, tenant_id, transfer_id, product_id, quantity, received_quantity) values
    ('demo-tri-1', biz, 'demo-tr-1', 'demo-prod-soda', 24, 24)
  on conflict (id) do update set tenant_id=excluded.tenant_id, transfer_id=excluded.transfer_id, product_id=excluded.product_id, quantity=excluded.quantity, received_quantity=excluded.received_quantity;

  insert into public.quick_sale_buttons (id, tenant_id, label, items, color, branch_scope, is_active, created_by, created_at) values
    ('demo-qsb-1', biz, 'Soda', '[{"productId":"demo-prod-soda","qty":1}]'::jsonb, 'emerald', 'all', true, admin_id, nowts - interval '5 days'),
    ('demo-qsb-2', biz, 'Half KG Rice', '[{"productId":"demo-prod-rice","qty":0.5,"unitLabel":"Half KG"}]'::jsonb, 'amber', b1, true, admin_id, nowts - interval '5 days')
  on conflict (id) do update set tenant_id=excluded.tenant_id, label=excluded.label, items=excluded.items, color=excluded.color,
    branch_scope=excluded.branch_scope, is_active=excluded.is_active;

  insert into public.cash_credits (id, tenant_id, reference, branch_id, recipient_name, type, reason, amount, amount_repaid, balance, status, date, recorded_by, created_at, updated_at)
  values ('demo-cc-1', biz, 'DEMO-CC-0001', b1, 'Delivery Rider', 'advance', 'Fuel advance', 30000, 10000, 20000, 'outstanding', to_char(nowts - interval '2 days','YYYY-MM-DD'), admin_id, nowts - interval '2 days', nowts - interval '1 day')
  on conflict (id) do update set tenant_id=excluded.tenant_id, reference=excluded.reference, branch_id=excluded.branch_id,
    recipient_name=excluded.recipient_name, amount=excluded.amount, amount_repaid=excluded.amount_repaid, balance=excluded.balance, status=excluded.status, updated_at=excluded.updated_at;

  insert into public.cash_credit_repayments (id, tenant_id, cash_credit_id, amount, date, note, recorded_by)
  values ('demo-ccr-1', biz, 'demo-cc-1', 10000, to_char(nowts - interval '1 day','YYYY-MM-DD'), 'Partial repayment', admin_id)
  on conflict (id) do update set tenant_id=excluded.tenant_id, cash_credit_id=excluded.cash_credit_id, amount=excluded.amount, date=excluded.date, note=excluded.note;

  insert into public.account_balances (id, tenant_id, branch_id, opening_balance, total_sales, total_expenses, total_received, current_balance, last_updated)
  values ('demo-bal-1', biz, b1, 500000, 6300, 50000, 4000, 454000, nowts)
  on conflict (id) do update set tenant_id=excluded.tenant_id, branch_id=excluded.branch_id, opening_balance=excluded.opening_balance,
    total_sales=excluded.total_sales, total_expenses=excluded.total_expenses, total_received=excluded.total_received,
    current_balance=excluded.current_balance, last_updated=excluded.last_updated;

  insert into public.capitals (id, tenant_id, branch_id, initial_capital, additional_capital, total_capital, stock_value, cash_in_hand, last_updated)
  values ('demo-cap-1', biz, b1, 500000, 0, 500000, 0, 500000, nowts)
  on conflict (id) do update set tenant_id=excluded.tenant_id, branch_id=excluded.branch_id, initial_capital=excluded.initial_capital,
    additional_capital=excluded.additional_capital, total_capital=excluded.total_capital, stock_value=excluded.stock_value,
    cash_in_hand=excluded.cash_in_hand, last_updated=excluded.last_updated;

  insert into public.audit_logs (id, tenant_id, action, module, description, user_id, branch_id, created_at, metadata) values
    ('demo-audit-1', biz, 'seed_demo', 'system', 'Demo data seeded for testing', admin_id, b1, nowts, '{"demo":true}'::jsonb),
    ('demo-audit-2', biz, 'create_sale', 'sales', 'Created DEMO-INV-0001', cashier_id, b1, nowts - interval '1 day', '{"invoice":"DEMO-INV-0001"}'::jsonb)
  on conflict (id) do update set tenant_id=excluded.tenant_id, action=excluded.action, module=excluded.module, description=excluded.description, user_id=excluded.user_id, branch_id=excluded.branch_id, metadata=excluded.metadata;

  insert into public.notifications (id, tenant_id, type, title, message, branch_id, is_read, created_at) values
    ('demo-notif-1', biz, 'low_stock', 'Low Stock Alert', 'Cooking Oil 1L is below threshold in Main Branch', b1, false, nowts - interval '2 hours'),
    ('demo-notif-2', biz, 'sale', 'New Sale', 'DEMO-INV-0002 recorded (credit)', b1, false, nowts - interval '10 hours')
  on conflict (id) do update set tenant_id=excluded.tenant_id, type=excluded.type, title=excluded.title, message=excluded.message, branch_id=excluded.branch_id, is_read=excluded.is_read;

  insert into public.system_settings (id, tenant_id, business_name, business_address, business_phone, business_email, tax_rate, currency, low_stock_threshold, receipt_footer, logo_url)
  values ('settings-demo-fresh-mart', biz, 'Demo Fresh Mart', 'Kampala, Uganda', '0700000001', 'demo1@metrocare.demo', 0, 'UGX', 10, 'Thank you for shopping with Demo Fresh Mart', '')
  on conflict (id) do update set
    tenant_id=excluded.tenant_id, business_name=excluded.business_name, business_address=excluded.business_address,
    business_phone=excluded.business_phone, business_email=excluded.business_email, currency=excluded.currency,
    low_stock_threshold=excluded.low_stock_threshold, receipt_footer=excluded.receipt_footer;

  update public.subscriptions
    set plan_id = coalesce(old_plan, 'small'),
        status = coalesce(old_status, 'trial'),
        current_period_end = old_period_end,
        trial_ends_at = old_trial_end,
        updated_at = now()
  where business_id = biz;
end $$;

commit;
