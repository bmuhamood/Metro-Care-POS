-- Cash Credits (cash taken out of the till) and Quick Sale Buttons.
-- Run this in Supabase SQL Editor (creates tables + anon grants, no RLS).

create table if not exists public.cash_credits (
  id text primary key,
  reference text not null,
  branch_id text not null,
  recipient_name text not null,
  recipient_user_id text,
  type text not null default 'other',
  reason text,
  amount numeric default 0,
  amount_repaid numeric default 0,
  balance numeric default 0,
  status text not null default 'outstanding',
  date text,
  due_date text,
  recorded_by text,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table if not exists public.cash_credit_repayments (
  id text primary key,
  cash_credit_id text not null,
  amount numeric default 0,
  date text,
  note text,
  recorded_by text
);

create table if not exists public.quick_sale_buttons (
  id text primary key,
  label text not null,
  items jsonb not null default '[]',
  color text not null default 'emerald',
  branch_scope text not null default 'all',
  is_active boolean not null default true,
  created_by text,
  created_at timestamptz not null
);

grant usage on schema public to anon;
grant select, insert, update, delete on all tables in schema public to anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;