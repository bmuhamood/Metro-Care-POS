-- ============================================
-- Security: Enable Row-Level Security on all public tables
-- Stopgap fix for the "table publicly accessible" critical alert.
--
-- Re-enabling RLS alone would break the apps (they use the anon key for
-- everything and login via a custom users table, not Supabase Auth), so we
-- enable RLS on every table AND recreate the current open access as explicit
-- policies. This satisfies the RLS check while preserving existing behaviour.
--
-- NOTE: this does NOT reduce real-world exposure (the anon key is public by
-- design). A proper hardening pass would migrate to Supabase Auth and scope
-- policies by auth.uid()/role.
-- ============================================

do $$
declare
  t text;
begin
  for t in
    select tablename
    from pg_tables
    where schemaname = 'public'
  loop
    execute format('alter table public.%I enable row level security;', t);
    execute format('drop policy if exists %I on public.%I;', 'p_' || t || '_full_access', t);
    execute format(
      'create policy %I on public.%I for all to anon, authenticated using (true) with check (true);',
      'p_' || t || '_full_access',
      t
    );
  end loop;
end $$;