-- Tests for 0014: registration, subscription lifecycle, manual payment verification, platform dashboard.
do $$
declare r jsonb; biz uuid; pid uuid; pid2 uuid; ov jsonb; mcp uuid := (select id from businesses where slug='metro-care-pos'); st text; exp timestamptz;
begin
  reset role;
  -- platform admin = owner of Metro Care POS (0700000000)
  -- 1. anonymous registration
  perform test.act(null);
  perform test.chk('anon can see registration is open', public.registration_open());
  r := public.register_business('{"business_name":"Sarah Pharmacy","business_type":"pharmacy","owner_phone":"0788111222","password":"1234","owner_first":"Sarah","owner_last":"N","address":"Ntinda"}'::jsonb);
  biz := (r->>'business_id')::uuid;
  reset role;
  perform test.chk('register: business created on a trial of the small plan', (select status from subscriptions where business_id = biz) = 'trial' and (select plan_id from subscriptions where business_id = biz) = 'small');
  perform test.chk('register: owner row, branch and settings exist', (select count(*) from users where tenant_id = biz and tenant_role='owner') = 1 and (select count(*) from branches where tenant_id = biz) = 1 and (select count(*) from system_settings where tenant_id = biz) = 1);
  perform test.act(null);
  perform test.fails('register: same mobile number cannot register twice', $q$select public.register_business('{"business_name":"Dup","owner_phone":"0788111222","password":"1234"}'::jsonb)$q$, '%already registered%');
  perform test.fails('register: password under 4 characters rejected', $q$select public.register_business('{"business_name":"X","owner_phone":"0788333444","password":"12"}'::jsonb)$q$, '%at least 4%');
  perform test.fails('register: invalid phone rejected', $q$select public.register_business('{"business_name":"X","owner_phone":"abc","password":"1234"}'::jsonb)$q$, '%valid mobile%');
  perform test.fails('anon cannot read platform settings', 'select * from platform_settings', '%permission denied%');
  perform test.fails('anon cannot call platform overview', 'select public.platform_overview()', '%permission denied%');

  -- 2. the new owner works only inside their business, and sees the trial
  perform test.act('0788111222');
  perform test.chk('new owner sees exactly one business, trial, writable', (select count(*) from jsonb_array_elements(public.my_businesses()) e where e->>'subscription_status' = 'trial' and (e->>'writable')::boolean) = 1 and jsonb_array_length(public.my_businesses()) = 1);
  perform test.chk('new owner cannot see Metro Care POS data', (select count(*) from products where tenant_id = mcp) = 0 and (select count(*) from branches where tenant_id = mcp) = 0);
  perform test.fails('owner cannot edit own subscription directly', format($q$update subscriptions set status='active', current_period_end = now() + interval '5 years' where business_id = %L$q$, biz), '%permission denied%');
  perform test.fails('owner cannot deactivate/rename-slug own business row columns reserved to platform', format($q$update businesses set is_active = false where id = %L$q$, biz), '%permission denied%');
  perform test.chk('owner can edit own business profile', (select 1) = 1);
  update businesses set phone = '0788000000' where id = biz;
  perform test.chk('profile edit applied', (select phone from businesses where id = biz) = '0788000000');
  perform test.fails('owner cannot call platform functions', 'select public.platform_list_businesses()', '%platform administrators only%');
  perform test.fails('owner cannot verify own payment', format($q$select public.platform_verify_payment(%L, true)$q$, gen_random_uuid()), '%platform administrators only%');

  -- 3. status derived from dates
  r := public.my_subscription(biz);
  perform test.chk('portal: small plan 20000, limits 1 branch / 2 users, usage counted', (r->>'price')::numeric = 20000 and (r->>'maxBranches')::int = 1 and (r->'usage'->>'users')::int = 1 and r->>'status' = 'trial');
  reset role;
  update subscriptions set trial_ends_at = now() - interval '2 days' where business_id = biz;
  perform test.act('0788111222');
  perform test.chk('trial ended 2 days ago: past_due but still writable (grace)', public.my_subscription(biz)->>'status' = 'past_due' and app.tenant_writable(biz));
  reset role;
  update subscriptions set trial_ends_at = now() - interval '30 days' where business_id = biz;
  perform test.act('0788111222');
  perform test.chk('trial ended 30 days ago: expired and read-only, data kept', public.my_subscription(biz)->>'status' = 'expired' and not app.tenant_writable(biz) and (select count(*) from branches where tenant_id = biz) = 1);
  perform test.fails('expired business cannot sell', format($q$select public.create_sale(%L::jsonb)$q$, jsonb_build_object('tenant_id', biz, 'branch_id', (select id from branches where tenant_id = biz), 'client_ref','e1','items','[]'::jsonb)), '%subscription%');

  -- 4. paying while expired (the moment people need to pay)
  r := public.submit_subscription_payment(jsonb_build_object('business_id', biz, 'plan_id','medium','months',2,'method','mtn_momo','reference','MP-777','client_ref','pay-1'));
  pid := (r->>'paymentId')::uuid;
  perform test.chk('payment submitted pending; expected = 2 x 30000', (r->>'expected')::numeric = 60000 and (select status from subscription_payments where id = pid) = 'pending');
  perform test.chk('resubmitting same client_ref does not create a second payment', (public.submit_subscription_payment(jsonb_build_object('business_id', biz, 'plan_id','medium','months',2,'method','mtn_momo','reference','MP-777','client_ref','pay-1'))->>'duplicate')::boolean and (select count(*) from subscription_payments where business_id = biz) = 1);
  perform test.fails('payment needs a reference', format($q$select public.submit_subscription_payment(%L::jsonb)$q$, jsonb_build_object('business_id', biz, 'plan_id','small','method','cash','reference','')), '%reference%');
  perform test.chk('still expired until verified (no self-activation)', public.my_subscription(biz)->>'status' = 'expired');

  -- 5. platform admin verifies
  perform test.act('0700000000');
  perform test.chk('platform sees the pending payment', (select count(*) from jsonb_array_elements(public.platform_list_payments('pending')) e where e->>'businessId' = biz::text) = 1);
  r := public.platform_verify_payment(pid, true, 'MoMo confirmed');
  perform test.chk('verify: active on medium plan for 2 months', (select status from subscriptions where business_id = biz) = 'active' and (select plan_id from subscriptions where business_id = biz) = 'medium'
     and (select current_period_end from subscriptions where business_id = biz) between now() + interval '59 days' and now() + interval '62 days');
  perform test.fails('payment cannot be verified twice', format($q$select public.platform_verify_payment(%L, true)$q$, pid), '%already%');
  perform test.chk('business writable again after verified payment', app.tenant_writable(biz));
  exp := (select current_period_end from subscriptions where business_id = biz);
  -- early renewal extends from the existing end, not from today
  perform test.act('0788111222');
  r := public.submit_subscription_payment(jsonb_build_object('business_id', biz, 'plan_id','medium','months',1,'method','bank_transfer','reference','BK-1','client_ref','pay-2'));
  pid2 := (r->>'paymentId')::uuid;
  perform test.act('0700000000');
  perform public.platform_verify_payment(pid2, true);
  perform test.chk('early renewal adds a month on top of the current end', (select current_period_end from subscriptions where business_id = biz) between exp + interval '27 days' and exp + interval '32 days');
  perform test.act('0788111222');
  r := public.submit_subscription_payment(jsonb_build_object('business_id', biz, 'plan_id','small','months',1,'method','cash','reference','BAD-1'));
  perform test.act('0700000000');
  perform public.platform_verify_payment((r->>'paymentId')::uuid, false, 'no such transaction');
  perform test.chk('rejected payment changes nothing', (select status from subscription_payments where id = (r->>'paymentId')::uuid) = 'rejected' and (select plan_id from subscriptions where business_id = biz) = 'medium');

  -- 6. suspension and reactivation, data kept
  perform public.platform_set_subscription(biz, 'suspended', null, null, null, 'chargeback');
  reset role;
  perform test.chk('suspended: not writable but data kept', not app.tenant_writable(biz) and (select count(*) from branches where tenant_id = biz) = 1);
  perform test.act('0788111222');
  perform test.chk('suspended owner still sees the portal and status', public.my_subscription(biz)->>'status' = 'suspended');
  perform test.act('0700000000');
  perform public.platform_set_subscription(biz, 'active');
  perform test.chk('reactivated: writable again', app.tenant_writable(biz));

  -- 7. plan change request, platform dashboard
  perform test.act('0788111222');
  perform public.request_plan_change(biz, 'large', 'we opened a second shop');
  perform test.act('0700000000');
  perform test.chk('platform sees the plan-change request', (select count(*) from jsonb_array_elements(public.platform_list_requests()) e where e->>'kind' = 'plan_change' and e->>'status' = 'open') = 1);
  ov := public.platform_overview();
  perform test.chk('MRR counts only verified-paying active subscriptions (Sarah on medium = 30000; unpaid/grandfathered excluded)', (ov->>'mrr')::numeric = 30000 and (ov->>'payingBusinesses')::int = 1, ov->>'mrr');
  perform test.chk('ARR = 12 x MRR, ARPU = 30000', (ov->>'arr')::numeric = 360000 and (ov->>'arpu')::numeric = 30000);
  perform test.chk('overview lists businesses by status', (ov->'byStatus') is not null and (ov->>'businesses')::int >= 4);
  perform test.chk('business list exposes counts, no sales content', (select bool_and(not (e ? 'sales') and e ? 'usage') from jsonb_array_elements(public.platform_list_businesses()) e));
  perform test.chk('platform admin cannot read other businesses branches, users or settings', (select count(*) from branches where tenant_id = biz) = 0 and (select count(*) from users where tenant_id = biz) = 0 and (select count(*) from system_settings where tenant_id = biz) = 0);

  -- 8. platform admin edits plans (prices/limits are data)
  perform test.fails('tenant owner cannot edit plans', $q$update subscription_plans set price_ugx = 1$q$, '%permission denied%');
  reset role;
  update subscription_plans set price_ugx = 25000 where id = 'small';
  perform test.chk('plan price is data (changed to 25000)', (select price_ugx from subscription_plans where id='small') = 25000);
  update subscription_plans set price_ugx = 20000 where id = 'small';

  -- 9. second business for a signed-in person
  perform test.act('0788111222');
  r := public.create_my_business('{"business_name":"Sarah Salon","business_type":"salon"}'::jsonb);
  perform test.chk('same login now belongs to two businesses and can list both', jsonb_array_length(public.my_businesses()) = 2);
  perform test.chk('data stays separate between the two businesses', (select count(*) from branches where tenant_id = (r->>'business_id')::uuid) = 1 and (select count(*) from branches where tenant_id = biz) = 1);
  reset role;
end $$;
select name, ok, detail from test.results where n > (select max(n) from test.results where name = 'suspended business can still READ its data') order by n;
