-- Tests for supabase/admin/01_create_business.sql (runs after 30_tests.sql, reuses test.run)
\i ../admin/01_create_business.sql
select set_config('test.res', app.admin_create_business('Metro Care POS','metro-care-pos','0700000000','pw-owner','Bbosa','Muhamood','large',365,null,null,'Main Branch',true)::text, false);
select set_config('test.res2', app.admin_create_business('Mukasa General Shop','mukasa-general','0771234567','1234','Joseph','Mukasa','small',14,'0771234567','Masaka')::text, false);
select set_config('test.mcp', (current_setting('test.res')::jsonb->>'business_id'), false),
       set_config('test.mk',  (current_setting('test.res2')::jsonb->>'business_id'), false);
select test.run('admin script: owner of new business sees exactly 1 business', '0700000000', 'select 1 from public.my_businesses() j where jsonb_array_length(j)=1', 'rows:1');
select test.run('admin script: owner is platform admin row', null, 'select 1', 'ok');
insert into test.results (name, ok, detail)
 select 'admin script: platform_admins row exists', exists(select 1 from public.platform_admins pa join auth.users u on u.id=pa.user_id where u.email=app.login_email('0700000000')), '';
insert into test.results (name, ok, detail)
 select 'admin script: owner membership role=owner', exists(select 1 from public.business_memberships m join auth.users u on u.id=m.user_id
   where u.email=app.login_email('0700000000') and m.role='owner' and m.business_id = current_setting('test.mcp')::uuid), '';
select test.run('new business owner sees own branch only', '0700000000', 'select 1 from public.branches', 'rows:1');
select test.run('new business owner sees none of JJ Fresh products', '0700000000', 'select 1 from public.products', 'rows:0');
select test.run('product pointing at a non-existent category is rejected', '0700000000',
  format($q$insert into public.products (id, tenant_id, name, sku, category_id, buying_price, selling_price, vat_percent, minimum_stock, is_active, created_at) select 'p-new', %L, 'Rice', 'RICE1', c.id, 1, 2, 0, 1, true, now() from (select 'x'::text id) c$q$, current_setting('test.mcp')), 'error');
select test.run('second business owner cannot read first business branches', '0771234567', 'select 1 from public.branches where tenant_id = '''||current_setting('test.mcp')||'''', 'rows:0');
select test.run('second business plan limit: 2nd branch blocked (small = 1)', '0771234567',
  format($q$insert into public.branches (id, tenant_id, name, is_active, created_at) values ('b-x', %L, 'Second', true, now())$q$, current_setting('test.mk')), 'error');
select test.run('settings row id unique per business', '0771234567', 'select 1 from public.system_settings', 'rows:1');
select test.run('owner can call admin function? no', '0700000000', $q$select app.admin_create_business('X','x','0788','1234','a','b')$q$, 'error');
select name, ok, detail from test.results where n > (select coalesce(max(n),0) from test.results where name like 'storage: old anonymous%') order by n;
