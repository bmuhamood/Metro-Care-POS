-- =====================================================================
-- 0014 ONBOARDING, SUBSCRIPTIONS AND PLATFORM ADMINISTRATION
--  * register_business (anonymous self-registration, no email needed) / create_my_business (extra business)
--  * subscription lifecycle: trial -> active -> past_due -> expired/suspended/cancelled, derived from dates
--  * manual payment submission + platform verification (never faked as a gateway success)
--  * platform dashboard: MRR / ARR / churn / renewal rate / ARPU, with metadata only (no tenant business data)
-- Prices, limits, trial length, grace days and payment instructions are all DATA edited by platform admins.
-- =====================================================================

-- ---------- editable platform settings ----------
create table if not exists public.platform_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.platform_settings (key, value) values
  ('allow_registration', 'true'::jsonb),
  ('trial_days', '14'::jsonb),
  ('max_registrations_per_hour', '30'::jsonb),
  ('payment_instructions', '"Pay by MTN MoneyMo, Airtel Money or bank transfer, then submit the transaction reference here. Your plan is activated once the Metro Care team verifies the payment."'::jsonb),
  ('support_contact', '""'::jsonb)
on conflict (key) do nothing;
alter table public.platform_settings enable row level security;
drop policy if exists platform_settings_sel on public.platform_settings;
create policy platform_settings_sel on public.platform_settings for select to authenticated using (key in ('payment_instructions','support_contact','allow_registration','trial_days') or app.is_platform_admin());
drop policy if exists platform_settings_all on public.platform_settings;
create policy platform_settings_all on public.platform_settings for all to authenticated using (app.is_platform_admin()) with check (app.is_platform_admin());
grant select, insert, update, delete on public.platform_settings to authenticated;

create table if not exists public.registration_log (id bigserial primary key, login text, created_at timestamptz not null default now());
alter table public.registration_log enable row level security;
revoke all on public.registration_log from anon, authenticated;

alter table public.subscription_payments add column if not exists plan_id text references public.subscription_plans(id);
alter table public.subscription_payments add column if not exists months integer not null default 1 check (months between 1 and 24);
alter table public.subscription_payments add column if not exists submitted_by uuid references auth.users(id);
alter table public.subscription_payments add column if not exists decision_note text;

create table if not exists public.subscription_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('plan_change','cancel','support')),
  plan_id text references public.subscription_plans(id),
  note text,
  status text not null default 'open' check (status in ('open','done','dismissed')),
  requested_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  handled_by uuid references auth.users(id),
  handled_at timestamptz
);
alter table public.subscription_requests enable row level security;
drop policy if exists subreq_sel on public.subscription_requests;
create policy subreq_sel on public.subscription_requests for select to authenticated using (app.is_owner(business_id) or app.is_platform_admin());
grant select on public.subscription_requests to authenticated;

-- the tenant side may edit its business profile but never its own status/plan
revoke update on public.businesses from authenticated;
grant update (name, business_type, phone, address, email, logo_url, country, currency, timezone, language, date_format) on public.businesses to authenticated;
revoke insert, update, delete on public.subscriptions, public.subscription_plans, public.subscription_payments from authenticated;
grant select on public.subscriptions, public.subscription_plans, public.subscription_payments to authenticated;

-- ---------- status derived from dates (no cron needed for correctness) ----------
create or replace function app.effective_status(st text, trial_end timestamptz, period_end timestamptz, grace int) returns text
language sql immutable as $$
  select case
    when st in ('suspended','cancelled') then st
    when st = 'trial'  and trial_end is not null and trial_end < now() then case when trial_end + make_interval(days => grace) >= now() then 'past_due' else 'expired' end
    when st = 'active' and period_end is not null and period_end < now() then case when period_end + make_interval(days => grace) >= now() then 'past_due' else 'expired' end
    when st = 'past_due' and coalesce(period_end, trial_end) is not null and coalesce(period_end, trial_end) + make_interval(days => grace) < now() then 'expired'
    else st end $$;

-- persists the derived status (optional scheduled job; also run by the platform dashboard)
create or replace function app.refresh_subscription_statuses() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  with u as (
    update public.subscriptions s set status = app.effective_status(s.status, s.trial_ends_at, s.current_period_end, s.grace_days), updated_at = now()
    where s.status in ('trial','active','past_due') and app.effective_status(s.status, s.trial_ends_at, s.current_period_end, s.grace_days) <> s.status
    returning 1) select count(*) into n from u;
  return n;
end $$;
revoke all on function app.refresh_subscription_statuses() from public, anon, authenticated;

create or replace function public.my_businesses() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'business_id', b.id, 'name', b.name, 'slug', b.slug, 'logo_url', b.logo_url,
      'currency', b.currency, 'timezone', b.timezone, 'role', m.role, 'branch_ids', m.branch_ids,
      'permissions', m.permissions, 'is_default', m.is_default,
      'plan_id', s.plan_id, 'subscription_status', app.effective_status(s.status, s.trial_ends_at, s.current_period_end, s.grace_days),
      'period_end', coalesce(s.current_period_end, s.trial_ends_at),
      'writable', app.tenant_writable(b.id),
      'is_platform_admin', app.is_platform_admin()) order by m.is_default desc, b.name), '[]'::jsonb)
  from public.business_memberships m
  join public.businesses b on b.id = m.business_id and b.is_active
  left join public.subscriptions s on s.business_id = b.id and s.status in ('trial','active','past_due','suspended','expired','cancelled')
  where m.user_id = auth.uid() and m.is_active $$;

-- a platform admin who owns no business still needs to learn that they are one
create or replace function public.am_i_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$ select app.is_platform_admin() $$;

-- ---------- business creation core (used by registration, platform admin and the admin script) ----------
create or replace function app.create_business_core(
  p_name text, p_type text, p_phone text, p_address text, p_plan text, p_trial_days int, p_branch_name text,
  p_owner_uid uuid, p_owner_login text, p_first text, p_last text, p_slug text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, auth as $$
declare biz uuid := gen_random_uuid(); br text := 'branch-' || gen_random_uuid()::text; v_slug text; base text; n int := 0; lg text := app.normalize_login(p_owner_login);
begin
  if coalesce(trim(p_name), '') = '' then raise exception 'business name is required' using errcode = '22023'; end if;
  if not exists (select 1 from public.subscription_plans where id = p_plan and is_active) then raise exception 'unknown plan %', p_plan using errcode = '22023'; end if;
  base := coalesce(nullif(regexp_replace(lower(coalesce(p_slug, p_name)), '[^a-z0-9]+', '-', 'g'), ''), 'business');
  base := trim(both '-' from base); v_slug := base;
  while exists (select 1 from public.businesses b0 where b0.slug = v_slug) loop n := n + 1; v_slug := base || '-' || n; end loop;

  insert into public.businesses (id, name, slug, business_type, phone, address) values (biz, trim(p_name), v_slug, nullif(p_type, ''), nullif(p_phone, ''), nullif(p_address, ''));
  insert into public.subscriptions (business_id, plan_id, status, trial_ends_at, current_period_start, grace_days)
    values (biz, p_plan, 'trial', now() + make_interval(days => p_trial_days), now(), (select grace_days from public.subscription_plans where id = p_plan));
  insert into public.branches (id, tenant_id, name, is_active, created_at) values (br, biz, coalesce(nullif(trim(p_branch_name), ''), 'Main Branch'), true, now());
  insert into public.system_settings (id, tenant_id, business_name, business_phone, business_address, currency, tax_rate, low_stock_threshold, default_branch_id)
    values ('settings-' || biz::text, biz, trim(p_name), p_phone, p_address, 'UGX', 0, 10, br);
  insert into public.users (id, tenant_id, username, email, password_hash, first_name, last_name, role, tenant_role, branch_id, is_active, created_at, auth_user_id, phone, permissions)
    values ('user-' || gen_random_uuid()::text, biz, lg, '', '!', p_first, p_last, 'admin', 'owner', br, true, now(), p_owner_uid, case when lg ~ '^[0-9]+$' then lg end, '[]'::jsonb);
  update public.business_memberships set is_default = true
    where business_id = biz and user_id = p_owner_uid
      and not exists (select 1 from public.business_memberships m2 where m2.user_id = p_owner_uid and m2.is_default and m2.business_id <> biz);
  perform app._audit(biz, 'business_created', 'platform', 'Business created: ' || trim(p_name), br, null, jsonb_build_object('plan', p_plan));
  return jsonb_build_object('business_id', biz, 'slug', v_slug, 'branch_id', br, 'owner_login', lg, 'plan', p_plan);
end $$;
revoke all on function app.create_business_core(text,text,text,text,text,int,text,uuid,text,text,text,text) from public, anon, authenticated;

-- Anonymous self-registration. No email is needed: the owner signs in with the mobile number.
-- NOTE: the mobile number is not verified by SMS (needs an SMS provider). Abuse is limited by the hourly circuit breaker
-- below; add Supabase CAPTCHA (Auth settings) in front of this for production.
create or replace function public.register_business(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, auth as $$
declare lg text := app.normalize_login(p->>'owner_phone'); pw text := p->>'password'; uid uuid; res jsonb; cap int; recent int; trial int;
begin
  if coalesce((select (value)::text = 'true' from public.platform_settings where key = 'allow_registration'), false) is not true then
    raise exception 'Registration is currently closed. Please contact Metro Care.' using errcode = '42501'; end if;
  cap := coalesce((select (value)::text::int from public.platform_settings where key = 'max_registrations_per_hour'), 30);
  select count(*) into recent from public.registration_log where created_at > now() - interval '1 hour';
  if recent >= cap then raise exception 'Too many registrations right now. Please try again later.' using errcode = '53400'; end if;
  if lg !~ '^[0-9]{9,15}$' then raise exception 'Enter a valid mobile number' using errcode = '22023'; end if;
  if coalesce(length(pw), 0) < 4 then raise exception 'Password must be at least 4 characters' using errcode = '22023'; end if;
  if coalesce(trim(p->>'business_name'), '') = '' then raise exception 'Business name is required' using errcode = '22023'; end if;
  if exists (select 1 from auth.users where email = app.login_email(lg)) then
    raise exception 'This mobile number is already registered. Sign in instead.' using errcode = '23505'; end if;
  trial := coalesce((select (value)::text::int from public.platform_settings where key = 'trial_days'), 14);
  uid := app.create_auth_user(lg, pw);
  res := app.create_business_core(p->>'business_name', p->>'business_type', lg, p->>'address', 'small', trial, coalesce(p->>'branch_name', 'Main Branch'),
                                  uid, lg, coalesce(nullif(p->>'owner_first',''), 'Owner'), coalesce(p->>'owner_last',''));
  insert into public.registration_log (login) values (lg);
  return res;
end $$;

-- A signed-in person starts another business (their existing login becomes its owner).
create or replace function public.create_my_business(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, auth as $$
declare uid uuid := auth.uid(); lg text; first_n text; last_n text; trial int;
begin
  if uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
  select split_part(email, '@', 1) into lg from auth.users where id = uid;
  select first_name, last_name into first_n, last_n from public.users where auth_user_id = uid limit 1;
  trial := coalesce((select (value)::text::int from public.platform_settings where key = 'trial_days'), 14);
  return app.create_business_core(p->>'business_name', p->>'business_type', null, p->>'address', 'small', trial, coalesce(p->>'branch_name','Main Branch'),
                                  uid, lg, coalesce(first_n, 'Owner'), coalesce(last_n, ''));
end $$;

-- platform admin registers a customer's business (owner login + temporary password)
create or replace function public.platform_create_business(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, auth as $$
declare lg text := app.normalize_login(p->>'owner_phone'); uid uuid; plan text := coalesce(p->>'plan_id', 'small'); trial int := coalesce((p->>'trial_days')::int, 14);
begin
  if not app.is_platform_admin() then raise exception 'platform administrators only' using errcode = '42501'; end if;
  if lg = '' or coalesce(length(p->>'password'), 0) < 4 then raise exception 'owner mobile number and a password of 4+ characters are required' using errcode = '22023'; end if;
  select id into uid from auth.users where email = app.login_email(lg);
  if uid is null then uid := app.create_auth_user(lg, p->>'password'); end if;
  return app.create_business_core(p->>'business_name', p->>'business_type', lg, p->>'address', plan, trial, coalesce(p->>'branch_name','Main Branch'),
                                  uid, lg, coalesce(nullif(p->>'owner_first',''), 'Owner'), coalesce(p->>'owner_last',''));
end $$;

-- ---------- owner: subscription portal ----------
create or replace function public.my_subscription(p_business uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.subscriptions%rowtype; pl public.subscription_plans%rowtype; eff text; res jsonb;
begin
  if not app.is_member(p_business) then raise exception 'not a member of this business' using errcode = '42501'; end if;
  select * into s from public.subscriptions where business_id = p_business order by created_at desc limit 1;
  select * into pl from public.subscription_plans where id = s.plan_id;
  eff := app.effective_status(s.status, s.trial_ends_at, s.current_period_end, s.grace_days);
  res := jsonb_build_object(
    'planId', pl.id, 'planName', pl.name, 'price', pl.price_ugx, 'maxBranches', pl.max_branches, 'maxUsers', pl.max_users, 'features', pl.features,
    'status', eff, 'rawStatus', s.status, 'trialEndsAt', s.trial_ends_at, 'periodStart', s.current_period_start, 'periodEnd', s.current_period_end,
    'nextRenewal', coalesce(s.current_period_end, s.trial_ends_at), 'graceDays', s.grace_days,
    'graceEndsAt', coalesce(s.current_period_end, s.trial_ends_at) + make_interval(days => s.grace_days),
    'writable', app.tenant_writable(p_business),
    'usage', jsonb_build_object('branches', (select count(*) from public.branches where tenant_id = p_business and coalesce(is_active, true)),
                                'users', (select count(*) from public.business_memberships where business_id = p_business and is_active),
                                'products', (select count(*) from public.products where tenant_id = p_business)),
    'outstanding', case when eff in ('past_due','expired') then pl.price_ugx else 0 end,
    'plans', (select coalesce(jsonb_agg(to_jsonb(x) order by x.sort_order), '[]'::jsonb) from (select id, name, price_ugx, max_branches, max_users, features, sort_order from public.subscription_plans where is_active) x),
    'instructions', (select value from public.platform_settings where key = 'payment_instructions'),
    'support', (select value from public.platform_settings where key = 'support_contact'));
  if app.is_owner(p_business) or app.has_perm(p_business, 'settings.manage') then
    res := res || jsonb_build_object('payments', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'method', method, 'reference', reference, 'status', status,
          'planId', plan_id, 'months', months, 'paidAt', paid_at, 'periodStart', period_start, 'periodEnd', period_end, 'createdAt', created_at, 'note', decision_note) order by created_at desc), '[]'::jsonb)
          from public.subscription_payments where business_id = p_business));
  end if;
  return res;
end $$;

-- Payment submission works even when the subscription is suspended/expired (that is when people need to pay).
create or replace function public.submit_subscription_payment(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare biz uuid := (p->>'business_id')::uuid; plan text := p->>'plan_id'; months int := coalesce((p->>'months')::int, 1);
        pl public.subscription_plans%rowtype; sid uuid; pid uuid; key text := nullif(p->>'client_ref','');
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if not (app.is_owner(biz) or app.has_perm(biz, 'settings.manage')) then raise exception 'only the business owner can submit subscription payments' using errcode = '42501'; end if;
  if key is not null then select id into pid from public.subscription_payments where idempotency_key = key and business_id = biz; if pid is not null then return jsonb_build_object('paymentId', pid, 'duplicate', true); end if; end if;
  select * into pl from public.subscription_plans where id = plan and is_active;
  if not found then raise exception 'unknown plan' using errcode = '22023'; end if;
  if months < 1 or months > 24 then raise exception 'months must be between 1 and 24' using errcode = '22023'; end if;
  if coalesce(trim(p->>'reference'), '') = '' then raise exception 'enter the transaction reference' using errcode = '22023'; end if;
  if p->>'method' not in ('cash','mtn_momo','airtel_money','bank_transfer','card','other') then raise exception 'unknown payment method' using errcode = '22023'; end if;
  select id into sid from public.subscriptions where business_id = biz order by created_at desc limit 1;
  insert into public.subscription_payments (business_id, subscription_id, amount, method, reference, status, paid_at, plan_id, months, submitted_by, idempotency_key)
    values (biz, sid, coalesce((p->>'amount')::numeric, pl.price_ugx * months), p->>'method', trim(p->>'reference'), 'pending', coalesce((p->>'paid_at')::timestamptz, now()), plan, months, auth.uid(), key)
    returning id into pid;
  return jsonb_build_object('paymentId', pid, 'expected', pl.price_ugx * months, 'duplicate', false);
end $$;

create or replace function public.request_plan_change(p_business uuid, p_plan text, p_note text default null, p_kind text default 'plan_change') returns uuid
language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  if not (app.is_owner(p_business) or app.has_perm(p_business, 'settings.manage')) then raise exception 'only the business owner can do this' using errcode = '42501'; end if;
  if p_kind not in ('plan_change','cancel','support') then raise exception 'invalid request kind' using errcode = '22023'; end if;
  insert into public.subscription_requests (business_id, kind, plan_id, note, requested_by) values (p_business, p_kind, nullif(p_plan,''), p_note, auth.uid()) returning id into rid;
  return rid;
end $$;

-- ---------- platform administration ----------
create or replace function app._platform_only() returns void language plpgsql stable security definer set search_path = public as $$
begin if not app.is_platform_admin() then raise exception 'platform administrators only' using errcode = '42501'; end if; end $$;

create or replace function public.platform_verify_payment(p_payment uuid, p_approve boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pay public.subscription_payments%rowtype; s public.subscriptions%rowtype; start_at timestamptz; end_at timestamptz;
begin
  perform app._platform_only();
  select * into pay from public.subscription_payments where id = p_payment for update;
  if not found then raise exception 'payment not found' using errcode = '22023'; end if;
  if pay.status <> 'pending' then raise exception 'payment was already %', pay.status using errcode = '22023'; end if;
  if not p_approve then
    update public.subscription_payments set status = 'rejected', verified_by = auth.uid(), verified_at = now(), decision_note = p_note where id = p_payment;
    return jsonb_build_object('status', 'rejected');
  end if;
  select * into s from public.subscriptions where business_id = pay.business_id order by created_at desc limit 1 for update;
  -- extend from the later of now and the current end, so paying early never loses days
  start_at := greatest(now(), coalesce(case when s.status = 'active' then s.current_period_end end, now()));
  end_at := start_at + make_interval(months => pay.months);
  update public.subscriptions set plan_id = coalesce(pay.plan_id, plan_id), status = 'active', current_period_start = start_at, current_period_end = end_at,
         grace_days = (select grace_days from public.subscription_plans where id = coalesce(pay.plan_id, s.plan_id)), cancelled_at = null, updated_at = now()
    where id = s.id;
  update public.subscription_payments set status = 'verified', verified_by = auth.uid(), verified_at = now(), period_start = start_at, period_end = end_at, decision_note = p_note where id = p_payment;
  perform app._audit(pay.business_id, 'subscription_payment_verified', 'subscription', 'Payment ' || pay.amount || ' verified; active until ' || end_at::date, null, null, jsonb_build_object('payment_id', p_payment));
  return jsonb_build_object('status', 'verified', 'periodEnd', end_at);
end $$;

-- manual administration: activate / suspend / cancel / change plan / extend
create or replace function public.platform_set_subscription(p_business uuid, p_status text default null, p_plan text default null,
                                                           p_period_end timestamptz default null, p_grace_days int default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.subscriptions%rowtype;
begin
  perform app._platform_only();
  if p_status is not null and p_status not in ('trial','active','past_due','suspended','cancelled','expired') then raise exception 'invalid status' using errcode = '22023'; end if;
  select * into s from public.subscriptions where business_id = p_business order by created_at desc limit 1 for update;
  if not found then raise exception 'business has no subscription' using errcode = '22023'; end if;
  update public.subscriptions set status = coalesce(p_status, status), plan_id = coalesce(p_plan, plan_id),
         current_period_end = coalesce(p_period_end, current_period_end),
         current_period_start = case when p_status = 'active' and current_period_start is null then now() else current_period_start end,
         grace_days = coalesce(p_grace_days, grace_days),
         cancelled_at = case when p_status = 'cancelled' then now() when p_status in ('active','trial') then null else cancelled_at end, updated_at = now()
    where id = s.id;
  perform app._audit(p_business, 'subscription_changed', 'subscription', coalesce(p_note, 'changed by platform'), null, null, jsonb_build_object('status', p_status, 'plan', p_plan, 'period_end', p_period_end));
  return jsonb_build_object('ok', true);
end $$;

-- plans are data: price, limits, features and grace days are edited here, never in frontend code
create or replace function public.platform_save_plan(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app._platform_only();
  if coalesce(p->>'id','') !~ '^[a-z0-9_-]{2,30}$' then raise exception 'plan id must be 2-30 lowercase letters, digits, - or _' using errcode = '22023'; end if;
  insert into public.subscription_plans (id, name, price_ugx, max_branches, max_users, features, grace_days, is_active, sort_order)
  values (p->>'id', coalesce(p->>'name', p->>'id'), coalesce((p->>'price_ugx')::numeric, 0), nullif(p->>'max_branches','')::int, nullif(p->>'max_users','')::int,
          coalesce(p->'features', '{}'::jsonb), coalesce((p->>'grace_days')::int, 7), coalesce((p->>'is_active')::boolean, true), coalesce((p->>'sort_order')::int, 0))
  on conflict (id) do update set name = excluded.name, price_ugx = excluded.price_ugx, max_branches = excluded.max_branches, max_users = excluded.max_users,
    features = excluded.features, grace_days = excluded.grace_days, is_active = excluded.is_active, sort_order = excluded.sort_order;
end $$;
grant execute on function public.platform_save_plan(jsonb) to authenticated;
revoke execute on function public.platform_save_plan(jsonb) from anon, public;

create or replace function public.platform_handle_request(p_request uuid, p_done boolean) returns void
language plpgsql security definer set search_path = public as $$
begin perform app._platform_only();
  update public.subscription_requests set status = case when p_done then 'done' else 'dismissed' end, handled_by = auth.uid(), handled_at = now() where id = p_request; end $$;

create or replace function public.platform_set_setting(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin perform app._platform_only();
  insert into public.platform_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value, updated_at = now(); end $$;

-- business list: contact + plan + status + usage COUNTS only (never sales/products/customers content)
create or replace function public.platform_list_businesses() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app._platform_only();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', b.id, 'name', b.name, 'slug', b.slug, 'type', b.business_type, 'phone', b.phone, 'address', b.address, 'registeredAt', b.created_at, 'isActive', b.is_active,
      'owner', (select jsonb_build_object('name', trim(coalesce(u.first_name,'') || ' ' || coalesce(u.last_name,'')), 'login', u.username) from public.users u where u.tenant_id = b.id and u.tenant_role = 'owner' limit 1),
      'planId', s.plan_id, 'planName', pl.name, 'price', pl.price_ugx, 'rawStatus', s.status,
      'status', app.effective_status(s.status, s.trial_ends_at, s.current_period_end, s.grace_days),
      'trialEndsAt', s.trial_ends_at, 'periodEnd', s.current_period_end, 'graceDays', s.grace_days,
      'paid', exists (select 1 from public.subscription_payments sp where sp.business_id = b.id and sp.status = 'verified'),
      'usage', jsonb_build_object('branches', (select count(*) from public.branches x where x.tenant_id = b.id),
                                  'users', (select count(*) from public.business_memberships m where m.business_id = b.id and m.is_active),
                                  'products', (select count(*) from public.products x where x.tenant_id = b.id),
                                  'sales30d', (select count(*) from public.sales x where x.tenant_id = b.id and x.created_at > now() - interval '30 days')))
      order by b.created_at desc)
    from public.businesses b
    left join lateral (select * from public.subscriptions x where x.business_id = b.id order by created_at desc limit 1) s on true
    left join public.subscription_plans pl on pl.id = s.plan_id), '[]'::jsonb);
end $$;

create or replace function public.platform_list_payments(p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app._platform_only();
  return coalesce((select jsonb_agg(jsonb_build_object('id', sp.id, 'businessId', sp.business_id, 'business', b.name, 'amount', sp.amount, 'method', sp.method, 'reference', sp.reference,
      'status', sp.status, 'planId', sp.plan_id, 'months', sp.months, 'paidAt', sp.paid_at, 'createdAt', sp.created_at, 'verifiedAt', sp.verified_at, 'note', sp.decision_note,
      'expected', coalesce(pl.price_ugx, 0) * sp.months) order by sp.created_at desc)
    from public.subscription_payments sp join public.businesses b on b.id = sp.business_id left join public.subscription_plans pl on pl.id = sp.plan_id
    where p_status is null or sp.status = p_status), '[]'::jsonb);
end $$;

create or replace function public.platform_list_requests() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app._platform_only();
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'businessId', r.business_id, 'business', b.name, 'kind', r.kind, 'planId', r.plan_id, 'note', r.note, 'status', r.status, 'createdAt', r.created_at) order by r.created_at desc)
    from public.subscription_requests r join public.businesses b on b.id = r.business_id), '[]'::jsonb);
end $$;

-- MRR counts only ACTIVE subscriptions that have at least one verified payment (grandfathered/unpaid accounts are excluded).
create or replace function public.platform_overview() returns jsonb
language plpgsql security definer set search_path = public as $$
declare mrr numeric; paying int; total int; res jsonb; active_start int; churned int; renew_due int; renewed int; new30 int; pend_n int; pend_amt numeric;
begin
  perform app._platform_only();
  perform app.refresh_subscription_statuses();
  select coalesce(sum(pl.price_ugx), 0), count(*) into mrr, paying
    from public.subscriptions s join public.subscription_plans pl on pl.id = s.plan_id
    where s.status = 'active' and exists (select 1 from public.subscription_payments sp where sp.business_id = s.business_id and sp.status = 'verified');
  select count(*) into total from public.businesses;
  select count(*) into new30 from public.businesses where created_at > now() - interval '30 days';
  select count(*) into churned from public.subscriptions where status in ('cancelled','expired','suspended') and updated_at > now() - interval '30 days'
     and exists (select 1 from public.subscription_payments sp where sp.business_id = subscriptions.business_id and sp.status = 'verified');
  active_start := paying + churned;
  select count(distinct business_id) into renewed from public.subscription_payments sp where sp.status = 'verified' and sp.verified_at > now() - interval '30 days'
     and exists (select 1 from public.subscription_payments o where o.business_id = sp.business_id and o.status = 'verified' and o.verified_at < sp.verified_at);
  renew_due := renewed + churned;
  select count(*), coalesce(sum(amount), 0) into pend_n, pend_amt from public.subscription_payments where status = 'pending';
  res := jsonb_build_object(
    'businesses', total, 'newLast30Days', new30,
    'byStatus', (select coalesce(jsonb_object_agg(st, c), '{}'::jsonb) from (select app.effective_status(status, trial_ends_at, current_period_end, grace_days) st, count(*) c from public.subscriptions group by 1) x),
    'mrr', mrr, 'arr', mrr * 12, 'payingBusinesses', paying, 'arpu', case when paying > 0 then round(mrr / paying, 0) else 0 end,
    'churnRate', case when active_start > 0 then round(100.0 * churned / active_start, 1) else 0 end,
    'renewalRate', case when renew_due > 0 then round(100.0 * renewed / renew_due, 1) else null end,
    'pendingPayments', pend_n, 'pendingAmount', pend_amt,
    'overdue', (select count(*) from public.subscriptions where app.effective_status(status, trial_ends_at, current_period_end, grace_days) in ('past_due','expired')),
    'openRequests', (select count(*) from public.subscription_requests where status = 'open'),
    'monthlyRevenue', (select coalesce(jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'), 'collected', (select coalesce(sum(amount), 0) from public.subscription_payments sp where sp.status = 'verified' and date_trunc('month', sp.verified_at) = m))
                                      order by m), '[]'::jsonb) from generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') m));
  return res;
end $$;

create or replace function public.registration_open() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (value)::text = 'true' from public.platform_settings where key = 'allow_registration'), false) $$;
grant execute on function public.registration_open() to anon, authenticated;

-- ---------- grants ----------
grant execute on function public.register_business(jsonb) to anon, authenticated;
revoke execute on function public.create_my_business(jsonb), public.am_i_platform_admin(), public.my_subscription(uuid), public.submit_subscription_payment(jsonb),
      public.request_plan_change(uuid,text,text,text), public.platform_verify_payment(uuid,boolean,text), public.platform_set_subscription(uuid,text,text,timestamptz,int,text),
      public.platform_handle_request(uuid,boolean), public.platform_set_setting(text,jsonb), public.platform_list_businesses(), public.platform_list_payments(text),
      public.platform_list_requests(), public.platform_overview(), public.platform_create_business(jsonb), public.my_businesses() from public;
grant execute on function public.create_my_business(jsonb), public.am_i_platform_admin(), public.my_subscription(uuid), public.submit_subscription_payment(jsonb),
      public.request_plan_change(uuid,text,text,text), public.platform_verify_payment(uuid,boolean,text), public.platform_set_subscription(uuid,text,text,timestamptz,int,text),
      public.platform_handle_request(uuid,boolean), public.platform_set_setting(text,jsonb), public.platform_list_businesses(), public.platform_list_payments(text),
      public.platform_list_requests(), public.platform_overview(), public.platform_create_business(jsonb), public.my_businesses() to authenticated;
revoke execute on function public.create_my_business(jsonb), public.am_i_platform_admin(), public.my_subscription(uuid), public.submit_subscription_payment(jsonb),
      public.request_plan_change(uuid,text,text,text), public.platform_verify_payment(uuid,boolean,text), public.platform_set_subscription(uuid,text,text,timestamptz,int,text),
      public.platform_handle_request(uuid,boolean), public.platform_set_setting(text,jsonb), public.platform_list_businesses(), public.platform_list_payments(text),
      public.platform_list_requests(), public.platform_overview(), public.platform_create_business(jsonb), public.my_businesses() from anon;
revoke all on function app._platform_only() from public, anon, authenticated;
