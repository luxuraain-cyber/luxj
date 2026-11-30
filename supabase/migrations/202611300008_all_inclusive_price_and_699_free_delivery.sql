-- ============================================================================
-- LUXURAA MIGRATION 0008: ALL-INCLUSIVE ADMIN PRICE & INR 699 FREE DELIVERY
-- Production-hardened, transactional, idempotent; requires Migrations 0001..0007.
-- ============================================================================

BEGIN;

-- Dependency preflight
DO $$
BEGIN
  IF to_regclass('public.platform_settings') IS NULL
     OR to_regclass('public.products') IS NULL
     OR to_regclass('public.supplier_products') IS NULL THEN
    RAISE EXCEPTION 'Migration 0008 requires Migrations 0001..0007 to be applied first.';
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. FREE DELIVERY THRESHOLD RULE (FREE >= INR 699, INR 60 UNDER INR 699)
-- ----------------------------------------------------------------------------
ALTER TABLE public.platform_settings
  ALTER COLUMN standard_shipping_fee SET DEFAULT 60.00,
  ALTER COLUMN free_shipping_threshold SET DEFAULT 699.00;

UPDATE public.platform_settings
SET
  standard_shipping_fee = 60.00,
  free_shipping_threshold = 699.00
WHERE id = 1
  AND COALESCE(standard_shipping_fee, 0) = 0
  AND COALESCE(free_shipping_threshold, 0) = 0;

-- ----------------------------------------------------------------------------
-- 2. OPTIONAL DIRECT ALL-INCLUSIVE ADMIN PRICE ON supplier_products
-- Allows Luxuraa Admin to set ONE all-inclusive price (packing & delivery
-- included) directly, while still keeping optional helper breakdown support.
-- ----------------------------------------------------------------------------
ALTER TABLE public.supplier_products
  ADD COLUMN IF NOT EXISTS all_inclusive_price numeric(12,2)
    CHECK (all_inclusive_price IS NULL OR all_inclusive_price >= 0);

-- ----------------------------------------------------------------------------
-- 3. UPDATED PRICING PROTECTION & SYNC TRIGGERS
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
      IF NEW.all_inclusive_price IS DISTINCT FROM OLD.all_inclusive_price
         OR NEW.wholesale_purchase_cost IS DISTINCT FROM OLD.wholesale_purchase_cost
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
    NEW.all_inclusive_price := NULL;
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

  -- Direct All-Inclusive Admin Price mode (single price with packing & delivery baked in)
  IF NEW.all_inclusive_price IS NOT NULL THEN
    NEW.all_inclusive_price := round(GREATEST(0, NEW.all_inclusive_price), 2);
    NEW.wholesale_purchase_cost := round(GREATEST(0, COALESCE(NEW.wholesale_purchase_cost, 0)), 2);
    NEW.delivery_cost := round(GREATEST(0, COALESCE(NEW.delivery_cost, 0)), 2);
    NEW.landed_cost := round(NEW.wholesale_purchase_cost + NEW.delivery_cost, 2);
    NEW.luxuraa_profit := round(GREATEST(0, NEW.all_inclusive_price - NEW.landed_cost), 2);
    NEW.markup_percent := CASE
      WHEN NEW.landed_cost > 0
        THEN round((NEW.luxuraa_profit / NEW.landed_cost) * 100.0, 2)
      ELSE 0
    END;
    NEW.platform_margin := NEW.luxuraa_profit;
    NEW.packing_charge := 0;
    NEW.delivery_allocation := NEW.delivery_cost;
    RETURN NEW;
  END IF;

  -- Optional formula helper mode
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
    v_official_price := round(COALESCE(NEW.all_inclusive_price, NEW.landed_cost + NEW.luxuraa_profit), 2);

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
  AFTER INSERT OR UPDATE OF all_inclusive_price, wholesale_purchase_cost, delivery_cost, markup_percent, landed_cost, luxuraa_profit
  ON public.supplier_products
  FOR EACH ROW EXECUTE FUNCTION public.sync_product_official_purchase_price();

-- Record migration version
INSERT INTO public.app_schema_migrations (version, name)
VALUES ('202611300008', 'all_inclusive_price_and_699_free_delivery')
ON CONFLICT (version) DO UPDATE
  SET name = EXCLUDED.name,
      applied_at = now(),
      applied_by = current_user;

COMMIT;
