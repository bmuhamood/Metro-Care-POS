import os, sys
import psycopg
url = os.environ.get('DATABASE_URL') or os.environ.get('SUPABASE_DB_URL')
if not url:
    print('ERROR: set DATABASE_URL'); sys.exit(2)
if url.startswith('postgres://'):
    url = 'postgresql://' + url[len('postgres://'):]
with psycopg.connect(url) as conn:
    def q(sql):
        try:
            return conn.execute(sql).fetchall()
        except Exception as e:
            return [('ERROR', str(e))]
    print('tables:')
    for row in q("""select table_name from information_schema.tables where table_schema='public' order by 1""")[:200]:
        print(' -', row[0])
    print('\nkey counts:')
    for name, sql in [
        ('businesses','select count(*) from public.businesses'),
        ('business_memberships','select count(*) from public.business_memberships'),
        ('subscriptions','select count(*) from public.subscriptions'),
        ('users','select count(*) from public.users'),
        ('branches','select count(*) from public.branches'),
        ('products','select count(*) from public.products'),
        ('sales','select count(*) from public.sales'),
        ('sale_items','select count(*) from public.sale_items'),
        ('_applied_migrations','select count(*) from public._applied_migrations'),
    ]:
        rows=q(sql)
        print(f' {name}: {rows[0][0] if rows and rows[0][0]!="ERROR" else rows}')
