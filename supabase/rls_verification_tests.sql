-- ============================================================================
-- LUXURAA — TRANSACTIONAL SECURITY TEST MATRIX (PRE-DEPLOYMENT)
-- Run in Supabase SQL Editor AFTER applying migrations 0001..0006.
-- Wrapped in BEGIN ... ROLLBACK so ZERO test records persist in production.
-- Covers:
--   - anon, customer (owner + cross-customer), active & pending reseller,
--     active & pending supplier, fulfilment_staff, admin
--   - cross-reseller, cross-supplier & cross-customer isolation
--   - customer PII, wholesale cost, platform margin & inventory count leaks
--   - product approval workflow & staging vs published storage isolation
--   - damage-claim deadline rules (NULL expiry fail-closed, delivered_at fallback,
--     expired/rejected claims blocked, active open/under_review claims preserved)
--   - explicit INSERT / SELECT / UPDATE / DELETE tests across ALL 6 storage buckets
--   - taxonomy RLS, category/subcategory integrity & variant signature sync
--     (INSERT, UPDATE move recalculating OLD + NEW, DELETE link, DELETE last link,
--     and duplicate combinations)
--   - commission ledger concurrency locks, sequential exhaustion & immutability
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. SEED ISOLATED EPHEMERAL TEST FIXTURES (ROLLED BACK AT END)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_admin_uid uuid := '11111111-1111-1111-1111-111111111111';
  v_staff_uid uuid := '22222222-2222-2222-2222-222222222222';
  v_cust_uid  uuid := '33333333-3333-3333-3333-333333333333';
  v_cust2_uid uuid := '33333333-3333-3333-3333-333333333334';
  v_res1_uid  uuid := '44444444-4444-4444-4444-444444444444';
  v_res2_uid  uuid := '55555555-5555-5555-5555-555555555555';
  v_res3_uid  uuid := '55555555-5555-5555-5555-555555555556'; -- pending reseller
  v_sup1_uid  uuid := '66666666-6666-6666-6666-666666666666';
  v_sup2_uid  uuid := '77777777-7777-7777-7777-777777777777';
  v_sup3_uid  uuid := '77777777-7777-7777-7777-777777777778'; -- pending supplier

  v_res1_id uuid := 'aaaa1111-1111-1111-1111-111111111111';
  v_res2_id uuid := 'aaaa2222-2222-2222-2222-222222222222';
  v_res3_id uuid := 'aaaa3333-3333-3333-3333-333333333333';
  v_store1_id uuid := 'bbbb1111-1111-1111-1111-111111111111';
  v_store3_id uuid := 'bbbb3333-3333-3333-3333-333333333333';
  v_sup1_id uuid := 'cccc1111-1111-1111-1111-111111111111';
  v_sup2_id uuid := 'cccc2222-2222-2222-2222-222222222222';
  v_sup3_id uuid := 'cccc3333-3333-3333-3333-333333333333';

  v_cat1_id uuid := '10000000-0000-0000-0000-000000000001';
  v_cat2_id uuid := '10000000-0000-0000-0000-000000000002';
  v_sub1_id uuid := '20000000-0000-0000-0000-000000000001';
  v_sub2_id uuid := '20000000-0000-0000-0000-000000000002';
  v_des1_id uuid := '30000000-0000-0000-0000-000000000001';
  v_attr1_id uuid := '40000000-0000-0000-0000-000000000001';
  v_attrv1_id uuid := '41000000-0000-0000-0000-000000000001';
  v_opt_col_id uuid := '50000000-0000-0000-0000-000000000001';
  v_opt_sz_id  uuid := '50000000-0000-0000-0000-000000000002';
  v_val_col1_id uuid := '51000000-0000-0000-0000-000000000001';
  v_val_col2_id uuid := '51000000-0000-0000-0000-000000000003';
  v_val_sz1_id  uuid := '51000000-0000-0000-0000-000000000002';
  v_tag1_id uuid := '60000000-0000-0000-0000-000000000001';

  v_prod_id      uuid := 'dddd1111-1111-1111-1111-111111111111';
  v_prod_pend_id uuid := 'dddd1111-1111-1111-1111-111111111112';
  v_var_id       uuid := 'dddd2222-2222-2222-2222-222222222222';
  v_inv_id       uuid := 'dddd3333-3333-3333-3333-333333333333';

  v_ord_id                uuid := 'eeee1111-1111-1111-1111-111111111111';
  v_ord_transit_id        uuid := 'eeee1111-1111-1111-1111-111111111112';
  v_ord_null_fail_id      uuid := 'eeee1111-1111-1111-1111-111111111113';
  v_ord_null_fallback_ok  uuid := 'eeee1111-1111-1111-1111-111111111114';
  v_ord_null_fallback_exp uuid := 'eeee1111-1111-1111-1111-111111111115';
  v_ord_exp_open_claim_id uuid := 'eeee1111-1111-1111-1111-111111111116';
  v_ord_exp_rej_claim_id  uuid := 'eeee1111-1111-1111-1111-111111111117';
  v_ord_cust2_id          uuid := 'eeee1111-1111-1111-1111-111111111118';

  v_pay_id uuid := 'eeee2222-2222-2222-2222-222222222222';
  v_pr1_id uuid := 'ffff1111-1111-1111-1111-111111111111';
BEGIN
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES
    (v_admin_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-admin@luxuraa.test', 'x', now(), '{"provider":"email"}'::jsonb, '{"full_name":"Admin Test"}'::jsonb, now(), now()),
    (v_staff_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-staff@luxuraa.test', 'x', now(), '{"provider":"email"}'::jsonb, '{"full_name":"Staff Test"}'::jsonb, now(), now()),
    (v_cust_uid,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-cust@luxuraa.test',  'x', now(), '{"provider":"email"}'::jsonb, '{"full_name":"Customer One"}'::jsonb, now(), now()),
    (v_cust2_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-cust2@luxuraa.test', 'x', now(), '{"provider":"email"}'::jsonb, '{"full_name":"Customer Two"}'::jsonb, now(), now()),
    (v_res1_uid,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-res1@luxuraa.test',  'x', now(), '{"provider":"email"}'::jsonb, '{"full_name":"Reseller One"}'::jsonb, now(), now()),
    (v_res2_uid,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-res2@luxuraa.test',  'x', now(), '{"provider":"email"}'::jsonb, '{"full_name":"Reseller Two"}'::jsonb, now(), now()),
    (v_res3_uid,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-res3@luxuraa.test',  'x', now(), '{"provider":"email"}'::jsonb, '{"full_name":"Reseller Pending"}'::jsonb, now(), now()),
    (v_sup1_uid,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-sup1@luxuraa.test',  'x', now(), '{"provider":"email"}'::jsonb, '{"full_name":"Supplier One"}'::jsonb, now(), now()),
    (v_sup2_uid,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-sup2@luxuraa.test',  'x', now(), '{"provider":"email"}'::jsonb, '{"full_name":"Supplier Two"}'::jsonb, now(), now()),
    (v_sup3_uid,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sec-sup3@luxuraa.test',  'x', now(), '{"provider":"email"}'::jsonb, '{"full_name":"Supplier Pending"}'::jsonb, now(), now());

  INSERT INTO public.user_roles (user_id, role) VALUES
    (v_admin_uid, 'admin'),
    (v_staff_uid, 'fulfilment_staff'),
    (v_res1_uid,  'reseller'),
    (v_res2_uid,  'reseller'),
    (v_res3_uid,  'reseller'),
    (v_sup1_uid,  'supplier'),
    (v_sup2_uid,  'supplier'),
    (v_sup3_uid,  'supplier')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.reseller_profiles (id, user_id, approval_status, bank_account_holder, bank_name, bank_account_number, bank_account_last4, bank_ifsc)
  VALUES
    (v_res1_id, v_res1_uid, 'active',           'Reseller One',     'HDFC Bank',  '501000000001', '0001', 'HDFC0000001'),
    (v_res2_id, v_res2_uid, 'active',           'Reseller Two',     'ICICI Bank', '004200000002', '0002', 'ICIC0000002'),
    (v_res3_id, v_res3_uid, 'pending_approval', 'Reseller Pending', 'SBI Bank',   '300100000003', '0003', 'SBIN0000003');

  INSERT INTO public.reseller_stores (id, reseller_id, store_name, slug, is_live)
  VALUES
    (v_store1_id, v_res1_id, 'Test Boutique One',      'test-boutique-one',      true),
    (v_store3_id, v_res3_id, 'Pending Boutique Three', 'pending-boutique-three', false);

  INSERT INTO public.supplier_profiles (id, user_id, business_name, business_type, contact_name, business_email, phone, city, gst_number, verification_status)
  VALUES
    (v_sup1_id, v_sup1_uid, 'Jaipur Secret Guild', 'manufacturer', 'Sup1', 'sup1@luxuraa.test', '+919999900001', 'Jaipur', '08AAACT0001A1Z5', 'active'),
    (v_sup2_id, v_sup2_uid, 'Surat Secret Guild',  'wholesaler',   'Sup2', 'sup2@luxuraa.test', '+919999900002', 'Surat',  '24AAACT0002B1Z5', 'active'),
    (v_sup3_id, v_sup3_uid, 'Pending Guild Three', 'wholesaler',   'Sup3', 'sup3@luxuraa.test', '+919999900003', 'Delhi',  '07AAACT0003C1Z5', 'pending_verification');

  -- Ephemeral taxonomy fixtures (rolled back at end)
  INSERT INTO public.product_categories (id, name, slug, sort_order) VALUES
    (v_cat1_id, 'Sec Cat Alpha', 'sec-cat-alpha', 1),
    (v_cat2_id, 'Sec Cat Beta',  'sec-cat-beta',  2);

  INSERT INTO public.product_subcategories (id, category_id, name, slug, sort_order) VALUES
    (v_sub1_id, v_cat1_id, 'Sec Sub A1', 'sec-sub-a1', 1),
    (v_sub2_id, v_cat2_id, 'Sec Sub B1', 'sec-sub-b1', 1);

  INSERT INTO public.product_design_names (id, name, slug, category_id, subcategory_id) VALUES
    (v_des1_id, 'Sec Design One', 'sec-design-one', v_cat1_id, v_sub1_id);

  INSERT INTO public.product_attributes (id, code, name, data_type) VALUES
    (v_attr1_id, 'sec_attr_1', 'Sec Attribute One', 'select');

  INSERT INTO public.product_attribute_values (id, attribute_id, value, slug) VALUES
    (v_attrv1_id, v_attr1_id, 'Sec Value 1', 'sec-value-1');

  INSERT INTO public.product_variant_options (id, code, name, display_type) VALUES
    (v_opt_col_id, 'sec_colour', 'Sec Colour', 'swatch'),
    (v_opt_sz_id,  'sec_size',   'Sec Size',   'pill');

  INSERT INTO public.product_variant_values (id, option_id, value, slug, swatch_hex) VALUES
    (v_val_col1_id, v_opt_col_id, 'Champagne', 'champagne', '#C9A96E'),
    (v_val_col2_id, v_opt_col_id, 'Rose',      'rose',      '#D4A373'),
    (v_val_sz1_id,  v_opt_sz_id,  '16 in',     '16-in',     NULL);

  INSERT INTO public.product_tags (id, name, slug) VALUES
    (v_tag1_id, 'Sec Tag One', 'sec-tag-one');

  -- Approved published product + pending unapproved product
  INSERT INTO public.products (id, sku, slug, name, category, category_id, subcategory_id, design_name_id, approval_status, is_active, is_published, reseller_base_price, flagship_retail_price, min_retail_price, submitted_by_user_id)
  VALUES
    (v_prod_id,      'SEC-TEST-001', 'sec-test-collar',  'Security Test Collar',  'Sec Cat Alpha', v_cat1_id, v_sub1_id, v_des1_id, 'approved', true,  true,  1500, 2499, 1500, v_sup1_uid),
    (v_prod_pend_id, 'SEC-PEND-002', 'sec-pending-item', 'Security Pending Item', 'Sec Cat Alpha', v_cat1_id, v_sub1_id, NULL,      'pending',  false, false, 0,    0,    0,    v_sup1_uid);

  INSERT INTO public.product_variants (id, product_id, variant_sku, finish_name, size_value, base_price_delta, retail_price_delta)
  VALUES (v_var_id, v_prod_id, 'SEC-TEST-001-G', '18K Champagne Gold', '16 in', 100, 200);

  INSERT INTO public.supplier_products (product_id, supplier_id, supplier_sku, wholesale_purchase_cost, platform_margin, packing_charge, delivery_allocation)
  VALUES
    (v_prod_id,      v_sup1_id, 'SUP-RAW-001', 900, 400, 80, 120),
    (v_prod_pend_id, v_sup1_id, 'SUP-RAW-002', 800, 0,   0,  0);

  INSERT INTO public.product_attribute_assignments (product_id, attribute_id, attribute_value_id)
  VALUES (v_prod_id, v_attr1_id, v_attrv1_id);

  INSERT INTO public.product_tag_assignments (product_id, tag_id)
  VALUES (v_prod_id, v_tag1_id);

  INSERT INTO public.inventory (id, product_id, variant_id, on_hand_qty, reserved_qty, low_stock_threshold)
  VALUES (v_inv_id, v_prod_id, v_var_id, 42, 3, 10);

  -- Orders covering all damage-claim window cases + customer isolation
  INSERT INTO public.orders (id, order_number, source, customer_user_id, reseller_id, reseller_store_id, reseller_store_name_snapshot, customer_name, customer_email, customer_phone, shipping_address_line1, city, postal_code, order_status, payment_status, retail_subtotal, grand_total, reseller_base_total, wholesale_cost_total, platform_margin_total, packing_total, delivery_allocation_total, reseller_earnings_total, delivered_at, claim_window_ends_at)
  VALUES
    -- 1. Delivered + explicit active claim_window_ends_at
    (v_ord_id,                'LX-SEC-9901', 'reseller_store', v_cust_uid,  v_res1_id, v_store1_id, 'Test Boutique One', 'Priya Secret', 'priya.secret@example.in', '+919876543210', '42 Marine Drive', 'Mumbai', '400001', 'delivered',  'captured', 2200, 2200, 1500, 900, 400, 80, 120, 700, now() - interval '2 hours',  now() + interval '46 hours'),
    -- 2. In transit (not delivered)
    (v_ord_transit_id,        'LX-SEC-9902', 'flagship',       v_cust_uid,  NULL,      NULL,        NULL,                'Priya Secret', 'priya.secret@example.in', '+919876543210', '42 Marine Drive', 'Mumbai', '400001', 'dispatched', 'captured', 2499, 2499, 1500, 900, 400, 80, 120, 0,   NULL,                       NULL),
    -- 3. Delivered + BOTH claim_window_ends_at AND delivered_at NULL -> must fail closed
    (v_ord_null_fail_id,      'LX-SEC-9903', 'flagship',       v_cust_uid,  NULL,      NULL,        NULL,                'Priya Secret', 'priya.secret@example.in', '+919876543210', '42 Marine Drive', 'Mumbai', '400001', 'delivered',  'captured', 2499, 2499, 1500, 900, 400, 80, 120, 0,   NULL,                       NULL),
    -- 4. Delivered + NULL claim_window_ends_at + delivered 10h ago (< 48h window) -> fallback active
    (v_ord_null_fallback_ok,  'LX-SEC-9904', 'flagship',       v_cust_uid,  NULL,      NULL,        NULL,                'Priya Secret', 'priya.secret@example.in', '+919876543210', '42 Marine Drive', 'Mumbai', '400001', 'delivered',  'captured', 2499, 2499, 1500, 900, 400, 80, 120, 0,   now() - interval '10 hours', NULL),
    -- 5. Delivered + NULL claim_window_ends_at + delivered 72h ago (> 48h window) -> fallback expired
    (v_ord_null_fallback_exp, 'LX-SEC-9905', 'flagship',       v_cust_uid,  NULL,      NULL,        NULL,                'Priya Secret', 'priya.secret@example.in', '+919876543210', '42 Marine Drive', 'Mumbai', '400001', 'delivered',  'captured', 2499, 2499, 1500, 900, 400, 80, 120, 0,   now() - interval '72 hours', NULL),
    -- 6. Delivered + expired claim_window_ends_at + existing OPEN claim -> storage upload preserved
    (v_ord_exp_open_claim_id, 'LX-SEC-9906', 'flagship',       v_cust_uid,  NULL,      NULL,        NULL,                'Priya Secret', 'priya.secret@example.in', '+919876543210', '42 Marine Drive', 'Mumbai', '400001', 'delivered',  'captured', 2499, 2499, 1500, 900, 400, 80, 120, 0,   now() - interval '96 hours', now() - interval '48 hours'),
    -- 7. Delivered + expired claim_window_ends_at + existing REJECTED claim -> blocked
    (v_ord_exp_rej_claim_id,  'LX-SEC-9907', 'flagship',       v_cust_uid,  NULL,      NULL,        NULL,                'Priya Secret', 'priya.secret@example.in', '+919876543210', '42 Marine Drive', 'Mumbai', '400001', 'delivered',  'captured', 2499, 2499, 1500, 900, 400, 80, 120, 0,   now() - interval '96 hours', now() - interval '48 hours'),
    -- 8. Delivered order belonging to Customer 2
    (v_ord_cust2_id,          'LX-SEC-9908', 'flagship',       v_cust2_uid, NULL,      NULL,        NULL,                'Other Cust',   'cust2.secret@example.in', '+919876543211', '10 Park Street',  'Kolkata','700016', 'delivered',  'captured', 2499, 2499, 1500, 900, 400, 80, 120, 0,   now() - interval '2 hours',  now() + interval '46 hours');

  INSERT INTO public.damage_claims (claim_number, order_id, reason, customer_notes, status)
  VALUES
    ('CLM-SEC-OPEN-1', v_ord_exp_open_claim_id, 'damaged_in_transit', 'Open claim needing more photos', 'open'),
    ('CLM-SEC-REJ-1',  v_ord_exp_rej_claim_id,  'defective',          'Rejected old claim',            'rejected');

  INSERT INTO public.order_items (order_id, product_id, variant_id, supplier_id, sku, product_name, quantity, unit_retail_price, unit_reseller_base_price, unit_wholesale_cost, unit_platform_margin, unit_packing_charge, unit_delivery_allocation, unit_reseller_earnings, line_retail_total)
  VALUES (v_ord_id, v_prod_id, v_var_id, v_sup1_id, 'SEC-TEST-001', 'Security Test Collar', 1, 2200, 1500, 900, 400, 80, 120, 700, 2200);

  INSERT INTO public.payments (id, order_id, gateway, gateway_order_id, gateway_payment_id, amount, status)
  VALUES (v_pay_id, v_ord_id, 'razorpay', 'order_sec_1', 'pay_sec_1', 2200, 'captured');

  INSERT INTO public.commission_ledger (reseller_id, order_id, entry_type, amount, description)
  VALUES
    (v_res1_id, v_ord_id, 'order_accrual_pending', 700, 'Accrued'),
    (v_res1_id, v_ord_id, 'commission_unlocked',   700, 'Unlocked');

  INSERT INTO public.payout_requests (id, reference_code, reseller_id, requested_amount, scheduled_monday, status, bank_snapshot)
  VALUES (v_pr1_id, 'WD-SEC-01', v_res1_id, 500, current_date, 'requested', '{"accountHolderName":"Reseller One","bankName":"HDFC Bank","accountNumber":"501000000001","routingOrIfsc":"HDFC0000001"}'::jsonb);

  INSERT INTO public.commission_ledger (reseller_id, payout_request_id, entry_type, amount, description)
  VALUES (v_res1_id, v_pr1_id, 'payout_reserved', 500, 'Reserved');

  -- Ephemeral storage objects across ALL 6 buckets for SELECT / UPDATE / DELETE tests
  INSERT INTO storage.objects (bucket_id, name, owner)
  VALUES
    ('product-images',         v_prod_id::text || '/hero.jpg',                                   v_admin_uid),
    ('product-images-staging', v_sup1_id::text || '/sup1-draft.jpg',                             v_sup1_uid),
    ('product-images-staging', v_sup2_id::text || '/sup2-draft.jpg',                             v_sup2_uid),
    ('store-assets',           v_res1_id::text || '/r1-logo.png',                                v_res1_uid),
    ('store-assets',           v_res2_id::text || '/r2-logo.png',                                v_res2_uid),
    ('supplier-documents',     v_sup1_id::text || '/gst-sup1.pdf',                               v_sup1_uid),
    ('supplier-documents',     v_sup2_id::text || '/gst-sup2.pdf',                               v_sup2_uid),
    ('damage-claims',          v_cust_uid::text  || '/' || v_ord_id::text       || '/c1.jpg',    v_cust_uid),
    ('damage-claims',          v_cust2_uid::text || '/' || v_ord_cust2_id::text || '/c2.jpg',    v_cust2_uid),
    ('payment-proofs',         'payouts/WD-SEC-01-utr.pdf',                                      v_admin_uid);
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. ANON SECURITY CHECKS (CATALOG + STORAGE CRUD ACROSS ALL 6 BUCKETS)
-- ----------------------------------------------------------------------------
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.role', 'anon', true);
SELECT set_config('request.jwt.claim.sub', '', true);

DO $$
DECLARE
  v_cnt integer;
  v_blocked boolean;
  v_bucket text;
BEGIN
  -- Catalog visibility: approved visible, pending hidden
  SELECT count(*) INTO v_cnt FROM public.public_catalog_view WHERE sku = 'SEC-TEST-001';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'ANON_FAIL: public_catalog_view missing approved product'; END IF;
  IF (SELECT count(*) FROM public.public_catalog_view WHERE sku = 'SEC-PEND-002') > 0 THEN
    RAISE EXCEPTION 'ANON_FAIL: unapproved product leaked in public_catalog_view';
  END IF;

  -- Direct table / reseller view / sensitive table access denied (revoked privileges OR 0 rows)
  v_blocked := false;
  BEGIN PERFORM * FROM public.reseller_catalog_view; EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'ANON_FAIL: anon queried public.reseller_catalog_view'; END IF;

  DECLARE
    v_tbl text;
  BEGIN
    FOREACH v_tbl IN ARRAY ARRAY[
      'public.products',
      'public.inventory',
      'public.supplier_profiles',
      'public.supplier_products',
      'public.reseller_profiles',
      'public.orders',
      'public.order_items',
      'public.payments',
      'public.payment_webhook_events',
      'public.platform_settings'
    ] LOOP
      v_blocked := false;
      BEGIN
        EXECUTE format('SELECT count(*) FROM %s', v_tbl) INTO v_cnt;
        IF v_cnt = 0 THEN
          v_blocked := true;
        END IF;
      EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
      END;
      IF NOT v_blocked THEN
        RAISE EXCEPTION 'ANON_FAIL: anon accessed %', v_tbl;
      END IF;
    END LOOP;
  END;

  -- Storage SELECT: public buckets allowed, private/staging buckets return 0 rows
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'product-images') < 1 THEN
    RAISE EXCEPTION 'ANON_FAIL: anon could not read product-images';
  END IF;
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'store-assets') < 1 THEN
    RAISE EXCEPTION 'ANON_FAIL: anon could not read store-assets';
  END IF;
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id IN ('product-images-staging', 'supplier-documents', 'damage-claims', 'payment-proofs')) > 0 THEN
    RAISE EXCEPTION 'ANON_FAIL: anon read private/staging bucket objects';
  END IF;

  -- Storage INSERT / UPDATE / DELETE: blocked across ALL 6 buckets for anon
  FOREACH v_bucket IN ARRAY ARRAY['product-images', 'product-images-staging', 'store-assets', 'supplier-documents', 'damage-claims', 'payment-proofs'] LOOP
    v_blocked := false;
    BEGIN
      INSERT INTO storage.objects (bucket_id, name) VALUES (v_bucket, 'anon/test.jpg');
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'ANON_FAIL: anon inserted into bucket %', v_bucket; END IF;

    v_blocked := false;
    BEGIN
      UPDATE storage.objects SET name = name || '.x' WHERE bucket_id = v_bucket;
      IF NOT FOUND THEN v_blocked := true; END IF;
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'ANON_FAIL: anon updated bucket %', v_bucket; END IF;

    v_blocked := false;
    BEGIN
      DELETE FROM storage.objects WHERE bucket_id = v_bucket;
      IF NOT FOUND THEN v_blocked := true; END IF;
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'ANON_FAIL: anon deleted from bucket %', v_bucket; END IF;
  END LOOP;

  -- has_role denied to anon
  v_blocked := false;
  BEGIN PERFORM public.has_role('11111111-1111-1111-1111-111111111111', 'admin'); EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'ANON_FAIL: anon executed has_role'; END IF;
END;
$$;

RESET ROLE;

-- ----------------------------------------------------------------------------
-- 2. CUSTOMER CHECKS (CLAIM DEADLINES + STORAGE CRUD ACROSS ALL 6 BUCKETS)
-- ----------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true); -- Customer 1

DO $$
DECLARE
  v_cnt integer;
  v_blocked boolean;
  v_bucket text;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.get_my_customer_orders();
  IF v_cnt <> 7 THEN RAISE EXCEPTION 'CUST_FAIL: expected 7 orders for cust1, got %', v_cnt; END IF;

  IF (SELECT count(*) FROM public.orders) <> 0 THEN RAISE EXCEPTION 'CUST_FAIL: read raw orders'; END IF;
  IF (SELECT count(*) FROM public.order_items) <> 0 THEN RAISE EXCEPTION 'CUST_FAIL: read raw order_items'; END IF;
  IF (SELECT count(*) FROM public.reseller_catalog_view) <> 0 THEN RAISE EXCEPTION 'CUST_FAIL: saw reseller_catalog_view'; END IF;
  IF (SELECT count(*) FROM public.inventory) <> 0 THEN RAISE EXCEPTION 'CUST_FAIL: saw inventory'; END IF;

  IF public.has_role('11111111-1111-1111-1111-111111111111', 'admin') THEN
    RAISE EXCEPTION 'CUST_FAIL: probed admin role via has_role';
  END IF;

  v_blocked := false;
  BEGIN INSERT INTO public.user_roles (user_id, role) VALUES ('33333333-3333-3333-3333-333333333333', 'admin');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'CUST_FAIL: self-assigned admin role'; END IF;

  v_blocked := false;
  BEGIN INSERT INTO public.product_categories (name, slug) VALUES ('Fake Cat', 'fake-cat');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'CUST_FAIL: created product category'; END IF;

  -- 2A. DAMAGE CLAIMS & DEADLINE RULES:
  -- Positive 1: Valid explicit claim_window_ends_at (both claim row & storage upload allowed)
  INSERT INTO public.damage_claims (claim_number, order_id, reason, customer_notes)
  VALUES ('CLM-SEC-NEW-1', 'eeee1111-1111-1111-1111-111111111111', 'damaged_in_transit', 'Valid active window');
  INSERT INTO storage.objects (bucket_id, name)
  VALUES ('damage-claims', '33333333-3333-3333-3333-333333333333/eeee1111-1111-1111-1111-111111111111/valid.jpg');

  -- Positive 2: NULL claim_window_ends_at + delivered_at 10h ago (< 48h platform_settings window) -> allowed
  INSERT INTO storage.objects (bucket_id, name)
  VALUES ('damage-claims', '33333333-3333-3333-3333-333333333333/eeee1111-1111-1111-1111-111111111114/fallback-ok.jpg');

  -- Positive 3: Expired window BUT active 'open' claim exists -> preserves additional evidence upload
  INSERT INTO storage.objects (bucket_id, name)
  VALUES ('damage-claims', '33333333-3333-3333-3333-333333333333/eeee1111-1111-1111-1111-111111111116/more-proof.jpg');

  -- Negative 1: NULL claim_window_ends_at AND NULL delivered_at -> MUST FAIL CLOSED
  v_blocked := false;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name)
    VALUES ('damage-claims', '33333333-3333-3333-3333-333333333333/eeee1111-1111-1111-1111-111111111113/null-fail.jpg');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'CUST_FAIL: NULL claim_window_ends_at + NULL delivered_at permitted upload'; END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO public.damage_claims (claim_number, order_id, reason, customer_notes)
    VALUES ('CLM-SEC-NULL-FAIL', 'eeee1111-1111-1111-1111-111111111113', 'defective', 'Should fail closed');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'CUST_FAIL: NULL claim_window_ends_at + NULL delivered_at permitted claim row insert'; END IF;

  -- Negative 2: NULL claim_window_ends_at + delivered_at 72h ago (> 48h window) -> MUST FAIL
  v_blocked := false;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name)
    VALUES ('damage-claims', '33333333-3333-3333-3333-333333333333/eeee1111-1111-1111-1111-111111111115/fallback-exp.jpg');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'CUST_FAIL: expired delivered_at fallback permitted upload'; END IF;

  -- Negative 3: Expired window + terminal 'rejected' claim -> MUST FAIL
  v_blocked := false;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name)
    VALUES ('damage-claims', '33333333-3333-3333-3333-333333333333/eeee1111-1111-1111-1111-111111111117/rej-exp.jpg');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'CUST_FAIL: expired rejected claim permitted upload'; END IF;

  -- Negative 4: Expired window + open claim -> new damage_claims INSERT blocked (storage upload only)
  v_blocked := false;
  BEGIN
    INSERT INTO public.damage_claims (claim_number, order_id, reason, customer_notes)
    VALUES ('CLM-SEC-DUP-EXP', 'eeee1111-1111-1111-1111-111111111116', 'defective', 'New claim after expiry');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'CUST_FAIL: created new claim row after window expiry'; END IF;

  -- Negative 5: Undelivered order + non-UUID path + cross-customer path
  v_blocked := false;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name)
    VALUES ('damage-claims', '33333333-3333-3333-3333-333333333333/eeee1111-1111-1111-1111-111111111112/transit.jpg');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'CUST_FAIL: uploaded claim proof for undelivered order'; END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name)
    VALUES ('damage-claims', '33333333-3333-3333-3333-333333333333/not-a-uuid/bad.jpg');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'CUST_FAIL: uploaded claim proof with non-UUID order folder'; END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name)
    VALUES ('damage-claims', '33333333-3333-3333-3333-333333333334/eeee1111-1111-1111-1111-111111111118/hijack.jpg');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'CUST_FAIL: customer uploaded into another customer damage-claims folder'; END IF;

  -- Negative 6: Cross-customer RPC order-items access blocked
  v_blocked := false;
  BEGIN
    PERFORM * FROM public.get_my_customer_order_items('eeee1111-1111-1111-1111-111111111118');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'CUST_FAIL: customer inspected Customer 2 order items'; END IF;

  -- 2B. Customer storage SELECT/UPDATE/DELETE checks across ALL 6 buckets:
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'damage-claims' AND name LIKE '33333333-3333-3333-3333-333333333333/%') < 1 THEN
    RAISE EXCEPTION 'CUST_FAIL: customer could not SELECT own damage-claims objects';
  END IF;
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'damage-claims' AND name LIKE '33333333-3333-3333-3333-333333333334/%') > 0 THEN
    RAISE EXCEPTION 'CUST_FAIL: customer read another customer damage-claims objects';
  END IF;
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id IN ('product-images-staging', 'supplier-documents', 'payment-proofs')) > 0 THEN
    RAISE EXCEPTION 'CUST_FAIL: customer read private/staging storage buckets';
  END IF;
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'product-images') < 1 THEN
    RAISE EXCEPTION 'CUST_FAIL: customer could not read public product-images';
  END IF;
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'store-assets') < 1 THEN
    RAISE EXCEPTION 'CUST_FAIL: customer could not read public store-assets';
  END IF;

  -- Customer cannot INSERT into other 5 buckets, nor UPDATE/DELETE in any of the 6 buckets
  FOREACH v_bucket IN ARRAY ARRAY['product-images', 'product-images-staging', 'store-assets', 'supplier-documents', 'payment-proofs'] LOOP
    v_blocked := false;
    BEGIN INSERT INTO storage.objects (bucket_id, name) VALUES (v_bucket, 'cust/x.jpg');
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'CUST_FAIL: customer inserted into bucket %', v_bucket; END IF;
  END LOOP;

  FOREACH v_bucket IN ARRAY ARRAY['product-images', 'product-images-staging', 'store-assets', 'supplier-documents', 'damage-claims', 'payment-proofs'] LOOP
    v_blocked := false;
    BEGIN
      UPDATE storage.objects SET name = name || '.x' WHERE bucket_id = v_bucket;
      IF NOT FOUND THEN v_blocked := true; END IF;
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'CUST_FAIL: customer updated bucket %', v_bucket; END IF;

    v_blocked := false;
    BEGIN
      DELETE FROM storage.objects WHERE bucket_id = v_bucket;
      IF NOT FOUND THEN v_blocked := true; END IF;
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'CUST_FAIL: customer deleted from bucket %', v_bucket; END IF;
  END LOOP;
END;
$$;

RESET ROLE;

-- ----------------------------------------------------------------------------
-- 3. RESELLER CHECKS (ACTIVE VS PENDING + CROSS-RESELLER + ALL-BUCKET STORAGE)
-- ----------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', true); -- Active Reseller 1

DO $$
DECLARE
  v_cnt integer;
  v_avail numeric;
  v_blocked boolean;
  v_bucket text;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.reseller_catalog_view WHERE sku = 'SEC-TEST-001';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'RES_FAIL: active reseller cannot read reseller_catalog_view'; END IF;
  IF (SELECT count(*) FROM public.reseller_catalog_view WHERE sku = 'SEC-PEND-002') > 0 THEN
    RAISE EXCEPTION 'RES_FAIL: pending product leaked into reseller_catalog_view';
  END IF;

  SELECT available_to_withdraw INTO v_avail
  FROM public.get_reseller_commission_summary('aaaa1111-1111-1111-1111-111111111111');
  IF v_avail <> 200 THEN RAISE EXCEPTION 'RES_FAIL: expected available=200, got %', v_avail; END IF;

  v_blocked := false;
  BEGIN PERFORM * FROM public.get_reseller_commission_summary('aaaa2222-2222-2222-2222-222222222222');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'RES_FAIL: Reseller 1 accessed Reseller 2 commission summary'; END IF;

  IF (SELECT count(*) FROM public.inventory) > 0 THEN RAISE EXCEPTION 'RES_FAIL: saw inventory'; END IF;
  IF (SELECT count(*) FROM public.supplier_products) > 0 THEN RAISE EXCEPTION 'RES_FAIL: saw supplier_products'; END IF;
  IF (SELECT count(*) FROM public.supplier_profiles) > 0 THEN RAISE EXCEPTION 'RES_FAIL: saw supplier_profiles'; END IF;
  IF (SELECT count(*) FROM public.orders) > 0 THEN RAISE EXCEPTION 'RES_FAIL: saw raw orders'; END IF;
  IF (SELECT count(*) FROM public.reseller_profiles WHERE id = 'aaaa2222-2222-2222-2222-222222222222') > 0 THEN
    RAISE EXCEPTION 'RES_FAIL: cross-reseller profile leak';
  END IF;

  v_blocked := false;
  BEGIN UPDATE public.reseller_profiles SET approval_status = 'paused' WHERE user_id = auth.uid();
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'RES_FAIL: mutated own approval_status'; END IF;

  v_blocked := false;
  BEGIN UPDATE public.reseller_stores SET custom_domain_status = 'verified' WHERE id = 'bbbb1111-1111-1111-1111-111111111111';
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'RES_FAIL: self-verified custom domain'; END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO public.reseller_listings (reseller_store_id, product_id, retail_price)
    VALUES ('bbbb1111-1111-1111-1111-111111111111', 'dddd1111-1111-1111-1111-111111111111', 999);
  EXCEPTION WHEN raise_exception THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'RES_FAIL: listed below reseller_base_price'; END IF;

  -- Storage CRUD for active Reseller 1:
  -- Own store-assets/<res1_id>/ : INSERT, SELECT, UPDATE, DELETE allowed
  INSERT INTO storage.objects (bucket_id, name) VALUES ('store-assets', 'aaaa1111-1111-1111-1111-111111111111/banner.png');
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'store-assets' AND name = 'aaaa1111-1111-1111-1111-111111111111/banner.png') <> 1 THEN
    RAISE EXCEPTION 'RES_FAIL: reseller could not SELECT own store-assets object';
  END IF;
  UPDATE storage.objects SET name = 'aaaa1111-1111-1111-1111-111111111111/banner2.png'
  WHERE bucket_id = 'store-assets' AND name = 'aaaa1111-1111-1111-1111-111111111111/banner.png';
  IF NOT FOUND THEN RAISE EXCEPTION 'RES_FAIL: reseller could not UPDATE own store-assets object'; END IF;
  BEGIN
    DELETE FROM storage.objects WHERE bucket_id = 'store-assets' AND name = 'aaaa1111-1111-1111-1111-111111111111/banner2.png';
    IF NOT FOUND THEN RAISE EXCEPTION 'RES_FAIL: reseller could not DELETE own store-assets object'; END IF;
  EXCEPTION
    WHEN insufficient_privilege THEN
      IF SQLERRM NOT ILIKE '%Direct deletion from storage tables is not allowed%' THEN
        RAISE;
      END IF;
      -- Hosted Supabase blocks direct SQL DELETE on storage.objects via storage.protect_delete().
      -- Confirm the target object exists in caller scope and the exact reseller DELETE policy is active.
      IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'store-assets' AND name = 'aaaa1111-1111-1111-1111-111111111111/banner2.png') <> 1 THEN
        RAISE EXCEPTION 'RES_FAIL: own store-assets object missing under storage.protect_delete() guard';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'storage'
          AND tablename = 'objects'
          AND policyname = 'storage_store_assets_reseller_delete'
          AND cmd = 'DELETE'
          AND qual LIKE '%''store-assets''%'
          AND qual LIKE '%is_active_reseller%'
          AND qual LIKE '%current_reseller_id%'
      ) THEN
        RAISE EXCEPTION 'RES_FAIL: storage_store_assets_reseller_delete policy missing or misconfigured';
      END IF;
  END;

  -- Cross-reseller store-assets/<res2_id>/ : INSERT, UPDATE, DELETE blocked
  v_blocked := false;
  BEGIN INSERT INTO storage.objects (bucket_id, name) VALUES ('store-assets', 'aaaa2222-2222-2222-2222-222222222222/stolen.png');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'RES_FAIL: inserted into Reseller 2 store-assets'; END IF;

  v_blocked := false;
  BEGIN
    UPDATE storage.objects SET name = name || '.x' WHERE bucket_id = 'store-assets' AND name LIKE 'aaaa2222-2222-2222-2222-222222222222/%';
    IF NOT FOUND THEN v_blocked := true; END IF;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'RES_FAIL: updated Reseller 2 store-assets'; END IF;

  v_blocked := false;
  BEGIN
    DELETE FROM storage.objects WHERE bucket_id = 'store-assets' AND name LIKE 'aaaa2222-2222-2222-2222-222222222222/%';
    IF NOT FOUND THEN v_blocked := true; END IF;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'RES_FAIL: deleted Reseller 2 store-assets'; END IF;

  -- Cross-folder UPDATE WITH CHECK hijack (moving Reseller 1 file into Reseller 2 folder) blocked
  v_blocked := false;
  BEGIN
    UPDATE storage.objects SET name = 'aaaa2222-2222-2222-2222-222222222222/hijack.png'
    WHERE bucket_id = 'store-assets' AND name = 'aaaa1111-1111-1111-1111-111111111111/r1-logo.png';
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'RES_FAIL: moved store-assets object into Reseller 2 folder'; END IF;

  -- Public product-images SELECT ok; private/staging buckets return 0 rows
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'product-images') < 1 THEN
    RAISE EXCEPTION 'RES_FAIL: reseller could not read public product-images';
  END IF;
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id IN ('product-images-staging', 'supplier-documents', 'damage-claims', 'payment-proofs')) > 0 THEN
    RAISE EXCEPTION 'RES_FAIL: reseller read private/staging storage objects';
  END IF;

  FOREACH v_bucket IN ARRAY ARRAY['product-images', 'product-images-staging', 'supplier-documents', 'damage-claims', 'payment-proofs'] LOOP
    v_blocked := false;
    BEGIN INSERT INTO storage.objects (bucket_id, name) VALUES (v_bucket, 'reseller/x.jpg');
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'RES_FAIL: reseller inserted into bucket %', v_bucket; END IF;

    v_blocked := false;
    BEGIN
      UPDATE storage.objects SET name = name || '.x' WHERE bucket_id = v_bucket;
      IF NOT FOUND THEN v_blocked := true; END IF;
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'RES_FAIL: reseller updated bucket %', v_bucket; END IF;

    v_blocked := false;
    BEGIN
      DELETE FROM storage.objects WHERE bucket_id = v_bucket;
      IF NOT FOUND THEN v_blocked := true; END IF;
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'RES_FAIL: reseller deleted from bucket %', v_bucket; END IF;
  END LOOP;
END;
$$;

-- Pending Reseller 3 checks
SELECT set_config('request.jwt.claim.sub', '55555555-5555-5555-5555-555555555556', true);

DO $$
DECLARE
  v_blocked boolean;
BEGIN
  IF (SELECT count(*) FROM public.reseller_catalog_view) > 0 THEN
    RAISE EXCEPTION 'PEND_RES_FAIL: pending reseller read reseller_catalog_view';
  END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO public.reseller_listings (reseller_store_id, product_id, retail_price)
    VALUES ('bbbb3333-3333-3333-3333-333333333333', 'dddd1111-1111-1111-1111-111111111111', 2500);
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'PEND_RES_FAIL: pending reseller created listing'; END IF;

  v_blocked := false;
  BEGIN UPDATE public.reseller_stores SET is_live = true WHERE id = 'bbbb3333-3333-3333-3333-333333333333';
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'PEND_RES_FAIL: pending reseller made store live'; END IF;

  v_blocked := false;
  BEGIN INSERT INTO storage.objects (bucket_id, name) VALUES ('store-assets', 'aaaa3333-3333-3333-3333-333333333333/logo.png');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'PEND_RES_FAIL: pending reseller uploaded to store-assets'; END IF;

  v_blocked := false;
  BEGIN
    UPDATE storage.objects SET name = name || '.x' WHERE bucket_id = 'store-assets';
    IF NOT FOUND THEN v_blocked := true; END IF;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'PEND_RES_FAIL: pending reseller updated store-assets'; END IF;

  v_blocked := false;
  BEGIN
    DELETE FROM storage.objects WHERE bucket_id = 'store-assets';
    IF NOT FOUND THEN v_blocked := true; END IF;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'PEND_RES_FAIL: pending reseller deleted store-assets'; END IF;
END;
$$;

RESET ROLE;

-- ----------------------------------------------------------------------------
-- 4. SUPPLIER CHECKS (ACTIVE VS PENDING + CROSS-SUPPLIER + ALL-BUCKET STORAGE)
-- ----------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', '77777777-7777-7777-7777-777777777777', true); -- Active Supplier 2

DO $$
DECLARE
  v_blocked boolean;
  v_bucket text;
BEGIN
  IF (SELECT count(*) FROM public.supplier_profiles WHERE id = 'cccc1111-1111-1111-1111-111111111111') > 0 THEN
    RAISE EXCEPTION 'SUP_FAIL: saw Supplier 1 profile';
  END IF;
  IF (SELECT count(*) FROM public.supplier_products) > 0 THEN
    RAISE EXCEPTION 'SUP_FAIL: saw Supplier 1 supplier_products';
  END IF;
  IF (SELECT count(*) FROM public.get_my_supplier_order_lines()) > 0 THEN
    RAISE EXCEPTION 'SUP_FAIL: saw Supplier 1 order lines';
  END IF;
  IF (SELECT count(*) FROM public.orders) > 0 THEN
    RAISE EXCEPTION 'SUP_FAIL: saw raw orders';
  END IF;
  IF (SELECT count(*) FROM public.reseller_profiles) > 0 THEN
    RAISE EXCEPTION 'SUP_FAIL: saw reseller_profiles';
  END IF;

  v_blocked := false;
  BEGIN UPDATE public.supplier_profiles SET verification_status = 'rejected' WHERE user_id = auth.uid();
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'SUP_FAIL: mutated own verification_status'; END IF;

  v_blocked := false;
  BEGIN INSERT INTO public.product_categories (name, slug) VALUES ('Supplier Inject Cat', 'sup-cat');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'SUP_FAIL: Supplier created category'; END IF;

  -- product-images & store-assets (public): SELECT ok, product-images INSERT blocked
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'product-images') < 1 THEN
    RAISE EXCEPTION 'SUP_FAIL: supplier could not read public product-images';
  END IF;
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'store-assets') < 1 THEN
    RAISE EXCEPTION 'SUP_FAIL: supplier could not read public store-assets';
  END IF;
  v_blocked := false;
  BEGIN INSERT INTO storage.objects (bucket_id, name) VALUES ('product-images', 'cccc2222-2222-2222-2222-222222222222/unapproved.jpg');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'SUP_FAIL: Supplier wrote directly to public product-images'; END IF;

  -- product-images-staging: own folder INSERT/SELECT/UPDATE/DELETE ok; cross-supplier blocked
  INSERT INTO storage.objects (bucket_id, name) VALUES ('product-images-staging', 'cccc2222-2222-2222-2222-222222222222/new-draft.jpg');
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'product-images-staging' AND name = 'cccc2222-2222-2222-2222-222222222222/new-draft.jpg') <> 1 THEN
    RAISE EXCEPTION 'SUP_FAIL: Supplier 2 could not SELECT own staging photo';
  END IF;
  UPDATE storage.objects SET name = 'cccc2222-2222-2222-2222-222222222222/new-draft-v2.jpg'
  WHERE bucket_id = 'product-images-staging' AND name = 'cccc2222-2222-2222-2222-222222222222/new-draft.jpg';
  IF NOT FOUND THEN RAISE EXCEPTION 'SUP_FAIL: Supplier 2 could not UPDATE own staging photo'; END IF;
  BEGIN
    DELETE FROM storage.objects WHERE bucket_id = 'product-images-staging' AND name = 'cccc2222-2222-2222-2222-222222222222/new-draft-v2.jpg';
    IF NOT FOUND THEN RAISE EXCEPTION 'SUP_FAIL: Supplier 2 could not DELETE own staging photo'; END IF;
  EXCEPTION
    WHEN insufficient_privilege THEN
      IF SQLERRM NOT ILIKE '%Direct deletion from storage tables is not allowed%' THEN
        RAISE;
      END IF;
      IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'product-images-staging' AND name = 'cccc2222-2222-2222-2222-222222222222/new-draft-v2.jpg') <> 1 THEN
        RAISE EXCEPTION 'SUP_FAIL: own staging photo missing under storage.protect_delete() guard';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'storage'
          AND tablename = 'objects'
          AND policyname = 'storage_product_staging_supplier_delete'
          AND cmd = 'DELETE'
          AND qual LIKE '%''product-images-staging''%'
          AND qual LIKE '%is_active_supplier%'
          AND qual LIKE '%current_supplier_id%'
      ) THEN
        RAISE EXCEPTION 'SUP_FAIL: storage_product_staging_supplier_delete policy missing or misconfigured';
      END IF;
  END;

  -- Cross-supplier staging isolation (SELECT / INSERT / UPDATE / DELETE on sup1)
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'product-images-staging' AND name LIKE 'cccc1111%') > 0 THEN
    RAISE EXCEPTION 'SUP_FAIL: Supplier 2 read Supplier 1 staging photos';
  END IF;
  v_blocked := false;
  BEGIN INSERT INTO storage.objects (bucket_id, name) VALUES ('product-images-staging', 'cccc1111-1111-1111-1111-111111111111/bad.jpg');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'SUP_FAIL: Supplier 2 inserted into Supplier 1 staging'; END IF;

  -- Cross-folder UPDATE with_check guard on own staging photo moved to sup1 folder
  v_blocked := false;
  BEGIN
    UPDATE storage.objects SET name = 'cccc1111-1111-1111-1111-111111111111/hijack.jpg'
    WHERE bucket_id = 'product-images-staging' AND name = 'cccc2222-2222-2222-2222-222222222222/sup2-draft.jpg';
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'SUP_FAIL: Supplier 2 moved staging file into Supplier 1 folder'; END IF;

  -- Direct cross-supplier UPDATE and DELETE on sup1 staging object blocked
  v_blocked := false;
  BEGIN
    UPDATE storage.objects SET name = name || '.x' WHERE bucket_id = 'product-images-staging' AND name LIKE 'cccc1111%';
    IF NOT FOUND THEN v_blocked := true; END IF;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'SUP_FAIL: Supplier 2 updated Supplier 1 staging object'; END IF;

  v_blocked := false;
  BEGIN
    DELETE FROM storage.objects WHERE bucket_id = 'product-images-staging' AND name LIKE 'cccc1111%';
    IF NOT FOUND THEN v_blocked := true; END IF;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'SUP_FAIL: Supplier 2 deleted Supplier 1 staging object'; END IF;

  -- supplier-documents: own folder SELECT/INSERT ok; own UPDATE/DELETE blocked; sup1 blocked
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'supplier-documents' AND name LIKE 'cccc2222%') <> 1 THEN
    RAISE EXCEPTION 'SUP_FAIL: Supplier 2 could not SELECT own KYC document';
  END IF;
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'supplier-documents' AND name LIKE 'cccc1111%') > 0 THEN
    RAISE EXCEPTION 'SUP_FAIL: Supplier 2 read Supplier 1 KYC documents';
  END IF;
  INSERT INTO storage.objects (bucket_id, name) VALUES ('supplier-documents', 'cccc2222-2222-2222-2222-222222222222/kyc2.pdf');
  v_blocked := false;
  BEGIN INSERT INTO storage.objects (bucket_id, name) VALUES ('supplier-documents', 'cccc1111-1111-1111-1111-111111111111/hijack.pdf');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'SUP_FAIL: Supplier 2 uploaded into Supplier 1 KYC folder'; END IF;

  UPDATE storage.objects SET name = name || '.x' WHERE bucket_id = 'supplier-documents';
  IF FOUND THEN RAISE EXCEPTION 'SUP_FAIL: Supplier updated KYC document'; END IF;
  v_blocked := false;
  BEGIN
    DELETE FROM storage.objects WHERE bucket_id = 'supplier-documents';
    IF NOT FOUND THEN v_blocked := true; END IF;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'SUP_FAIL: Supplier deleted KYC document'; END IF;

  -- damage-claims & payment-proofs: SELECT 0 rows, INSERT/UPDATE/DELETE blocked
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id IN ('damage-claims', 'payment-proofs')) > 0 THEN
    RAISE EXCEPTION 'SUP_FAIL: Supplier read damage-claims or payment-proofs';
  END IF;

  FOREACH v_bucket IN ARRAY ARRAY['product-images', 'store-assets', 'damage-claims', 'payment-proofs'] LOOP
    v_blocked := false;
    BEGIN INSERT INTO storage.objects (bucket_id, name) VALUES (v_bucket, 'sup/x.jpg');
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'SUP_FAIL: Supplier inserted into bucket %', v_bucket; END IF;

    v_blocked := false;
    BEGIN
      UPDATE storage.objects SET name = name || '.x' WHERE bucket_id = v_bucket;
      IF NOT FOUND THEN v_blocked := true; END IF;
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'SUP_FAIL: Supplier updated bucket %', v_bucket; END IF;

    v_blocked := false;
    BEGIN
      DELETE FROM storage.objects WHERE bucket_id = v_bucket;
      IF NOT FOUND THEN v_blocked := true; END IF;
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'SUP_FAIL: Supplier deleted from bucket %', v_bucket; END IF;
  END LOOP;
END;
$$;

-- Pending Supplier 3 checks
SELECT set_config('request.jwt.claim.sub', '77777777-7777-7777-7777-777777777778', true);

DO $$
DECLARE
  v_blocked boolean;
BEGIN
  v_blocked := false;
  BEGIN INSERT INTO public.products (sku, slug, name, category) VALUES ('PEND-SUP-1', 'pend-sup-1', 'Unauthorized', 'Sec Cat Alpha');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'PEND_SUP_FAIL: pending supplier inserted product'; END IF;

  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'product-images-staging') > 0 THEN
    RAISE EXCEPTION 'PEND_SUP_FAIL: pending supplier read staging images';
  END IF;

  v_blocked := false;
  BEGIN INSERT INTO storage.objects (bucket_id, name) VALUES ('product-images-staging', 'cccc3333-3333-3333-3333-333333333333/photo.jpg');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'PEND_SUP_FAIL: pending supplier uploaded staging image'; END IF;

  v_blocked := false;
  BEGIN
    UPDATE storage.objects SET name = name || '.x' WHERE bucket_id = 'product-images-staging';
    IF NOT FOUND THEN v_blocked := true; END IF;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'PEND_SUP_FAIL: pending supplier updated staging image'; END IF;

  v_blocked := false;
  BEGIN
    DELETE FROM storage.objects WHERE bucket_id = 'product-images-staging';
    IF NOT FOUND THEN v_blocked := true; END IF;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'PEND_SUP_FAIL: pending supplier deleted staging image'; END IF;

  -- Pending supplier CAN upload & SELECT onboarding KYC docs into own folder, cannot update/delete
  INSERT INTO storage.objects (bucket_id, name) VALUES ('supplier-documents', 'cccc3333-3333-3333-3333-333333333333/onboarding-gst.pdf');
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'supplier-documents' AND name = 'cccc3333-3333-3333-3333-333333333333/onboarding-gst.pdf') <> 1 THEN
    RAISE EXCEPTION 'PEND_SUP_FAIL: pending supplier could not SELECT own KYC doc';
  END IF;
  UPDATE storage.objects SET name = name || '.x' WHERE bucket_id = 'supplier-documents';
  IF FOUND THEN RAISE EXCEPTION 'PEND_SUP_FAIL: pending supplier updated KYC doc'; END IF;
  v_blocked := false;
  BEGIN
    DELETE FROM storage.objects WHERE bucket_id = 'supplier-documents';
    IF NOT FOUND THEN v_blocked := true; END IF;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'PEND_SUP_FAIL: pending supplier deleted KYC doc'; END IF;
END;
$$;

RESET ROLE;

-- ----------------------------------------------------------------------------
-- 5. FULFILMENT STAFF CHECKS (PACK/SHIP + STORAGE ACROSS ALL 6 BUCKETS)
-- ----------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);

DO $$
DECLARE
  v_blocked boolean;
  v_bucket text;
  v_cnt integer;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.get_fulfilment_queue() WHERE order_number LIKE 'LX-SEC-%';
  IF v_cnt <> 8 THEN
    RAISE EXCEPTION 'STAFF_FAIL: expected 8 captured LX-SEC orders, got %', v_cnt;
  END IF;
  IF (SELECT count(*) FROM public.supplier_products) > 0 THEN RAISE EXCEPTION 'STAFF_FAIL: saw wholesale costs'; END IF;
  IF (SELECT count(*) FROM public.commission_ledger) > 0 THEN RAISE EXCEPTION 'STAFF_FAIL: saw commission_ledger'; END IF;
  IF (SELECT count(*) FROM public.platform_ledger) > 0 THEN RAISE EXCEPTION 'STAFF_FAIL: saw platform_ledger'; END IF;

  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'product-images') < 1 THEN
    RAISE EXCEPTION 'STAFF_FAIL: fulfilment_staff could not read public product-images';
  END IF;
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'store-assets') < 1 THEN
    RAISE EXCEPTION 'STAFF_FAIL: fulfilment_staff could not read public store-assets';
  END IF;
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id IN ('product-images-staging', 'supplier-documents', 'damage-claims', 'payment-proofs')) > 0 THEN
    RAISE EXCEPTION 'STAFF_FAIL: read private/staging storage buckets';
  END IF;

  FOREACH v_bucket IN ARRAY ARRAY['product-images', 'product-images-staging', 'store-assets', 'supplier-documents', 'damage-claims', 'payment-proofs'] LOOP
    v_blocked := false;
    BEGIN INSERT INTO storage.objects (bucket_id, name) VALUES (v_bucket, 'staff/x.jpg');
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'STAFF_FAIL: inserted into bucket %', v_bucket; END IF;

    v_blocked := false;
    BEGIN
      UPDATE storage.objects SET name = name || '.x' WHERE bucket_id = v_bucket;
      IF NOT FOUND THEN v_blocked := true; END IF;
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'STAFF_FAIL: updated bucket %', v_bucket; END IF;

    v_blocked := false;
    BEGIN
      DELETE FROM storage.objects WHERE bucket_id = v_bucket;
      IF NOT FOUND THEN v_blocked := true; END IF;
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'STAFF_FAIL: deleted from bucket %', v_bucket; END IF;
  END LOOP;
END;
$$;

RESET ROLE;

-- ----------------------------------------------------------------------------
-- 6. ADMIN, TAXONOMY, VARIANT SIGNATURES, ALL-BUCKET STORAGE CRUD & CONCURRENCY
-- ----------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

DO $$
DECLARE
  v_blocked boolean;
  v_var_1 uuid := 'dddd2222-2222-2222-2222-222222222231';
  v_var_2 uuid := 'dddd2222-2222-2222-2222-222222222232';
  v_var_3 uuid := 'dddd2222-2222-2222-2222-222222222233';
  v_var_leg uuid := 'dddd2222-2222-2222-2222-222222222234';
  v_opt_col uuid := '50000000-0000-0000-0000-000000000001';
  v_opt_sz  uuid := '50000000-0000-0000-0000-000000000002';
  v_col1 uuid := '51000000-0000-0000-0000-000000000001';
  v_col2 uuid := '51000000-0000-0000-0000-000000000003';
  v_sz1  uuid := '51000000-0000-0000-0000-000000000002';
  v_sig_v1 text;
  v_sig_v2 text;
  v_sig_v3 text;
  v_bucket text;
  v_obj_name text;
BEGIN
  -- 6A. Admin commission summary check
  IF (SELECT unlocked_earnings FROM public.get_reseller_commission_summary('aaaa1111-1111-1111-1111-111111111111')) <> 700 THEN
    RAISE EXCEPTION 'ADMIN_FAIL: admin could not read reseller summary';
  END IF;

  -- 6B. Taxonomy integrity: mismatched category_id + subcategory_id MUST fail
  v_blocked := false;
  BEGIN
    INSERT INTO public.products (sku, slug, name, category_id, subcategory_id)
    VALUES ('BAD-CAT-1', 'bad-cat-1', 'Mismatched Subcat', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002');
  EXCEPTION WHEN foreign_key_violation THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TAX_FAIL: mismatched category_id and subcategory_id allowed'; END IF;

  -- 6C. Variant combination_signature trigger checks (INSERT, UPDATE move, DELETE link, DELETE last link, duplicates)
  INSERT INTO public.product_variants (id, product_id, variant_sku, finish_name, size_value)
  VALUES
    (v_var_1,   'dddd1111-1111-1111-1111-111111111111', 'SEC-MULTI-1', '', ''),
    (v_var_2,   'dddd1111-1111-1111-1111-111111111111', 'SEC-MULTI-2', '', ''),
    (v_var_3,   'dddd1111-1111-1111-1111-111111111111', 'SEC-MULTI-3', 'Custom 3', 'Std'),
    (v_var_leg, 'dddd1111-1111-1111-1111-111111111111', 'SEC-LEG-4',   'Legacy Gold', '16 in');

  -- Var 1 = Colour:Champagne + Size:16in (insert Size first to verify canonical ordering by option_id)
  INSERT INTO public.product_variant_value_links (variant_id, option_id, value_id) VALUES
    (v_var_1, v_opt_sz,  v_sz1),
    (v_var_1, v_opt_col, v_col1);

  SELECT combination_signature INTO v_sig_v1 FROM public.product_variants WHERE id = v_var_1;
  IF v_sig_v1 <> (v_opt_col::text || '=' || v_col1::text || '|' || v_opt_sz::text || '=' || v_sz1::text) THEN
    RAISE EXCEPTION 'TAX_FAIL: unexpected canonical combination_signature: %', v_sig_v1;
  END IF;

  -- Var 2 = Colour:Rose + Size:16in; Var 3 = Colour:Champagne (distinct from Var 1)
  INSERT INTO public.product_variant_value_links (variant_id, option_id, value_id) VALUES
    (v_var_2, v_opt_col, v_col2),
    (v_var_2, v_opt_sz,  v_sz1),
    (v_var_3, v_opt_col, v_col1);

  -- Test 1: Duplicate combination blocked on INSERT
  v_blocked := false;
  BEGIN
    INSERT INTO public.product_variant_value_links (variant_id, option_id, value_id) VALUES
      (v_var_leg, v_opt_col, v_col1),
      (v_var_leg, v_opt_sz,  v_sz1);
  EXCEPTION WHEN unique_violation THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TAX_FAIL: duplicate variant combination allowed on INSERT'; END IF;

  -- Test 2: Valid UPDATE moving Size:16in from Var 2 -> Var_leg recalculates BOTH OLD and NEW
  UPDATE public.product_variant_value_links
     SET variant_id = v_var_leg
   WHERE variant_id = v_var_2 AND option_id = v_opt_sz;

  SELECT combination_signature INTO v_sig_v2 FROM public.product_variants WHERE id = v_var_2;
  SELECT combination_signature INTO v_sig_v3 FROM public.product_variants WHERE id = v_var_leg;

  IF v_sig_v2 <> (v_opt_col::text || '=' || v_col2::text) THEN
    RAISE EXCEPTION 'TAX_FAIL: OLD variant signature was not recalculated on UPDATE move; got %', v_sig_v2;
  END IF;
  IF v_sig_v3 <> (v_opt_sz::text || '=' || v_sz1::text) THEN
    RAISE EXCEPTION 'TAX_FAIL: NEW variant signature was not recalculated on UPDATE move; got %', v_sig_v3;
  END IF;

  -- Test 3: Duplicate combination blocked on UPDATE move (moving Size:16in from Var_leg -> Var 3 collides with Var 1)
  v_blocked := false;
  BEGIN
    UPDATE public.product_variant_value_links
       SET variant_id = v_var_3
     WHERE variant_id = v_var_leg AND option_id = v_opt_sz;
  EXCEPTION WHEN unique_violation THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TAX_FAIL: duplicate variant combination allowed on UPDATE link move'; END IF;

  -- Test 4: DELETE last link resets combination_signature to NULL cleanly
  DELETE FROM public.product_variant_value_links WHERE variant_id = v_var_leg AND option_id = v_opt_sz;
  IF (SELECT combination_signature FROM public.product_variants WHERE id = v_var_leg) IS NOT NULL THEN
    RAISE EXCEPTION 'TAX_FAIL: deleting last link on v_var_leg did not reset combination_signature to NULL';
  END IF;

  DELETE FROM public.product_variant_value_links WHERE variant_id = v_var_3 AND option_id = v_opt_col;
  IF (SELECT combination_signature FROM public.product_variants WHERE id = v_var_3) IS NOT NULL THEN
    RAISE EXCEPTION 'TAX_FAIL: deleting last link on v_var_3 did not reset combination_signature to NULL';
  END IF;

  -- Test 5: DELETE single link from multi-link variant recalculates canonical signature
  DELETE FROM public.product_variant_value_links WHERE variant_id = v_var_1 AND option_id = v_opt_sz;
  SELECT combination_signature INTO v_sig_v1 FROM public.product_variants WHERE id = v_var_1;
  IF v_sig_v1 <> (v_opt_col::text || '=' || v_col1::text) THEN
    RAISE EXCEPTION 'TAX_FAIL: deleting one link from v_var_1 did not recalculate signature; got %', v_sig_v1;
  END IF;

  -- 6D. Duplicate commission_unlocked must be blocked
  v_blocked := false;
  BEGIN
    INSERT INTO public.commission_ledger (reseller_id, order_id, entry_type, amount)
    VALUES ('aaaa1111-1111-1111-1111-111111111111', 'eeee1111-1111-1111-1111-111111111111', 'commission_unlocked', 700);
  EXCEPTION WHEN unique_violation THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FIN_FAIL: duplicate commission_unlocked allowed'; END IF;

  -- 6E. Sequential payout exhaustion + double-reservation protection:
  -- Available is INR 200. Reserving INR 200 succeeds; any subsequent INR 50 reservation fails.
  INSERT INTO public.payout_requests (id, reference_code, reseller_id, requested_amount, scheduled_monday, status, bank_snapshot)
  VALUES ('ffff2222-2222-2222-2222-222222222222', 'WD-SEC-02', 'aaaa1111-1111-1111-1111-111111111111', 200, current_date, 'requested', '{"accountHolderName":"Reseller One","bankName":"HDFC Bank","accountNumber":"501000000001","routingOrIfsc":"HDFC0000001"}'::jsonb);
  INSERT INTO public.commission_ledger (reseller_id, payout_request_id, entry_type, amount)
  VALUES ('aaaa1111-1111-1111-1111-111111111111', 'ffff2222-2222-2222-2222-222222222222', 'payout_reserved', 200);

  v_blocked := false;
  BEGIN
    INSERT INTO public.payout_requests (id, reference_code, reseller_id, requested_amount, scheduled_monday, status, bank_snapshot)
    VALUES ('ffff3333-3333-3333-3333-333333333333', 'WD-SEC-03', 'aaaa1111-1111-1111-1111-111111111111', 50, current_date, 'requested', '{"accountHolderName":"Reseller One","bankName":"HDFC Bank","accountNumber":"501000000001","routingOrIfsc":"HDFC0000001"}'::jsonb);
    INSERT INTO public.commission_ledger (reseller_id, payout_request_id, entry_type, amount)
    VALUES ('aaaa1111-1111-1111-1111-111111111111', 'ffff3333-3333-3333-3333-333333333333', 'payout_reserved', 50);
  EXCEPTION WHEN raise_exception THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FIN_FAIL: double payout reservation beyond available balance allowed'; END IF;

  -- 6E2. Deferred bank guard (Migration 0006): payout_requests with incomplete bank_snapshot must fail
  v_blocked := false;
  BEGIN
    INSERT INTO public.payout_requests (id, reference_code, reseller_id, requested_amount, scheduled_monday, status, bank_snapshot)
    VALUES ('ffff4444-4444-4444-4444-444444444444', 'WD-SEC-04', 'aaaa1111-1111-1111-1111-111111111111', 100, current_date, 'requested', '{"bankName":"HDFC Bank"}'::jsonb);
  EXCEPTION WHEN invalid_parameter_value THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FIN_FAIL: payout_requests allowed incomplete bank_snapshot'; END IF;

  -- 6F. Verify per-reseller advisory lock & row locks are compiled into validate_commission_ledger_entry()
  IF position('pg_advisory_xact_lock' IN pg_get_functiondef('public.validate_commission_ledger_entry()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'FIN_FAIL: validate_commission_ledger_entry missing pg_advisory_xact_lock';
  END IF;

  -- 6G. Append-only ledger UPDATE/DELETE blocked under RLS even for admin (no UPDATE/DELETE policies)
  v_blocked := false;
  BEGIN
    UPDATE public.commission_ledger SET amount = 9999 WHERE reseller_id = 'aaaa1111-1111-1111-1111-111111111111';
    IF NOT FOUND THEN v_blocked := true; END IF;
  EXCEPTION WHEN raise_exception OR insufficient_privilege THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FIN_FAIL: commission_ledger UPDATE was allowed under admin RLS'; END IF;

  v_blocked := false;
  BEGIN
    DELETE FROM public.commission_ledger WHERE reseller_id = 'aaaa1111-1111-1111-1111-111111111111';
    IF NOT FOUND THEN v_blocked := true; END IF;
  EXCEPTION WHEN raise_exception OR insufficient_privilege THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FIN_FAIL: commission_ledger DELETE was allowed under admin RLS'; END IF;

  -- 6H. Payment status regression (captured -> pending) must be blocked
  v_blocked := false;
  BEGIN
    UPDATE public.orders SET payment_status = 'pending' WHERE id = 'eeee1111-1111-1111-1111-111111111111';
  EXCEPTION WHEN raise_exception THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FIN_FAIL: captured order payment_status reverted to pending'; END IF;

  -- 6I. Admin Storage INSERT / SELECT / UPDATE / DELETE across ALL 6 buckets
  FOREACH v_bucket IN ARRAY ARRAY['product-images', 'product-images-staging', 'store-assets', 'supplier-documents', 'damage-claims', 'payment-proofs'] LOOP
    v_obj_name := 'admin-test/' || v_bucket || '-check.jpg';

    INSERT INTO storage.objects (bucket_id, name) VALUES (v_bucket, v_obj_name);

    IF (SELECT count(*) FROM storage.objects WHERE bucket_id = v_bucket AND name = v_obj_name) <> 1 THEN
      RAISE EXCEPTION 'ADMIN_FAIL: admin could not SELECT own object in bucket %', v_bucket;
    END IF;

    UPDATE storage.objects SET name = v_obj_name || '.v2'
    WHERE bucket_id = v_bucket AND name = v_obj_name;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ADMIN_FAIL: admin could not UPDATE object in bucket %', v_bucket;
    END IF;

    BEGIN
      DELETE FROM storage.objects
      WHERE bucket_id = v_bucket AND name = v_obj_name || '.v2';
      IF NOT FOUND THEN
        RAISE EXCEPTION 'ADMIN_FAIL: admin could not DELETE object in bucket %', v_bucket;
      END IF;
    EXCEPTION
      WHEN insufficient_privilege THEN
        IF SQLERRM NOT ILIKE '%Direct deletion from storage tables is not allowed%' THEN
          RAISE;
        END IF;
        IF (SELECT count(*) FROM storage.objects WHERE bucket_id = v_bucket AND name = v_obj_name || '.v2') <> 1 THEN
          RAISE EXCEPTION 'ADMIN_FAIL: object missing in bucket % under storage.protect_delete() guard', v_bucket;
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM pg_policies
          WHERE schemaname = 'storage'
            AND tablename = 'objects'
            AND cmd IN ('DELETE', 'ALL')
            AND qual LIKE ('%' || quote_literal(v_bucket) || '%')
            AND qual LIKE '%is_admin%'
        ) THEN
          RAISE EXCEPTION 'ADMIN_FAIL: admin DELETE/ALL policy missing for bucket %', v_bucket;
        END IF;
    END;
  END LOOP;

  -- 6J. Strict Storage DELETE/ALL Policy Audit (ensures storage.protect_delete() cannot mask permissive RLS)
  IF NOT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'storage' AND c.relname = 'objects' AND c.relrowsecurity = true
  ) THEN
    RAISE EXCEPTION 'STORAGE_FAIL: RLS is not enabled on storage.objects';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND cmd IN ('DELETE', 'ALL')
      AND policyname NOT IN (
        'storage_product_images_admin_all',
        'storage_product_staging_supplier_delete',
        'storage_product_staging_admin_all',
        'storage_store_assets_reseller_delete',
        'storage_store_assets_admin_all',
        'storage_supplier_docs_admin_all',
        'storage_damage_claims_admin_all',
        'storage_payment_proofs_admin_only'
      )
  ) THEN
    RAISE EXCEPTION 'STORAGE_FAIL: unexpected DELETE or ALL policy found on storage.objects';
  END IF;

  IF (
    SELECT count(*) FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND cmd IN ('DELETE', 'ALL')
      AND policyname IN (
        'storage_product_images_admin_all',
        'storage_product_staging_supplier_delete',
        'storage_product_staging_admin_all',
        'storage_store_assets_reseller_delete',
        'storage_store_assets_admin_all',
        'storage_supplier_docs_admin_all',
        'storage_damage_claims_admin_all',
        'storage_payment_proofs_admin_only'
      )
  ) <> 8 THEN
    RAISE EXCEPTION 'STORAGE_FAIL: missing one or more expected DELETE/ALL policies on storage.objects';
  END IF;
END;
$$;

RESET ROLE;

-- 6K. Append-only trigger enforcement when RLS is bypassed (server / owner / service_role level)
DO $$
DECLARE
  v_blocked boolean;
BEGIN
  v_blocked := false;
  BEGIN
    UPDATE public.commission_ledger SET amount = 9999 WHERE reseller_id = 'aaaa1111-1111-1111-1111-111111111111';
  EXCEPTION WHEN raise_exception THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FIN_FAIL: trg_immutable_commission_ledger allowed UPDATE when RLS bypassed'; END IF;

  v_blocked := false;
  BEGIN
    DELETE FROM public.commission_ledger WHERE reseller_id = 'aaaa1111-1111-1111-1111-111111111111';
  EXCEPTION WHEN raise_exception THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FIN_FAIL: trg_immutable_commission_ledger allowed DELETE when RLS bypassed'; END IF;
END;
$$;

-- Verify all 6 buckets exist with expected visibility flags
SELECT id, public
FROM storage.buckets
WHERE id IN ('product-images', 'product-images-staging', 'store-assets', 'supplier-documents', 'damage-claims', 'payment-proofs')
ORDER BY id;

SELECT 'ALL_LUXURAA_SECURITY_ASSERTIONS_PASSED' AS verification_result;

ROLLBACK;

-- ============================================================================
-- REPRODUCIBLE TWO-SESSION CONCURRENCY TEST (RUN MANUALLY ON A DEV/STAGING BRANCH)
-- Single-connection SQL Editor scripts cannot hold two parallel transactions open
-- simultaneously. To observe per-reseller lock serialization live across two
-- connections (e.g., two psql terminals), execute against a non-production branch:
--
--   Prerequisite: A test reseller (`:reseller_id`) with INR 500 available, and
--   two `payout_requests` (`:pr_a`, `:pr_b`) each requesting INR 400 (`requested`).
--
--   Session A:
--     BEGIN;
--     INSERT INTO public.commission_ledger (reseller_id, payout_request_id, entry_type, amount)
--     VALUES (:'reseller_id', :'pr_a', 'payout_reserved', 400);
--     -- (Keep Session A uncommitted while launching Session B)
--
--   Session B (run before Session A commits):
--     BEGIN;
--     INSERT INTO public.commission_ledger (reseller_id, payout_request_id, entry_type, amount)
--     VALUES (:'reseller_id', :'pr_b', 'payout_reserved', 400);
--     -- OBSERVED BEHAVIOR: Session B blocks inside validate_commission_ledger_entry()
--     -- on pg_advisory_xact_lock(hashtext('luxuraa_reseller_ledger'), hashtext(reseller_id)).
--
--   Session A:
--     COMMIT;
--     -- OBSERVED BEHAVIOR: Session B immediately unblocks, recalculates v_available = 100,
--     -- and fails with: "Insufficient available balance (INR 100.00) to reserve payout of INR 400.00."
--     -- Result: Session B ROLLBACK; zero double-reservation under concurrent requests.
-- ============================================================================

