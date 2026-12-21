-- 0016: keep unit definitions clean so the till can never hit "bad unit factor" / NaN / "undefined".
-- Accepts old shapes ({name, factor}), drops entries without a usable name or size, adds missing ids.

create or replace function app.normalize_units(u jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(
           jsonb_strip_nulls(jsonb_build_object(
             'id', coalesce(nullif(x.id, ''), nullif(regexp_replace(lower(x.label), '[^a-z0-9]+', '-', 'g'), '')),
             'label', x.label,
             'factorToBase', x.f,
             'price', case when x.p > 0 then x.p end,
             'isDefault', case when x.d then true end))
         ), '[]'::jsonb)
  from (
    select e->>'id' as id,
           nullif(btrim(coalesce(e->>'label', e->>'name', '')), '') as label,
           case when fs ~ '^[0-9]*\.?[0-9]+$' then fs::numeric end as f,
           case when ps ~ '^[0-9]*\.?[0-9]+$' then ps::numeric end as p,
           coalesce((e->>'isDefault')::boolean, false) as d
    from jsonb_array_elements(case when jsonb_typeof(u) = 'array' then u else '[]'::jsonb end) e,
         lateral (select coalesce(nullif(e->>'factorToBase', ''), nullif(e->>'factor_to_base', ''), nullif(e->>'factor', '')) as fs,
                         nullif(e->>'price', '') as ps) q
    where jsonb_typeof(e) = 'object'
  ) x
  where x.label is not null and x.f > 0;
$$;

create or replace function app._clean_product_units() returns trigger
language plpgsql set search_path = public as $$
begin
  new.selling_units := app.normalize_units(new.selling_units);
  new.purchase_units := app.normalize_units(new.purchase_units);
  if new.base_unit is null or btrim(new.base_unit) = '' then new.base_unit := 'piece'; end if;
  return new;
end $$;

drop trigger if exists trg_clean_product_units on public.products;
create trigger trg_clean_product_units before insert or update of selling_units, purchase_units, base_unit
  on public.products for each row execute function app._clean_product_units();

-- repair rows that are already saved
update public.products set selling_units = app.normalize_units(selling_units), purchase_units = app.normalize_units(purchase_units)
 where selling_units is distinct from app.normalize_units(selling_units) or purchase_units is distinct from app.normalize_units(purchase_units);
