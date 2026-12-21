# Metro Care POS — Stage 1 Audit

Scope: web app (`src/`), mobile app (`mobile/`), Supabase migrations `0001`–`0008`, Django backend (`backend/`), deployment (`render.yaml`).
Method: read-only inspection. No database or code was changed in this stage.

## 1. Architecture as it exists today

| Layer | What it is |
|---|---|
| Web | React 19 + Vite + Zustand. The whole dataset is loaded into the store (`api.loadAll`) and written back row by row. |
| Mobile | Expo/React Native app in `mobile/` (not Capacitor). It has its own copy of the Supabase client, API layer (`mobile/src/lib/api.ts`) and business logic. |
| Database | Supabase Postgres, 26 tables, all `text` primary keys, all money and quantities `numeric`. |
| Auth | Custom. `users.password_hash` is an unsalted SHA-256 hex string, compared **in the browser**. There is no Supabase Auth session. |
| Realtime | `postgres_changes` on 25 tables, debounced full reload (`autoSync.ts`, every 30 s as well). |
| Django backend | Separate DRF project with its own models and JWT auth. The web and mobile apps do not call it (they use Supabase directly). `render.yaml` still deploys it. |

## 2. Database inventory (26 tables)

Single-business tables, none has a tenant column: `system_settings`, `users`, `branches`, `categories`, `suppliers`, `customers`, `products`, `branch_stock`, `stock_movements`, `stock_transfers`, `transfer_items`, `sales`, `sale_items`, `sale_returns`, `return_items`, `notifications`, `audit_logs`, `expenses`, `credit_sales`, `account_balances`, `capitals`, `stock_requests`, `stock_request_items`, `stock_additions`, `cash_credits`, `cash_credit_repayments`, `quick_sale_buttons`.

Tables the spec does not list but that must also get `tenant_id`: `stock_request_items`, `cash_credits`, `cash_credit_repayments`, and `system_settings` (becomes `business_settings`).

Schema problems that block multi-tenancy:

- **No foreign keys at all.** Every relationship (`branch_id`, `product_id`, `sale_id` …) is a bare `text` column. Orphans are possible today and must be detected before migrating.
- **Global uniqueness that will collide between businesses:** `products.sku`, `sales.invoice_number`, `stock_requests.request_number`, `branches.name`, `categories.name`, `users.username`.
- **`system_settings` is a single row** (`id = 'settings-1'`).
- **`account_balances` and `capitals` are keyed by branch only.**
- **IDs are client-generated** (`sale-<Date.now()>`, `branch-1` …). Two tenants can collide, so new records need server-side UUIDs or tenant-scoped keys.
- **Quantities and money are `numeric`** (good). In the app they pass through JS `number`, which is not safe for authoritative figures (spec rule 10).

## 3. Security findings

| # | Severity | Finding | Where |
|---|---|---|---|
| S1 | **Critical** | RLS policy `using (true) with check (true)` for `anon` and `authenticated` on every table. Anyone holding the public anon key can read, edit or delete all business data, including users. | `0007_enable_rls.sql` |
| S2 | **Critical** | `grant select, insert, update, delete … to anon` on all tables. | `0001`, `0003`, `0004` |
| S3 | **Critical** | Password hashes are readable by the anon key. The login query returns the whole `users` row to the browser. SHA-256 with no salt is trivially crackable. | `api.ts` `login`, `users.password_hash` |
| S4 | **Critical** | Security-question answers are hashed the same way, and every existing user was backfilled with the answer `1234`. Account takeover through "Forgot password" is trivial. | `0004` |
| S5 | **Critical** | Authorization is client-side only (`can()` and role checks in React). Nothing on the server stops a cashier from calling the API directly. | `utils/permissions.ts` |
| S6 | **Critical** | "Reset All Data" (`clearAllData`) deletes every row of every table from the browser using the anon key. | `api.ts` |
| S7 | High | Storage bucket `product-images` is public with anon insert, update and delete. Anyone can overwrite or delete images. | `0002` |
| S8 | High | Mobile app hard-codes the Supabase URL and publishable key in source. | `mobile/src/lib/supabase.ts` |
| S9 | High | Django: `SECRET_KEY` defaults to `dev-secret-key-change-me`, `DEBUG` defaults to `True`, `ALLOWED_HOSTS="*"` in `render.yaml`. | `settings.py`, `render.yaml` |
| S10 | Medium | Realtime channel has no filter, so every client receives every change event. | `autoSync.ts` |
| S11 | Medium | Session lives in `sessionStorage` as `{userId, isAuthenticated}`. On boot the user is re-read from the database by ID, with no token to prove identity. | `useStore.ts` |
| S12 | Medium | The service-role key is **not** in the frontend (checked). Keep it that way. |  |

Consequence: migrating to Supabase Auth and tenant RLS is not optional hardening, it is the fix for the current open exposure.

## 4. Business-logic findings (inventory and sales)

- **Stock is deducted in the browser.** `createSale` calls `updateBranchStock` per item, then writes absolute `branch_stock.quantity` values back. Two cashiers selling the same product at once overwrite each other (lost update). The same logic is duplicated in `mobile/src/lib/api.ts`.
- **No transaction.** A sale is several independent upserts (`sales`, `sale_items`, `branch_stock`, `stock_movements`, `credit_sales`, `account_balances` …). A dropped connection mid-sale leaves a sale without stock deduction, or the reverse.
- **No idempotency key.** Retrying after a timeout can double-deduct stock or double-record payments (the sale row upserts by id, but stock writes do not).
- **JS floating-point money.** Totals use `Math.round` on floats. This is acceptable for whole-shilling UGX today but not for quantities such as 0.25 kg across many lines, or for other currencies.
- **Single unit per product.** There is no base unit, purchase unit or conversion table. The product form and POS assume quantity is a bare number.
- **Hard-coded business content.** Names like `'Masindi'` and `'Iganga'` and the IDs `'branch-1'` and `'branch-2'` appear in 15 places in `src/` and `mobile/src/` (for example the out-of-stock notification text). `'JJ Fresh Chemicals'` is the settings fallback.
- **Stock ledger exists** (`stock_movements` with previous and new stock) and is a good base, but it lacks `tenant_id`, base unit and a transaction link, and nothing stops edits to historical rows.

## 5. Where branch IDs are used (impact of adding tenants)

`branchId` appears 285 times in 28 source files. Every one of them already assumes "one business, several branches", so branch logic can stay as it is. The change is to make each branch belong to a tenant and to resolve the tenant on the server. The main consumers:

- **Store (`useStore.ts`, 1,676 lines):** per-branch stock, transfers, requests, capital, account balances and all derived selectors.
- **POS, Products, Stock, Transfers, Reports, Dashboard, Expenses, Credits, Capital:** filter by `currentUser.branchId` for non-admins.
- **Mobile:** `AppContext`, `PosScreen`, `StockScreen`, `ReportsScreen`.

## 6. Authentication and authorization map

- Login: `api.login` → `users` lookup by `ilike username` → client SHA-256 compare.
- Roles: `users.role` (`admin` or `cashier` style) plus `users.permissions` (JSON array of 20 keys, `utils/permissions.ts`). Admin implicitly has everything.
- Branch restriction: `users.branch_id` (one branch per user). Admins pick any branch in the POS.
- Page guard: `PAGE_PERMISSIONS` in `App.tsx`, UI only.
- Recovery: security question and hashed answer (S4).

## 7. Mobile app

- Expo app, **not** Capacitor, although `capacitor.config.ts` and `@capacitor/*` exist in the web `package.json` (Android wrapper for the PWA). Both need tenant support.
- Duplicates the Supabase client, row mappers, stock deduction and sale creation from the web app (violates "avoid duplicating business logic").
- Uses `crypto-js` SHA-256 for login (same weakness).
- Has no offline queue.

## 8. Offline and sync

- Web: `startAutoSync` reloads everything every 30 s and on any realtime event. On failure it keeps the last dataset. There is **no pending-transaction queue**, no retry and no conflict detection, so offline sales are not supported today (the spec says "do not remove" the existing PWA and sync, which is read-caching only).
- Cached data is not keyed by tenant, so it would leak between tenants on a shared device unless namespaced.

## 9. Existing functionality to preserve

Dashboard, products, categories, suppliers, customers, branches, stock (add, adjust, request, approval, transfers), POS and quick-sale buttons, returns and refunds, credit sales and cash credits, expenses, capital and account balances, reports and exports, audit trail, users and permissions, notifications, receipt printing, product images, realtime sync, dark mode, PWA install, mobile app.

## 10. Risks to manage during migration

1. **Production data exists (JJ Fresh).** Every step must be additive first, destructive never without a verified backup.
2. **The live app and the mobile app run against the same database.** Turning on real RLS breaks both instantly. Releases must be coordinated (see plan, cut-over).
3. **Password hashes cannot be imported into Supabase Auth** (unsalted SHA-256 versus bcrypt). Existing users need a one-time password reset or admin-set temporary passwords.
4. **No foreign keys today.** Orphan rows will make FK creation fail until cleaned.
