
-- Creates real Supabase Auth logins for Demo Fresh Mart demo users.
-- Idempotent: fixed UUIDs + ON CONFLICT updates.
-- Login username format: 0700000099 (07xx); app converts to 256700000099@login.metrocare.com.

begin;
create extension if not exists pgcrypto;

do $$
declare
  biz uuid := '11111111-1111-4111-8111-111111111111';
  b1 text := 'demo-branch-main';
  b2 text := 'demo-branch-nakawa';
  pw text := 'Demo@12345';
  old_plan text; old_status text; old_period_end timestamptz; old_trial_end timestamptz;
begin
  -- Temporarily lift user limit during seeding (restored at end)
  select plan_id,status,current_period_end,trial_ends_at into old_plan,old_status,old_period_end,old_trial_end
  from public.subscriptions where business_id=biz limit 1;
  update public.subscriptions set plan_id='large', status='active', updated_at=now() where business_id=biz;
  -- 1) Supabase Auth users
  insert into auth.users (id, aud, role, email, email_confirmed_at, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    ('d0000000-0000-4000-8000-000000000001','authenticated','authenticated','256700000099@login.metrocare.com',now(),crypt(pw,gen_salt('bf',10)),'{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now()),
    ('d0000000-0000-4000-8000-000000000002','authenticated','authenticated','256700000098@login.metrocare.com',now(),crypt(pw,gen_salt('bf',10)),'{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now()),
    ('d0000000-0000-4000-8000-000000000003','authenticated','authenticated','256700000097@login.metrocare.com',now(),crypt(pw,gen_salt('bf',10)),'{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now())
  on conflict (id) do update set
    email=excluded.email, email_confirmed_at=coalesce(auth.users.email_confirmed_at,now()),
    encrypted_password=excluded.encrypted_password, updated_at=now();

  -- 2) Auth identities (email/password provider)
  insert into auth.identities (user_id, provider_id, provider, identity_data, created_at, updated_at)
  values
    ('d0000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000001','email','{"email":"256700000099@login.metrocare.com","email_verified":true,"phone_verified":false,"sub":"d0000000-0000-4000-8000-000000000001"}'::jsonb,now(),now()),
    ('d0000000-0000-4000-8000-000000000002','d0000000-0000-4000-8000-000000000002','email','{"email":"256700000098@login.metrocare.com","email_verified":true,"phone_verified":false,"sub":"d0000000-0000-4000-8000-000000000002"}'::jsonb,now(),now()),
    ('d0000000-0000-4000-8000-000000000003','d0000000-0000-4000-8000-000000000003','email','{"email":"256700000097@login.metrocare.com","email_verified":true,"phone_verified":false,"sub":"d0000000-0000-4000-8000-000000000003"}'::jsonb,now(),now())
  on conflict (provider_id, provider) do update set
    identity_data=excluded.identity_data, updated_at=now();

  -- 3) Link existing app user rows to the Auth users
  update public.users
    set auth_user_id='d0000000-0000-4000-8000-000000000001',
        username='256700000099',
        email='demo_admin@demo.local',
        role='admin',
        tenant_role='admin',
        branch_id=b1,
        is_active=true
  where id='demo-user-admin';

  update public.users
    set auth_user_id='d0000000-0000-4000-8000-000000000002',
        username='256700000098',
        email='demo_manager@demo.local',
        role='manager',
        tenant_role='branch_manager',
        branch_id=b2,
        is_active=true
  where id='demo-user-manager';

  update public.users
    set auth_user_id='d0000000-0000-4000-8000-000000000003',
        username='256700000097',
        email='demo_cashier@demo.local',
        role='cashier',
        tenant_role='cashier',
        branch_id=b1,
        is_active=true
  where id='demo-user-cashier';

  -- 4) Business memberships (required by my_businesses() RPC)
  insert into public.business_memberships (business_id, user_id, role, branch_ids, permissions, is_active, is_default)
  values
    (biz,'d0000000-0000-4000-8000-000000000001','owner',array[b1,b2],'{}'::text[],true,true),
    (biz,'d0000000-0000-4000-8000-000000000002','branch_manager',array[b2],'{}'::text[],true,false),
    (biz,'d0000000-0000-4000-8000-000000000003','cashier',array[b1],'{}'::text[],true,false)
  on conflict (business_id, user_id) do update set
    role=excluded.role, branch_ids=excluded.branch_ids, is_active=excluded.is_active, is_default=excluded.is_default;

  -- Restore original plan/status
  update public.subscriptions
    set plan_id=coalesce(old_plan,'small'), status=coalesce(old_status,'trial'),
        current_period_end=old_period_end, trial_ends_at=old_trial_end, updated_at=now()
  where business_id=biz;
end $$;

commit;
