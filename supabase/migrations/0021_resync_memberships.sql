-- Additive repair: make sure every active tenant user has a matching, active
-- business_memberships row so admins (and owners) keep their full permissions.
-- Never demotes an owner and never destroys existing branch assignments.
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

notify pgrst, 'reload schema';
