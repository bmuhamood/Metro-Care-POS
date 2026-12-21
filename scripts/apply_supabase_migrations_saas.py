import os, sys
from pathlib import Path
import psycopg

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = [
    '0001_init.sql',
    '0002_storage_product_images.sql',
    '0003_cash_credits_quick_sale_buttons.sql',
    '0004_users_security_and_password_reset.sql',
    '0005_branch_prices.sql',
    '0006_enable_realtime.sql',
    '0007_enable_rls.sql',
    '0008_user_permissions.sql',
    '0009_tenancy_core.sql',
    '0010_tenant_columns_and_backfill.sql',
    '0011_auth_and_employee_functions.sql',
    '0012_units_and_sale_item_snapshots.sql',
    '0013_atomic_operations.sql',
    '0014_onboarding_subscriptions_platform.sql',
]

# If DB was partially migrated by the older 0009-0012 (business_id model),
# mark those as applied so db push won't re-run conflicting tenant_id migrations.
COMPAT_MARK_APPLIED = [
    '0009_tenancy_core.sql',
    '0010_tenant_columns_and_backfill.sql',
    '0011_auth_and_employee_functions.sql',
    '0012_units_and_sale_item_snapshots.sql',
]

def exec_script(conn, sql):
    conn.pgconn.exec_(sql.encode('utf-8'))
    while True:
        result = conn.pgconn.get_result()
        if result is None:
            break
        if result.status.name in ('FATAL_ERROR','NONFATAL_ERROR'):
            msg = result.error_message.decode('utf-8', errors='ignore').strip()
            raise RuntimeError(msg or f'Postgres error status={result.status.name}')

def main():
    db_url = os.environ.get('DATABASE_URL') or os.environ.get('SUPABASE_DB_URL')
    if not db_url:
        print('ERROR: set DATABASE_URL (Supabase Postgres connection string).')
        print('PowerShell: ="postgresql://postgres.lyrtadtqgozafsfjtyzi:<PASSWORD>@aws-1-<region>.pooler.supabase.com:5432/postgres"')
        sys.exit(2)
    if db_url.startswith('postgres://'):
        db_url = 'postgresql://' + db_url[len('postgres://'):]
    migrations_dir = ROOT / 'supabase' / 'migrations'
    with psycopg.connect(db_url, autocommit=True) as conn:
        exec_script(conn, "create table if not exists public._applied_migrations (name text primary key, applied_at timestamptz not null default now());")
        # Compatibility: detect older partial multi-tenant schema (business_id) and avoid rerunning
        # conflicting tenant_id migrations on this project.
        has_business_id = conn.execute("""select 1 from information_schema.columns where table_schema='public' and table_name='sales' and column_name='business_id'""").fetchone()
        has_tenant_id = conn.execute("""select 1 from information_schema.columns where table_schema='public' and table_name='sales' and column_name='tenant_id'""").fetchone()
        if has_business_id and not has_tenant_id:
            for name in COMPAT_MARK_APPLIED:
                conn.execute('insert into public._applied_migrations(name) values (%s) on conflict (name) do nothing', (name,))
            print('Detected existing business_id schema (partial migration). Marked 0009-0012 as compat-applied.')

        for name in MIGRATIONS:
            sql = (migrations_dir / name).read_text(encoding='utf-8')
            row = conn.execute('select 1 from public._applied_migrations where name=%s', (name,)).fetchone()
            if row:
                print(f'SKIP  {name}')
                continue
            print(f'APPLY {name} ...')
            exec_script(conn, sql)
            conn.execute('insert into public._applied_migrations(name) values (%s) on conflict (name) do nothing', (name,))
            print(f'OK    {name}')
        print('Done.')
if __name__ == '__main__':
    main()
