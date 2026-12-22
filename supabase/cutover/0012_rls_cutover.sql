-- =====================================================================
-- 0012 CUT-OVER: replace the open-access policies with tenant isolation.
--
-- !!  DO NOT RUN until BOTH of these are true:                          !!
-- !!   1. 0009-0011 are applied and app.migrate_legacy_users() was run   !!
-- !!   2. the new web + mobile builds (Supabase Auth login) are live     !!
-- Running it earlier locks the old app out (that is its purpose).
--
-- Single transaction: either everything switches or nothing does.
-- Rollback: supabase/rollback/0012_rollback_open_access.sql (emergency only).
-- =====================================================================
begin;

-- 0) Safety gates -----------------------------------------------------
do $$
declare n int;
begin
  select count(*) into n from public.users where is_active and auth_user_id is null;
  if n > 0 then raise exception 'ABORT: % active users have no login yet. Run app.migrate_legacy_users() first.', n; end if;
  select count(*) into n from public.business_memberships where role = 'owner';
  if n = 0 then raise exception 'ABORT: no business owner exists.'; end if;
end $$;

-- 1) Remove the legacy password material. Hashes stay only in your backup. -----------
update public.users set password_hash = '!', security_answer_hash = null, security_question = null;

-- 2) Remove every open policy and every anonymous grant ----------------------
do $$
declare r record;
begin
  -- tables created by 0013 carry their own (already correct) policies
  for r in select schemaname, tablename, policyname from pg_policies where schemaname = 'public'
           -- tables added after this cutover was first written carry their own (already correct)
           -- policies too; add any new self-policed table here so a later cutover run never wipes it.
           and tablename not in ('product_costs','sale_profits','sale_payments','platform_settings','subscription_requests',
                                  'sale_item_costs','product_barcodes') loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;

-- 3) Policy generator ---------------------------------------------------
-- kinds:  master  = every member reads, write needs a permission
--         branch  = rows have a branch_id; access per branch
--         child   = rows belong to a parent row that must itself be visible
--         ledger  = branch-scoped, insert-only
create or replace procedure app.rls_table(
  p_table text, p_kind text, p_branch_col text default null,
  p_write_perm text default null, p_read_perm text default null,
  p_delete_perm text default null, p_parent text default null, p_parent_fk text default null,
  p_allow_update boolean default true, p_allow_delete boolean default true)
language plpgsql as $$
declare
  read_cond text; write_cond text; del_cond text;
  pol text := 'rls_' || p_table;
  perm_w text := case when p_write_perm is null then 'true' else format('app.has_perm(tenant_id, %L)', p_write_perm) end;
  perm_d text := case when coalesce(p_delete_perm, p_write_perm) is null then 'true'
                      else format('app.has_perm(tenant_id, %L)', coalesce(p_delete_perm, p_write_perm)) end;
begin
  execute format('alter table public.%I enable row level security', p_table);

  if p_kind = 'master' then
    read_cond  := 'app.is_member(tenant_id)';
    write_cond := format('app.tenant_writable(tenant_id) and %s', perm_w);
  elsif p_kind in ('branch','ledger') then
    read_cond  := case when p_branch_col = 'branch_id_nullable'
                    then '(app.is_member(tenant_id) and (branch_id is null or app.can_branch(tenant_id, branch_id)))'
                    else format('app.can_branch(tenant_id, %I)', p_branch_col) end;
    if p_read_perm is not null then read_cond := format('(%s and app.has_perm(tenant_id, %L))', read_cond, p_read_perm); end if;
    write_cond := format('app.tenant_writable(tenant_id) and %s and %s',
                    case when p_branch_col = 'branch_id_nullable'
                      then '(branch_id is null and app.is_member(tenant_id) or app.can_branch(tenant_id, branch_id))'
                      else format('app.can_branch(tenant_id, %I)', p_branch_col) end, perm_w);
  elsif p_kind = 'child' then
    read_cond  := format('exists (select 1 from public.%I p where p.id = %I and p.tenant_id = %I.tenant_id)', p_parent, p_parent_fk, p_table);
    write_cond := format('app.tenant_writable(tenant_id) and exists (select 1 from public.%I p where p.id = %I and p.tenant_id = %I.tenant_id)', p_parent, p_parent_fk, p_table) ||
                  case when p_write_perm is null then '' else format(' and app.has_perm(tenant_id, %L)', p_write_perm) end;
  else raise exception 'unknown kind %', p_kind; end if;

  del_cond := replace(write_cond, perm_w, perm_d);

  -- read access also for an owner-approved, time-limited, read-only support session
  execute format('create policy %I on public.%I for select to authenticated using (%s or app.support_read(tenant_id))', pol || '_sel', p_table, read_cond);
  execute format('create policy %I on public.%I for insert to authenticated with check (%s)', pol || '_ins', p_table, write_cond);
  if p_kind <> 'ledger' and p_allow_update then
    execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)', pol || '_upd', p_table, write_cond, write_cond);
  end if;
  if p_kind <> 'ledger' and p_allow_delete then
    execute format('create policy %I on public.%I for delete to authenticated using (%s)', pol || '_del', p_table, del_cond);
  end if;
end $$;

-- master data: every member reads, writing needs the matching permission
call app.rls_table('branches',          'master', null, 'branches.manage');
call app.rls_table('categories',        'master', null, 'categories.manage');
call app.rls_table('suppliers',         'master', null, 'suppliers.manage');
call app.rls_table('customers',         'master', null, 'customers.manage');
call app.rls_table('products',          'master', null, 'products.manage');
call app.rls_table('quick_sale_buttons','master', null, 'settings.manage');
call app.rls_table('system_settings',   'master', null, 'settings.manage');
call app.rls_table('users',             'master', null, 'users.manage');

-- operational rows: branch-scoped
call app.rls_table('branch_stock',      'branch', 'branch_id');
call app.rls_table('sales',             'branch', 'branch_id', null, null, 'sales.delete');
call app.rls_table('sale_returns',      'branch', 'branch_id', null, null, 'sales.delete');
call app.rls_table('credit_sales',      'branch', 'branch_id', null, null, 'credit.manage');
call app.rls_table('account_balances',  'branch', 'branch_id');
call app.rls_table('capitals',          'branch', 'branch_id', 'capital.manage');
call app.rls_table('expenses',          'branch', 'branch_id', 'expenses.manage');
call app.rls_table('cash_credits',      'branch', 'branch_id', 'credit.manage');
call app.rls_table('stock_requests',    'branch', 'branch_id', null, null, 'stock.approve');
call app.rls_table('stock_additions',   'branch', 'branch_id', null, null, 'stock.manage');
call app.rls_table('notifications',     'branch', 'branch_id_nullable', null, null, 'notifications.delete');
call app.rls_table('stock_movements',   'ledger', 'branch_id');                  -- insert-only
call app.rls_table('audit_logs',        'ledger', 'branch_id_nullable', null, 'audit.view');  -- insert-only, read needs audit.view

-- children follow their parent row
call app.rls_table('sale_items',            'child', null, null, null, null, 'sales', 'sale_id');
call app.rls_table('return_items',          'child', null, null, null, null, 'sale_returns', 'return_id');
call app.rls_table('transfer_items',        'child', null, null, null, null, 'stock_transfers', 'transfer_id');
call app.rls_table('stock_request_items',   'child', null, null, null, null, 'stock_requests', 'request_id');
call app.rls_table('cash_credit_repayments','child', null, 'credit.manage', null, null, 'cash_credits', 'cash_credit_id');

-- transfers touch two branches: visible/changeable if you can access either end, and need stock.transfer
alter table public.stock_transfers enable row level security;
create policy rls_stock_transfers_sel on public.stock_transfers for select to authenticated
  using (app.can_branch(tenant_id, from_branch_id) or app.can_branch(tenant_id, to_branch_id) or app.support_read(tenant_id));
create policy rls_stock_transfers_ins on public.stock_transfers for insert to authenticated
  with check (app.tenant_writable(tenant_id) and app.has_perm(tenant_id, 'stock.transfer')
              and (app.can_branch(tenant_id, from_branch_id) or app.can_branch(tenant_id, to_branch_id)));
create policy rls_stock_transfers_upd on public.stock_transfers for update to authenticated
  using (app.tenant_writable(tenant_id) and app.has_perm(tenant_id, 'stock.transfer')
         and (app.can_branch(tenant_id, from_branch_id) or app.can_branch(tenant_id, to_branch_id)))
  with check (app.tenant_writable(tenant_id) and app.has_perm(tenant_id, 'stock.transfer')
              and (app.can_branch(tenant_id, from_branch_id) or app.can_branch(tenant_id, to_branch_id)));
create policy rls_stock_transfers_del on public.stock_transfers for delete to authenticated
  using (app.tenant_writable(tenant_id) and app.has_perm(tenant_id, 'stock.transfer'));

-- users table: only the owner may modify an owner's row (admins cannot touch it)
drop policy rls_users_upd on public.users;
drop policy rls_users_del on public.users;
create policy rls_users_upd on public.users for update to authenticated
  using (app.tenant_writable(tenant_id) and app.has_perm(tenant_id, 'users.manage')
         and (coalesce(tenant_role, '') <> 'owner' or app.is_owner(tenant_id)))
  with check (app.tenant_writable(tenant_id) and app.has_perm(tenant_id, 'users.manage'));
create policy rls_users_del on public.users for delete to authenticated
  using (app.tenant_writable(tenant_id) and app.has_perm(tenant_id, 'users.manage') and coalesce(tenant_role, '') <> 'owner');

-- 3b) Money and stock tables are written ONLY by the atomic RPCs (create_sale, return_sale, receive_stock,
--     adjust_stock, complete_transfer). Browsers can read them but can no longer edit quantities or history.
revoke insert, update, delete on public.sales, public.sale_items, public.stock_movements, public.sale_returns, public.return_items from authenticated;
revoke insert, update, delete on public.branch_stock from authenticated;   -- quantity AND prices change only through RPCs (adjust_stock, set_branch_prices, ...)
revoke all on public.invoice_counters, public.idempotency_keys from anon, authenticated;
revoke all on public.product_costs, public.sale_profits, public.sale_payments from anon;
-- the tenant side edits its business profile, never its own status/plan/limits
revoke update on public.businesses from authenticated;
grant update (name, business_type, phone, address, email, logo_url, country, currency, timezone, language, date_format) on public.businesses to authenticated;
revoke insert, update, delete on public.subscriptions, public.subscription_plans, public.subscription_payments from authenticated;  -- platform RPCs only
revoke all on public.registration_log from anon, authenticated;
revoke insert, update, delete on public.sale_profits, public.sale_payments from authenticated;

-- 3c) Cost secrecy: copy cost/profit into the permission-controlled tables, then blank the legacy columns
--     that every member could read.
select app.sync_costs_from_legacy();
update public.products set buying_price = 0 where buying_price <> 0;
update public.branch_stock set buying_price = null where buying_price is not null;
update public.sales set profit = 0 where profit <> 0;

-- 4) Tenancy tables ---------------------------------------------------------
create policy rls_businesses_sel on public.businesses for select to authenticated
  using (app.is_member(id) or app.is_platform_admin());
create policy rls_businesses_upd on public.businesses for update to authenticated
  using (app.has_perm(id, 'settings.manage')) with check (app.has_perm(id, 'settings.manage'));

create policy rls_memberships_sel on public.business_memberships for select to authenticated
  using (user_id = auth.uid() or app.has_perm(business_id, 'users.manage') or app.is_platform_admin());
-- membership rows are changed only through public.users (trigger) and the RPCs: no direct write policy.

create policy rls_plans_sel on public.subscription_plans for select to authenticated using (true);
create policy rls_plans_all on public.subscription_plans for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

create policy rls_subs_sel on public.subscriptions for select to authenticated
  using (app.is_member(business_id) or app.is_platform_admin());
create policy rls_subs_all on public.subscriptions for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

create policy rls_subpay_sel on public.subscription_payments for select to authenticated
  using (app.has_perm(business_id, 'settings.manage') or app.is_platform_admin());
create policy rls_subpay_all on public.subscription_payments for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

create policy rls_usage_sel on public.tenant_usage for select to authenticated
  using (app.is_member(business_id) or app.is_platform_admin());
create policy rls_invites_all on public.tenant_invitations for all to authenticated
  using (app.has_perm(business_id, 'users.manage')) with check (app.has_perm(business_id, 'users.manage'));
create policy rls_platform_admins_sel on public.platform_admins for select to authenticated using (user_id = auth.uid());
create policy rls_support_sel on public.support_access_grants for select to authenticated
  using (platform_admin_id = auth.uid() or app.is_owner(business_id));
-- Platform administrators get NO policy on tenant business tables except the read-only
-- support_read() window above, which only exists while an owner-approved grant is active.

-- 5) Storage: writes only into <tenant_id>/... folders by people who may manage products.
drop policy if exists "product images public read" on storage.objects;
drop policy if exists "product images anon upload" on storage.objects;
drop policy if exists "product images anon update" on storage.objects;
drop policy if exists "product images anon delete" on storage.objects;
create policy "product images public read" on storage.objects for select using (bucket_id = 'product-images');
create policy "product images tenant write" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
              and app.has_perm(((storage.foldername(name))[1])::uuid, 'products.manage'));
create policy "product images tenant update" on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
         and app.has_perm(((storage.foldername(name))[1])::uuid, 'products.manage'));
create policy "product images tenant delete" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
         and app.has_perm(((storage.foldername(name))[1])::uuid, 'products.manage'));

-- 6) Final check: every public table has RLS on and no policy is open ------------
do $$
declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity loop
    raise exception 'ABORT: table public.% has no RLS', r.relname;
  end loop;
  if exists (select 1 from pg_policies where schemaname = 'public' and (qual = 'true' and cmd <> 'SELECT')) then
    raise exception 'ABORT: an unrestricted write policy remains';
  end if;
end $$;

commit;
