import os, sys
import psycopg
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sql=(ROOT/'supabase/migrations_compat/0015_initial_compat_bridge.sql').read_text(encoding='utf-8')
url=os.environ.get('DATABASE_URL') or os.environ.get('SUPABASE_DB_URL')
if not url:
    print('ERROR: set DATABASE_URL'); sys.exit(2)
if url.startswith('postgres://'): url='postgresql://'+url[len('postgres://'):]
with psycopg.connect(url, autocommit=True) as conn:
    conn.pgconn.exec_(sql.encode('utf-8'))
    while True:
        r=conn.pgconn.get_result()
        if r is None: break
        if r.status.name in ('FATAL_ERROR','NONFATAL_ERROR'):
            raise RuntimeError(r.error_message.decode('utf-8',errors='ignore'))
    conn.execute("create table if not exists public._applied_migrations(name text primary key, applied_at timestamptz not null default now())")
    conn.execute("insert into public._applied_migrations(name) values ('0015_initial_compat_bridge.sql') on conflict do nothing")
    print('ok')
