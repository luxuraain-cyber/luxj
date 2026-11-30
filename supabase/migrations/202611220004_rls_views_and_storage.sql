-- ============================================================================
-- LUXURAA MIGRATION 0004: ROW LEVEL SECURITY (RLS), SAFE VIEWS, RPCs & STORAGE
-- Production-hardened least-privilege isolation across all roles & buckets.
-- Requires Migrations 0001, 0002, and 0003.
-- ============================================================================

BEGIN;

-- Dependency preflight: ensure Migrations 0001..0003 completed
DO $$
BEGIN
  IF to_regclass('public.app_schema_migrations') IS NULL
     OR to_regclass('public.profiles') IS NULL
     OR to_regclass('public.products') IS NULL
     OR to_regclass('public.orders') IS NULL
     OR to_regclass('public.payment_webhook_events') IS NULL THEN
    RAISE EXCEPTION 'Migration 0004 requires Migrations 0001, 0002, and 0003 to be applied first.';
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. SECURITY-DEFINER ROLE, OWNERSHIP & VISIBILITY HELPERS
-- ----------------------------------------------------------------------------

-- Restricted role check: callers may only check their own roles unless caller is admin or service_role.
-- Prevents arbitrary user UUID role probing.
CREATE OR REPLACE FUNCTION public.has_role(p_user_id uuid, p_role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p_user_id IS NOT NULL
    AND p_role IS NOT NULL
    AND (
      COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '') = 'service_role'
      OR (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin'))
      OR (
        auth.uid() IS NOT NULL
        AND (
          p_user_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.user_roles ur_adm
            WHERE ur_adm.user_id = auth.uid() AND ur_adm.role = 'admin'
          )
        )
      )
    )
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = p_user_id AND ur.role = p_role
    );
$$;

REVOKE ALL ON FUNCTION public.has_role(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, text) TO authenticated, service_role;

-- Zero-argument role helpers for RLS policies (cannot probe arbitrary users)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.role = 'admin'
    );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_fulfilment_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.role = 'fulfilment_staff'
    );
$$;

REVOKE ALL ON FUNCTION public.is_fulfilment_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_fulfilment_staff() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.current_reseller_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN NULL::uuid
    ELSE (SELECT id FROM public.reseller_profiles WHERE user_id = auth.uid() LIMIT 1)
  END;
$$;

REVOKE ALL ON FUNCTION public.current_reseller_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_reseller_id() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_active_reseller()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.reseller_profiles rp
      WHERE rp.user_id = auth.uid() AND rp.approval_status = 'active'
    );
$$;

REVOKE ALL ON FUNCTION public.is_active_reseller() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_reseller() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.current_supplier_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN NULL::uuid
    ELSE (SELECT id FROM public.supplier_profiles WHERE user_id = auth.uid() LIMIT 1)
  END;
$$;

REVOKE ALL ON FUNCTION public.current_supplier_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_supplier_id() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_active_supplier()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.supplier_profiles sp
      WHERE sp.user_id = auth.uid() AND sp.verification_status = 'active'
    );
$$;

REVOKE ALL ON FUNCTION public.is_active_supplier() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_supplier() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_product_publicly_visible(p_product_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.products p
    WHERE p.id = p_product_id
      AND p.approval_status = 'approved'
      AND p.is_active = true
      AND p.is_published = true
  );
$$;

REVOKE ALL ON FUNCTION public.is_product_publicly_visible(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_product_publicly_visible(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_product_owned_by_current_supplier(p_product_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM public.supplier_products sp
        WHERE sp.product_id = p_product_id
          AND sp.supplier_id = public.current_supplier_id()
      )
      OR EXISTS (
        SELECT 1 FROM public.products p
        WHERE p.id = p_product_id
          AND p.submitted_by_user_id = auth.uid()
      )
    );
$$;

REVOKE ALL ON FUNCTION public.is_product_owned_by_current_supplier(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_product_owned_by_current_supplier(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_order_owned_by_current_user(p_order_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = p_order_id AND o.customer_user_id = auth.uid()
    );
$$;

REVOKE ALL ON FUNCTION public.is_order_owned_by_current_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_order_owned_by_current_user(uuid) TO authenticated, service_role;

-- Calculate whether a delivered order owned by auth.uid() is strictly within
-- the configured damage-claim window. Fails closed when both claim_window_ends_at
-- and delivered_at are NULL (never permits an unlimited claim window).
CREATE OR REPLACE FUNCTION public.is_order_within_claim_window(p_order_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_window_hours integer;
  v_delivered_at timestamptz;
  v_explicit_end timestamptz;
  v_deadline timestamptz;
BEGIN
  IF auth.uid() IS NULL OR p_order_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT COALESCE((SELECT ps.claim_window_hours FROM public.platform_settings ps WHERE ps.id = 1), 48)
    INTO v_window_hours;

  SELECT o.delivered_at, o.claim_window_ends_at
    INTO v_delivered_at, v_explicit_end
  FROM public.orders o
  WHERE o.id = p_order_id
    AND o.customer_user_id = auth.uid()
    AND o.order_status = 'delivered';

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  v_deadline := COALESCE(
    v_explicit_end,
    CASE
      WHEN v_delivered_at IS NOT NULL THEN v_delivered_at + make_interval(hours => v_window_hours)
      ELSE NULL::timestamptz
    END
  );

  RETURN (v_deadline IS NOT NULL AND now() <= v_deadline);
END;
$$;

REVOKE ALL ON FUNCTION public.is_order_within_claim_window(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_order_within_claim_window(uuid) TO authenticated, service_role;

-- Validate customer ownership + delivered status + (active claim window OR already-open
-- / under_review claim) before allowing storage evidence uploads to <auth.uid()>/<order_id>/<file>.
-- Fails closed on NULL claim_window_ends_at + NULL delivered_at and on expired/terminal claims.
CREATE OR REPLACE FUNCTION public.can_user_upload_damage_claim(p_order_id_text text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order_id uuid;
BEGIN
  IF auth.uid() IS NULL OR p_order_id_text IS NULL THEN
    RETURN false;
  END IF;

  IF p_order_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN false;
  END IF;

  v_order_id := p_order_id_text::uuid;

  IF NOT EXISTS (
    SELECT 1
    FROM public.orders o
    WHERE o.id = v_order_id
      AND o.customer_user_id = auth.uid()
      AND o.order_status = 'delivered'
  ) THEN
    RETURN false;
  END IF;

  RETURN public.is_order_within_claim_window(v_order_id)
    OR EXISTS (
      SELECT 1
      FROM public.damage_claims dc
      WHERE dc.order_id = v_order_id
        AND dc.status IN ('open', 'under_review')
    );
END;
$$;

REVOKE ALL ON FUNCTION public.can_user_upload_damage_claim(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_user_upload_damage_claim(text) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. BEFORE-UPDATE ADMIN-FIELD PROTECTION TRIGGERS
-- Prevent authenticated users from escalating privileges or altering admin fields.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.protect_profile_admin_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Forbidden: cannot modify protected profile fields (id, email, is_active, created_at).'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_profile_admin_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_protect_profile_admin_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_admin_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_admin_fields();

CREATE OR REPLACE FUNCTION public.protect_reseller_profile_admin_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.approval_status IS DISTINCT FROM OLD.approval_status
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
       OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Forbidden: cannot modify reseller approval status or administrative fields.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_reseller_profile_admin_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_protect_reseller_profile_admin_fields ON public.reseller_profiles;
CREATE TRIGGER trg_protect_reseller_profile_admin_fields
  BEFORE UPDATE ON public.reseller_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_reseller_profile_admin_fields();

CREATE OR REPLACE FUNCTION public.protect_reseller_store_admin_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_approval text;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.reseller_id IS DISTINCT FROM OLD.reseller_id
       OR NEW.dns_verification_token IS DISTINCT FROM OLD.dns_verification_token
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Forbidden: cannot modify protected store administrative fields.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.custom_domain IS DISTINCT FROM OLD.custom_domain THEN
      IF NEW.custom_domain IS NULL OR btrim(NEW.custom_domain) = '' THEN
        NEW.custom_domain_status := 'none';
      ELSE
        NEW.custom_domain_status := 'pending_dns';
      END IF;
    ELSIF NEW.custom_domain_status IS DISTINCT FROM OLD.custom_domain_status
          AND NEW.custom_domain_status = 'verified' THEN
      RAISE EXCEPTION 'Forbidden: only Luxuraa Admin may mark a custom domain as verified.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.is_live = true THEN
      SELECT approval_status INTO v_approval
      FROM public.reseller_profiles
      WHERE id = NEW.reseller_id;

      IF v_approval IS DISTINCT FROM 'active' THEN
        RAISE EXCEPTION 'Forbidden: store cannot go live until reseller account is approved.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_reseller_store_admin_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_protect_reseller_store_admin_fields ON public.reseller_stores;
CREATE TRIGGER trg_protect_reseller_store_admin_fields
  BEFORE UPDATE ON public.reseller_stores
  FOR EACH ROW EXECUTE FUNCTION public.protect_reseller_store_admin_fields();

CREATE OR REPLACE FUNCTION public.protect_supplier_profile_admin_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.verification_status IS DISTINCT FROM OLD.verification_status
       OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
       OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
       OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Forbidden: cannot modify supplier verification status or administrative fields.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_supplier_profile_admin_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_protect_supplier_profile_admin_fields ON public.supplier_profiles;
CREATE TRIGGER trg_protect_supplier_profile_admin_fields
  BEFORE UPDATE ON public.supplier_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_supplier_profile_admin_fields();

-- ----------------------------------------------------------------------------
-- 3. ENABLE RLS ON EVERY TABLE (DEFAULT DENY)
-- ----------------------------------------------------------------------------
ALTER TABLE public.app_schema_migrations ENABLE ROW LEVEL SECURITY;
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
ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.damage_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

-- Defense-in-depth: revoke direct anon privileges on non-public tables
-- (anon accesses catalog via public_catalog_view / public_product_variants_view /
-- public_platform_settings_view and may only read active public store tables).
REVOKE ALL ON
  public.app_schema_migrations,
  public.profiles,
  public.user_roles,
  public.reseller_profiles,
  public.supplier_profiles,
  public.supplier_documents,
  public.products,
  public.product_variants,
  public.supplier_products,
  public.inventory,
  public.inventory_movements,
  public.orders,
  public.order_items,
  public.payments,
  public.payment_webhook_events,
  public.shipments,
  public.commission_ledger,
  public.platform_ledger,
  public.supplier_settlements,
  public.payout_requests,
  public.damage_claims,
  public.audit_logs,
  public.platform_settings
FROM anon;

-- ----------------------------------------------------------------------------
-- 4. POLICIES — MIGRATION TRACKING, IDENTITY & ACCOUNTS
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS app_schema_migrations_admin_select ON public.app_schema_migrations;
CREATE POLICY app_schema_migrations_admin_select ON public.app_schema_migrations
  FOR SELECT USING (public.is_admin());

-- profiles: user reads/updates own safe fields; admin manages all
DROP POLICY IF EXISTS profiles_select_own_or_admin ON public.profiles;
CREATE POLICY profiles_select_own_or_admin ON public.profiles
  FOR SELECT USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS profiles_admin_all ON public.profiles;
CREATE POLICY profiles_admin_all ON public.profiles
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- user_roles: user reads own roles; ONLY admin can grant/revoke roles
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
    AND rejection_reason IS NULL
  );

DROP POLICY IF EXISTS reseller_profiles_update_own_safe ON public.reseller_profiles;
CREATE POLICY reseller_profiles_update_own_safe ON public.reseller_profiles
  FOR UPDATE USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS reseller_profiles_admin_all ON public.reseller_profiles;
CREATE POLICY reseller_profiles_admin_all ON public.reseller_profiles
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- reseller_stores: public reads live active stores; reseller manages own; admin manages all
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
    AND dns_verification_token IS NULL
  );

DROP POLICY IF EXISTS reseller_stores_owner_update ON public.reseller_stores;
CREATE POLICY reseller_stores_owner_update ON public.reseller_stores
  FOR UPDATE USING (reseller_id = public.current_reseller_id())
  WITH CHECK (reseller_id = public.current_reseller_id());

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
    AND rejection_reason IS NULL
  );

DROP POLICY IF EXISTS supplier_profiles_update_own_safe ON public.supplier_profiles;
CREATE POLICY supplier_profiles_update_own_safe ON public.supplier_profiles
  FOR UPDATE USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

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
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND reviewer_notes IS NULL
  );

DROP POLICY IF EXISTS supplier_documents_admin_all ON public.supplier_documents;
CREATE POLICY supplier_documents_admin_all ON public.supplier_documents
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 5. POLICIES — CATALOGUE, PRIVATE SUPPLIER COSTS & CENTRAL INVENTORY
-- ----------------------------------------------------------------------------
-- products:
--   - Public / plain customers read public_catalog_view (no reseller_base_price, min/max, or stock counts).
--   - Active approved resellers read reseller_catalog_view (no submitted_by_user_id or supplier info).
--   - Suppliers see ONLY their own submitted products.
--   - Admin & Fulfilment staff see catalog rows.
DROP POLICY IF EXISTS products_select ON public.products;
CREATE POLICY products_select ON public.products
  FOR SELECT USING (
    public.is_admin()
    OR public.is_fulfilment_staff()
    OR public.is_product_owned_by_current_supplier(id)
  );

DROP POLICY IF EXISTS products_supplier_insert_pending ON public.products;
CREATE POLICY products_supplier_insert_pending ON public.products
  FOR INSERT WITH CHECK (
    public.is_active_supplier()
    AND (submitted_by_user_id IS NULL OR submitted_by_user_id = auth.uid())
    AND approval_status = 'pending'
    AND is_active = false
    AND is_published = false
    AND approved_by IS NULL
    AND approved_at IS NULL
    AND reseller_base_price = 0
    AND flagship_retail_price = 0
    AND min_retail_price = 0
    AND max_retail_price IS NULL
  );

DROP POLICY IF EXISTS products_admin_all ON public.products;
CREATE POLICY products_admin_all ON public.products
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- product_variants:
--   - Public / plain customers read public_product_variants_view (excludes base_price_delta).
--   - Active resellers read reseller_product_variants_view.
--   - Owning suppliers, fulfilment staff, and admins read permitted rows.
DROP POLICY IF EXISTS product_variants_select ON public.product_variants;
CREATE POLICY product_variants_select ON public.product_variants
  FOR SELECT USING (
    public.is_admin()
    OR public.is_fulfilment_staff()
    OR public.is_product_owned_by_current_supplier(product_id)
  );

DROP POLICY IF EXISTS product_variants_supplier_insert_pending ON public.product_variants;
CREATE POLICY product_variants_supplier_insert_pending ON public.product_variants
  FOR INSERT WITH CHECK (
    public.is_active_supplier()
    AND public.is_product_owned_by_current_supplier(product_id)
    AND NOT public.is_product_publicly_visible(product_id)
    AND base_price_delta = 0
    AND retail_price_delta = 0
  );

DROP POLICY IF EXISTS product_variants_admin_all ON public.product_variants;
CREATE POLICY product_variants_admin_all ON public.product_variants
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- product_images: public reads images of approved published products; supplier reads/inserts own pending; admin manages all
DROP POLICY IF EXISTS product_images_select ON public.product_images;
CREATE POLICY product_images_select ON public.product_images
  FOR SELECT USING (
    public.is_product_publicly_visible(product_id)
    OR public.is_admin()
    OR public.is_product_owned_by_current_supplier(product_id)
  );

DROP POLICY IF EXISTS product_images_supplier_insert_pending ON public.product_images;
CREATE POLICY product_images_supplier_insert_pending ON public.product_images
  FOR INSERT WITH CHECK (
    public.is_active_supplier()
    AND public.is_product_owned_by_current_supplier(product_id)
    AND NOT public.is_product_publicly_visible(product_id)
    AND is_approved_for_resellers = false
  );

DROP POLICY IF EXISTS product_images_admin_all ON public.product_images;
CREATE POLICY product_images_admin_all ON public.product_images
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- supplier_products: NEVER accessible to public, customers, resellers, or fulfilment staff!
DROP POLICY IF EXISTS supplier_products_select ON public.supplier_products;
CREATE POLICY supplier_products_select ON public.supplier_products
  FOR SELECT USING (supplier_id = public.current_supplier_id() OR public.is_admin());

DROP POLICY IF EXISTS supplier_products_insert_own ON public.supplier_products;
CREATE POLICY supplier_products_insert_own ON public.supplier_products
  FOR INSERT WITH CHECK (
    supplier_id = public.current_supplier_id()
    AND public.is_active_supplier()
    AND NOT public.is_product_publicly_visible(product_id)
    AND platform_margin = 0
    AND packing_charge = 0
    AND delivery_allocation = 0
  );

DROP POLICY IF EXISTS supplier_products_admin_all ON public.supplier_products;
CREATE POLICY supplier_products_admin_all ON public.supplier_products
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- inventory & inventory_movements: STRICTLY Admin & Fulfilment Staff ONLY!
-- Public users, customers, resellers, and suppliers can NEVER read on_hand_qty, reserved_qty, or movements.
DROP POLICY IF EXISTS inventory_select ON public.inventory;
CREATE POLICY inventory_select ON public.inventory
  FOR SELECT USING (public.is_admin() OR public.is_fulfilment_staff());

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

-- reseller_listings: public reads active listings of live active stores; active reseller manages own; admin manages all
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
-- 6. POLICIES — ORDERS, PAYMENTS, SHIPMENTS, LEDGERS, CLAIMS & AUDIT
-- Raw orders & order_items contain internal wholesale/margin/supplier data and
-- customer PII; only Admin queries them directly. Customers, resellers,
-- suppliers, and fulfilment staff read strictly scoped views/RPCs below.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS orders_select_strict ON public.orders;
CREATE POLICY orders_select_strict ON public.orders
  FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS orders_admin_manage ON public.orders;
CREATE POLICY orders_admin_manage ON public.orders
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS order_items_select_strict ON public.order_items;
CREATE POLICY order_items_select_strict ON public.order_items
  FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS order_items_admin_manage ON public.order_items;
CREATE POLICY order_items_admin_manage ON public.order_items
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- payments & payment_webhook_events: strictly admin only (server uses service_role)
DROP POLICY IF EXISTS payments_admin_only ON public.payments;
CREATE POLICY payments_admin_only ON public.payments
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS payment_webhook_events_admin_only ON public.payment_webhook_events;
CREATE POLICY payment_webhook_events_admin_only ON public.payment_webhook_events
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- shipments: admin & fulfilment staff manage; customers/resellers read tracking via sanitized RPCs
DROP POLICY IF EXISTS shipments_select ON public.shipments;
CREATE POLICY shipments_select ON public.shipments
  FOR SELECT USING (public.is_admin() OR public.is_fulfilment_staff());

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

-- payout_requests: reseller reads own requests (creation via server RPC); admin manages all
DROP POLICY IF EXISTS payout_requests_select ON public.payout_requests;
CREATE POLICY payout_requests_select ON public.payout_requests
  FOR SELECT USING (reseller_id = public.current_reseller_id() OR public.is_admin());

DROP POLICY IF EXISTS payout_requests_admin_all ON public.payout_requests;
CREATE POLICY payout_requests_admin_all ON public.payout_requests
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- damage_claims: customer sees own & can file a claim for own delivered order within window; admin manages all
DROP POLICY IF EXISTS damage_claims_select ON public.damage_claims;
CREATE POLICY damage_claims_select ON public.damage_claims
  FOR SELECT USING (
    public.is_admin()
    OR public.is_order_owned_by_current_user(order_id)
  );

DROP POLICY IF EXISTS damage_claims_customer_insert ON public.damage_claims;
CREATE POLICY damage_claims_customer_insert ON public.damage_claims
  FOR INSERT WITH CHECK (
    public.is_order_owned_by_current_user(order_id)
    AND public.is_order_within_claim_window(order_id)
    AND status = 'open'
    AND refund_amount = 0
    AND replacement_order_id IS NULL
    AND admin_note IS NULL
    AND resolved_by IS NULL
    AND resolved_at IS NULL
  );

DROP POLICY IF EXISTS damage_claims_admin_all ON public.damage_claims;
CREATE POLICY damage_claims_admin_all ON public.damage_claims
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- audit_logs: admin read-only & append-only
DROP POLICY IF EXISTS audit_logs_admin_select ON public.audit_logs;
CREATE POLICY audit_logs_admin_select ON public.audit_logs
  FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS audit_logs_admin_insert ON public.audit_logs;
CREATE POLICY audit_logs_admin_insert ON public.audit_logs
  FOR INSERT WITH CHECK (public.is_admin());

-- platform_settings: raw table admin-only (contains default margins/packing/delivery allocations);
-- public storefront reads public_platform_settings_view.
DROP POLICY IF EXISTS platform_settings_select ON public.platform_settings;
CREATE POLICY platform_settings_select ON public.platform_settings
  FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS platform_settings_admin_update ON public.platform_settings;
CREATE POLICY platform_settings_admin_update ON public.platform_settings
  FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 7. SANITIZED ROLE-SCOPED READ VIEWS & RPCs (Zero wholesale / stock / PII leakage)
-- ----------------------------------------------------------------------------

-- Public Storefront Catalog View:
-- Excludes reseller_base_price, min_retail_price, max_retail_price, wholesale costs,
-- supplier identities, on_hand_qty, reserved_qty, and exact integer available_qty.
DROP VIEW IF EXISTS public.public_catalog_view;
CREATE VIEW public.public_catalog_view AS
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
  p.flagship_retail_price,
  (COALESCE(inv.total_available, 0) > 0) AS in_stock,
  CASE
    WHEN COALESCE(inv.total_available, 0) <= 0 THEN 'out_of_stock'
    WHEN COALESCE(inv.total_available, 0) <= COALESCE(inv.min_threshold, 15) THEN 'low_stock'
    ELSE 'in_stock'
  END AS availability_status
FROM public.products p
LEFT JOIN (
  SELECT
    product_id,
    SUM(available_qty)::integer AS total_available,
    MIN(low_stock_threshold)::integer AS min_threshold
  FROM public.inventory
  GROUP BY product_id
) inv ON inv.product_id = p.id
WHERE p.approval_status = 'approved'
  AND p.is_active = true
  AND p.is_published = true;

REVOKE ALL ON public.public_catalog_view FROM PUBLIC;
GRANT SELECT ON public.public_catalog_view TO anon, authenticated, service_role;

-- Public Product Variants View (excludes base_price_delta):
DROP VIEW IF EXISTS public.public_product_variants_view;
CREATE VIEW public.public_product_variants_view AS
SELECT
  pv.id,
  pv.product_id,
  pv.variant_sku,
  pv.finish_name,
  pv.finish_swatch_hex,
  pv.size_value,
  pv.retail_price_delta,
  pv.is_active
FROM public.product_variants pv
JOIN public.products p ON p.id = pv.product_id
WHERE pv.is_active = true
  AND p.approval_status = 'approved'
  AND p.is_active = true
  AND p.is_published = true;

REVOKE ALL ON public.public_product_variants_view FROM PUBLIC;
GRANT SELECT ON public.public_product_variants_view TO anon, authenticated, service_role;

-- Reseller-Only Catalog View (includes reseller_base_price, min/max retail bounds;
-- strictly blocks anon, plain customers, pending resellers, and suppliers;
-- still hides supplier identities, wholesale costs, and internal warehouse quantities):
DROP VIEW IF EXISTS public.reseller_catalog_view;
CREATE VIEW public.reseller_catalog_view AS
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
  (COALESCE(inv.total_available, 0) > 0) AS in_stock,
  CASE
    WHEN COALESCE(inv.total_available, 0) <= 0 THEN 'out_of_stock'
    WHEN COALESCE(inv.total_available, 0) <= COALESCE(inv.min_threshold, 15) THEN 'low_stock'
    ELSE 'in_stock'
  END AS availability_status
FROM public.products p
LEFT JOIN (
  SELECT
    product_id,
    SUM(available_qty)::integer AS total_available,
    MIN(low_stock_threshold)::integer AS min_threshold
  FROM public.inventory
  GROUP BY product_id
) inv ON inv.product_id = p.id
WHERE p.approval_status = 'approved'
  AND p.is_active = true
  AND p.is_published = true
  AND (public.is_admin() OR public.is_active_reseller());

REVOKE ALL ON public.reseller_catalog_view FROM PUBLIC, anon;
GRANT SELECT ON public.reseller_catalog_view TO authenticated, service_role;

-- Reseller-Only Product Variants View (includes base_price_delta for active resellers & admins)
DROP VIEW IF EXISTS public.reseller_product_variants_view;
CREATE VIEW public.reseller_product_variants_view AS
SELECT
  pv.id,
  pv.product_id,
  pv.variant_sku,
  pv.finish_name,
  pv.finish_swatch_hex,
  pv.size_value,
  pv.base_price_delta,
  pv.retail_price_delta,
  pv.is_active
FROM public.product_variants pv
JOIN public.products p ON p.id = pv.product_id
WHERE pv.is_active = true
  AND p.approval_status = 'approved'
  AND p.is_active = true
  AND p.is_published = true
  AND (public.is_admin() OR public.is_active_reseller());

REVOKE ALL ON public.reseller_product_variants_view FROM PUBLIC, anon;
GRANT SELECT ON public.reseller_product_variants_view TO authenticated, service_role;

-- Public Storefront Settings View (excludes default_platform_margin, packing, delivery allocations)
DROP VIEW IF EXISTS public.public_platform_settings_view;
CREATE VIEW public.public_platform_settings_view AS
SELECT
  brand_name,
  primary_domain,
  currency,
  weekly_payout_day,
  claim_window_hours,
  standard_shipping_fee,
  free_shipping_threshold
FROM public.platform_settings
WHERE id = 1;

REVOKE ALL ON public.public_platform_settings_view FROM PUBLIC;
GRANT SELECT ON public.public_platform_settings_view TO anon, authenticated, service_role;

-- Reseller-safe orders RPC (verifies reseller role + ownership; excludes email, phone,
-- street address, wholesale_cost_total, platform_margin_total, packing, delivery, supplier info)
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
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reseller_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF NOT (public.has_role(auth.uid(), 'reseller') OR public.is_admin()) THEN
    RAISE EXCEPTION 'Forbidden: reseller role required.' USING ERRCODE = '42501';
  END IF;

  v_reseller_id := public.current_reseller_id();
  IF v_reseller_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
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
  WHERE o.reseller_id = v_reseller_id
    AND o.payment_status IN ('authorized', 'captured', 'refunded', 'partially_refunded')
  ORDER BY o.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_reseller_orders() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_reseller_orders() TO authenticated, service_role;

-- Supplier-safe order lines RPC (verifies supplier role + ownership; hides customer PII,
-- reseller identities, retail prices, and platform margins)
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
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_supplier_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF NOT (public.has_role(auth.uid(), 'supplier') OR public.is_admin()) THEN
    RAISE EXCEPTION 'Forbidden: supplier role required.' USING ERRCODE = '42501';
  END IF;

  v_supplier_id := public.current_supplier_id();
  IF v_supplier_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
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
  WHERE oi.supplier_id = v_supplier_id
    AND o.payment_status IN ('captured', 'refunded', 'partially_refunded')
  ORDER BY o.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_supplier_order_lines() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_supplier_order_lines() TO authenticated, service_role;

-- Customer-safe orders & order-items RPCs (excludes wholesale costs, margins, supplier IDs, reseller earnings)
CREATE OR REPLACE FUNCTION public.get_my_customer_orders()
RETURNS TABLE (
  order_id uuid,
  order_number text,
  placed_at timestamptz,
  source text,
  store_name text,
  customer_name text,
  city text,
  state text,
  postal_code text,
  gift_wrap boolean,
  order_status text,
  payment_status text,
  currency char(3),
  retail_subtotal numeric(12,2),
  shipping_fee numeric(12,2),
  tax_total numeric(12,2),
  grand_total numeric(12,2),
  delivered_at timestamptz,
  claim_window_ends_at timestamptz,
  courier_name text,
  awb_tracking_number text,
  shipment_status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    o.id,
    o.order_number,
    o.created_at,
    o.source,
    COALESCE(o.reseller_store_name_snapshot, 'Luxuraa'),
    o.customer_name,
    o.city,
    o.state,
    o.postal_code,
    o.gift_wrap,
    o.order_status,
    o.payment_status,
    o.currency,
    o.retail_subtotal,
    o.shipping_fee,
    o.tax_total,
    o.grand_total,
    o.delivered_at,
    o.claim_window_ends_at,
    COALESCE(s.courier_name, ''),
    COALESCE(s.awb_tracking_number, ''),
    COALESCE(s.shipment_status, 'pending')
  FROM public.orders o
  LEFT JOIN public.shipments s ON s.order_id = o.id
  WHERE o.customer_user_id = auth.uid()
  ORDER BY o.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_customer_orders() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_customer_orders() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_my_customer_order_items(p_order_id uuid)
RETURNS TABLE (
  order_item_id uuid,
  order_id uuid,
  product_id uuid,
  variant_id uuid,
  sku text,
  product_name text,
  image_url text,
  finish_name text,
  size_value text,
  engraving_note text,
  quantity integer,
  unit_retail_price numeric(12,2),
  line_retail_total numeric(12,2)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF NOT (public.is_admin() OR public.is_order_owned_by_current_user(p_order_id)) THEN
    RAISE EXCEPTION 'Forbidden: cannot inspect order items for another customer.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    oi.id,
    oi.order_id,
    oi.product_id,
    oi.variant_id,
    oi.sku,
    oi.product_name,
    oi.image_url,
    oi.finish_name,
    oi.size_value,
    oi.engraving_note,
    oi.quantity,
    oi.unit_retail_price,
    oi.line_retail_total
  FROM public.order_items oi
  WHERE oi.order_id = p_order_id
  ORDER BY oi.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_customer_order_items(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_customer_order_items(uuid) TO authenticated, service_role;

-- Fulfilment-safe queue RPC (Admin or Fulfilment Staff only; excludes supplier IDs, wholesale costs, and margins)
CREATE OR REPLACE FUNCTION public.get_fulfilment_queue()
RETURNS TABLE (
  order_id uuid,
  order_number text,
  placed_at timestamptz,
  customer_name text,
  customer_phone text,
  shipping_address_line1 text,
  shipping_address_line2 text,
  city text,
  state text,
  postal_code text,
  gift_wrap boolean,
  order_status text,
  courier_provider text,
  courier_name text,
  awb_tracking_number text,
  shipment_status text,
  packing_items jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_admin() OR public.is_fulfilment_staff()) THEN
    RAISE EXCEPTION 'Forbidden: admin or fulfilment staff role required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    o.id,
    o.order_number,
    o.created_at,
    o.customer_name,
    o.customer_phone,
    o.shipping_address_line1,
    o.shipping_address_line2,
    o.city,
    o.state,
    o.postal_code,
    o.gift_wrap,
    o.order_status,
    COALESCE(s.courier_provider, 'manual'),
    COALESCE(s.courier_name, ''),
    COALESCE(s.awb_tracking_number, ''),
    COALESCE(s.shipment_status, 'pending'),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'sku', oi.sku,
        'product_name', oi.product_name,
        'finish_name', oi.finish_name,
        'size_value', oi.size_value,
        'engraving_note', oi.engraving_note,
        'quantity', oi.quantity
      ) ORDER BY oi.created_at)
      FROM public.order_items oi
      WHERE oi.order_id = o.id
    ), '[]'::jsonb)
  FROM public.orders o
  LEFT JOIN public.shipments s ON s.order_id = o.id
  WHERE o.payment_status = 'captured'
  ORDER BY o.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_fulfilment_queue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_fulfilment_queue() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 8. STORAGE BUCKETS & EXPLICIT PER-BUCKET RLS POLICIES
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('product-images', 'product-images', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('product-images-staging', 'product-images-staging', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('store-assets', 'store-assets', true, 3145728, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('supplier-documents', 'supplier-documents', false, 5242880, ARRAY['application/pdf', 'image/jpeg', 'image/png']),
  ('damage-claims', 'damage-claims', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4']),
  ('payment-proofs', 'payment-proofs', false, 5242880, ARRAY['application/pdf', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Drop any legacy storage policies before recreating scoped ones
DROP POLICY IF EXISTS storage_product_images_public_read ON storage.objects;
DROP POLICY IF EXISTS storage_store_assets_public_read ON storage.objects;
DROP POLICY IF EXISTS storage_supplier_docs_read ON storage.objects;
DROP POLICY IF EXISTS storage_supplier_docs_insert ON storage.objects;
DROP POLICY IF EXISTS storage_private_admin_all ON storage.objects;

DROP POLICY IF EXISTS storage_product_images_select ON storage.objects;
DROP POLICY IF EXISTS storage_product_images_supplier_insert ON storage.objects;
DROP POLICY IF EXISTS storage_product_images_supplier_update ON storage.objects;
DROP POLICY IF EXISTS storage_product_images_supplier_delete ON storage.objects;
DROP POLICY IF EXISTS storage_product_images_admin_all ON storage.objects;

DROP POLICY IF EXISTS storage_product_staging_supplier_select ON storage.objects;
DROP POLICY IF EXISTS storage_product_staging_supplier_insert ON storage.objects;
DROP POLICY IF EXISTS storage_product_staging_supplier_update ON storage.objects;
DROP POLICY IF EXISTS storage_product_staging_supplier_delete ON storage.objects;
DROP POLICY IF EXISTS storage_product_staging_admin_all ON storage.objects;

DROP POLICY IF EXISTS storage_store_assets_select ON storage.objects;
DROP POLICY IF EXISTS storage_store_assets_reseller_insert ON storage.objects;
DROP POLICY IF EXISTS storage_store_assets_reseller_update ON storage.objects;
DROP POLICY IF EXISTS storage_store_assets_reseller_delete ON storage.objects;
DROP POLICY IF EXISTS storage_store_assets_admin_all ON storage.objects;

DROP POLICY IF EXISTS storage_supplier_docs_select ON storage.objects;
DROP POLICY IF EXISTS storage_supplier_docs_supplier_insert ON storage.objects;
DROP POLICY IF EXISTS storage_supplier_docs_admin_all ON storage.objects;

DROP POLICY IF EXISTS storage_damage_claims_select ON storage.objects;
DROP POLICY IF EXISTS storage_damage_claims_customer_insert ON storage.objects;
DROP POLICY IF EXISTS storage_damage_claims_admin_all ON storage.objects;

DROP POLICY IF EXISTS storage_payment_proofs_admin_only ON storage.objects;

-- 8A. product-images (PUBLIC APPROVED CATALOG ONLY: public read; strictly Admin writes/publishes)
CREATE POLICY storage_product_images_select ON storage.objects
  FOR SELECT USING (bucket_id = 'product-images');

CREATE POLICY storage_product_images_admin_all ON storage.objects
  FOR ALL USING (bucket_id = 'product-images' AND public.is_admin())
  WITH CHECK (bucket_id = 'product-images' AND public.is_admin());

-- 8B. product-images-staging (PRIVATE: active supplier uploads/manages own <supplier_id>/ folder; Admin full)
-- Unapproved supplier product photos remain private until Admin approves and publishes to product-images.
CREATE POLICY storage_product_staging_supplier_select ON storage.objects
  FOR SELECT USING (
    bucket_id = 'product-images-staging'
    AND (
      public.is_admin()
      OR (
        public.is_active_supplier()
        AND (storage.foldername(name))[1] = public.current_supplier_id()::text
      )
    )
  );

CREATE POLICY storage_product_staging_supplier_insert ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'product-images-staging'
    AND public.is_active_supplier()
    AND (storage.foldername(name))[1] = public.current_supplier_id()::text
  );

CREATE POLICY storage_product_staging_supplier_update ON storage.objects
  FOR UPDATE USING (
    bucket_id = 'product-images-staging'
    AND public.is_active_supplier()
    AND (storage.foldername(name))[1] = public.current_supplier_id()::text
  )
  WITH CHECK (
    bucket_id = 'product-images-staging'
    AND public.is_active_supplier()
    AND (storage.foldername(name))[1] = public.current_supplier_id()::text
  );

CREATE POLICY storage_product_staging_supplier_delete ON storage.objects
  FOR DELETE USING (
    bucket_id = 'product-images-staging'
    AND public.is_active_supplier()
    AND (storage.foldername(name))[1] = public.current_supplier_id()::text
  );

CREATE POLICY storage_product_staging_admin_all ON storage.objects
  FOR ALL USING (bucket_id = 'product-images-staging' AND public.is_admin())
  WITH CHECK (bucket_id = 'product-images-staging' AND public.is_admin());

-- 8C. store-assets (public read; active reseller writes in own <reseller_id>/ folder; admin full)
CREATE POLICY storage_store_assets_select ON storage.objects
  FOR SELECT USING (bucket_id = 'store-assets');

CREATE POLICY storage_store_assets_reseller_insert ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'store-assets'
    AND public.is_active_reseller()
    AND (storage.foldername(name))[1] = public.current_reseller_id()::text
  );

CREATE POLICY storage_store_assets_reseller_update ON storage.objects
  FOR UPDATE USING (
    bucket_id = 'store-assets'
    AND public.is_active_reseller()
    AND (storage.foldername(name))[1] = public.current_reseller_id()::text
  )
  WITH CHECK (
    bucket_id = 'store-assets'
    AND public.is_active_reseller()
    AND (storage.foldername(name))[1] = public.current_reseller_id()::text
  );

CREATE POLICY storage_store_assets_reseller_delete ON storage.objects
  FOR DELETE USING (
    bucket_id = 'store-assets'
    AND public.is_active_reseller()
    AND (storage.foldername(name))[1] = public.current_reseller_id()::text
  );

CREATE POLICY storage_store_assets_admin_all ON storage.objects
  FOR ALL USING (bucket_id = 'store-assets' AND public.is_admin())
  WITH CHECK (bucket_id = 'store-assets' AND public.is_admin());

-- 8D. supplier-documents (PRIVATE: owning supplier reads & inserts in <supplier_id>/ folder; no supplier update/delete; admin full)
CREATE POLICY storage_supplier_docs_select ON storage.objects
  FOR SELECT USING (
    bucket_id = 'supplier-documents'
    AND (
      public.is_admin()
      OR (
        public.current_supplier_id() IS NOT NULL
        AND (storage.foldername(name))[1] = public.current_supplier_id()::text
      )
    )
  );

CREATE POLICY storage_supplier_docs_supplier_insert ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'supplier-documents'
    AND public.current_supplier_id() IS NOT NULL
    AND (storage.foldername(name))[1] = public.current_supplier_id()::text
  );

CREATE POLICY storage_supplier_docs_admin_all ON storage.objects
  FOR ALL USING (bucket_id = 'supplier-documents' AND public.is_admin())
  WITH CHECK (bucket_id = 'supplier-documents' AND public.is_admin());

-- 8E. damage-claims (PRIVATE: customer reads own <auth.uid()>/ folder; uploads ONLY to <auth.uid()>/<order_id>/
-- for a delivered order owned by auth.uid() within claim window / open claim; no customer update/delete; admin full)
CREATE POLICY storage_damage_claims_select ON storage.objects
  FOR SELECT USING (
    bucket_id = 'damage-claims'
    AND (
      public.is_admin()
      OR (auth.uid() IS NOT NULL AND (storage.foldername(name))[1] = auth.uid()::text)
    )
  );

CREATE POLICY storage_damage_claims_customer_insert ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'damage-claims'
    AND auth.uid() IS NOT NULL
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND public.can_user_upload_damage_claim((storage.foldername(name))[2])
  );

CREATE POLICY storage_damage_claims_admin_all ON storage.objects
  FOR ALL USING (bucket_id = 'damage-claims' AND public.is_admin())
  WITH CHECK (bucket_id = 'damage-claims' AND public.is_admin());

-- 8F. payment-proofs (PRIVATE: strictly Admin only; partner downloads via server-issued signed URLs)
CREATE POLICY storage_payment_proofs_admin_only ON storage.objects
  FOR ALL USING (bucket_id = 'payment-proofs' AND public.is_admin())
  WITH CHECK (bucket_id = 'payment-proofs' AND public.is_admin());

INSERT INTO public.app_schema_migrations (version, name)
VALUES ('202611220004', 'rls_views_and_storage')
ON CONFLICT (version) DO UPDATE
  SET name = EXCLUDED.name,
      applied_at = now(),
      applied_by = current_user;

COMMIT;
