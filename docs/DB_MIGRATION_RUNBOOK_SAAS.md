# DB Migration Runbook (Supabase) - Metro Care POS SaaS Upgrade

> **Do not run blindly on production.** Take a full DB backup/snapshot first and validate on staging.

## Preconditions
- Backup Supabase/Postgres database.
- Confirm app is deployed with current `caravan` code.
- Confirm `.env`/Vercel uses the target project (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
- Do **not** expose DB password in frontend/Vercel. Rotate the password if it was shared.

## Migration Order (additive-first)
1. `supabase/migrations/0009_multitenant_saas_foundation.sql`
   - Creates tenants/memberships/subscriptions/plans/settings tables.
   - Adds nullable `business_id` columns/indexes (no destructive drops).
2. `supabase/migrations/0011_units_and_sale_item_snapshots.sql`
   - Adds product unit columns and sale item unit snapshot columns.
3. `supabase/migrations/0010_jj_fresh_tenant_backfill_template.sql`
   - **Manual review required.** Script defaults to `ROLLBACK`.
   - Creates/uses JJ Fresh tenant and backfills `business_id`.
   - Run in staging, validate counts, then change final `ROLLBACK;` to `COMMIT;` only when satisfied.
4. `supabase/migrations/0012_atomic_checkout_rpc_draft.sql`
   - Draft atomic/idempotent checkout RPC. Review against actual schema/constraints before applying.

## App Rollout Flags
- After migration 0011 is applied, enable unit snapshot writes:
  - Settings > "DB migration 0011 applied..." toggle, or
  - browser console: `localStorage.setItem('metrocare_units_migrated','1')`
- Keep disabled until 0011 is confirmed in the target DB.

## Validation Checklist
- Existing JJ Fresh users can log in and see existing data.
- POS checkout works for normal piece products.
- KG product checkout supports Quarter/Half/3/4/1/1.5/2 KG and stock deducts base quantity correctly.
- Sale receipts/history show unit labels and base quantities.
- No duplicate sale on double-submit (client guard + DB/RPC idempotency after 0012 wiring).
- `business_id` backfill counts match for all tenant-owned tables before enforcing NOT NULL/RLS.

## RLS/Auth Cutover (separate staged release)
- Current live app uses custom `public.users` auth and permissive RLS; do not tighten RLS before app auth/membership wiring.
- Implement Supabase Auth + tenant membership context.
- Then replace permissive policies with tenant-scoped policies.
- Test cashier/admin/platform-admin access by role and by business.

## Rollback Notes
- 0009/0011 are additive; safest rollback is app-level feature disable (`metrocare_units_migrated=0`) and keep columns unused.
- 0010 should be run as transaction during validation (default ROLLBACK).
- For full rollback, restore DB backup/snapshot.
