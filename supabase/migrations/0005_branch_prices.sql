-- Per-branch prices: a product can have its own selling and buying (cost) price per branch.
-- NULL means the branch falls back to the product's global price (products.selling_price / products.buying_price).

alter table public.branch_stock add column if not exists selling_price numeric default null;
alter table public.branch_stock add column if not exists buying_price numeric default null;

comment on column public.branch_stock.selling_price is 'Branch-specific selling price. NULL falls back to products.selling_price.';
comment on column public.branch_stock.buying_price is 'Branch-specific buying (cost) price. NULL falls back to products.buying_price.';