-- Test-only: two more businesses created the way the platform would (privileged).
do $$
declare abc uuid; sm uuid; ua uuid; us uuid; pa uuid;
begin
  insert into businesses (name, slug) values ('ABC Pharmacy','abc-pharmacy') returning id into abc;
  insert into subscriptions (business_id, plan_id, status, current_period_end, grace_days) values (abc,'medium','active', now() + interval '30 days', 7);
  insert into businesses (name, slug) values ('Tiny Shop','tiny-shop') returning id into sm;
  insert into subscriptions (business_id, plan_id, status, current_period_end, grace_days) values (sm,'small','active', now() + interval '30 days', 7);

  insert into branches (id,tenant_id,name,created_at) values ('abc-b1',abc,'Kampala',now()),('abc-b2',abc,'Entebbe',now());
  insert into products (id,tenant_id,name,sku,created_at) values ('abc-p1',abc,'Panadol','SKU-1',now()),('abc-p2',abc,'Cough Syrup','SKU-2',now());
  insert into branch_stock (id,tenant_id,product_id,branch_id,quantity,last_updated) values ('abc-bs1',abc,'abc-p1','abc-b1',40,now());
  insert into sales (id,tenant_id,invoice_number,branch_id,total_amount,payment_method,created_at) values
    ('abc-s1',abc,'INV-1','abc-b1',5000,'cash',now()),('abc-s2',abc,'INV-2','abc-b2',6000,'cash',now());
  insert into branches (id,tenant_id,name,created_at) values ('tiny-b1',sm,'Main',now());

  -- owners / staff (users.* rows get memberships through the sync trigger)
  ua := app.create_auth_user('0771000001','pass1');
  insert into users (id,tenant_id,username,password_hash,first_name,role,tenant_role,created_at,auth_user_id) values ('abc-owner',abc,'0771000001','!','Olive','admin','owner',now(),ua);
  us := app.create_auth_user('0772000002','pass2');
  insert into users (id,tenant_id,username,password_hash,first_name,role,tenant_role,created_at,auth_user_id) values ('tiny-owner',sm,'0772000002','!','Tom','admin','owner',now(),us);
  pa := app.create_auth_user('0700999999','plat1');
  insert into platform_admins (user_id) values (pa);
end $$;
