create schema if not exists test;
create table if not exists test.results (n serial, name text, ok boolean, detail text);
truncate test.results;

-- run one scenario. mode: rows:N | dml:N | error | ok
create or replace function test.run(p_name text, p_login text, p_sql text, p_expect text) returns void
language plpgsql as $$
declare uid uuid; n bigint; err text; ok boolean := false; detail text := ''; kind text; want bigint;
begin
  reset role;
  if p_login is not null then
    select id into uid from auth.users where email = app.login_email(p_login);
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
    set role authenticated;
  else
    perform set_config('request.jwt.claims', '', false);
    set role anon;
  end if;
  kind := split_part(p_expect, ':', 1); want := nullif(split_part(p_expect, ':', 2), '')::bigint;
  begin
    if kind = 'rows' then execute format('select count(*) from (%s) q', p_sql) into n; ok := (n = want); detail := 'got ' || n;
    elsif kind = 'dml' then execute p_sql; get diagnostics n = row_count; ok := (n = want); detail := 'got ' || n;
    elsif kind = 'ok' then execute p_sql; ok := true;
    else execute p_sql; ok := false; detail := 'expected an error but it succeeded'; end if;
  exception when others then
    err := sqlerrm;
    if kind = 'error' then ok := true; detail := left(err, 80); else ok := false; detail := 'unexpected error: ' || left(err, 100); end if;
  end;
  reset role;
  insert into test.results (name, ok, detail) values (p_name, ok, detail);
end $$;
create or replace function test.check(p_name text, p_ok boolean, p_detail text default '') returns void
language sql as $$ insert into test.results (name, ok, detail) values (p_name, coalesce(p_ok,false), p_detail) $$;

select set_config('test.jj',   (select id::text from businesses where slug='jj-fresh'), false);
select set_config('test.abc',  (select id::text from businesses where slug='abc-pharmacy'), false);
select set_config('test.tiny', (select id::text from businesses where slug='tiny-shop'), false);
select set_config('test.pa',   (select user_id::text from platform_admins limit 1), false);

-- ===== A. anonymous =====
select test.run('anon cannot read products', null, 'select * from products', 'error');
select test.run('anon cannot read users (hashes)', null, 'select * from users', 'error');
select test.run('anon cannot write sales', null, $$insert into sales (id,tenant_id,invoice_number,branch_id,payment_method,created_at) values ('x',(select id from businesses limit 1),'X','branch-1','cash',now())$$, 'error');
select test.run('anon cannot read subscriptions', null, 'select * from subscriptions', 'error');

-- ===== B. tenant isolation (JJ Fresh admin 'admin' vs ABC owner 0771000001) =====
select test.run('JJ admin sees only JJ products (3)', 'admin', 'select * from products', 'rows:3');
select test.run('JJ admin sees only JJ sales (4)', 'admin', 'select * from sales', 'rows:4');
select test.run('JJ admin sees only JJ branches (2)', 'admin', 'select * from branches', 'rows:2');
select test.run('ABC owner sees only ABC products (2)', '0771000001', 'select * from products', 'rows:2');
select test.run('ABC owner sees only ABC sales (2)', '0771000001', 'select * from sales', 'rows:2');
select test.run('ABC owner sees no JJ sales', '0771000001', $$select * from sales where invoice_number='INV-4' and branch_id='branch-2'$$, 'rows:0');
select test.run('JJ admin cannot read ABC product by id', 'admin', $$select * from products where id='abc-p1'$$, 'rows:0');
select test.run('JJ admin cannot UPDATE ABC product', 'admin', $$update products set name='hacked' where id='abc-p1'$$, 'dml:0');
select test.run('JJ admin cannot UPDATE ABC stock', 'admin', $$update branch_stock set quantity=0 where id='abc-bs1'$$, 'error');
select test.run('JJ admin cannot DELETE ABC sale', 'admin', $$delete from sales where id='abc-s1'$$, 'error');
select test.run('JJ admin cannot insert a product into ABC tenant (forged tenant_id)', 'admin',
  $$insert into products (id,tenant_id,name,sku,created_at) values ('evil',current_setting('test.abc')::uuid,'Evil','E1',now())$$, 'error');
select test.run('JJ admin cannot see ABC users', 'admin', $$select * from users where tenant_id=current_setting('test.abc')::uuid$$, 'rows:0');
select test.run('JJ admin cannot read ABC business row', 'admin', $$select * from businesses where slug='abc-pharmacy'$$, 'rows:0');
select test.run('JJ admin cannot read ABC subscription', 'admin', $$select * from subscriptions where business_id=current_setting('test.abc')::uuid$$, 'rows:0');
select test.run('JJ admin cannot read ABC memberships', 'admin', $$select * from business_memberships where business_id=current_setting('test.abc')::uuid$$, 'rows:0');
-- composite FK: even with the right tenant, a sale cannot point at another tenant's branch
select test.run('sale cannot reference another tenant branch (composite FK)', 'admin',
  $$insert into sales (id,tenant_id,invoice_number,branch_id,payment_method,created_at) values ('bad',current_setting('test.jj')::uuid,'BAD-1','abc-b1','cash',now())$$, 'error');
select test.run('sale_item cannot reference another tenant product', 'admin',
  $$insert into sale_items (id,tenant_id,sale_id,product_id,quantity) values ('bad-si',current_setting('test.jj')::uuid,'s1','abc-p1',1)$$, 'error');
select test.run('same SKU allowed in two tenants', 'admin',
  $$insert into products (id,tenant_id,name,sku,created_at) values ('jj-dup',current_setting('test.jj')::uuid,'Dup','SKU-1-NEW',now())$$, 'ok');
select test.run('duplicate SKU inside one tenant blocked', 'admin',
  $$insert into products (id,tenant_id,name,sku,created_at) values ('jj-dup2',current_setting('test.jj')::uuid,'Dup','SKU-1',now())$$, 'error');

-- ===== C. branch + permission rules (cashier1 = branch-1 only, customers.manage) =====
select test.run('cashier1 sees only branch-1 sales (3)', 'cashier1', 'select * from sales', 'rows:3');
select test.run('cashier1 cannot see branch-2 sale', 'cashier1', $$select * from sales where branch_id='branch-2'$$, 'rows:0');
select test.run('cashier1 sees only branch-1 stock rows (3)', 'cashier1', 'select * from branch_stock', 'rows:3');
select test.run('cashier1 sale_items follow visible sales (3)', 'cashier1', 'select * from sale_items', 'rows:3');
select test.run('cashier1 cannot write sales directly (sales go through create_sale only)', 'cashier1',
  $$insert into sales (id,invoice_number,branch_id,payment_method,created_at) values ('s-new','INV-NEW','branch-1','cash',now())$$, 'error');
select test.run('cashier1 cannot sell in branch-2', 'cashier1',
  $$insert into sales (id,invoice_number,branch_id,payment_method,created_at) values ('s-bad','INV-BAD','branch-2','cash',now())$$, 'error');
select test.run('cashier1 cannot add products (no products.manage)', 'cashier1',
  $$insert into products (id,name,sku,created_at) values ('np','New','NEW-1',now())$$, 'error');
select test.run('cashier1 can add customers (explicit permission)', 'cashier1',
  $$insert into customers (id,name,created_at) values ('c-new','New cust',now())$$, 'ok');
select test.run('cashier1 cannot read audit logs', 'cashier1', 'select * from audit_logs', 'rows:0');
select test.run('cashier1 cannot read users hashes (all blanked)', 'cashier1', $$select * from users where password_hash <> '!'$$, 'rows:0');
select test.run('cashier1 cannot promote self to admin via users table', 'cashier1', $$update users set role='admin', tenant_role='admin' where id='u-cash1'$$, 'dml:0');
select test.run('cashier1 cannot create expenses', 'cashier1', $$insert into expenses (id,branch_id,amount,created_at) values ('ex2','branch-1',5,now())$$, 'error');
select test.run('cashier2 sees only branch-2 sales (1)', 'cashier2', 'select * from sales', 'rows:1');
select test.run('admin sees all branches, incl. new data', 'admin', 'select * from sales', 'rows:4');

-- ===== D. append-only ledgers =====
select test.run('stock movement cannot be edited', 'admin', $$update stock_movements set quantity=999 where id='m1'$$, 'error');
select test.run('stock movement cannot be deleted', 'admin', $$delete from stock_movements where id='m1'$$, 'error');
select test.run('stock movement cannot be appended directly (RPC only)', 'admin',
  $$insert into stock_movements (id,product_id,branch_id,movement_type,quantity,previous_stock,new_stock,created_at) values ('m2','p-1','branch-1','adjustment',5,100,105,now())$$, 'error');
select test.run('audit log cannot be deleted', 'admin', $$delete from audit_logs where id='a1'$$, 'dml:0');
select test.run('audit log readable by admin', 'admin', 'select * from audit_logs', 'rows:1');

-- the immutability trigger must hold even if a policy were ever loosened by mistake
create policy tmp_open_upd on stock_movements for update to authenticated using (true) with check (true);
create policy tmp_open_del on stock_movements for delete to authenticated using (true);
select test.run('ledger trigger blocks UPDATE even if a policy allowed it', 'admin', $$update stock_movements set quantity=999 where id='m1'$$, 'error');
select test.run('ledger trigger blocks DELETE even if a policy allowed it', 'admin', $$delete from stock_movements where id='m1'$$, 'error');
drop policy tmp_open_upd on stock_movements; drop policy tmp_open_del on stock_movements;

-- ===== E. migrated data integrity =====
select test.check('no row without tenant_id (products,sales,branch_stock,users,branches)',
  (select count(*) from products where tenant_id is null) + (select count(*) from sales where tenant_id is null)
  + (select count(*) from branch_stock where tenant_id is null) + (select count(*) from users where tenant_id is null)
  + (select count(*) from branches where tenant_id is null) = 0);
select test.check('JJ Fresh sales total preserved (7300 + new 0)',
  (select sum(total_amount) from sales where tenant_id=current_setting('test.jj')::uuid and id in ('s1','s2','s3','s4')) = 7300);
select test.check('invoice numbers preserved', (select array_agg(invoice_number order by invoice_number) from sales where id in ('s1','s2','s3','s4')) = array['INV-1','INV-2','INV-3','INV-4']);
select test.check('orphan reported, not deleted',
  exists (select 1 from transfer_items where id='ti-orphan') and exists (select 1 from migration_orphan_report where child_table='transfer_items'),
  (select string_agg(constraint_name, ',') from migration_orphan_report));
select test.check('every legacy user got a login + membership',
  (select count(*) from users where tenant_id=current_setting('test.jj')::uuid and auth_user_id is not null) = 3
  and (select count(*) from business_memberships where business_id=current_setting('test.jj')::uuid) = 3);
select test.check('first admin promoted to owner', (select m.role from business_memberships m join users u on u.auth_user_id=m.user_id and u.tenant_id=m.business_id where u.id='u-admin') = 'owner');
select test.check('cashier branch + permission carried over',
  (select m.branch_ids = array['branch-1'] and m.permissions = array['customers.manage'] from business_memberships m join users u on u.auth_user_id=m.user_id and u.tenant_id=m.business_id where u.id='u-cash1'));
select test.check('old password hashes wiped', (select count(*) from users where password_hash <> '!') = 0);

-- ===== F. subscription rules =====
select test.run('Tiny Shop (small plan: 1 branch) cannot add a 2nd branch', '0772000002',
  $$insert into branches (id,name,created_at) values ('tiny-b2','Second',now())$$, 'error');
select test.run('ABC (medium: 2 branches) cannot add a 3rd branch', '0771000001',
  $$insert into branches (id,name,created_at) values ('abc-b3','Third',now())$$, 'error');
update subscriptions set status='suspended' where business_id=current_setting('test.abc')::uuid;
select test.run('suspended tenant can still READ', '0771000001', 'select * from sales', 'rows:2');
select test.run('suspended tenant cannot WRITE', '0771000001',
  $$insert into sales (id,invoice_number,branch_id,payment_method,created_at) values ('abc-s9','INV-9','abc-b1','cash',now())$$, 'error');
update subscriptions set status='active', current_period_end = now() - interval '3 days' where business_id=current_setting('test.abc')::uuid;
select test.run('expired but inside grace period (7d) can still write', '0771000001',
  $$insert into customers (id,name,created_at) values ('abc-c8','Grace customer',now())$$, 'ok');
update subscriptions set current_period_end = now() - interval '30 days' where business_id=current_setting('test.abc')::uuid;
select test.run('past grace period = read-only', '0771000001',
  $$insert into customers (id,name,created_at) values ('abc-c7','Late customer',now())$$, 'error');
select test.run('expired tenant data NOT deleted (still readable)', '0771000001', 'select * from products', 'rows:2');
update subscriptions set status='active', current_period_end = now() + interval '30 days' where business_id=current_setting('test.abc')::uuid;

-- ===== G. employees and passwords =====
select test.run('owner creates employee with simple password', '0771000001',
  $$select public.create_employee(current_setting('test.abc')::uuid,'0773000003','1234','Cathy','K','cashier',array['abc-b1'],array[]::text[])$$, 'ok');
select test.check('new employee has auth user + branch-limited membership',
  (select count(*) from business_memberships m join auth.users a on a.id=m.user_id where a.email=app.login_email('0773000003') and m.branch_ids=array['abc-b1'] and m.role='cashier') = 1);
select test.run('new employee sees ABC branch-1 sales only', '0773000003', 'select * from sales', 'rows:1');
select test.run('cashier cannot create employees', '0773000003',
  $$select public.create_employee(current_setting('test.abc')::uuid,'0774000004','1234','X','Y')$$, 'error');
select test.run('JJ admin cannot create employee inside ABC', 'admin',
  $$select public.create_employee(current_setting('test.abc')::uuid,'0775000005','1234','X','Y')$$, 'error');
select test.run('too-short password rejected', '0771000001',
  $$select public.create_employee(current_setting('test.abc')::uuid,'0776000006','12','X','Y')$$, 'error');
select test.run('Tiny Shop user limit (2) enforced', '0772000002',
  $$select public.create_employee(current_setting('test.tiny')::uuid,'0777000007','1234','A','B')$$, 'ok');
select test.run('Tiny Shop 3rd user blocked', '0772000002',
  $$select public.create_employee(current_setting('test.tiny')::uuid,'0778000008','1234','C','D')$$, 'error');
select test.run('self password change needs the right old password', '0773000003',
  $$select public.set_user_password((select id from users where username=app.normalize_login('0773000003')),'5678','wrong')$$, 'error');
select test.run('self password change works with old password', '0773000003',
  $$select public.set_user_password((select id from users where username=app.normalize_login('0773000003')),'5678','1234')$$, 'ok');
select test.check('password actually changed (bcrypt)', (select encrypted_password = crypt('5678', encrypted_password) from auth.users where email=app.login_email('0773000003')));
select test.run('owner can reset employee password', '0771000001',
  $$select public.set_user_password((select id from users where username=app.normalize_login('0773000003')),'9999')$$, 'ok');
select test.run('JJ admin cannot reset ABC employee password', 'admin',
  $$select public.set_user_password((select id from users where username=app.normalize_login('0773000003')),'0000')$$, 'error');
select test.run('cashier cannot reset the owner password', '0773000003',
  $$select public.set_user_password((select id from users where username='0771000001'),'0000')$$, 'error');

-- ===== H. platform admin + support access =====
select test.run('platform admin has NO default access to tenant sales', '0700999999', 'select * from sales', 'rows:0');
select test.run('platform admin sees subscriptions', '0700999999', 'select * from subscriptions', 'rows:3');
select test.run('platform admin can see business list', '0700999999', 'select * from businesses', 'rows:3');
select test.run('non-owner cannot grant support access', '0773000003',
  $$select public.grant_support_access(current_setting('test.abc')::uuid,current_setting('test.pa')::uuid,'help',2)$$, 'error');
select test.run('owner grants support access', '0771000001',
  $$select public.grant_support_access(current_setting('test.abc')::uuid,current_setting('test.pa')::uuid,'help me',2)$$, 'ok');
select test.run('platform admin now reads ABC sales (read-only window)', '0700999999', 'select * from sales', 'rows:2');
select test.run('platform admin still cannot WRITE ABC data', '0700999999', $$update sales set total_amount=1 where id='abc-s1'$$, 'error');
select test.run('platform admin cannot read JJ Fresh', '0700999999', $$select * from sales where tenant_id=current_setting('test.jj')::uuid$$, 'rows:0');
update support_access_grants set expires_at = now() - interval '1 minute';
select test.run('expired support grant gives no access', '0700999999', 'select * from sales', 'rows:0');
select test.run('tenant admin cannot edit subscriptions', '0771000001', $$update subscriptions set plan_id='large'$$, 'error');
select test.run('tenant admin cannot make himself platform admin', '0771000001', $$insert into platform_admins (user_id) select user_id from business_memberships limit 1$$, 'error');

-- ===== I. new-row defaulting + storage =====
select test.run('insert without tenant_id works for a single-business user', 'cashier1',
  $$insert into customers (id,name,created_at) values ('c-def','Defaulted',now())$$, 'ok');
select test.check('...and was stamped with the right tenant', (select tenant_id from customers where id='c-def') = current_setting('test.jj')::uuid);
select test.run('storage: tenant folder write needs products.manage', 'cashier1',
  $$insert into storage.objects (bucket_id,name) values ('product-images', current_setting('test.jj') || '/products/a.png')$$, 'error');
select test.run('storage: admin writes into own tenant folder', 'admin',
  $$insert into storage.objects (bucket_id,name) values ('product-images', current_setting('test.jj') || '/products/a.png')$$, 'ok');
select test.run('storage: admin cannot write into another tenant folder', 'admin',
  $$insert into storage.objects (bucket_id,name) values ('product-images', current_setting('test.abc') || '/products/a.png')$$, 'error');
select test.run('storage: old anonymous folder no longer writable', 'admin',
  $$insert into storage.objects (bucket_id,name) values ('product-images', 'products/a.png')$$, 'error');

select name || '  ' || case when ok then '' else '  <-- ' || detail end as line, ok from test.results order by n;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from test.results;
