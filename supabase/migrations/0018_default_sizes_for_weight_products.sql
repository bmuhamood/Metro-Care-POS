-- 0018: products counted in KG or litres get ready-made selling sizes, so the till shows
-- Quarter / Half / 1 / 2 / 5 ... buttons with prices and nobody has to type 0.5.
create or replace function app.default_sizes(b text) returns jsonb language sql immutable as $$
  select case lower(coalesce(b, ''))
    when 'kg' then '[{"id":"quarter-kg","label":"Quarter KG","factorToBase":0.25},{"id":"half-kg","label":"Half KG","factorToBase":0.5},
      {"id":"three-quarter-kg","label":"Three-quarter KG","factorToBase":0.75},{"id":"1-kg","label":"1 KG","factorToBase":1,"isDefault":true},
      {"id":"1-5-kg","label":"1½ KG","factorToBase":1.5},{"id":"2-kg","label":"2 KG","factorToBase":2},
      {"id":"5-kg","label":"5 KG","factorToBase":5},{"id":"10-kg","label":"10 KG","factorToBase":10}]'::jsonb
    when 'l' then '[{"id":"quarter-l","label":"Quarter Litre","factorToBase":0.25},{"id":"half-l","label":"Half Litre","factorToBase":0.5},
      {"id":"1-l","label":"1 Litre","factorToBase":1,"isDefault":true},{"id":"2-l","label":"2 Litres","factorToBase":2},
      {"id":"5-l","label":"5 Litres","factorToBase":5},{"id":"20-l","label":"20 Litres","factorToBase":20}]'::jsonb
    else '[]'::jsonb end
$$;

create or replace function app._clean_product_units() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.base_unit is null or btrim(new.base_unit) = '' then new.base_unit := 'piece'; end if;
  new.selling_units := app.normalize_units(new.selling_units);
  new.purchase_units := app.normalize_units(new.purchase_units);
  if jsonb_array_length(new.selling_units) = 0 then new.selling_units := app.default_sizes(new.base_unit); end if;
  return new;
end $$;

update public.products set selling_units = app.default_sizes(base_unit)
 where jsonb_array_length(coalesce(selling_units, '[]'::jsonb)) = 0 and lower(base_unit) in ('kg', 'l');
