import os
import sys
from pathlib import Path

import psycopg

# Usage (PowerShell):
#   ="postgresql://postgres.<project-ref>:<PASSWORD>@aws-0-<region>.pooler.supabase.com:5432/postgres"
#   python scripts/apply_supabase_migrations.py
# Optional:
#   APPLY_0012=1  (applies atomic checkout RPC draft; review first)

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
    '0009_multitenant_saas_foundation.sql',
    '0010_jj_fresh_tenant_backfill_template.sql',  # idempotent JJ Fresh tenant backfill
    '0011_units_and_sale_item_snapshots.sql',
]
if os.environ.get('APPLY_0012') == '1':
    MIGRATIONS.append('0012_atomic_checkout_rpc_draft.sql')


def exec_script(conn: psycopg.Connection, sql: str) -> None:
    """Execute a multi-statement SQL script (supports DO  ...  / functions)."""
    # Use low-level libpq exec which accepts multi-statement scripts.
    conn.pgconn.exec_(sql.encode('utf-8'))
    # Drain results; raise on error.
    while True:
        result = conn.pgconn.get_result()
        if result is None:
            break
        status = result.status
        # Fatal/error statuses from libpq
        if status.name in ('FATAL_ERROR', 'NONFATAL_ERROR'):
            msg = result.error_message.decode('utf-8', errors='ignore').strip()
            raise RuntimeError(msg or f'Postgres error status={status.name}')


def main():
    db_url = os.environ.get('DATABASE_URL') or os.environ.get('SUPABASE_DB_URL')
    if not db_url:
        print('ERROR: set DATABASE_URL (Supabase Postgres connection string) in your environment.')
        print('PowerShell example:')
        print('  ="postgresql://postgres.lyrtadtqgozafsfjtyzi:<PASSWORD>@aws-0-<region>.pooler.supabase.com:5432/postgres"')
        print('Then run: python scripts/apply_supabase_migrations.py')
        sys.exit(2)

    if db_url.startswith('postgres://'):
        db_url = 'postgresql://' + db_url[len('postgres://'):]

    migrations_dir = ROOT / 'supabase' / 'migrations'
    print(f'Applying {len(MIGRATIONS)} migrations to Supabase...')
    # autocommit because scripts manage their own transactions
    with psycopg.connect(db_url, autocommit=True) as conn:
        exec_script(conn, """
            create table if not exists public._applied_migrations (
              name text primary key,
              applied_at timestamptz not null default now()
            );
        """)

        for name in MIGRATIONS:
            path = migrations_dir / name
            sql = path.read_text(encoding='utf-8')
            row = conn.execute('select 1 from public._applied_migrations where name=%s', (name,)).fetchone()
            if row:
                print(f'SKIP  {name} (already applied)')
                continue
            print(f'APPLY {name} ...')
            try:
                exec_script(conn, sql)
                conn.execute(
                    'insert into public._applied_migrations(name) values (%s) on conflict (name) do nothing',
                    (name,),
                )
                print(f'OK    {name}')
            except Exception as e:
                print(f'FAIL  {name}: {e}')
                raise

        # Show quick verification counts
        checks = [
            ("businesses", "select count(*) from public.businesses"),
            ("memberships", "select count(*) from public.business_memberships"),
            ("products_business_id_null", "select count(*) from public.products where business_id is null"),
            ("sales_business_id_null", "select count(*) from public.sales where business_id is null"),
            ("users_business_id_null", "select count(*) from public.users where business_id is null"),
        ]
        print('\nVerification:')
        for label, q in checks:
            try:
                n = conn.execute(q).fetchone()[0]
                print(f'  {label}: {n}')
            except Exception as e:
                print(f'  {label}: (skipped: {e})')

    print('Migration complete.')


if __name__ == '__main__':
    main()
