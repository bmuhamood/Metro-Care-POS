# JJ FRESH – Retail Management System (Web)

A multi-branch point-of-sale and inventory management web app for **JJ FRESH**, built with React + Vite + Tailwind CSS, powered by a Supabase backend with realtime sync. Sales made on the mobile companion app appear here instantly (and vice versa) thanks to realtime subscriptions.

## What it does

JJ FRESH manages a chain of retail branches (shop locations) with a shared product catalog but per-branch stock and prices.

- **Point of Sale (POS)** — cashier-facing checkout with product grid/list search, quantity stepper, fractional quantities (kg/litres), per-line VAT, discounts, quick-sale buttons, and cash / mobile money / bank / credit payments.
- **Branch management** — branches with per-branch stock levels, per-branch buy/sell prices, and branch filters across sales, cash, expenses, and capital views.
- **Inventory** — stock management (add / reduce / adjust), low-stock and out-of-stock warnings, per-branch price overrides, stock movements audit trail.
- **Stock transfers** — move products between branches; target branch confirms receipt.
- **Stock requests** — stores request stock from headquarters; admins approve with quantities and unit costs.
- **Sales** — today's sales, full sales history with filters, per-sale detail, printable receipts, refunds/returns that restore stock.
- **Customers & credit** — customer records, credit sales, per-branch account balances and credit histories.
- **Suppliers & resupply** — supplier catalog, per-supplier stock overview, one-click resupply requests.
- **Expenses, Cash, Capital** — expense tracking per branch, cash-register balance, capital/account summaries.
- **Reports & dashboard** — daily/weekly/monthly KPIs, charts (Recharts), profit/cost analysis per branch.
- **Users & roles** — `admin` and `cashier` roles; cashiers are locked to their assigned branch, admins see all.
- **Audit log** — who did what, when, including stock changes, transfers, adjustments, and payments.
- **Realtime sync** — every change writes through a single Supabase client that subscribes to all core tables, so open browsers and the mobile app stay in sync automatically.

## Tech stack

| Layer | Tech |
| --- | --- |
| Frontend | React 19, Vite 7, TypeScript, Tailwind CSS v4 |
| State | Zustand (local store acting as the offline-first snapshot of the DB) |
| Charts | Recharts |
| Backend | Supabase (Postgres, REST, Realtime, Storage for product images) |
| Deployment | Render (static single-file `dist/index.html`) |

## Project layout

```
src/
  app/            app shell, routing, providers
  components/     POS, Stock, Sales, Customers, Users, and shared UI
  screens/        page-level screens
  services/       supabase client, api layer, realtime auto-sync
  store/          Zustand store and persistence
  data/           seed/helper data
supabase/
  migrations/     SQL migrations (schema, indexes, triggers, realtime publication)
backend/          LEGACY Django backend (no longer used — UI talks straight to Supabase)
mobile/           LEGACY Capacitor snapshot (mobile is a separate Expo repo)
```

## Getting started

Prerequisites: Node.js 18+, a Supabase project.

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create a `.env` file in the project root with your Supabase project keys:

   ```env
   VITE_SUPABASE_URL=https://<your-project>.supabase.co
   VITE_SUPABASE_ANON_KEY=<your-anon-key>
   ```

3. Run the Supabase migrations from `supabase/migrations/` in the SQL editor (in order) to build the schema and enable realtime.

4. Start the dev server:

   ```bash
   npm run dev
   ```

5. Build the production single-file bundle:

   ```bash
   npm run build
   ```

   Output goes to `dist/index.html` — a self-contained app that can be hosted as a static site.

## Configuration

Everything reads from the Supabase project — there are no local seed records. Data is created at runtime from the app (products, branches, users, and so on). The default admin account is created from the first user registered while the `users` table is empty.

## Deployment (Render)

`render.yaml` defines:

- **jjfresh-frontend** — static site served from the built `dist/`. Rebuilds automatically on pushes to `main`.
- **jjfresh-backend** — the legacy Django service (currently unused by the frontend).
- **jjfresh-db** — a Postgres database (Supabase is the actual data store for the UI).

## Notes

- Money is handled in whole shillings (UGX) and fractional quantities are supported up to 4 decimals, matching the mobile app.
- The repo also contains `capacitor.config.ts` and a `mobile/` folder from an older packaging approach; the active mobile app lives in a separate Expo repository.