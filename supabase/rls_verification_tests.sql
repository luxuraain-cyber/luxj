-- ============================================================================
-- LUXURAA — RLS SECURITY VERIFICATION SCRIPT (PHASE 1)
-- Run in Supabase SQL Editor AFTER applying migrations 0001..0004.
-- Wrapped in BEGIN ... ROLLBACK so zero test records remain in your database.
-- ============================================================================

BEGIN;

-- 1. Confirm RLS is enabled on all 24 core tables
SELECT tablename, rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'profiles','user_roles','reseller_profiles','reseller_stores',
    'supplier_profiles','supplier_documents','products','product_variants',
    'supplier_products','product_images','inventory','inventory_movements',
    'reseller_listings','orders','order_items','payments','shipments',
    'commission_ledger','platform_ledger','supplier_settlements',
    'payout_requests','damage_claims','audit_logs','platform_settings'
  )
ORDER BY tablename;

-- 2. Verify ANON role cannot read private tables (should return 0 rows each)
SET LOCAL ROLE anon;

SELECT 'anon_supplier_profiles_count' AS check_name, count(*) AS rows_visible FROM public.supplier_profiles
UNION ALL
SELECT 'anon_supplier_products_count', count(*) FROM public.supplier_products
UNION ALL
SELECT 'anon_reseller_profiles_count', count(*) FROM public.reseller_profiles
UNION ALL
SELECT 'anon_orders_count', count(*) FROM public.orders
UNION ALL
SELECT 'anon_payments_count', count(*) FROM public.payments
UNION ALL
SELECT 'anon_commission_ledger_count', count(*) FROM public.commission_ledger
UNION ALL
SELECT 'anon_platform_ledger_count', count(*) FROM public.platform_ledger
UNION ALL
SELECT 'anon_audit_logs_count', count(*) FROM public.audit_logs;

RESET ROLE;

-- 3. Confirm all 5 Storage buckets exist with expected public/private flags
SELECT id, public, file_size_limit
FROM storage.buckets
WHERE id IN ('product-images', 'store-assets', 'supplier-documents', 'damage-claims', 'payment-proofs')
ORDER BY id;

ROLLBACK;
