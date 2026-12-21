-- EMERGENCY ONLY: restores the old fully-open access (what migration 0007 did).
-- Use only if the cut-over breaks production and you must get the old app back.
-- This re-exposes ALL data to anyone holding the public key. Fix forward as soon as possible.
-- It does not restore password hashes: restore them from your pre-cut-over backup (public.users).
begin;
do $$
declare r record;
begin
  for r in select schemaname, tablename, policyname from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('create policy %I on public.%I for all to anon, authenticated using (true) with check (true)', 'p_' || r.tablename || '_full_access', r.tablename);
  end loop;
end $$;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
commit;
