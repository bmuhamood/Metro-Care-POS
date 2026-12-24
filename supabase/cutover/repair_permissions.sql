-- ============================================================
-- Metro Care POS — one-paste permission repair (Supabase SQL Editor)
-- Safe to run more than once. Does not change business data or
-- demote any business owner.
-- Fixes: "You are not allowed to do this" on Add stock, POS, Subscription.
-- ============================================================

-- 1) Re-sync active membership rows so admins keep their role & permissions.
insert into public.business_memberships (business_id, user_id, role, branch_ids, permissions, is_active)
select
  u.tenant_id,
  u.auth_user_id,
  coalesce(u.tenant_role, case when u.role = 'admin' then 'admin' else 'cashier' end),
  case when u.branch_id is null then '{}'::text[] else array[u.branch_id] end,
  coalesce(array(select jsonb_array_elements_text(
    case when jsonb_typeof(u.permissions) = 'array' then u.permissions else '[]'::jsonb end)), '{}'),
  u.is_active
from public.users u
where u.auth_user_id is not null and u.tenant_id is not null
on conflict (business_id, user_id) do update
  set role = case when public.business_memberships.role = 'owner' then 'owner' else excluded.role end,
      is_active = excluded.is_active,
      permissions = excluded.permissions,
      branch_ids = case
        when cardinality(public.business_memberships.branch_ids) > 0 then public.business_memberships.branch_ids
        else excluded.branch_ids end;

-- 2) Re-grant EXECUTE on app RPCs to signed-in users.
-- In PostgreSQL `public` is a pseudo-role that includes `authenticated`,
-- so earlier `revoke ... from anon, public` removed EXECUTE from signed-in users too.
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

-- 3) Keep anonymous access limited to registration only.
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

revoke all on function app.lookup_barcode(uuid, text) from public, anon, authenticated;
grant execute on function app.lookup_barcode(uuid, text) to authenticated;

notify pgrst, 'reload schema';
