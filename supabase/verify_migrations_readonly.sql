-- ============================================================================
-- LUXURAA — READ-ONLY MIGRATION & SECURITY VERIFICATION SCRIPT
-- Safe to run in Supabase SQL Editor at any time (Project: exfclupjmrabqygkbllw).
-- Performs ONLY read-only SELECT queries; modifies NOTHING.
-- ============================================================================

-- 1. Verify application migration tracking ledger (expect 202611220001..202611290006)
SELECT version, name, applied_at, applied_by
FROM public.app_schema_migrations
ORDER BY version;

-- 2. Verify all 38 expected tables (26 core + 12 taxonomy) exist and have RLS enabled
WITH expected_tables(tablename) AS (
  VALUES
    ('app_schema_migrations'),
    ('profiles'),
    ('user_roles'),
    ('reseller_profiles'),
    ('reseller_stores'),
    ('supplier_profiles'),
    ('supplier_documents'),
    ('products'),
    ('product_variants'),
    ('supplier_products'),
    ('product_images'),
    ('inventory'),
    ('inventory_movements'),
    ('reseller_listings'),
    ('orders'),
    ('order_items'),
    ('payments'),
    ('payment_webhook_events'),
    ('shipments'),
    ('commission_ledger'),
    ('platform_ledger'),
    ('supplier_settlements'),
    ('payout_requests'),
    ('damage_claims'),
    ('audit_logs'),
    ('platform_settings'),
    ('product_categories'),
    ('product_subcategories'),
    ('product_design_names'),
    ('product_attributes'),
    ('product_attribute_values'),
    ('product_attribute_category_scopes'),
    ('product_attribute_assignments'),
    ('product_variant_options'),
    ('product_variant_values'),
    ('product_variant_value_links'),
    ('product_tags'),
    ('product_tag_assignments')
)
SELECT
  e.tablename,
  (t.tablename IS NOT NULL) AS table_exists,
  COALESCE(t.rowsecurity, false) AS rls_enabled
FROM expected_tables e
LEFT JOIN pg_tables t
  ON t.schemaname = 'public' AND t.tablename = e.tablename
ORDER BY e.tablename;

-- 3. Verify legacy hardcoded products_category_check constraint is removed (expect 0 rows)
SELECT
  conname AS constraint_name,
  pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.products'::regclass
  AND conname = 'products_category_check';

-- 4. Verify function SECURITY DEFINER settings, search_path, and ACL privileges.
-- Inspects pg_proc.proacl directly via aclexplode() so BOTH default privileges
-- (proacl IS NULL -> implicitly executable by PUBLIC) and explicit ACL grants
-- (where grantee OID 0 represents PUBLIC) are checked cleanly without calling
-- has_function_privilege('public', ...).
WITH role_oids AS (
  SELECT
    (SELECT oid FROM pg_roles WHERE rolname = 'anon') AS anon_oid,
    (SELECT oid FROM pg_roles WHERE rolname = 'authenticated') AS auth_oid,
    (SELECT oid FROM pg_roles WHERE rolname = 'service_role') AS svc_oid
)
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS args,
  p.prosecdef AS is_security_definer,
  p.proconfig AS config_settings,
  (p.proacl IS NULL) AS uses_default_acl,
  CASE
    WHEN p.proacl IS NULL THEN true
    ELSE EXISTS (
      SELECT 1 FROM aclexplode(p.proacl) a
      WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
    )
  END AS public_can_execute,
  CASE
    WHEN p.proacl IS NULL THEN true
    ELSE EXISTS (
      SELECT 1 FROM aclexplode(p.proacl) a
      WHERE a.privilege_type = 'EXECUTE'
        AND (a.grantee = 0 OR a.grantee = ro.anon_oid)
    )
  END AS anon_can_execute,
  CASE
    WHEN p.proacl IS NULL THEN true
    ELSE EXISTS (
      SELECT 1 FROM aclexplode(p.proacl) a
      WHERE a.privilege_type = 'EXECUTE'
        AND (a.grantee = 0 OR a.grantee = ro.auth_oid)
    )
  END AS authenticated_can_execute,
  CASE
    WHEN p.proacl IS NULL THEN true
    ELSE EXISTS (
      SELECT 1 FROM aclexplode(p.proacl) a
      WHERE a.privilege_type = 'EXECUTE'
        AND (a.grantee = 0 OR a.grantee = ro.svc_oid)
    )
  END AS service_role_can_execute,
  COALESCE(p.proacl::text, '<default: PUBLIC=X>') AS raw_acl
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
CROSS JOIN role_oids ro
WHERE n.nspname = 'public'
  AND p.proname IN (
    'set_updated_at',
    'handle_new_auth_user',
    'validate_reseller_listing_price',
    'protect_order_payment_transitions',
    'validate_commission_ledger_entry',
    'prevent_append_only_mutation',
    'get_reseller_commission_summary',
    'has_role',
    'is_admin',
    'is_fulfilment_staff',
    'current_reseller_id',
    'is_active_reseller',
    'current_supplier_id',
    'is_active_supplier',
    'is_product_publicly_visible',
    'is_product_owned_by_current_supplier',
    'is_order_owned_by_current_user',
    'is_order_within_claim_window',
    'can_user_upload_damage_claim',
    'protect_profile_admin_fields',
    'protect_reseller_profile_admin_fields',
    'protect_reseller_store_admin_fields',
    'protect_supplier_profile_admin_fields',
    'get_my_reseller_orders',
    'get_my_supplier_order_lines',
    'get_my_customer_orders',
    'get_my_customer_order_items',
    'get_fulfilment_queue',
    'sync_product_category_name_snapshot',
    'sync_variant_combination_signature',
    'ensure_variant_has_identity',
    'validate_payout_request_bank_details'
  )
ORDER BY p.proname;

-- 5. Verify commission ledger trigger enforces per-reseller advisory + row locking
SELECT
  position('pg_advisory_xact_lock' IN pg_get_functiondef(p.oid)) > 0 AS has_advisory_xact_lock,
  position('FOR UPDATE' IN pg_get_functiondef(p.oid)) > 0 AS has_payout_row_lock
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'validate_commission_ledger_entry';

-- 6. Verify sanitized views and their exposed columns (no wholesale/stock/margin leaks)
SELECT
  v.table_name AS view_name,
  string_agg(c.column_name, ', ' ORDER BY c.ordinal_position) AS exposed_columns,
  has_table_privilege('anon', 'public.' || v.table_name, 'SELECT') AS anon_can_select,
  has_table_privilege('authenticated', 'public.' || v.table_name, 'SELECT') AS authenticated_can_select
FROM information_schema.views v
JOIN information_schema.columns c
  ON c.table_schema = v.table_schema AND c.table_name = v.table_name
WHERE v.table_schema = 'public'
  AND v.table_name IN (
    'public_catalog_view',
    'public_product_variants_view',
    'reseller_catalog_view',
    'reseller_product_variants_view',
    'public_platform_settings_view'
  )
GROUP BY v.table_name
ORDER BY v.table_name;

-- 7. Verify append-only immutability triggers, admin-field triggers & taxonomy triggers
SELECT
  event_object_table AS table_name,
  trigger_name,
  action_timing,
  string_agg(event_manipulation, ', ' ORDER BY event_manipulation) AS events
FROM information_schema.triggers
WHERE event_object_schema = 'public'
GROUP BY event_object_table, trigger_name, action_timing
ORDER BY event_object_table, trigger_name;

-- 8. Verify all RLS policies in public and storage schemas
SELECT
  schemaname,
  tablename,
  policyname,
  cmd,
  roles
FROM pg_policies
WHERE schemaname IN ('public', 'storage')
ORDER BY schemaname, tablename, policyname;

-- 9. Verify all 6 Storage buckets and public/private flags
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id IN (
  'product-images',
  'product-images-staging',
  'store-assets',
  'supplier-documents',
  'damage-claims',
  'payment-proofs'
)
ORDER BY id;

-- 10. Verify INR currency defaults & platform_settings singleton
SELECT id, brand_name, primary_domain, currency, weekly_payout_day, claim_window_hours
FROM public.platform_settings;
