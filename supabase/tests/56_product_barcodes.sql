-- Every package of a product (a bottle, a carton) can carry its own barcode,
-- mapped to the right selling unit, while products.barcode keeps working
-- as the simple single-barcode case for products that don't need this.

select test.run('JJ admin can add a package barcode for a JJ product', 'admin',
  $$insert into product_barcodes (product_id, barcode, unit_label) values ('p-1', '6001234567001', 'Carton of 12')$$,
  'dml:1');

select test.run('JJ cashier (no products.manage) cannot add a barcode', 'cashier1',
  $$insert into product_barcodes (product_id, barcode, unit_label) values ('p-2', '6009999999999', 'Box')$$,
  'error');

select test.run('A barcode is unique per tenant: duplicate is rejected', 'admin',
  $$insert into product_barcodes (product_id, barcode, unit_label) values ('p-2', '6001234567001', 'Dup')$$,
  'error');

select test.run('JJ admin sees the barcode they just added', 'admin',
  $$select * from product_barcodes where barcode='6001234567001'$$, 'rows:1');

select test.run('ABC owner cannot see JJ''s product barcode (tenant isolation)', '0771000001',
  $$select * from product_barcodes where barcode='6001234567001'$$, 'rows:0');

select test.run('Only one primary barcode per product is allowed', 'admin',
  $$insert into product_barcodes (product_id, barcode, unit_label, is_primary) values
    ('p-1', '6001234567111', 'Single bottle', true),
    ('p-1', '6001234567222', 'Single bottle again', true)$$,
  'error');

select test.run('JJ admin sets product_2''s own primary barcode (legacy single-barcode case)', 'admin',
  $$update products set barcode = '6002000000009' where id = 'p-2'$$, 'dml:1');

select 'lookup_barcode: finds a package barcode and its unit' as name,
  (select unit_label from app.lookup_barcode((select id from businesses where slug='jj-fresh'), '6001234567001')) = 'Carton of 12' as ok,
  coalesce((select unit_label from app.lookup_barcode((select id from businesses where slug='jj-fresh'), '6001234567001')), '(none)') as detail;

select 'lookup_barcode: package barcode wins over product_id lookup' as name,
  (select source from app.lookup_barcode((select id from businesses where slug='jj-fresh'), '6001234567001')) = 'package' as ok, '' as detail;

select 'lookup_barcode: falls back to the product''s own primary barcode when there is no package barcode for that code' as name,
  (select product_id from app.lookup_barcode((select id from businesses where slug='jj-fresh'), '6002000000009')) = 'p-2'
  and (select source from app.lookup_barcode((select id from businesses where slug='jj-fresh'), '6002000000009')) = 'primary' as ok,
  coalesce((select product_id from app.lookup_barcode((select id from businesses where slug='jj-fresh'), '6002000000009')), '(none)') as detail;

select 'lookup_barcode: unknown code returns nothing' as name,
  (select count(*) from app.lookup_barcode((select id from businesses where slug='jj-fresh'), 'no-such-code')) = 0 as ok, '' as detail;
