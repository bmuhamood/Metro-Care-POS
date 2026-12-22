# 03 - Auth, security and staging runbook

## How login works (no email, no email sending)
- Login = mobile number (07xx becomes 2567xx) or a simple username. Passwords can be short (min 4).
- Each login maps to a synthetic, pre-confirmed Supabase Auth email `<normalized>@login.metrocare.com`. No email is ever sent.
- Web and mobile call `signInWithPassword`; passwords are only changed through the RPCs `create_employee`, `set_user_password`, `set_user_login`.
- Access control is Row-Level Security by business membership, role, branch and permission. The service-role key is never in the web or mobile apps.
- Admins forgot a password? The owner/admin resets it from Users (the old security-question flow was removed).

## Files
| File | Purpose |
|---|---|
| `supabase/migrations/0009_tenancy_core.sql` | tenant, membership, plan, subscription tables and helper functions (additive) |
| `supabase/migrations/0010_tenant_columns_and_backfill.sql` | `tenant_id` on 27 tables, backfill to the existing business ("jj-fresh"), scoped uniques, composite FKs, orphan report |
| `supabase/migrations/0011_auth_and_employee_functions.sql` | auth user creation, employee RPCs, plan limits, legacy user migration |
| `supabase/migrations/0012_units_and_sale_item_snapshots.sql` | product base unit / selling units, sale-line unit snapshots (merged from your draft) |
| `supabase/admin/01_create_business.sql` | SQL-editor script: creates a business + owner login (and optionally a platform admin) |
| `supabase/cutover/0012_rls_cutover.sql` | **replaces the open `using(true)` policies**; wipes legacy password hashes |
| `supabase/rollback/0012_rollback_open_access.sql` | emergency re-open (does not restore hashes) |
| `supabase/tests/run_tests.sh` | 90 local checks (cross-tenant isolation, plan limits, ledgers, storage, etc.) |

## Staging runbook (do in this order)
1. **Back up** the database (Supabase dashboard > Database > Backups, or `pg_dump`). Use a staging copy first.
2. Run `0009`, `0010`, `0011` in the SQL editor (or `supabase db push`). Check `select * from migration_orphan_report;` - orphans are reported, never deleted.
3. `select app.migrate_legacy_users('<temporary password>');` creates a login for every existing user (earliest admin becomes owner). Tell staff the temporary password and have them change it.
4. Set `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` (web) and `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` (mobile). Deploy the new web build and release the new mobile build **together**.
5. Test on real Supabase: sign in as owner, cashier; make a sale; upload a product image; create an employee; change a password.
6. Only then run `0012_rls_cutover.sql`. Old app versions stop working at that moment. If something breaks, run the rollback script.
7. Later: drop the legacy `password_hash` / security columns.

## If you ever need to re-run `0012_rls_cutover.sql`
Its policy-generator loop **drops every existing RLS policy** on every table not in its exclusion
list, then recreates policies only for the tables it explicitly calls `app.rls_table(...)` for.
Any table added by a migration numbered **after** 0012 that writes its own policies (e.g.
`product_costs`, `sale_profits`, `sale_item_costs`, `product_barcodes`) must be added to that
exclusion list, or a second run of the cutover silently leaves it with RLS enabled and **no**
policies — which means nobody, including the owner, can read or write it. This has already
bitten `sale_item_costs` once (fixed in the exclusion list); check it again whenever you add a
new table with hand-written policies.

## Known gaps (be honest with your clients)
- **Not yet tested against real Supabase/GoTrue.** The DB logic was tested on a local Postgres with a stub of the `auth` schema. Direct inserts into `auth.users`/`auth.identities` (in `app.create_auth_user`) must be verified on staging.
- Cashiers can still read `products.buying_price` (column-level cost secrecy is planned).
- Sales are still created from the client, non-atomically, with no idempotency key (planned: atomic `create_sale` RPC).
- No offline queue yet. Registration/onboarding, unit conversions, subscriptions UI, platform admin, reports/receipt formats are **not built** (spec stages 4-13).
- Never commit database passwords or keys. The staging password you pasted in chat should be rotated.

## Creating the Metro Care POS owner login and more businesses
After migrations 0009-0012 are applied, open `supabase/admin/01_create_business.sql` in the SQL editor:
1. Run the whole file once (defines `app.admin_create_business`).
2. Edit and run example A (your own business + login, also platform admin), then example B for each customer.
3. Log in to the web app with that mobile number and password. Each owner only ever sees their own business.
Plans: small (1 branch / 2 users), medium (2 / 5), large (unlimited). New businesses start on a trial.
