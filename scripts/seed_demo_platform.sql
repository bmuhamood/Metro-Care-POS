
-- Demo/QA seed for Platform Admin (idempotent-ish, safe to re-run).
begin;

-- Ensure platform admin mapping exists for known super admin auth user (if present).
insert into public.platform_admins(user_id)
select id from auth.users where email in ('superadmin@users.metrocare.local','admin@jjfresh.local')
on conflict do nothing;

-- Plans (supports both uuid-id and text-id schemas; upsert by code when present).
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='subscription_plans' and column_name='code') then
    insert into public.subscription_plans (id, code, name, price_ugx, billing_period, max_branches, max_users, features, is_active)
    values
      (gen_random_uuid(), 'small', 'Small', 50000, 'monthly', 1, 3, '{"label":"Starter","support":"WhatsApp"}'::jsonb, true),
      (gen_random_uuid(), 'medium', 'Medium', 100000, 'monthly', 3, 10, '{"label":"Growing","support":"Priority"}'::jsonb, true),
      (gen_random_uuid(), 'large', 'Large', 200000, 'monthly', null, null, '{"label":"Unlimited","support":"Dedicated"}'::jsonb, true)
    on conflict (code) do update set
      name=excluded.name, price_ugx=excluded.price_ugx, max_branches=excluded.max_branches,
      max_users=excluded.max_users, features=excluded.features, is_active=true;
  else
    insert into public.subscription_plans (id, name, price_ugx, max_branches, max_users, features, grace_days, is_active, sort_order)
    values
      ('small','Small',50000,1,3,'{"label":"Starter"}'::jsonb,7,true,1),
      ('medium','Medium',100000,3,10,'{"label":"Growing"}'::jsonb,7,true,2),
      ('large','Large',200000,null,null,'{"label":"Unlimited"}'::jsonb,14,true,3)
    on conflict (id) do update set
      name=excluded.name, price_ugx=excluded.price_ugx, max_branches=excluded.max_branches,
      max_users=excluded.max_users, features=excluded.features, is_active=true;
  end if;
end $$;

-- Demo businesses
insert into public.businesses (id, name, slug, business_type, phone, email, address, country, currency, timezone, is_active)
values
  ('11111111-1111-4111-8111-111111111111','Demo Fresh Mart','demo-fresh-mart','Retail','0700000001','demo1@metrocare.demo','Kampala, Uganda','Uganda','UGX','Africa/Kampala',true),
  ('22222222-2222-4222-8222-222222222222','Demo Agro Supplies','demo-agro-supplies','Agro','0700000002','demo2@metrocare.demo','Mukono, Uganda','Uganda','UGX','Africa/Kampala',true),
  ('33333333-3333-4333-8333-333333333333','Demo Hardware Point','demo-hardware-point','Hardware','0700000003','demo3@metrocare.demo','Mbarara, Uganda','Uganda','UGX','Africa/Kampala',true)
on conflict (id) do update set
  name=excluded.name, slug=excluded.slug, business_type=excluded.business_type, phone=excluded.phone,
  email=excluded.email, address=excluded.address, country=excluded.country, currency=excluded.currency,
  timezone=excluded.timezone, is_active=excluded.is_active;

-- Backfill tenant_id where this DB uses both columns.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='businesses' and column_name='tenant_id') then
    execute 'update public.businesses set tenant_id = id where tenant_id is null';
  end if;
end $$;

-- Business settings rows (only where table exists in this schema)
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema='public' and table_name='business_settings') then
    insert into public.business_settings (business_id, business_name, business_address, business_phone, business_email, currency, timezone, tax_rate, low_stock_threshold)
    values
      ('11111111-1111-4111-8111-111111111111','Demo Fresh Mart','Kampala, Uganda','0700000001','demo1@metrocare.demo','UGX','Africa/Kampala',0,10),
      ('22222222-2222-4222-8222-222222222222','Demo Agro Supplies','Mukono, Uganda','0700000002','demo2@metrocare.demo','UGX','Africa/Kampala',0,10),
      ('33333333-3333-4333-8333-333333333333','Demo Hardware Point','Mbarara, Uganda','0700000003','demo3@metrocare.demo','UGX','Africa/Kampala',0,10)
    on conflict (business_id) do update set
      business_name=excluded.business_name, business_address=excluded.business_address,
      business_phone=excluded.business_phone, business_email=excluded.business_email,
      currency=excluded.currency, timezone=excluded.timezone;
  end if;
end $$;

-- Subscriptions (one per demo business)
-- Use plan IDs from subscription_plans by code if available.
do $$
declare small_id text; medium_id text; large_id text;
begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='subscription_plans' and column_name='code') then
    select id::text into small_id from public.subscription_plans where code='small' limit 1;
    select id::text into medium_id from public.subscription_plans where code='medium' limit 1;
    select id::text into large_id from public.subscription_plans where code='large' limit 1;
  else
    small_id:='small'; medium_id:='medium'; large_id:='large';
  end if;

  delete from public.subscriptions where business_id in ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333');

  insert into public.subscriptions (business_id, plan_id, status, trial_ends_at, current_period_start, current_period_end, grace_days, updated_at)
  values
    ('11111111-1111-4111-8111-111111111111', small_id, 'trial', now()+interval '14 days', now(), now()+interval '14 days', 7, now()),
    ('22222222-2222-4222-8222-222222222222', medium_id, 'active', null, now()-interval '10 days', now()+interval '20 days', 7, now()),
    ('33333333-3333-4333-8333-333333333333', large_id, 'past_due', null, now()-interval '40 days', now()-interval '2 days', 7, now());

  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='subscriptions' and column_name='tenant_id') then
    update public.subscriptions set tenant_id = business_id where tenant_id is null and business_id in ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333');
  end if;
end $$;

-- Demo subscription payments
insert into public.subscription_payments (id, business_id, amount, currency, method, reference, status, paid_at, period_start, period_end, notes, created_at)
values
  ('aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1','22222222-2222-4222-8222-222222222222',100000,'UGX','mtn_momo','MTN-DEMO-1001','verified',now()-interval '10 days',now()-interval '10 days',now()+interval '20 days','Demo verified payment',now()-interval '10 days'),
  ('aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2','33333333-3333-4333-8333-333333333333',200000,'UGX','bank_transfer','BANK-DEMO-2002','pending',now()-interval '1 day',now()-interval '1 day',now()+interval '29 days','Demo pending approval',now()-interval '1 day'),
  ('aaaaaaa3-aaaa-4aaa-8aaa-aaaaaaaaaaa3','11111111-1111-4111-8111-111111111111',50000,'UGX','cash','CASH-DEMO-3003','rejected',now()-interval '3 days',now()-interval '3 days',now()+interval '27 days','Demo failed payment',now()-interval '3 days')
on conflict (id) do update set
  status=excluded.status, notes=excluded.notes, amount=excluded.amount, reference=excluded.reference;

-- Demo subscription requests (admin queue)
insert into public.subscription_requests (id, business_id, kind, plan_id, note, status, requested_by, created_at)
values
  ('bbbbbbb1-bbbb-4bbb-8bbb-bbbbbbbbbbb1','11111111-1111-4111-8111-111111111111','plan_change','medium','Demo request: upgrade from Small to Medium','open',null,now()-interval '2 hours'),
  ('bbbbbbb2-bbbb-4bbb-8bbb-bbbbbbbbbbb2','33333333-3333-4333-8333-333333333333','support','large','Demo request: manual renewal after transfer','open',null,now()-interval '1 day')
on conflict (id) do update set status=excluded.status, note=excluded.note, kind=excluded.kind;

-- Platform settings
insert into public.platform_settings (key, value, updated_at)
values
  ('registration_open', '{"enabled": true}'::jsonb, now()),
  ('manual_payment_instructions', '{"mtn":"Dial *165# merchant demo","airtel":"Dial *185# merchant demo","bank":"Stanbic 0000000000 Metro Care Demo"}'::jsonb, now()),
  ('support_contacts', '{"whatsapp":"+256700000000","email":"support@metrocare.demo"}'::jsonb, now())
on conflict (key) do update set value=excluded.value, updated_at=now();

commit;
