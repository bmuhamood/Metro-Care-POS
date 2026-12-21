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
