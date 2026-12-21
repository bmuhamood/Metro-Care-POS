-- =====================================================================
-- ADMIN SCRIPT - create a business (tenant) with its owner login.
-- Run in the Supabase SQL editor (role postgres). NOT a migration; run it as often as you need.
-- Registration from the app comes in a later stage; until then this is how a business is added.
--
-- 1) Run the whole file once (it only defines functions).
-- 2) Then run the "EXAMPLES" section at the bottom, editing the values.
-- =====================================================================

create or replace function app.admin_create_business(
  p_name text, p_slug text, p_owner_login text, p_owner_password text,
  p_owner_first text, p_owner_last text,
  p_plan text default 'small', p_trial_days int default 14,
  p_phone text default null, p_address text default null,
  p_branch_name text default 'Main Branch', p_make_platform_admin boolean default false)
returns jsonb language plpgsql security definer set search_path = public, extensions, auth as $$
declare uid uuid; res jsonb; lg text := app.normalize_login(p_owner_login);
begin
  if not app.is_privileged() then raise exception 'admin script only (run as postgres in the SQL editor)' using errcode = '42501'; end if;
  select id into uid from auth.users where email = app.login_email(lg);
  if uid is null then uid := app.create_auth_user(lg, p_owner_password); end if;
  res := app.create_business_core(p_name, null, p_phone, p_address, p_plan, p_trial_days, p_branch_name, uid, lg, p_owner_first, p_owner_last, p_slug);
  if p_make_platform_admin then insert into public.platform_admins (user_id) values (uid) on conflict do nothing; end if;
  return res || jsonb_build_object('platform_admin', p_make_platform_admin);
end $$;
revoke all on function app.admin_create_business(text,text,text,text,text,text,text,int,text,text,text,boolean) from public, anon, authenticated;

-- =====================================================================
-- EXAMPLES  (edit, then run ONE at a time)
-- =====================================================================
-- A) You, the Metro Care POS app owner: a "Metro Care POS" business you can log into and test everything,
--    and you are also a platform admin. Choose your own mobile number and password.
-- select app.admin_create_business(
--   'Metro Care POS', 'metro-care-pos', '0700000000', 'CHANGE-ME', 'Bbosa', 'Muhamood',
--   'large', 365, null, null, 'Main Branch', true);
--
-- B) Another customer business (its owner logs in with their own number):
-- select app.admin_create_business(
--   'Mukasa General Shop', 'mukasa-general', '0771234567', '1234', 'Joseph', 'Mukasa',
--   'small', 14, '0771234567', 'Masaka Road, Kampala');
