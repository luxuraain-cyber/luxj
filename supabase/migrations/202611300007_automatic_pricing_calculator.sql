-- ============================================================================
-- LUXURAA MIGRATION 0007: AUTOMATIC PRODUCT PRICING & RESELLER PROFIT CALCULATOR
-- Production-hardened, transactional, idempotent; requires Migrations 0001..0006.
-- ============================================================================

BEGIN;

-- Dependency preflight
DO $$
BEGIN
  IF to_regclass('public.platform_settings') IS NULL
     OR to_regclass('public.products') IS NULL
     OR to_regclass('public.supplier_products') IS NULL
     OR to_regclass('public.reseller_listings') IS NULL
     OR to_regclass('public.orders') IS NULL
     OR to_regclass('public.order_items') IS NULL THEN
    RAISE EXCEPTION 'Migration 0007 requires Migrations 0001..0006 to be applied first.';
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. GLOBAL PRICING DEFAULTS ON platform_settings
-- Default delivery cost = INR 60.00; Default Luxuraa markup = 26.10%
-- Updating defaults NEVER silently overwrites existing product prices.
-- ----------------------------------------------------------------------------
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS default_delivery_cost numeric(12,2) NOT NULL DEFAULT 60.00
    CHECK (default_delivery_cost >= 0),
  ADD COLUMN IF NOT EXISTS default_markup_percent numeric(6,2) NOT NULL DEFAULT 26.10
    CHECK (default_markup_percent >= 0 AND default_markup_percent <= 1000);

UPDATE public.platform_settings
SET
  default_delivery_cost = COALESCE(default_delivery_cost, 60.00),
  default_markup_percent = COALESCE(default_markup_percent, 26.10)
WHERE id = 1;

-- ----------------------------------------------------------------------------
-- 2. PRIVATE ADMIN PRICING FIELDS ON supplier_products
-- Strictly hidden from resellers and storefront customers via RLS.
-- ----------------------------------------------------------------------------
ALTER TABLE public.supplier_products
  ADD COLUMN IF NOT EXISTS delivery_cost numeric(12,2)
    CHECK (delivery_cost IS NULL OR delivery_cost >= 0),
  ADD COLUMN IF NOT EXISTS markup_percent numeric(6,2)
    CHECK (markup_percent IS NULL OR (markup_percent >= 0 AND markup_percent <= 1000)),
  ADD COLUMN IF NOT EXISTS landed_cost numeric(12,2) NOT NULL DEFAULT 0
    CHECK (landed_cost >= 0),
  ADD COLUMN IF NOT EXISTS luxuraa_profit numeric(12,2) NOT NULL DEFAULT 0
    CHECK (luxuraa_profit >= 0),
  ADD COLUMN IF NOT EXISTS uses_custom_delivery boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS uses_custom_markup boolean NOT NULL DEFAULT false;

-- ----------------------------------------------------------------------------
-- 3. IMMUTABLE ORDER-TIME SNAPSHOTS ON order_items & orders
-- Ensures historical orders and earnings never change when product prices change.
-- ----------------------------------------------------------------------------
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS unit_delivery_cost numeric(12,2) NOT NULL DEFAULT 0 CHECK (unit_delivery_cost >= 0),
  ADD COLUMN IF NOT EXISTS unit_markup_percent numeric(6,2) NOT NULL DEFAULT 0 CHECK (unit_markup_percent >= 0 AND unit_markup_percent <= 1000),
  ADD COLUMN IF NOT EXISTS unit_landed_cost numeric(12,2) NOT NULL DEFAULT 0 CHECK (unit_landed_cost >= 0),
  ADD COLUMN IF NOT EXISTS unit_luxuraa_profit numeric(12,2) NOT NULL DEFAULT 0 CHECK (unit_luxuraa_profit >= 0);

DROP TRIGGER IF EXISTS trg_immutable_order_items ON public.order_items;
CREATE TRIGGER trg_immutable_order_items
  BEFORE UPDATE OR DELETE ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();

-- Extend orders protection trigger so monetary totals are immutable after order creation
CREATE OR REPLACE FUNCTION public.protect_order_payment_transitions()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.currency IS DISTINCT FROM NEW.currency THEN
    RAISE EXCEPTION 'Order currency is immutable (INR only).';
  END IF;

  IF OLD.retail_subtotal IS DISTINCT FROM NEW.retail_subtotal
     OR OLD.shipping_fee IS DISTINCT FROM NEW.shipping_fee
     OR OLD.grand_total IS DISTINCT FROM NEW.grand_total
     OR OLD.reseller_base_total IS DISTINCT FROM NEW.reseller_base_total
     OR OLD.wholesale_cost_total IS DISTINCT FROM NEW.wholesale_cost_total
     OR OLD.platform_margin_total IS DISTINCT FROM NEW.platform_margin_total
     OR OLD.delivery_allocation_total IS DISTINCT FROM NEW.delivery_allocation_total
     OR OLD.reseller_earnings_total IS DISTINCT FROM NEW.reseller_earnings_total THEN
    RAISE EXCEPTION 'Order financial snapshots are immutable once recorded.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN
    IF OLD.payment_status = 'refunded' THEN
      RAISE EXCEPTION 'Refunded orders cannot transition to another payment status.';
    END IF;
    IF OLD.payment_status = 'captured' AND NEW.payment_status IN ('pending', 'authorized', 'failed') THEN
      RAISE EXCEPTION 'Captured payment cannot revert to %.', NEW.payment_status;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_order_payment_transitions() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. DETERMINISTIC LUXURAA PRICING FORMULA FUNCTION
-- Landed Cost = round(Supplier Cost + Delivery Cost, 2)
-- Luxuraa Profit = round(Landed Cost * Markup % / 100, 2)
-- Reseller Purchase Price = round(Landed Cost + Luxuraa Profit, 2)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.calculate_luxuraa_pricing(
  p_supplier_cost numeric,
  p_delivery_cost numeric DEFAULT NULL,
  p_markup_percent numeric DEFAULT NULL
)
RETURNS TABLE (
  supplier_cost numeric(12,2),
  delivery_cost numeric(12,2),
  landed_cost numeric(12,2),
  markup_percent numeric(6,2),
  luxuraa_profit numeric(12,2),
  reseller_purchase_price numeric(12,2)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_default_delivery numeric(12,2);
  v_default_markup numeric(6,2);
  v_supplier numeric(12,2);
  v_delivery numeric(12,2);
  v_markup numeric(6,2);
  v_landed numeric(12,2);
  v_profit numeric(12,2);
  v_reseller_price numeric(12,2);
BEGIN
  IF p_supplier_cost IS NULL OR p_supplier_cost < 0 THEN
    RAISE EXCEPTION 'Supplier cost must be zero or positive.' USING ERRCODE = '22023';
  END IF;

  IF p_delivery_cost IS NOT NULL AND p_delivery_cost < 0 THEN
    RAISE EXCEPTION 'Delivery cost must be zero or positive.' USING ERRCODE = '22023';
  END IF;

  IF p_markup_percent IS NOT NULL AND (p_markup_percent < 0 OR p_markup_percent > 1000) THEN
    RAISE EXCEPTION 'Markup percentage must be between 0 and 1000.' USING ERRCODE = '22023';
  END IF;

  SELECT
    COALESCE(ps.default_delivery_cost, 60.00),
    COALESCE(ps.default_markup_percent, 26.10)
  INTO v_default_delivery, v_default_markup
  FROM public.platform_settings ps
  WHERE ps.id = 1;

  v_default_delivery := COALESCE(v_default_delivery, 60.00);
  v_default_markup := COALESCE(v_default_markup, 26.10);

  v_supplier := round(p_supplier_cost, 2);
  v_delivery := round(COALESCE(p_delivery_cost, v_default_delivery), 2);
  v_markup := round(COALESCE(p_markup_percent, v_default_markup), 2);

  v_landed := round(v_supplier + v_delivery, 2);
  v_profit := round((v_landed * v_markup) / 100.0, 2);
  v_reseller_price := round(v_landed + v_profit, 2);

  RETURN QUERY SELECT v_supplier, v_delivery, v_landed, v_markup, v_profit, v_reseller_price;
END;
$$;

REVOKE ALL ON FUNCTION public.calculate_luxuraa_pricing(numeric, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.calculate_luxuraa_pricing(numeric, numeric, numeric) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. LOCK LUXURAA PRICING & AUTO-COMPUTE ON supplier_products + products
-- Resellers can NEVER inspect or modify wholesale, delivery, landed, markup,
-- profit, or official reseller purchase price.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_and_protect_supplier_product_pricing()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_jwt_role text := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '');
  v_is_privileged boolean := false;
  v_calc record;
  v_delivery numeric(12,2);
  v_markup numeric(6,2);
BEGIN
  IF v_jwt_role = 'service_role'
     OR (v_uid IS NULL AND session_user IN ('postgres', 'supabase_admin'))
     OR public.is_admin() THEN
    v_is_privileged := true;
  END IF;

  IF NOT v_is_privileged THEN
    IF TG_OP = 'UPDATE' THEN
      IF NEW.wholesale_purchase_cost IS DISTINCT FROM OLD.wholesale_purchase_cost
         OR NEW.delivery_cost IS DISTINCT FROM OLD.delivery_cost
         OR NEW.markup_percent IS DISTINCT FROM OLD.markup_percent
         OR NEW.landed_cost IS DISTINCT FROM OLD.landed_cost
         OR NEW.luxuraa_profit IS DISTINCT FROM OLD.luxuraa_profit
         OR NEW.platform_margin IS DISTINCT FROM OLD.platform_margin
         OR NEW.packing_charge IS DISTINCT FROM OLD.packing_charge
         OR NEW.delivery_allocation IS DISTINCT FROM OLD.delivery_allocation
         OR NEW.uses_custom_delivery IS DISTINCT FROM OLD.uses_custom_delivery
         OR NEW.uses_custom_markup IS DISTINCT FROM OLD.uses_custom_markup THEN
        RAISE EXCEPTION 'Forbidden: only Luxuraa Admins may modify product pricing or markup configuration.'
          USING ERRCODE = '42501';
      END IF;
      RETURN NEW;
    END IF;

    -- Supplier initial pending submission keeps admin pricing fields zeroed
    NEW.delivery_cost := NULL;
    NEW.markup_percent := NULL;
    NEW.landed_cost := 0;
    NEW.luxuraa_profit := 0;
    NEW.platform_margin := 0;
    NEW.packing_charge := 0;
    NEW.delivery_allocation := 0;
    NEW.uses_custom_delivery := false;
    NEW.uses_custom_markup := false;
    RETURN NEW;
  END IF;

  -- Privileged Admin / service_role pricing computation
  v_delivery := CASE WHEN NEW.uses_custom_delivery THEN NEW.delivery_cost ELSE COALESCE(NEW.delivery_cost, NULL) END;
  v_markup := CASE WHEN NEW.uses_custom_markup THEN NEW.markup_percent ELSE COALESCE(NEW.markup_percent, NULL) END;

  SELECT * INTO v_calc
  FROM public.calculate_luxuraa_pricing(NEW.wholesale_purchase_cost, v_delivery, v_markup);

  NEW.wholesale_purchase_cost := v_calc.supplier_cost;
  NEW.delivery_cost := v_calc.delivery_cost;
  NEW.markup_percent := v_calc.markup_percent;
  NEW.landed_cost := v_calc.landed_cost;
  NEW.luxuraa_profit := v_calc.luxuraa_profit;
  NEW.platform_margin := v_calc.luxuraa_profit;
  NEW.packing_charge := 0;
  NEW.delivery_allocation := v_calc.delivery_cost;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.compute_and_protect_supplier_product_pricing() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_compute_and_protect_supplier_product_pricing ON public.supplier_products;
CREATE TRIGGER trg_compute_and_protect_supplier_product_pricing
  BEFORE INSERT OR UPDATE ON public.supplier_products
  FOR EACH ROW EXECUTE FUNCTION public.compute_and_protect_supplier_product_pricing();

-- Sync Official Reseller Purchase Price back to products.reseller_base_price
CREATE OR REPLACE FUNCTION public.sync_product_official_purchase_price()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_jwt_role text := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '');
  v_official_price numeric(12,2);
BEGIN
  IF v_jwt_role = 'service_role'
     OR (v_uid IS NULL AND session_user IN ('postgres', 'supabase_admin'))
     OR public.is_admin() THEN
    v_official_price := round(NEW.landed_cost + NEW.luxuraa_profit, 2);

    PERFORM set_config('luxuraa.pricing_sync', '1', true);
    UPDATE public.products
    SET
      reseller_base_price = v_official_price,
      min_retail_price = v_official_price,
      updated_at = now()
    WHERE id = NEW.product_id
      AND (reseller_base_price IS DISTINCT FROM v_official_price OR min_retail_price IS DISTINCT FROM v_official_price);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_product_official_purchase_price() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_product_official_purchase_price ON public.supplier_products;
CREATE TRIGGER trg_sync_product_official_purchase_price
  AFTER INSERT OR UPDATE OF wholesale_purchase_cost, delivery_cost, markup_percent, landed_cost, luxuraa_profit
  ON public.supplier_products
  FOR EACH ROW EXECUTE FUNCTION public.sync_product_official_purchase_price();

-- Lock products.reseller_base_price and retail bounds against non-admin mutations
CREATE OR REPLACE FUNCTION public.protect_product_official_pricing_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role text := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '');
  v_sync_flag text := COALESCE(NULLIF(current_setting('luxuraa.pricing_sync', true), ''), '');
BEGIN
  IF v_jwt_role = 'service_role'
     OR v_sync_flag = '1'
     OR (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin'))
     OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.reseller_base_price IS DISTINCT FROM OLD.reseller_base_price
     OR NEW.flagship_retail_price IS DISTINCT FROM OLD.flagship_retail_price
     OR NEW.min_retail_price IS DISTINCT FROM OLD.min_retail_price
     OR NEW.max_retail_price IS DISTINCT FROM OLD.max_retail_price
     OR NEW.approval_status IS DISTINCT FROM OLD.approval_status
     OR NEW.is_active IS DISTINCT FROM OLD.is_active
     OR NEW.is_published IS DISTINCT FROM OLD.is_published THEN
    RAISE EXCEPTION 'Forbidden: only Luxuraa Admins may modify official product pricing or approval state.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_product_official_pricing_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_protect_product_official_pricing_fields ON public.products;
CREATE TRIGGER trg_protect_product_official_pricing_fields
  BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.protect_product_official_pricing_fields();

-- ----------------------------------------------------------------------------
-- 6. RESELLER STOREFRONT PRICING SEPARATION TRIGGER
-- Enforces retail_price >= official reseller_base_price (suggested price never forced)
-- and prevents cross-store / cross-product tampering on update.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_reseller_listing_price()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_base numeric(12,2);
  v_max numeric(12,2);
  v_status text;
  v_active boolean;
  v_published boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.reseller_store_id IS DISTINCT FROM OLD.reseller_store_id
       OR NEW.product_id IS DISTINCT FROM OLD.product_id THEN
      RAISE EXCEPTION 'Forbidden: cannot reassign listing store or product.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT reseller_base_price, max_retail_price, approval_status, is_active, is_published
    INTO v_base, v_max, v_status, v_active, v_published
  FROM public.products
  WHERE id = NEW.product_id;

  IF NOT FOUND OR v_status <> 'approved' OR v_active IS NOT TRUE OR v_published IS NOT TRUE THEN
    RAISE EXCEPTION 'Only approved, active, and published Luxuraa products can be listed by resellers.';
  END IF;

  NEW.retail_price := round(NEW.retail_price, 2);

  IF NEW.retail_price < v_base THEN
    RAISE EXCEPTION 'Reseller selling price (INR %) cannot be lower than Official Luxuraa Purchase Price (INR %).',
      NEW.retail_price, v_base
      USING ERRCODE = '22023';
  END IF;

  IF v_max IS NOT NULL AND NEW.retail_price > v_max THEN
    RAISE EXCEPTION 'Reseller selling price (INR %) exceeds platform maximum (INR %).',
      NEW.retail_price, v_max
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_reseller_listing_price() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 7. CONTROLLED ADMIN RECALCULATION RPC (Explicit Confirmation Required)
-- Never runs silently; only recalculates explicitly selected product IDs.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recalculate_products_pricing_controlled(
  p_product_ids uuid[],
  p_confirm boolean,
  p_override_custom boolean DEFAULT false
)
RETURNS TABLE (
  product_id uuid,
  previous_reseller_base_price numeric(12,2),
  new_reseller_base_price numeric(12,2),
  delivery_cost numeric(12,2),
  markup_percent numeric(6,2),
  landed_cost numeric(12,2),
  luxuraa_profit numeric(12,2)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_jwt_role text := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '');
  v_default_delivery numeric(12,2);
  v_default_markup numeric(6,2);
  v_row record;
  v_target_delivery numeric(12,2);
  v_target_markup numeric(6,2);
  v_calc record;
BEGIN
  IF NOT (
    v_jwt_role = 'service_role'
    OR (v_uid IS NULL AND session_user IN ('postgres', 'supabase_admin'))
    OR public.is_admin()
  ) THEN
    RAISE EXCEPTION 'Forbidden: only Luxuraa Admins may recalculate product pricing.'
      USING ERRCODE = '42501';
  END IF;

  IF p_confirm IS NOT TRUE THEN
    RAISE EXCEPTION 'Explicit confirmation (p_confirm = true) is required before recalculating existing product prices.'
      USING ERRCODE = '22023';
  END IF;

  IF p_product_ids IS NULL OR COALESCE(array_length(p_product_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'At least one product ID must be selected for controlled pricing recalculation.'
      USING ERRCODE = '22023';
  END IF;

  SELECT
    COALESCE(ps.default_delivery_cost, 60.00),
    COALESCE(ps.default_markup_percent, 26.10)
  INTO v_default_delivery, v_default_markup
  FROM public.platform_settings ps
  WHERE ps.id = 1;

  FOR v_row IN
    SELECT
      sp.id AS supplier_product_id,
      sp.product_id,
      sp.wholesale_purchase_cost,
      sp.delivery_cost,
      sp.markup_percent,
      sp.uses_custom_delivery,
      sp.uses_custom_markup,
      p.reseller_base_price AS old_base_price
    FROM public.supplier_products sp
    JOIN public.products p ON p.id = sp.product_id
    WHERE sp.product_id = ANY(p_product_ids)
    FOR UPDATE OF sp, p
  LOOP
    v_target_delivery := CASE
      WHEN p_override_custom OR NOT v_row.uses_custom_delivery THEN v_default_delivery
      ELSE COALESCE(v_row.delivery_cost, v_default_delivery)
    END;

    v_target_markup := CASE
      WHEN p_override_custom OR NOT v_row.uses_custom_markup THEN v_default_markup
      ELSE COALESCE(v_row.markup_percent, v_default_markup)
    END;

    SELECT * INTO v_calc
    FROM public.calculate_luxuraa_pricing(v_row.wholesale_purchase_cost, v_target_delivery, v_target_markup);

    UPDATE public.supplier_products
    SET
      delivery_cost = v_calc.delivery_cost,
      markup_percent = v_calc.markup_percent,
      landed_cost = v_calc.landed_cost,
      luxuraa_profit = v_calc.luxuraa_profit,
      platform_margin = v_calc.luxuraa_profit,
      packing_charge = 0,
      delivery_allocation = v_calc.delivery_cost,
      uses_custom_delivery = CASE WHEN p_override_custom THEN false ELSE v_row.uses_custom_delivery END,
      uses_custom_markup = CASE WHEN p_override_custom THEN false ELSE v_row.uses_custom_markup END,
      updated_at = now()
    WHERE id = v_row.supplier_product_id;

    INSERT INTO public.audit_logs (
      actor_user_id,
      actor_role,
      action,
      entity_type,
      entity_id,
      before_data,
      after_data,
      metadata
    ) VALUES (
      v_uid,
      CASE WHEN v_jwt_role = 'service_role' THEN 'service_role' ELSE 'admin' END,
      'controlled_pricing_recalculation',
      'product',
      v_row.product_id,
      jsonb_build_object('reseller_base_price', v_row.old_base_price),
      jsonb_build_object(
        'reseller_base_price', v_calc.reseller_purchase_price,
        'delivery_cost', v_calc.delivery_cost,
        'markup_percent', v_calc.markup_percent,
        'landed_cost', v_calc.landed_cost,
        'luxuraa_profit', v_calc.luxuraa_profit
      ),
      jsonb_build_object('override_custom', p_override_custom)
    );

    product_id := v_row.product_id;
    previous_reseller_base_price := v_row.old_base_price;
    new_reseller_base_price := v_calc.reseller_purchase_price;
    delivery_cost := v_calc.delivery_cost;
    markup_percent := v_calc.markup_percent;
    landed_cost := v_calc.landed_cost;
    luxuraa_profit := v_calc.luxuraa_profit;
    RETURN NEXT;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.recalculate_products_pricing_controlled(uuid[], boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recalculate_products_pricing_controlled(uuid[], boolean, boolean) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 8. REFRESH SANITIZED CATALOG VIEWS (Zero Wholesale / Markup / Supplier Leaks)
-- ----------------------------------------------------------------------------
DROP VIEW IF EXISTS public.public_catalog_view;
CREATE VIEW public.public_catalog_view AS
SELECT
  p.id,
  p.sku,
  p.slug,
  p.name,
  COALESCE(pc.name, p.category) AS category,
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
  END AS availability_status,
  p.category_id,
  pc.name AS category_name,
  p.subcategory_id,
  ps.name AS subcategory_name,
  p.design_name_id,
  pd.name AS design_name
FROM public.products p
LEFT JOIN public.product_categories pc ON pc.id = p.category_id
LEFT JOIN public.product_subcategories ps ON ps.id = p.subcategory_id
LEFT JOIN public.product_design_names pd ON pd.id = p.design_name_id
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

DROP VIEW IF EXISTS public.reseller_catalog_view;
CREATE VIEW public.reseller_catalog_view AS
SELECT
  p.id,
  p.sku,
  p.slug,
  p.name,
  COALESCE(pc.name, p.category) AS category,
  p.subtitle,
  p.description,
  p.size_label,
  p.specs,
  p.edition_note,
  p.is_hero_spotlight,
  p.reseller_base_price,
  p.flagship_retail_price,
  p.reseller_base_price AS min_retail_price,
  p.max_retail_price,
  (COALESCE(inv.total_available, 0) > 0) AS in_stock,
  CASE
    WHEN COALESCE(inv.total_available, 0) <= 0 THEN 'out_of_stock'
    WHEN COALESCE(inv.total_available, 0) <= COALESCE(inv.min_threshold, 15) THEN 'low_stock'
    ELSE 'in_stock'
  END AS availability_status,
  p.category_id,
  pc.name AS category_name,
  p.subcategory_id,
  ps.name AS subcategory_name,
  p.design_name_id,
  pd.name AS design_name
FROM public.products p
LEFT JOIN public.product_categories pc ON pc.id = p.category_id
LEFT JOIN public.product_subcategories ps ON ps.id = p.subcategory_id
LEFT JOIN public.product_design_names pd ON pd.id = p.design_name_id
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

-- Record migration version
INSERT INTO public.app_schema_migrations (version, name)
VALUES ('202611300007', 'automatic_pricing_calculator')
ON CONFLICT (version) DO UPDATE
  SET name = EXCLUDED.name,
      applied_at = now(),
      applied_by = current_user;

COMMIT;
