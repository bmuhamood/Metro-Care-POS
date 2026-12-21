# Staging runbook (do this on a STAGING Supabase project, never first on production)

1. **Back up** the database (Supabase dashboard -> Database -> Backups, or `pg_dump`).
2. Link the CLI to the staging project and run `supabase db push` (applies migrations 0001-0014 in order).
3. Run `select app.migrate_legacy_users();` in the SQL editor (moves old users to Supabase Auth logins).
4. Run `supabase/admin/01_create_business.sql` after editing the owner phone/password: example A creates the Metro Care POS owner (platform admin), example B creates a customer business.
5. Deploy the web build (`npm run build`, env: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` only; never the service-role key).
6. **Verify with real Supabase Auth** (this was only tested against a stub): sign in with the owner mobile number, make a sale, add stock, open Subscription, open Platform Admin, register a test business from the login page.
7. Only when 6 passes: run `supabase/cutover/0012_rls_cutover.sql` (transactional; rollback script alongside). Old web/mobile builds stop working after it.
8. Rotate any database password or keys that were ever pasted into chat or committed.

## Not done / known gaps
- Mobile app (`mobile/`) still uses the old direct-write flows for sales and stock; it must be updated before the cut-over if you use it.
- Mobile numbers are not SMS-verified; add CAPTCHA/SMS to registration before opening it publicly.
- No offline queue; no weighing-scale integration.
- Reports are computed in the browser over loaded data (no server-side paging yet).
- Subscription status is derived from dates (no cron needed); manual payments are confirmed by the platform admin, never auto-verified.
