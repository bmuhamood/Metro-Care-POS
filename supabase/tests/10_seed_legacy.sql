-- Legacy single-business data, shaped like the production JJ Fresh database (pre-tenant).
insert into system_settings (id, business_name, business_phone, tax_rate) values ('settings-1','JJ Fresh Chemicals','0700000000',0);
insert into branches (id,name,created_at) values ('branch-1','Masindi',now()),('branch-2','Iganga',now());
insert into categories (id,name) values ('cat-1','Chemicals');
insert into suppliers (id,name,created_at) values ('sup-1','Acme',now());
insert into customers (id,name,created_at) values ('cus-1','Walk Joe',now());
insert into products (id,name,sku,category_id,supplier_id,buying_price,selling_price,created_at) values
 ('p-1','Bleach','SKU-1','cat-1','sup-1',1000,1500,now()),('p-2','Soap','SKU-2','cat-1','sup-1',500,800,now()),('p-3','Rice','SKU-3','cat-1',null,3000,3500,now());
insert into branch_stock (id,product_id,branch_id,quantity,last_updated) values
 ('bs1','p-1','branch-1',100,now()),('bs2','p-2','branch-1',50,now()),('bs3','p-1','branch-2',10,now()),('bs4','p-3','branch-1',100,now());
insert into stock_movements (id,product_id,branch_id,movement_type,quantity,previous_stock,new_stock,created_at) values
 ('m1','p-1','branch-1','sale',-2,102,100,now());
insert into users (id,username,password_hash,first_name,role,branch_id,created_at,permissions) values
 ('u-admin','admin','abc123','Ada','admin',null,'2024-01-01',null),
 ('u-cash1','cashier1','abc123','Cara','cashier','branch-1','2024-02-01','["customers.manage"]'),
 ('u-cash2','cashier2','abc123','Carl','cashier','branch-2','2024-02-02',null);
insert into sales (id,invoice_number,branch_id,customer_id,user_id,total_amount,amount_paid,payment_method,created_at) values
 ('s1','INV-1','branch-1','cus-1','u-cash1',1500,1500,'cash','2024-03-01'),
 ('s2','INV-2','branch-1',null,'u-cash1',800,800,'cash','2024-03-02'),
 ('s3','INV-3','branch-1',null,'u-admin',3500,3500,'cash','2024-03-03'),
 ('s4','INV-4','branch-2',null,'u-cash2',1500,1500,'cash','2024-03-04');
insert into sale_items (id,sale_id,product_id,quantity,unit_price,total) values
 ('si1','s1','p-1',1,1500,1500),('si2','s2','p-2',1,800,800),('si3','s3','p-3',1,3500,3500),('si4','s4','p-1',1,1500,1500);
insert into audit_logs (id,action,module,user_id,branch_id,created_at) values ('a1','login','auth','u-admin',null,now());
insert into expenses (id,branch_id,amount,date,created_at) values ('e1','branch-1',200,'2024-03-01',now());
-- an orphan on purpose: dangling product reference (must be reported, never deleted)
insert into transfer_items (id,transfer_id,product_id,quantity) values ('ti-orphan','no-such-transfer','p-1',1);
