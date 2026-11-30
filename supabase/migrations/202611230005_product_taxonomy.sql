-- ============================================================================
-- LUXURAA MIGRATION 0005: CONFIGURABLE JEWELLERY TAXONOMY & MULTI-AXIS VARIANTS
-- Database-driven categories, subcategories, design names, attributes, tags,
-- and configurable variant options (Admin-managed, zero hardcoded seeds).
-- Requires Migrations 0001..0004.
-- ============================================================================

BEGIN;

-- Dependency preflight: ensure Migrations 0001..0004 completed
DO $$
BEGIN
  IF to_regclass('public.app_schema_migrations') IS NULL
     OR to_regclass('public.products') IS NULL
     OR to_regclass('public.product_variants') IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.app_schema_migrations WHERE version = '202611220004') THEN
    RAISE EXCEPTION 'Migration 0005 requires Migrations 0001..0004 to be applied first.';
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. CATEGORIES, SUBCATEGORIES & DESIGN NAMES (Zero pre-populated rows)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  slug text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_product_categories_name_nonempty CHECK (length(btrim(name)) > 0),
  CONSTRAINT chk_product_categories_slug_nonempty CHECK (length(btrim(slug)) > 0)
);

CREATE TABLE IF NOT EXISTS public.product_subcategories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.product_categories(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text NOT NULL,
  description text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (category_id, name),
  UNIQUE (category_id, slug),
  UNIQUE (id, category_id),
  CONSTRAINT chk_product_subcategories_name_nonempty CHECK (length(btrim(name)) > 0),
  CONSTRAINT chk_product_subcategories_slug_nonempty CHECK (length(btrim(slug)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_product_subcategories_cat
  ON public.product_subcategories(category_id, sort_order);

CREATE TABLE IF NOT EXISTS public.product_design_names (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  slug text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT '',
  category_id uuid REFERENCES public.product_categories(id) ON DELETE SET NULL,
  subcategory_id uuid REFERENCES public.product_subcategories(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_design_name_nonempty CHECK (length(btrim(name)) > 0),
  CONSTRAINT chk_design_slug_nonempty CHECK (length(btrim(slug)) > 0),
  CONSTRAINT chk_design_subcat_requires_cat CHECK (subcategory_id IS NULL OR category_id IS NOT NULL),
  CONSTRAINT fk_design_subcat_matches_cat
    FOREIGN KEY (subcategory_id, category_id)
    REFERENCES public.product_subcategories(id, category_id)
    ON DELETE RESTRICT
);

-- ----------------------------------------------------------------------------
-- 2. CONFIGURABLE ATTRIBUTES, VALUES, SCOPES & PRODUCT ASSIGNMENTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_attributes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL UNIQUE,
  data_type text NOT NULL DEFAULT 'select'
    CHECK (data_type IN ('select', 'multi_select', 'text', 'number', 'boolean')),
  unit text NOT NULL DEFAULT '',
  is_filterable boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_product_attributes_code_nonempty CHECK (length(btrim(code)) > 0),
  CONSTRAINT chk_product_attributes_name_nonempty CHECK (length(btrim(name)) > 0)
);

CREATE TABLE IF NOT EXISTS public.product_attribute_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attribute_id uuid NOT NULL REFERENCES public.product_attributes(id) ON DELETE CASCADE,
  value text NOT NULL,
  slug text NOT NULL,
  swatch_hex text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (attribute_id, value),
  UNIQUE (attribute_id, slug),
  UNIQUE (id, attribute_id),
  CONSTRAINT chk_attribute_value_nonempty CHECK (length(btrim(value)) > 0),
  CONSTRAINT chk_attribute_slug_nonempty CHECK (length(btrim(slug)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_product_attribute_values_attr
  ON public.product_attribute_values(attribute_id, sort_order);

-- Maps attributes to applicable categories and/or subcategories
CREATE TABLE IF NOT EXISTS public.product_attribute_category_scopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attribute_id uuid NOT NULL REFERENCES public.product_attributes(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.product_categories(id) ON DELETE CASCADE,
  subcategory_id uuid REFERENCES public.product_subcategories(id) ON DELETE CASCADE,
  is_required boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_attr_scope_subcat_matches_cat
    FOREIGN KEY (subcategory_id, category_id)
    REFERENCES public.product_subcategories(id, category_id)
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_attr_scope_category
  ON public.product_attribute_category_scopes(attribute_id, category_id)
  WHERE subcategory_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_attr_scope_subcategory
  ON public.product_attribute_category_scopes(attribute_id, category_id, subcategory_id)
  WHERE subcategory_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.product_attribute_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  attribute_id uuid NOT NULL REFERENCES public.product_attributes(id) ON DELETE RESTRICT,
  attribute_value_id uuid REFERENCES public.product_attribute_values(id) ON DELETE RESTRICT,
  custom_value text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_attr_assign_value_belongs_to_attr
    FOREIGN KEY (attribute_value_id, attribute_id)
    REFERENCES public.product_attribute_values(id, attribute_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_attr_assign_has_value CHECK (
    attribute_value_id IS NOT NULL
    OR (custom_value IS NOT NULL AND length(btrim(custom_value)) > 0)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_attr_assign_option
  ON public.product_attribute_assignments(product_id, attribute_id, attribute_value_id)
  WHERE attribute_value_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_attr_assign_custom
  ON public.product_attribute_assignments(product_id, attribute_id)
  WHERE attribute_value_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_product_attr_assign_product
  ON public.product_attribute_assignments(product_id);

-- ----------------------------------------------------------------------------
-- 3. CONFIGURABLE VARIANT OPTIONS, VALUES & MULTI-AXIS VARIANT LINKS
-- Supports arbitrary option axes (e.g. Finish + Size, Colour + Size) per variant SKU.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_variant_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL UNIQUE,
  display_type text NOT NULL DEFAULT 'pill' CHECK (display_type IN ('swatch', 'pill', 'dropdown')),
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_variant_option_code_nonempty CHECK (length(btrim(code)) > 0),
  CONSTRAINT chk_variant_option_name_nonempty CHECK (length(btrim(name)) > 0)
);

CREATE TABLE IF NOT EXISTS public.product_variant_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  option_id uuid NOT NULL REFERENCES public.product_variant_options(id) ON DELETE CASCADE,
  value text NOT NULL,
  slug text NOT NULL,
  swatch_hex text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (option_id, value),
  UNIQUE (option_id, slug),
  UNIQUE (id, option_id),
  CONSTRAINT chk_variant_value_nonempty CHECK (length(btrim(value)) > 0),
  CONSTRAINT chk_variant_slug_nonempty CHECK (length(btrim(slug)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_product_variant_values_opt
  ON public.product_variant_values(option_id, sort_order);

CREATE TABLE IF NOT EXISTS public.product_variant_value_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  option_id uuid NOT NULL REFERENCES public.product_variant_options(id) ON DELETE RESTRICT,
  value_id uuid NOT NULL REFERENCES public.product_variant_values(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (variant_id, option_id),
  CONSTRAINT fk_variant_link_value_belongs_to_option
    FOREIGN KEY (value_id, option_id)
    REFERENCES public.product_variant_values(id, option_id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_variant_value_links_variant
  ON public.product_variant_value_links(variant_id);

-- ----------------------------------------------------------------------------
-- 4. CONFIGURABLE TAGS & ASSIGNMENTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  slug text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_product_tags_name_nonempty CHECK (length(btrim(name)) > 0),
  CONSTRAINT chk_product_tags_slug_nonempty CHECK (length(btrim(slug)) > 0)
);

CREATE TABLE IF NOT EXISTS public.product_tag_assignments (
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  tag_id uuid NOT NULL REFERENCES public.product_tags(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_product_tag_assignments_tag
  ON public.product_tag_assignments(tag_id);

-- ----------------------------------------------------------------------------
-- 5. EXTEND PRODUCTS & PRODUCT_VARIANTS WHILE PRESERVING COMPATIBILITY
-- ----------------------------------------------------------------------------
ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS products_category_check;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES public.product_categories(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS subcategory_id uuid REFERENCES public.product_subcategories(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS design_name_id uuid REFERENCES public.product_design_names(id) ON DELETE RESTRICT;

ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS chk_products_subcat_requires_cat;
ALTER TABLE public.products
  ADD CONSTRAINT chk_products_subcat_requires_cat
  CHECK (subcategory_id IS NULL OR category_id IS NOT NULL);

ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS fk_products_subcat_matches_cat;
ALTER TABLE public.products
  ADD CONSTRAINT fk_products_subcat_matches_cat
  FOREIGN KEY (subcategory_id, category_id)
  REFERENCES public.product_subcategories(id, category_id)
  ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_products_category_id ON public.products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_subcategory_id ON public.products(subcategory_id);
CREATE INDEX IF NOT EXISTS idx_products_design_name_id ON public.products(design_name_id);

-- Keep legacy products.category text snapshot synced when category_id is provided
CREATE OR REPLACE FUNCTION public.sync_product_category_name_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cat_name text;
BEGIN
  IF NEW.category_id IS NOT NULL THEN
    SELECT name INTO v_cat_name
    FROM public.product_categories
    WHERE id = NEW.category_id;

    IF v_cat_name IS NOT NULL AND (NEW.category IS NULL OR btrim(NEW.category) = '' OR NEW.category_id IS DISTINCT FROM OLD.category_id) THEN
      NEW.category := v_cat_name;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_product_category_name_snapshot() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_product_category_name ON public.products;
CREATE TRIGGER trg_sync_product_category_name
  BEFORE INSERT OR UPDATE OF category_id ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.sync_product_category_name_snapshot();

-- Extend product_variants for multi-axis variant combinations & prevent duplicates
ALTER TABLE public.product_variants
  ALTER COLUMN finish_name SET DEFAULT '',
  ALTER COLUMN size_value SET DEFAULT '',
  ADD COLUMN IF NOT EXISTS combination_signature text;

ALTER TABLE public.product_variants
  DROP CONSTRAINT IF EXISTS product_variants_product_id_finish_name_size_value_key;

-- Legacy variants without option links keep uniqueness on (product_id, finish_name, size_value)
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_variants_legacy_combo
  ON public.product_variants(product_id, finish_name, size_value)
  WHERE combination_signature IS NULL
    AND (length(btrim(finish_name)) > 0 OR length(btrim(size_value)) > 0);

-- Multi-axis variants with option links enforce canonical combination uniqueness per product
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_variants_option_combo
  ON public.product_variants(product_id, combination_signature)
  WHERE combination_signature IS NOT NULL;

CREATE OR REPLACE FUNCTION public.sync_variant_combination_signature()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sig text;
BEGIN
  -- If an UPDATE moves a link from one variant to another, recalculate OLD.variant_id first
  IF TG_OP = 'UPDATE' AND OLD.variant_id IS DISTINCT FROM NEW.variant_id THEN
    SELECT string_agg(l.option_id::text || '=' || l.value_id::text, '|' ORDER BY l.option_id)
      INTO v_sig
    FROM public.product_variant_value_links l
    WHERE l.variant_id = OLD.variant_id;

    UPDATE public.product_variants
       SET combination_signature = v_sig,
           updated_at = now()
     WHERE id = OLD.variant_id;
  END IF;

  -- Recalculate target variant for DELETE (OLD.variant_id) or INSERT/UPDATE (NEW.variant_id)
  IF TG_OP = 'DELETE' THEN
    SELECT string_agg(l.option_id::text || '=' || l.value_id::text, '|' ORDER BY l.option_id)
      INTO v_sig
    FROM public.product_variant_value_links l
    WHERE l.variant_id = OLD.variant_id;

    UPDATE public.product_variants
       SET combination_signature = v_sig,
           updated_at = now()
     WHERE id = OLD.variant_id;
  ELSE
    SELECT string_agg(l.option_id::text || '=' || l.value_id::text, '|' ORDER BY l.option_id)
      INTO v_sig
    FROM public.product_variant_value_links l
    WHERE l.variant_id = NEW.variant_id;

    UPDATE public.product_variants
       SET combination_signature = v_sig,
           updated_at = now()
     WHERE id = NEW.variant_id;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_variant_combination_signature() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_variant_combination_signature ON public.product_variant_value_links;
CREATE TRIGGER trg_sync_variant_combination_signature
  AFTER INSERT OR UPDATE OR DELETE ON public.product_variant_value_links
  FOR EACH ROW EXECUTE FUNCTION public.sync_variant_combination_signature();

CREATE OR REPLACE FUNCTION public.ensure_variant_has_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.combination_signature IS NULL
     AND length(btrim(COALESCE(NEW.finish_name, ''))) = 0
     AND length(btrim(COALESCE(NEW.size_value, ''))) = 0 THEN
    RAISE EXCEPTION 'Product variant % must define either variant option links or legacy finish/size values.', NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_variant_has_identity() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_ensure_variant_has_identity ON public.product_variants;
CREATE CONSTRAINT TRIGGER trg_ensure_variant_has_identity
  AFTER INSERT OR UPDATE ON public.product_variants
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.ensure_variant_has_identity();

-- Updated_at triggers for new taxonomy tables
DROP TRIGGER IF EXISTS trg_product_categories_updated_at ON public.product_categories;
CREATE TRIGGER trg_product_categories_updated_at BEFORE UPDATE ON public.product_categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_product_subcategories_updated_at ON public.product_subcategories;
CREATE TRIGGER trg_product_subcategories_updated_at BEFORE UPDATE ON public.product_subcategories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_product_design_names_updated_at ON public.product_design_names;
CREATE TRIGGER trg_product_design_names_updated_at BEFORE UPDATE ON public.product_design_names
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_product_attributes_updated_at ON public.product_attributes;
CREATE TRIGGER trg_product_attributes_updated_at BEFORE UPDATE ON public.product_attributes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_product_attribute_values_updated_at ON public.product_attribute_values;
CREATE TRIGGER trg_product_attribute_values_updated_at BEFORE UPDATE ON public.product_attribute_values
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_product_variant_options_updated_at ON public.product_variant_options;
CREATE TRIGGER trg_product_variant_options_updated_at BEFORE UPDATE ON public.product_variant_options
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_product_variant_values_updated_at ON public.product_variant_values;
CREATE TRIGGER trg_product_variant_values_updated_at BEFORE UPDATE ON public.product_variant_values
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_product_tags_updated_at ON public.product_tags;
CREATE TRIGGER trg_product_tags_updated_at BEFORE UPDATE ON public.product_tags
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. UPDATE SANITIZED CATALOG & VARIANT VIEWS WITH TAXONOMY METADATA
-- Preserves all strict pricing, supplier, and stock privacy boundaries.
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
  pv.is_active,
  pv.combination_signature
FROM public.product_variants pv
JOIN public.products p ON p.id = pv.product_id
WHERE pv.is_active = true
  AND p.approval_status = 'approved'
  AND p.is_active = true
  AND p.is_published = true;

REVOKE ALL ON public.public_product_variants_view FROM PUBLIC;
GRANT SELECT ON public.public_product_variants_view TO anon, authenticated, service_role;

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
  p.min_retail_price,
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
  pv.is_active,
  pv.combination_signature
FROM public.product_variants pv
JOIN public.products p ON p.id = pv.product_id
WHERE pv.is_active = true
  AND p.approval_status = 'approved'
  AND p.is_active = true
  AND p.is_published = true
  AND (public.is_admin() OR public.is_active_reseller());

REVOKE ALL ON public.reseller_product_variants_view FROM PUBLIC, anon;
GRANT SELECT ON public.reseller_product_variants_view TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 7. ROW LEVEL SECURITY ON ALL TAXONOMY & ASSIGNMENT TABLES
-- Admins manage all taxonomy definitions; storefronts read active taxonomy;
-- active suppliers may attach taxonomy to own unapproved/unpublished products only.
-- ----------------------------------------------------------------------------
ALTER TABLE public.product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_subcategories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_design_names ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_attributes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_attribute_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_attribute_category_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_attribute_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variant_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variant_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variant_value_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_tag_assignments ENABLE ROW LEVEL SECURITY;

-- Taxonomy definitions: public/authenticated read active items; ONLY Admin can INSERT/UPDATE/DELETE
DROP POLICY IF EXISTS product_categories_select ON public.product_categories;
CREATE POLICY product_categories_select ON public.product_categories
  FOR SELECT USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS product_categories_admin_all ON public.product_categories;
CREATE POLICY product_categories_admin_all ON public.product_categories
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS product_subcategories_select ON public.product_subcategories;
CREATE POLICY product_subcategories_select ON public.product_subcategories
  FOR SELECT USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS product_subcategories_admin_all ON public.product_subcategories;
CREATE POLICY product_subcategories_admin_all ON public.product_subcategories
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS product_design_names_select ON public.product_design_names;
CREATE POLICY product_design_names_select ON public.product_design_names
  FOR SELECT USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS product_design_names_admin_all ON public.product_design_names;
CREATE POLICY product_design_names_admin_all ON public.product_design_names
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS product_attributes_select ON public.product_attributes;
CREATE POLICY product_attributes_select ON public.product_attributes
  FOR SELECT USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS product_attributes_admin_all ON public.product_attributes;
CREATE POLICY product_attributes_admin_all ON public.product_attributes
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS product_attribute_values_select ON public.product_attribute_values;
CREATE POLICY product_attribute_values_select ON public.product_attribute_values
  FOR SELECT USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS product_attribute_values_admin_all ON public.product_attribute_values;
CREATE POLICY product_attribute_values_admin_all ON public.product_attribute_values
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS product_attribute_scopes_select ON public.product_attribute_category_scopes;
CREATE POLICY product_attribute_scopes_select ON public.product_attribute_category_scopes
  FOR SELECT USING (true);

DROP POLICY IF EXISTS product_attribute_scopes_admin_all ON public.product_attribute_category_scopes;
CREATE POLICY product_attribute_scopes_admin_all ON public.product_attribute_category_scopes
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS product_variant_options_select ON public.product_variant_options;
CREATE POLICY product_variant_options_select ON public.product_variant_options
  FOR SELECT USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS product_variant_options_admin_all ON public.product_variant_options;
CREATE POLICY product_variant_options_admin_all ON public.product_variant_options
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS product_variant_values_select ON public.product_variant_values;
CREATE POLICY product_variant_values_select ON public.product_variant_values
  FOR SELECT USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS product_variant_values_admin_all ON public.product_variant_values;
CREATE POLICY product_variant_values_admin_all ON public.product_variant_values
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS product_tags_select ON public.product_tags;
CREATE POLICY product_tags_select ON public.product_tags
  FOR SELECT USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS product_tags_admin_all ON public.product_tags;
CREATE POLICY product_tags_admin_all ON public.product_tags
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Product assignment tables: visible ONLY for published products, owning supplier, fulfilment staff, or admin.
-- Suppliers may insert/delete ONLY on their own unapproved/unpublished submissions; Admin manages all.
DROP POLICY IF EXISTS product_attr_assignments_select ON public.product_attribute_assignments;
CREATE POLICY product_attr_assignments_select ON public.product_attribute_assignments
  FOR SELECT USING (
    public.is_product_publicly_visible(product_id)
    OR public.is_admin()
    OR public.is_fulfilment_staff()
    OR public.is_product_owned_by_current_supplier(product_id)
  );

DROP POLICY IF EXISTS product_attr_assignments_supplier_manage ON public.product_attribute_assignments;
CREATE POLICY product_attr_assignments_supplier_manage ON public.product_attribute_assignments
  FOR ALL USING (
    public.is_active_supplier()
    AND public.is_product_owned_by_current_supplier(product_id)
    AND NOT public.is_product_publicly_visible(product_id)
  )
  WITH CHECK (
    public.is_active_supplier()
    AND public.is_product_owned_by_current_supplier(product_id)
    AND NOT public.is_product_publicly_visible(product_id)
  );

DROP POLICY IF EXISTS product_attr_assignments_admin_all ON public.product_attribute_assignments;
CREATE POLICY product_attr_assignments_admin_all ON public.product_attribute_assignments
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS product_tag_assignments_select ON public.product_tag_assignments;
CREATE POLICY product_tag_assignments_select ON public.product_tag_assignments
  FOR SELECT USING (
    public.is_product_publicly_visible(product_id)
    OR public.is_admin()
    OR public.is_fulfilment_staff()
    OR public.is_product_owned_by_current_supplier(product_id)
  );

DROP POLICY IF EXISTS product_tag_assignments_supplier_manage ON public.product_tag_assignments;
CREATE POLICY product_tag_assignments_supplier_manage ON public.product_tag_assignments
  FOR ALL USING (
    public.is_active_supplier()
    AND public.is_product_owned_by_current_supplier(product_id)
    AND NOT public.is_product_publicly_visible(product_id)
  )
  WITH CHECK (
    public.is_active_supplier()
    AND public.is_product_owned_by_current_supplier(product_id)
    AND NOT public.is_product_publicly_visible(product_id)
  );

DROP POLICY IF EXISTS product_tag_assignments_admin_all ON public.product_tag_assignments;
CREATE POLICY product_tag_assignments_admin_all ON public.product_tag_assignments
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS product_variant_value_links_select ON public.product_variant_value_links;
CREATE POLICY product_variant_value_links_select ON public.product_variant_value_links
  FOR SELECT USING (
    public.is_admin()
    OR public.is_fulfilment_staff()
    OR EXISTS (
      SELECT 1 FROM public.product_variants pv
      WHERE pv.id = product_variant_value_links.variant_id
        AND (
          public.is_product_publicly_visible(pv.product_id)
          OR public.is_product_owned_by_current_supplier(pv.product_id)
        )
    )
  );

DROP POLICY IF EXISTS product_variant_value_links_supplier_manage ON public.product_variant_value_links;
CREATE POLICY product_variant_value_links_supplier_manage ON public.product_variant_value_links
  FOR ALL USING (
    public.is_active_supplier()
    AND EXISTS (
      SELECT 1 FROM public.product_variants pv
      WHERE pv.id = product_variant_value_links.variant_id
        AND public.is_product_owned_by_current_supplier(pv.product_id)
        AND NOT public.is_product_publicly_visible(pv.product_id)
    )
  )
  WITH CHECK (
    public.is_active_supplier()
    AND EXISTS (
      SELECT 1 FROM public.product_variants pv
      WHERE pv.id = product_variant_value_links.variant_id
        AND public.is_product_owned_by_current_supplier(pv.product_id)
        AND NOT public.is_product_publicly_visible(pv.product_id)
    )
  );

DROP POLICY IF EXISTS product_variant_value_links_admin_all ON public.product_variant_value_links;
CREATE POLICY product_variant_value_links_admin_all ON public.product_variant_value_links
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Verify schema compatibility
DO $$
DECLARE
  v_missing text[];
BEGIN
  SELECT array_agg(req.tbl || '.' || req.col)
    INTO v_missing
  FROM (VALUES
    ('product_categories', 'name'),
    ('product_subcategories', 'category_id'),
    ('product_design_names', 'name'),
    ('product_attributes', 'code'),
    ('product_attribute_values', 'attribute_id'),
    ('product_attribute_category_scopes', 'attribute_id'),
    ('product_attribute_assignments', 'product_id'),
    ('product_variant_options', 'code'),
    ('product_variant_values', 'option_id'),
    ('product_variant_value_links', 'variant_id'),
    ('product_tags', 'name'),
    ('product_tag_assignments', 'tag_id'),
    ('products', 'category_id'),
    ('products', 'subcategory_id'),
    ('products', 'design_name_id'),
    ('product_variants', 'combination_signature')
  ) AS req(tbl, col)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = req.tbl AND c.column_name = req.col
  );

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'Migration 0005 schema incompatibility detected; missing columns: %', v_missing;
  END IF;
END;
$$;

INSERT INTO public.app_schema_migrations (version, name)
VALUES ('202611230005', 'product_taxonomy')
ON CONFLICT (version) DO UPDATE
  SET name = EXCLUDED.name,
      applied_at = now(),
      applied_by = current_user;

COMMIT;
