-- ============================================================================
-- LUXURAA MIGRATION 0002: CATALOGUE, PRIVATE SUPPLIER COSTS, RESELLER LISTINGS & CENTRAL INVENTORY
-- Production-hardened, transactional, requires Migration 0001.
-- ============================================================================

BEGIN;

-- Dependency preflight: ensure Migration 0001 completed
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL
     OR to_regclass('public.reseller_stores') IS NULL
     OR to_regclass('public.supplier_profiles') IS NULL THEN
    RAISE EXCEPTION 'Migration 0002 requires Migration 0001 (identity_and_access) to be applied first.';
  END IF;
END;
$$;

-- 7. PRODUCTS (Catalogue — ZERO supplier identity or wholesale cost fields)
CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku text NOT NULL UNIQUE,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  category text NOT NULL DEFAULT '',
  subtitle text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  size_label text NOT NULL DEFAULT 'Dimension',
  specs jsonb NOT NULL DEFAULT '[]'::jsonb,
  edition_note text,
  is_hero_spotlight boolean NOT NULL DEFAULT false,
  approval_status text NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  is_active boolean NOT NULL DEFAULT false,
  is_published boolean NOT NULL DEFAULT false,
  reseller_base_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (reseller_base_price >= 0),
  flagship_retail_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (flagship_retail_price >= 0),
  min_retail_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (min_retail_price >= 0),
  max_retail_price numeric(12,2) CHECK (max_retail_price IS NULL OR max_retail_price >= min_retail_price),
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz,
  submitted_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS submitted_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS products_category_check;

CREATE INDEX IF NOT EXISTS idx_products_approval_published
  ON public.products(approval_status, is_active, is_published);
CREATE INDEX IF NOT EXISTS idx_products_category
  ON public.products(category);

-- 8. PRODUCT VARIANTS (Finishes, sizes, and variant-level base/retail price deltas)
CREATE TABLE IF NOT EXISTS public.product_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_sku text NOT NULL UNIQUE,
  finish_name text NOT NULL,
  finish_swatch_hex text NOT NULL DEFAULT '#C9A96E',
  size_value text NOT NULL,
  base_price_delta numeric(12,2) NOT NULL DEFAULT 0 CHECK (base_price_delta >= 0),
  retail_price_delta numeric(12,2) NOT NULL DEFAULT 0 CHECK (retail_price_delta >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, finish_name, size_value)
);

CREATE INDEX IF NOT EXISTS idx_product_variants_product ON public.product_variants(product_id);

-- 9. SUPPLIER PRODUCTS (STRICTLY PRIVATE: supplier identity + wholesale cost + admin charges)
CREATE TABLE IF NOT EXISTS public.supplier_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL UNIQUE REFERENCES public.products(id) ON DELETE CASCADE,
  supplier_id uuid NOT NULL REFERENCES public.supplier_profiles(id) ON DELETE RESTRICT,
  supplier_sku text NOT NULL,
  wholesale_purchase_cost numeric(12,2) NOT NULL CHECK (wholesale_purchase_cost > 0),
  platform_margin numeric(12,2) NOT NULL DEFAULT 0 CHECK (platform_margin >= 0),
  packing_charge numeric(12,2) NOT NULL DEFAULT 0 CHECK (packing_charge >= 0),
  delivery_allocation numeric(12,2) NOT NULL DEFAULT 0 CHECK (delivery_allocation >= 0),
  gst_rate_percent numeric(5,2) NOT NULL DEFAULT 3.00 CHECK (gst_rate_percent >= 0 AND gst_rate_percent <= 28),
  lead_time_days integer NOT NULL DEFAULT 3 CHECK (lead_time_days >= 1 AND lead_time_days <= 60),
  supplier_reported_stock integer NOT NULL DEFAULT 0 CHECK (supplier_reported_stock >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_supplier_products_supplier ON public.supplier_products(supplier_id);

-- 10. PRODUCT IMAGES (Multi-photo gallery stored in Supabase Storage)
CREATE TABLE IF NOT EXISTS public.product_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  alt_text text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  is_primary boolean NOT NULL DEFAULT false,
  is_approved_for_resellers boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_images_product ON public.product_images(product_id, sort_order);

-- 11. INVENTORY (Centralised inventory controlled exclusively by Luxuraa Admin / Fulfilment)
CREATE TABLE IF NOT EXISTS public.inventory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE CASCADE,
  on_hand_qty integer NOT NULL DEFAULT 0 CHECK (on_hand_qty >= 0),
  reserved_qty integer NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  available_qty integer GENERATED ALWAYS AS (on_hand_qty - reserved_qty) STORED,
  low_stock_threshold integer NOT NULL DEFAULT 15 CHECK (low_stock_threshold >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_inventory_available_non_negative CHECK (on_hand_qty >= reserved_qty)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_product_variant
  ON public.inventory(product_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- 12. INVENTORY MOVEMENTS (Append-only stock audit & reservation trail)
CREATE TABLE IF NOT EXISTS public.inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_id uuid NOT NULL REFERENCES public.inventory(id) ON DELETE CASCADE,
  movement_type text NOT NULL CHECK (
    movement_type IN (
      'restock',
      'reserve',
      'release_reservation',
      'sale_commit',
      'cancellation_restock',
      'damage_writeoff',
      'manual_adjustment'
    )
  ),
  qty_delta integer NOT NULL CHECK (qty_delta <> 0),
  reference_type text,
  reference_id uuid,
  reservation_expires_at timestamptz,
  actor_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_inv ON public.inventory_movements(inventory_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_ref ON public.inventory_movements(reference_type, reference_id);

-- 13. RESELLER LISTINGS (Curated pieces & custom retail prices per reseller store)
CREATE TABLE IF NOT EXISTS public.reseller_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reseller_store_id uuid NOT NULL REFERENCES public.reseller_stores(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  retail_price numeric(12,2) NOT NULL CHECK (retail_price > 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reseller_store_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_reseller_listings_store
  ON public.reseller_listings(reseller_store_id)
  WHERE is_active = true;

-- Enforce reseller pricing floor at DB level (retail_price >= products.reseller_base_price and product must be approved & published)
CREATE OR REPLACE FUNCTION public.validate_reseller_listing_price()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_base numeric(12,2);
  v_min numeric(12,2);
  v_max numeric(12,2);
  v_status text;
  v_active boolean;
  v_published boolean;
BEGIN
  SELECT reseller_base_price, min_retail_price, max_retail_price, approval_status, is_active, is_published
    INTO v_base, v_min, v_max, v_status, v_active, v_published
  FROM public.products
  WHERE id = NEW.product_id;

  IF NOT FOUND OR v_status <> 'approved' OR v_active IS NOT TRUE OR v_published IS NOT TRUE THEN
    RAISE EXCEPTION 'Only approved, active, and published Luxuraa products can be listed by resellers.';
  END IF;

  IF NEW.retail_price < GREATEST(v_base, v_min) THEN
    RAISE EXCEPTION 'Reseller retail price (INR %) cannot be lower than minimum allowed price (INR %).',
      NEW.retail_price, GREATEST(v_base, v_min);
  END IF;

  IF v_max IS NOT NULL AND NEW.retail_price > v_max THEN
    RAISE EXCEPTION 'Reseller retail price (INR %) exceeds platform maximum (INR %).',
      NEW.retail_price, v_max;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_reseller_listing_price() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_validate_reseller_listing_price ON public.reseller_listings;
CREATE TRIGGER trg_validate_reseller_listing_price
  BEFORE INSERT OR UPDATE ON public.reseller_listings
  FOR EACH ROW EXECUTE FUNCTION public.validate_reseller_listing_price();

-- Updated_at triggers
DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_product_variants_updated_at ON public.product_variants;
CREATE TRIGGER trg_product_variants_updated_at BEFORE UPDATE ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_supplier_products_updated_at ON public.supplier_products;
CREATE TRIGGER trg_supplier_products_updated_at BEFORE UPDATE ON public.supplier_products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_inventory_updated_at ON public.inventory;
CREATE TRIGGER trg_inventory_updated_at BEFORE UPDATE ON public.inventory
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_reseller_listings_updated_at ON public.reseller_listings;
CREATE TRIGGER trg_reseller_listings_updated_at BEFORE UPDATE ON public.reseller_listings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Verify schema compatibility
DO $$
DECLARE
  v_missing text[];
BEGIN
  SELECT array_agg(req.tbl || '.' || req.col)
    INTO v_missing
  FROM (VALUES
    ('products', 'reseller_base_price'), ('products', 'flagship_retail_price'),
    ('product_variants', 'retail_price_delta'), ('product_variants', 'base_price_delta'),
    ('supplier_products', 'wholesale_purchase_cost'), ('supplier_products', 'platform_margin'),
    ('product_images', 'storage_path'),
    ('inventory', 'on_hand_qty'), ('inventory', 'reserved_qty'), ('inventory', 'available_qty'),
    ('inventory_movements', 'movement_type'),
    ('reseller_listings', 'retail_price')
  ) AS req(tbl, col)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = req.tbl AND c.column_name = req.col
  );

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'Migration 0002 schema incompatibility detected; missing columns: %', v_missing;
  END IF;
END;
$$;

INSERT INTO public.app_schema_migrations (version, name)
VALUES ('202611220002', 'catalog_and_inventory')
ON CONFLICT (version) DO UPDATE
  SET name = EXCLUDED.name,
      applied_at = now(),
      applied_by = current_user;

COMMIT;
