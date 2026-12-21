\set ON_ERROR_STOP on
select name, ok, detail from (
  select 'units: old shapes repaired, junk dropped' as name,
    app.normalize_units('[{"name":"Half KG","factor":"0.5"},{"label":"bad"},{"id":"x","label":"Zero","factorToBase":0},{"label":"Full Bag","factorToBase":100,"price":"330000"},"junk"]'::jsonb)
      = '[{"id":"half-kg","label":"Half KG","factorToBase":0.5},{"id":"full-bag","label":"Full Bag","factorToBase":100,"price":330000}]'::jsonb as ok,
    app.normalize_units('[{"name":"Half KG","factor":"0.5"},{"label":"bad"},{"id":"x","label":"Zero","factorToBase":0},{"label":"Full Bag","factorToBase":100,"price":"330000"},"junk"]'::jsonb)::text as detail
  union all select 'units: non-array becomes empty', app.normalize_units('{"a":1}'::jsonb) = '[]'::jsonb, ''
) t;
select 'units: KG and litre products get ready-made sizes, pieces do not' as name,
  jsonb_array_length(app.default_sizes('kg')) = 8 and jsonb_array_length(app.default_sizes('L')) = 6 and app.default_sizes('piece') = '[]'::jsonb as ok, '' as detail;
