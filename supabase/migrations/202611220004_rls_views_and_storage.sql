-- ============================================================================
-- LUXURAA MIGRATION 0004: ROW LEVEL SECURITY (RLS), SAFE VIEWS & STORAGE BUCKETS
-- Enforces strict least-privilege boundaries in PostgreSQL itself.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. SECURITY-DEFINER ROLE & OWNERSHIP HELPERS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_role(p_user_id uuid, p_role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = p_user_id AND role = p_role
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin');
$$;

CREATE OR REPLACE FUNCTION public.is_fulfilment_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'fulfilment_staff');
$$;

CREATE OR REPLACE FUNCTION public.current_reseller_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.reseller_profiles WHERE user_id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_supplier_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.supplier_profiles WHERE user_id = auth.uid() LIMIT 1;
$$;

-- ----------------------------------------------------------------------------
-- 2. ENABLE RLS ON EVERY TABLE (DEFAULT DENY)
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reseller_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reseller_stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reseller_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.damage_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 3. POLICIES — IDENTITY & ACCOUNTS
-- ----------------------------------------------------------------------------
-- profiles: user reads/updates own profile; admin reads all
DROP POLICY IF EXISTS profiles_select_own_or_admin ON public.profiles;
CREATE POLICY profiles_select_own_or_admin ON public.profiles
  FOR SELECT USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- user_roles: user reads own roles; ONLY admin can grant/revoke roles (zero self-promotion)
DROP POLICY IF EXISTS user_roles_select_own_or_admin ON public.user_roles;
CREATE POLICY user_roles_select_own_or_admin ON public.user_roles
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS user_roles_admin_manage ON public.user_roles;
CREATE POLICY user_roles_admin_manage ON public.user_roles
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- reseller_profiles: reseller reads own & can apply (forced pending_approval); admin manages all
DROP POLICY IF EXISTS reseller_profiles_select ON public.reseller_profiles;
CREATE POLICY reseller_profiles_select ON public.reseller_profiles
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS reseller_profiles_insert_pending ON public.reseller_profiles;
CREATE POLICY reseller_profiles_insert_pending ON public.reseller_profiles
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND approval_status = 'pending_approval'
    AND approved_by IS NULL
    AND approved_at IS NULL
  );

DROP POLICY IF EXISTS reseller_profiles_update_own_safe ON public.reseller_profiles;
CREATE POLICY reseller_profiles_update_own_safe ON public.reseller_profiles
  FOR UPDATE USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND approval_status = (SELECT rp.approval_status FROM public.reseller_profiles rp WHERE rp.id = reseller_profiles.id)
  );

DROP POLICY IF EXISTS reseller_profiles_admin_all ON public.reseller_profiles;
CREATE POLICY reseller_profiles_admin_all ON public.reseller_profiles
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- reseller_stores: public reads active live stores; reseller manages own; admin manages all
DROP POLICY IF EXISTS reseller_stores_public_active ON public.reseller_stores;
CREATE POLICY reseller_stores_public_active ON public.reseller_stores
  FOR SELECT USING (
    (is_live = true AND EXISTS (
      SELECT 1 FROM public.reseller_profiles rp
      WHERE rp.id = reseller_stores.reseller_id AND rp.approval_status = 'active'
    ))
    OR reseller_id = public.current_reseller_id()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS reseller_stores_owner_insert ON public.reseller_stores;
CREATE POLICY reseller_stores_owner_insert ON public.reseller_stores
  FOR INSERT WITH CHECK (
    reseller_id = public.current_reseller_id()
    AND is_live = false
    AND custom_domain_status IN ('none', 'pending_dns')
  );

DROP POLICY IF EXISTS reseller_stores_owner_update ON public.reseller_stores;
CREATE POLICY reseller_stores_owner_update ON public.reseller_stores
  FOR UPDATE USING (reseller_id = public.current_reseller_id())
  WITH CHECK (
    reseller_id = public.current_reseller_id()
    AND custom_domain_status <> 'verified'
  );

DROP POLICY IF EXISTS reseller_stores_admin_all ON public.reseller_stores;
CREATE POLICY reseller_stores_admin_all ON public.reseller_stores
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- supplier_profiles: strictly own supplier or admin (NEVER public or resellers)
DROP POLICY IF EXISTS supplier_profiles_select ON public.supplier_profiles;
CREATE POLICY supplier_profiles_select ON public.supplier_profiles
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS supplier_profiles_insert_pending ON public.supplier_profiles;
CREATE POLICY supplier_profiles_insert_pending ON public.supplier_profiles
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND verification_status = 'pending_verification'
    AND verified_by IS NULL
    AND verified_at IS NULL
  );

DROP POLICY IF EXISTS supplier_profiles_update_own_safe ON public.supplier_profiles;
CREATE POLICY supplier_profiles_update_own_safe ON public.supplier_profiles
  FOR UPDATE USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND verification_status = (SELECT sp.verification_status FROM public.supplier_profiles sp WHERE sp.id = supplier_profiles.id)
  );

DROP POLICY IF EXISTS supplier_profiles_admin_all ON public.supplier_profiles;
CREATE POLICY supplier_profiles_admin_all ON public.supplier_profiles
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- supplier_documents: strictly own supplier or admin
DROP POLICY IF EXISTS supplier_documents_select ON public.supplier_documents;
CREATE POLICY supplier_documents_select ON public.supplier_documents
  FOR SELECT USING (supplier_id = public.current_supplier_id() OR public.is_admin());

DROP POLICY IF EXISTS supplier_documents_insert_own ON public.supplier_documents;
CREATE POLICY supplier_documents_insert_own ON public.supplier_documents
  FOR INSERT WITH CHECK (
    supplier_id = public.current_supplier_id()
    AND review_status = 'pending'
  );

DROP POLICY IF EXISTS supplier_documents_admin_all ON public.supplier_documents;
CREATE POLICY supplier_documents_admin_all ON public.supplier_documents
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 4. POLICIES — CATALOGUE, PRIVATE SUPPLIER COSTS & CENTRAL INVENTORY
-- ----------------------------------------------------------------------------
-- products: public/resellers see approved published products; suppliers see own submissions; admin sees all
DROP POLICY IF EXISTS products_select ON public.products;
CREATE POLICY products_select ON public.products
  FOR SELECT USING (
    (approval_status = 'approved' AND is_active = true AND is_published = true)
    OR public.is_admin()
    OR public.is_fulfilment_staff()
    OR EXISTS (
      SELECT 1 FROM public.supplier_products sp
      WHERE sp.product_id = products.id AND sp.supplier_id = public.current_supplier_id()
    )
  );

-- Active verified suppliers may insert ONLY pending unpublished drafts; Admin manages all
DROP POLICY IF EXISTS products_supplier_insert_pending ON public.products;
CREATE POLICY products_supplier_insert_pending ON public.products
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.supplier_profiles sp
      WHERE sp.user_id = auth.uid() AND sp.verification_status = 'active'
    )
    AND approval_status = 'pending'
    AND is_active = false
    AND is_published = false
  );

DROP POLICY IF EXISTS products_admin_all ON public.products;
CREATE POLICY products_admin_all ON public.products
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- product_variants & product_images mirror product visibility
DROP POLICY IF EXISTS product_variants_select ON public.product_variants;
CREATE POLICY product_variants_select ON public.product_variants
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_variants.product_id
        AND (
          (p.approval_status = 'approved' AND p.is_active = true AND p.is_published = true)
          OR public.is_admin()
          OR public.is_fulfilment_staff()
          OR EXISTS (
            SELECT 1 FROM public.supplier_products sp
            WHERE sp.product_id = p.id AND sp.supplier_id = public.current_supplier_id()
          )
        )
    )
  );

DROP POLICY IF EXISTS product_variants_admin_all ON public.product_variants;
CREATE POLICY product_variants_admin_all ON public.product_variants
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS product_images_select ON public.product_images;
CREATE POLICY product_images_select ON public.product_images
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_images.product_id
        AND (
          (p.approval_status = 'approved' AND p.is_active = true AND p.is_published = true)
          OR public.is_admin()
          OR EXISTS (
            SELECT 1 FROM public.supplier_products sp
            WHERE sp.product_id = p.id AND sp.supplier_id = public.current_supplier_id()
          )
        )
    )
  );

DROP POLICY IF EXISTS product_images_admin_all ON public.product_images;
CREATE POLICY product_images_admin_all ON public.product_images
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- supplier_products: NEVER accessible to public, customers, or resellers!
DROP POLICY IF EXISTS supplier_products_select ON public.supplier_products;
CREATE POLICY supplier_products_select ON public.supplier_products
  FOR SELECT USING (supplier_id = public.current_supplier_id() OR public.is_admin());

DROP POLICY IF EXISTS supplier_products_insert_own ON public.supplier_products;
CREATE POLICY supplier_products_insert_own ON public.supplier_products
  FOR INSERT WITH CHECK (
    supplier_id = public.current_supplier_id()
    AND EXISTS (
      SELECT 1 FROM public.supplier_profiles sp
      WHERE sp.id = supplier_products.supplier_id AND sp.verification_status = 'active'
    )
  );

DROP POLICY IF EXISTS supplier_products_admin_all ON public.supplier_products;
CREATE POLICY supplier_products_admin_all ON public.supplier_products
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- inventory: public/resellers can check availability of approved items; ONLY Admin/Fulfilment modifies stock (never suppliers!)
DROP POLICY IF EXISTS inventory_select ON public.inventory;
CREATE POLICY inventory_select ON public.inventory
  FOR SELECT USING (
    public.is_admin()
    OR public.is_fulfilment_staff()
    OR EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = inventory.product_id AND p.approval_status = 'approved' AND p.is_active = true AND p.is_published = true
    )
    OR EXISTS (
      SELECT 1 FROM public.supplier_products sp
      WHERE sp.product_id = inventory.product_id AND sp.supplier_id = public.current_supplier_id()
    )
  );

DROP POLICY IF EXISTS inventory_admin_manage ON public.inventory;
CREATE POLICY inventory_admin_manage ON public.inventory
  FOR ALL USING (public.is_admin() OR public.is_fulfilment_staff())
  WITH CHECK (public.is_admin() OR public.is_fulfilment_staff());

DROP POLICY IF EXISTS inventory_movements_admin_select ON public.inventory_movements;
CREATE POLICY inventory_movements_admin_select ON public.inventory_movements
  FOR SELECT USING (public.is_admin() OR public.is_fulfilment_staff());

DROP POLICY IF EXISTS inventory_movements_admin_insert ON public.inventory_movements;
CREATE POLICY inventory_movements_admin_insert ON public.inventory_movements
  FOR INSERT WITH CHECK (public.is_admin() OR public.is_fulfilment_staff());

-- reseller_listings: public reads active listings of live stores; active reseller manages own; admin manages all
DROP POLICY IF EXISTS reseller_listings_select ON public.reseller_listings;
CREATE POLICY reseller_listings_select ON public.reseller_listings
  FOR SELECT USING (
    (is_active = true AND EXISTS (
      SELECT 1 FROM public.reseller_stores rs
      JOIN public.reseller_profiles rp ON rp.id = rs.reseller_id
      WHERE rs.id = reseller_listings.reseller_store_id
        AND rs.is_live = true
        AND rp.approval_status = 'active'
    ))
    OR EXISTS (
      SELECT 1 FROM public.reseller_stores rs
      WHERE rs.id = reseller_listings.reseller_store_id
        AND rs.reseller_id = public.current_reseller_id()
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS reseller_listings_owner_manage ON public.reseller_listings;
CREATE POLICY reseller_listings_owner_manage ON public.reseller_listings
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.reseller_stores rs
      JOIN public.reseller_profiles rp ON rp.id = rs.reseller_id
      WHERE rs.id = reseller_listings.reseller_store_id
        AND rs.reseller_id = public.current_reseller_id()
        AND rp.approval_status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.reseller_stores rs
      JOIN public.reseller_profiles rp ON rp.id = rs.reseller_id
      WHERE rs.id = reseller_listings.reseller_store_id
        AND rs.reseller_id = public.current_reseller_id()
        AND rp.approval_status = 'active'
    )
  );

DROP POLICY IF EXISTS reseller_listings_admin_all ON public.reseller_listings;
CREATE POLICY reseller_listings_admin_all ON public.reseller_listings
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 5. POLICIES — ORDERS, PAYMENTS, SHIPMENTS, LEDGERS, CLAIMS & AUDIT
-- Note: Direct reseller/supplier reads of orders use sanitized views below so
-- wholesale costs & customer PII are never leaked across boundaries.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS orders_select_strict ON public.orders;
CREATE POLICY orders_select_strict ON public.orders
  FOR SELECT USING (
    customer_user_id = auth.uid()
    OR public.is_admin()
    OR public.is_fulfilment_staff()
  );

DROP POLICY IF EXISTS orders_admin_manage ON public.orders;
CREATE POLICY orders_admin_manage ON public.orders
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS order_items_select_strict ON public.order_items;
CREATE POLICY order_items_select_strict ON public.order_items
  FOR SELECT USING (
    public.is_admin()
    OR public.is_fulfilment_staff()
    OR EXISTS (
      SELECT 1 FROM public.orders o WHERE o.id = order_items.order_id AND o.customer_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS order_items_admin_manage ON public.order_items;
CREATE POLICY order_items_admin_manage ON public.order_items
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- payments: admin only (customers see payment_status on own orders; never raw webhook payloads)
DROP POLICY IF EXISTS payments_admin_only ON public.payments;
CREATE POLICY payments_admin_only ON public.payments
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- shipments: customer sees own, reseller sees attributed order's shipment, admin/fulfilment manage
DROP POLICY IF EXISTS shipments_select ON public.shipments;
CREATE POLICY shipments_select ON public.shipments
  FOR SELECT USING (
    public.is_admin()
    OR public.is_fulfilment_staff()
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = shipments.order_id
        AND (o.customer_user_id = auth.uid() OR o.reseller_id = public.current_reseller_id())
    )
  );

DROP POLICY IF EXISTS shipments_staff_manage ON public.shipments;
CREATE POLICY shipments_staff_manage ON public.shipments
  FOR ALL USING (public.is_admin() OR public.is_fulfilment_staff())
  WITH CHECK (public.is_admin() OR public.is_fulfilment_staff());

-- commission_ledger: reseller read-only on own rows; ONLY admin/server writes (append-only)
DROP POLICY IF EXISTS commission_ledger_select ON public.commission_ledger;
CREATE POLICY commission_ledger_select ON public.commission_ledger
  FOR SELECT USING (reseller_id = public.current_reseller_id() OR public.is_admin());

DROP POLICY IF EXISTS commission_ledger_admin_insert ON public.commission_ledger;
CREATE POLICY commission_ledger_admin_insert ON public.commission_ledger
  FOR INSERT WITH CHECK (public.is_admin());

-- platform_ledger: strictly admin only (append-only)
DROP POLICY IF EXISTS platform_ledger_admin_select ON public.platform_ledger;
CREATE POLICY platform_ledger_admin_select ON public.platform_ledger
  FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS platform_ledger_admin_insert ON public.platform_ledger;
CREATE POLICY platform_ledger_admin_insert ON public.platform_ledger
  FOR INSERT WITH CHECK (public.is_admin());

-- supplier_settlements: supplier read-only on own settlements; admin manages all
DROP POLICY IF EXISTS supplier_settlements_select ON public.supplier_settlements;
CREATE POLICY supplier_settlements_select ON public.supplier_settlements
  FOR SELECT USING (supplier_id = public.current_supplier_id() OR public.is_admin());

DROP POLICY IF EXISTS supplier_settlements_admin_all ON public.supplier_settlements;
CREATE POLICY supplier_settlements_admin_all ON public.supplier_settlements
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- payout_requests: reseller reads own requests (insert done via server RPC); admin manages all
DROP POLICY IF EXISTS payout_requests_select ON public.payout_requests;
CREATE POLICY payout_requests_select ON public.payout_requests
  FOR SELECT USING (reseller_id = public.current_reseller_id() OR public.is_admin());

DROP POLICY IF EXISTS payout_requests_admin_all ON public.payout_requests;
CREATE POLICY payout_requests_admin_all ON public.payout_requests
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- damage_claims: customer sees own; admin manages all
DROP POLICY IF EXISTS damage_claims_select ON public.damage_claims;
CREATE POLICY damage_claims_select ON public.damage_claims
  FOR SELECT USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.orders o WHERE o.id = damage_claims.order_id AND o.customer_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS damage_claims_admin_all ON public.damage_claims;
CREATE POLICY damage_claims_admin_all ON public.damage_claims
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- audit_logs: admin read-only (append-only via server/admin)
DROP POLICY IF EXISTS audit_logs_admin_select ON public.audit_logs;
CREATE POLICY audit_logs_admin_select ON public.audit_logs
  FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS audit_logs_admin_insert ON public.audit_logs;
CREATE POLICY audit_logs_admin_insert ON public.audit_logs
  FOR INSERT WITH CHECK (public.is_admin());

-- platform_settings: readable publicly (non-sensitive rules); writable by admin only
DROP POLICY IF EXISTS platform_settings_select ON public.platform_settings;
CREATE POLICY platform_settings_select ON public.platform_settings
  FOR SELECT USING (true);

DROP POLICY IF EXISTS platform_settings_admin_update ON public.platform_settings;
CREATE POLICY platform_settings_admin_update ON public.platform_settings
  FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 6. SANITIZED ROLE-SCOPED READ VIEWS (Zero wholesale cost / PII leakage)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.public_catalog_view AS
SELECT
  p.id,
  p.sku,
  p.slug,
  p.name,
  p.category,
  p.subtitle,
  p.description,
  p.size_label,
  p.specs,
  p.edition_note,
  p.is_hero_spotlight,
  p.reseller_base_price,
  p.flagship_retail_price,
  p.min_retail_price,
  p.max_retail_price,
  COALESCE(inv.total_available, 0) AS available_qty
FROM public.products p
LEFT JOIN (
  SELECT product_id, SUM(available_qty)::integer AS total_available
  FROM public.inventory
  GROUP BY product_id
) inv ON inv.product_id = p.id
WHERE p.approval_status = 'approved'
  AND p.is_active = true
  AND p.is_published = true;

-- Reseller-safe orders function (hides wholesale_cost_total, platform_margin_total, supplier info)
CREATE OR REPLACE FUNCTION public.get_my_reseller_orders()
RETURNS TABLE (
  order_id uuid,
  order_number text,
  placed_at timestamptz,
  customer_name text,
  city text,
  postal_code text,
  retail_subtotal numeric(12,2),
  reseller_base_total numeric(12,2),
  reseller_earnings_total numeric(12,2),
  order_status text,
  payment_status text,
  courier_name text,
  awb_tracking_number text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    o.id,
    o.order_number,
    o.created_at,
    o.customer_name,
    o.city,
    o.postal_code,
    o.retail_subtotal,
    o.reseller_base_total,
    o.reseller_earnings_total,
    o.order_status,
    o.payment_status,
    COALESCE(s.courier_name, ''),
    COALESCE(s.awb_tracking_number, '')
  FROM public.orders o
  LEFT JOIN public.shipments s ON s.order_id = o.id
  WHERE o.reseller_id = public.current_reseller_id()
  ORDER BY o.created_at DESC;
$$;

-- Supplier-safe order lines function (hides customer PII and reseller retail markup)
CREATE OR REPLACE FUNCTION public.get_my_supplier_order_lines()
RETURNS TABLE (
  order_item_id uuid,
  order_number text,
  placed_at timestamptz,
  sku text,
  product_name text,
  quantity integer,
  unit_wholesale_cost numeric(12,2),
  line_wholesale_total numeric(12,2),
  order_status text,
  settlement_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    oi.id,
    o.order_number,
    o.created_at,
    oi.sku,
    oi.product_name,
    oi.quantity,
    oi.unit_wholesale_cost,
    (oi.unit_wholesale_cost * oi.quantity)::numeric(12,2),
    o.order_status,
    oi.supplier_settlement_id
  FROM public.order_items oi
  JOIN public.orders o ON o.id = oi.order_id
  WHERE oi.supplier_id = public.current_supplier_id()
    AND o.payment_status IN ('captured', 'refunded', 'partially_refunded')
  ORDER BY o.created_at DESC;
$$;

-- ----------------------------------------------------------------------------
-- 7. STORAGE BUCKETS & STORAGE RLS POLICIES
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('product-images', 'product-images', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('store-assets', 'store-assets', true, 3145728, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('supplier-documents', 'supplier-documents', false, 5242880, ARRAY['application/pdf', 'image/jpeg', 'image/png']),
  ('damage-claims', 'damage-claims', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4']),
  ('payment-proofs', 'payment-proofs', false, 5242880, ARRAY['application/pdf', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO NOTHING;

-- Public read for approved buckets
DROP POLICY IF EXISTS storage_product_images_public_read ON storage.objects;
CREATE POLICY storage_product_images_public_read ON storage.objects
  FOR SELECT USING (bucket_id = 'product-images');

DROP POLICY IF EXISTS storage_store_assets_public_read ON storage.objects;
CREATE POLICY storage_store_assets_public_read ON storage.objects
  FOR SELECT USING (bucket_id = 'store-assets');

-- Private supplier-documents: owning supplier folder (<supplier_id>/...) or Admin only
DROP POLICY IF EXISTS storage_supplier_docs_read ON storage.objects;
CREATE POLICY storage_supplier_docs_read ON storage.objects
  FOR SELECT USING (
    bucket_id = 'supplier-documents'
    AND (public.is_admin() OR (storage.foldername(name))[1] = public.current_supplier_id()::text)
  );

DROP POLICY IF EXISTS storage_supplier_docs_insert ON storage.objects;
CREATE POLICY storage_supplier_docs_insert ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'supplier-documents'
    AND (storage.foldername(name))[1] = public.current_supplier_id()::text
  );

-- Private damage-claims & payment-proofs: Admin full access (signed URLs issued by server for customers/partners)
DROP POLICY IF EXISTS storage_private_admin_all ON storage.objects;
CREATE POLICY storage_private_admin_all ON storage.objects
  FOR ALL USING (
    bucket_id IN ('product-images', 'store-assets', 'supplier-documents', 'damage-claims', 'payment-proofs')
    AND public.is_admin()
  )
  WITH CHECK (
    bucket_id IN ('product-images', 'store-assets', 'supplier-documents', 'damage-claims', 'payment-proofs')
    AND public.is_admin()
  );
