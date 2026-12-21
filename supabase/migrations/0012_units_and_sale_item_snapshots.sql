-- 0012 units + sale-item snapshots (additive). Merged from the draft "0011_units_and_sale_item_snapshots".
-- Quantities stay stored in the product's BASE unit; each sale line also records the unit the cashier used.
alter table public.products add column if not exists base_unit text default 'piece';
alter table public.products add column if not exists selling_units jsonb default '[]'::jsonb;

alter table public.sale_items add column if not exists unit_label text;
alter table public.sale_items add column if not exists base_quantity numeric;
alter table public.sale_items add column if not exists base_unit text;
alter table public.sale_items add column if not exists conversion_factor numeric;

-- Legacy sale lines were all sold in whole base units.
update public.sale_items
set unit_label = coalesce(unit_label, 'Piece'), base_quantity = coalesce(base_quantity, quantity),
    base_unit = coalesce(base_unit, 'piece'), conversion_factor = coalesce(conversion_factor, 1)
where unit_label is null or base_quantity is null or base_unit is null or conversion_factor is null;
