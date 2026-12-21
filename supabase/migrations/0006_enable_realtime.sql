-- 0006_enable_realtime.sql
-- Enable Supabase Realtime (postgres_changes) for every table the POS apps read.
-- Idempotent: safe to run repeatedly. Run this in the Supabase SQL editor.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users', 'branches', 'categories', 'suppliers', 'customers', 'products',
    'branch_stock', 'stock_movements', 'sales', 'stock_transfers', 'notifications',
    'audit_logs', 'expenses', 'credit_sales', 'account_balances', 'capitals',
    'stock_requests', 'stock_additions', 'sale_items', 'stock_request_items',
    'transfer_items', 'quick_sale_buttons', 'cash_credits', 'cash_credit_repayments',
    'system_settings'
  ]
  LOOP
    BEGIN
      EXECUTE format('alter publication supabase_realtime add table %I', t);
    EXCEPTION WHEN OTHERS THEN
      -- Already a member of the publication (or not applicable) - ignore.
      NULL;
    END;
  END LOOP;
END $$;