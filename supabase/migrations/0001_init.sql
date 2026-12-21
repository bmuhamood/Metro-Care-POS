-- =====================================================================
-- JJ Fresh POS - Supabase schema
-- Run this in: Supabase Dashboard > SQL Editor > New query
-- (all tables are created open to the anon/publishable key - no RLS)
-- =====================================================================

create table if not exists public.system_settings (
  id text primary key,
  business_name text not null,
  business_address text,
  business_phone text,
  business_email text,
  tax_rate numeric default 0,
  currency text default 'UGX',
  low_stock_threshold numeric default 20,
  receipt_footer text
);

create table if not exists public.users (
  id text primary key,
  username text unique not null,
  email text,
  password_hash text not null,
  first_name text,
  last_name text,
  role text not null default 'cashier',
  branch_id text,
  is_active boolean default true,
  created_at timestamptz not null,
  last_login text,
  avatar text
);

create table if not exists public.branches (
  id text primary key,
  name text unique not null,
  address text,
  phone text,
  email text,
  manager text,
  is_active boolean default true,
  created_at timestamptz not null
);

create table if not exists public.categories (
  id text primary key,
  name text unique not null,
  description text,
  is_active boolean default true
);

create table if not exists public.suppliers (
  id text primary key,
  name text not null,
  contact_person text,
  phone text,
  email text,
  address text,
  is_active boolean default true,
  created_at timestamptz not null
);

create table if not exists public.customers (
  id text primary key,
  name text not null,
  phone text,
  email text,
  address text,
  credit_balance numeric default 0,
  total_purchases numeric default 0,
  created_at timestamptz not null,
  is_active boolean default true
);

create table if not exists public.products (
  id text primary key,
  name text not null,
  sku text unique not null,
  barcode text,
  category_id text,
  supplier_id text,
  description text,
  buying_price numeric default 0,
  selling_price numeric default 0,
  vat_percent numeric default 0,
  minimum_stock numeric default 0,
  expiry_date text,
  image_url text,
  is_active boolean default true,
  created_at timestamptz not null
);

create table if not exists public.branch_stock (
  id text primary key,
  product_id text not null,
  branch_id text not null,
  quantity numeric default 0,
  last_updated timestamptz not null
);

create table if not exists public.stock_movements (
  id text primary key,
  product_id text not null,
  branch_id text not null,
  movement_type text not null,
  quantity numeric default 0,
  previous_stock numeric default 0,
  new_stock numeric default 0,
  reason text,
  user_id text,
  reference_id text,
  created_at timestamptz not null
);

create table if not exists public.stock_transfers (
  id text primary key,
  from_branch_id text not null,
  to_branch_id text not null,
  status text not null default 'pending',
  notes text,
  created_by text,
  created_at timestamptz not null,
  completed_at text
);

create table if not exists public.transfer_items (
  id text primary key,
  transfer_id text not null,
  product_id text not null,
  quantity numeric default 0,
  received_quantity numeric
);

create table if not exists public.sales (
  id text primary key,
  invoice_number text unique not null,
  branch_id text not null,
  customer_id text,
  user_id text,
  subtotal numeric default 0,
  total_discount numeric default 0,
  total_vat numeric default 0,
  total_amount numeric default 0,
  amount_paid numeric default 0,
  balance numeric default 0,
  payment_method text not null,
  profit numeric default 0,
  created_at timestamptz not null,
  is_returned boolean default false,
  return_id text
);

create table if not exists public.sale_items (
  id text primary key,
  sale_id text not null,
  product_id text not null,
  quantity numeric default 0,
  unit_price numeric default 0,
  discount numeric default 0,
  vat_amount numeric default 0,
  total numeric default 0
);

create table if not exists public.sale_returns (
  id text primary key,
  sale_id text not null,
  branch_id text not null,
  reason text,
  total_refund numeric default 0,
  processed_by text,
  created_at timestamptz not null
);

create table if not exists public.return_items (
  id text primary key,
  return_id text not null,
  sale_item_id text,
  product_id text not null,
  quantity numeric default 0,
  unit_price numeric default 0,
  refund_amount numeric default 0
);

create table if not exists public.notifications (
  id text primary key,
  type text not null,
  title text not null,
  message text,
  branch_id text,
  is_read boolean default false,
  created_at timestamptz not null
);

create table if not exists public.audit_logs (
  id text primary key,
  action text not null,
  module text,
  description text,
  user_id text,
  branch_id text,
  ip_address text,
  metadata jsonb,
  created_at timestamptz not null
);

create table if not exists public.expenses (
  id text primary key,
  branch_id text not null,
  category text,
  description text,
  amount numeric default 0,
  date text,
  recorded_by text,
  created_at timestamptz not null
);

create table if not exists public.credit_sales (
  id text primary key,
  sale_id text not null,
  customer_id text not null,
  branch_id text not null,
  total_amount numeric default 0,
  amount_paid numeric default 0,
  balance numeric default 0,
  due_date text,
  status text not null default 'pending',
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table if not exists public.account_balances (
  id text primary key,
  branch_id text not null,
  opening_balance numeric default 0,
  total_sales numeric default 0,
  total_expenses numeric default 0,
  total_received numeric default 0,
  current_balance numeric default 0,
  last_updated timestamptz not null
);

create table if not exists public.capitals (
  id text primary key,
  branch_id text not null,
  initial_capital numeric default 0,
  additional_capital numeric default 0,
  total_capital numeric default 0,
  stock_value numeric default 0,
  cash_in_hand numeric default 0,
  last_updated timestamptz not null
);

create table if not exists public.stock_requests (
  id text primary key,
  request_number text unique not null,
  branch_id text not null,
  requested_by text,
  total_cost numeric default 0,
  status text not null default 'pending',
  notes text,
  approved_by text,
  approved_at text,
  rejection_reason text,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table if not exists public.stock_request_items (
  id text primary key,
  request_id text not null,
  product_id text not null,
  requested_quantity numeric default 0,
  approved_quantity numeric,
  unit_cost numeric default 0,
  total_cost numeric default 0
);

create table if not exists public.stock_additions (
  id text primary key,
  request_id text not null,
  branch_id text not null,
  added_by text,
  items jsonb default '[]',
  total_cost numeric default 0,
  added_at timestamptz not null
);

-- Ensure the publishable (anon) key can read/write the tables
grant usage on schema public to anon;
grant select, insert, update, delete on all tables in schema public to anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;