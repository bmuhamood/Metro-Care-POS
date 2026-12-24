-- Root-cause repair for "permission denied for function receive_stock / my_subscription".
-- In PostgreSQL, `public` is a pseudo-role that includes `authenticated`. Earlier
-- migrations ran `grant ... to authenticated; revoke ... from anon, public;`,
-- which silently removed EXECUTE from `authenticated` as well.
-- Re-grant EXECUTE on all app-callable functions to `authenticated` FIRST,
-- then restrict `anon` to the two registration endpoints.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  loop
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
end $$;

-- Keep anonymous access limited to registration-only endpoints.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig, p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  loop
    if r.proname in ('registration_open', 'register_business') then
      execute format('grant execute on function %s to anon', r.sig);
    else
      execute format('revoke execute on function %s from anon', r.sig);
    end if;
  end loop;
end $$;

-- App-internal helpers stay inaccessible directly from the client.
revoke all on function app.lookup_barcode(uuid, text) from public, anon, authenticated;
grant execute on function app.lookup_barcode(uuid, text) to authenticated;

notify pgrst, 'reload schema';
