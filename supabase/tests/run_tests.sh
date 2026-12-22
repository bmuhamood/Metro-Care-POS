#!/usr/bin/env bash
# Local verification of the multi-tenant migrations against a Supabase-shaped Postgres.
# usage: sudo -u postgres ./run_tests.sh        (needs a local postgres server)
set -euo pipefail
export PGOPTIONS="-c client_min_messages=warning"
cd "$(dirname "$0")"
DB=pos_test
M=../migrations
q() { psql -v ON_ERROR_STOP=1 -q -X -d "$DB" "$@"; }
dropdb --if-exists "$DB"; createdb "$DB"
q -f 00_supabase_stub.sql
for f in $M/0001_init.sql $M/0002_storage_product_images.sql $M/0003*.sql $M/0004*.sql $M/0005*.sql $M/0006*.sql $M/0007*.sql $M/0008*.sql; do q -f "$f" > /dev/null; done
q -f 10_seed_legacy.sql
q -c "create temp table _pre as select (select count(*) from sales) s,(select count(*) from products) p, (select count(*) from branch_stock) b;" -c "select * from _pre"
q -f $M/0009_tenancy_core.sql
q -f $M/0010_tenant_columns_and_backfill.sql
q -f $M/0011_auth_and_employee_functions.sql
q -f $M/0012_units_and_sale_item_snapshots.sql
q -f $M/0013_atomic_operations.sql
q -f $M/0014_onboarding_subscriptions_platform.sql
q -f $M/0015_exact_profit_and_report_summary.sql
q -f $M/0016_unit_data_hygiene.sql
q -f $M/0017_login_email_domain.sql
q -f $M/0018_default_sizes_for_weight_products.sql
q -f $M/0019_custom_unit_price.sql
q -f $M/0020_product_barcodes.sql
q -c "select app.migrate_legacy_users('1234') as users_migrated"
q -f 20_second_tenants.sql
q -f ../cutover/0012_rls_cutover.sql
q -t -A -F ' | ' -f 30_tests.sql
q -t -A -F " | " -f 40_admin_script.sql
q -t -A -F " | " -f 50_operations.sql
q -t -A -F " | " -f 55_units_hygiene.sql
q -t -A -F " | " -f 56_product_barcodes.sql
q -t -A -F " | " -f 70_platform.sql
DB=$DB ./60_concurrency.sh
