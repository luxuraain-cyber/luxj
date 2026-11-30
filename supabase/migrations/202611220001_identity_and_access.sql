-- ============================================================================
-- LUXURAA MIGRATION 0001: IDENTITY, ROLES, RESELLER & SUPPLIER PROFILES
-- Production-hardened, transactional, with independent migration tracking.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 0. INDEPENDENT APPLICATION MIGRATION LEDGER
-- Does not assume supabase_migrations.schema_migrations exists and preserves
-- Supabase's internal migration infrastructure untouched.
CREATE TABLE IF NOT EXISTS public.app_schema_migrations (
  version text PRIMARY KEY,
  name text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  applied_by text NOT NULL DEFAULT current_user
);

-- Reusable updated_at trigger function with explicit search_path
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;

-- 1. PROFILES (1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL DEFAULT '',
  phone text DEFAULT '',
  avatar_url text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Defensive compatibility for partially created profiles tables
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

-- 2. USER ROLES (Authoritative RBAC table; never self-assignable to admin)
CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('customer', 'reseller', 'supplier', 'admin', 'fulfilment_staff')),
  granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON public.user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role ON public.user_roles(role);

-- 3. RESELLER PROFILES (Private bank & approval details)
CREATE TABLE IF NOT EXISTS public.reseller_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  approval_status text NOT NULL DEFAULT 'pending_approval'
    CHECK (approval_status IN ('pending_approval', 'active', 'paused', 'rejected')),
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz,
  rejection_reason text,
  bank_account_holder text NOT NULL DEFAULT '',
  bank_name text NOT NULL DEFAULT '',
  bank_account_number text NOT NULL DEFAULT '',
  bank_account_last4 text NOT NULL DEFAULT '',
  bank_ifsc text NOT NULL DEFAULT '',
  pan_or_kyc_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reseller_profiles_status ON public.reseller_profiles(approval_status);

-- 4. RESELLER STORES (Public-facing storefront identity, slug & optional custom domain)
CREATE TABLE IF NOT EXISTS public.reseller_stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reseller_id uuid NOT NULL UNIQUE REFERENCES public.reseller_profiles(id) ON DELETE CASCADE,
  store_name text NOT NULL,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 2 AND 48),
  tagline text DEFAULT '',
  whatsapp_number text DEFAULT '',
  logo_path text,
  banner_path text,
  custom_domain text UNIQUE,
  custom_domain_status text NOT NULL DEFAULT 'none'
    CHECK (custom_domain_status IN ('none', 'pending_dns', 'verified')),
  dns_verification_token text,
  is_live boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reseller_stores_slug ON public.reseller_stores(slug);
CREATE INDEX IF NOT EXISTS idx_reseller_stores_custom_domain
  ON public.reseller_stores(custom_domain)
  WHERE custom_domain IS NOT NULL;

-- 5. SUPPLIER PROFILES (Private manufacturers & wholesalers — never exposed to public/resellers)
CREATE TABLE IF NOT EXISTS public.supplier_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  business_name text NOT NULL,
  business_type text NOT NULL CHECK (business_type IN ('manufacturer', 'wholesaler')),
  contact_name text NOT NULL,
  business_email text NOT NULL,
  phone text NOT NULL,
  city text NOT NULL,
  state text DEFAULT '',
  gst_number text NOT NULL UNIQUE,
  verification_status text NOT NULL DEFAULT 'pending_verification'
    CHECK (verification_status IN ('pending_verification', 'active', 'paused', 'rejected')),
  verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at timestamptz,
  rejection_reason text,
  bank_account_holder text NOT NULL DEFAULT '',
  bank_name text NOT NULL DEFAULT '',
  bank_account_number text NOT NULL DEFAULT '',
  bank_account_last4 text NOT NULL DEFAULT '',
  bank_ifsc text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_supplier_profiles_status ON public.supplier_profiles(verification_status);

-- 6. SUPPLIER DOCUMENTS (Private KYC uploads in private storage bucket)
CREATE TABLE IF NOT EXISTS public.supplier_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES public.supplier_profiles(id) ON DELETE CASCADE,
  doc_type text NOT NULL CHECK (doc_type IN ('gst_certificate', 'pan_card', 'cancelled_cheque', 'business_registration', 'other')),
  storage_path text NOT NULL,
  review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'verified', 'rejected')),
  reviewer_notes text,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_supplier_documents_supplier ON public.supplier_documents(supplier_id);

-- Updated_at triggers
DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_reseller_profiles_updated_at ON public.reseller_profiles;
CREATE TRIGGER trg_reseller_profiles_updated_at BEFORE UPDATE ON public.reseller_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_reseller_stores_updated_at ON public.reseller_stores;
CREATE TRIGGER trg_reseller_stores_updated_at BEFORE UPDATE ON public.reseller_stores
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_supplier_profiles_updated_at ON public.supplier_profiles;
CREATE TRIGGER trg_supplier_profiles_updated_at BEFORE UPDATE ON public.supplier_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Automatic profile + default 'customer' role creation on Supabase Auth sign-up.
-- SECURITY: Always assigns ONLY 'customer'. Never trusts client metadata for privileged roles.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, phone, is_active)
  VALUES (
    NEW.id,
    LOWER(COALESCE(NEW.email, '')),
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', ''),
    COALESCE(NEW.raw_user_meta_data ->> 'phone', ''),
    true
  )
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        updated_at = now();

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'customer')
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Verify schema compatibility (guards against pre-existing incompatible tables)
DO $$
DECLARE
  v_missing text[];
BEGIN
  SELECT array_agg(req.tbl || '.' || req.col)
    INTO v_missing
  FROM (VALUES
    ('profiles', 'id'), ('profiles', 'email'), ('profiles', 'is_active'),
    ('user_roles', 'user_id'), ('user_roles', 'role'),
    ('reseller_profiles', 'user_id'), ('reseller_profiles', 'approval_status'),
    ('reseller_stores', 'reseller_id'), ('reseller_stores', 'slug'), ('reseller_stores', 'is_live'),
    ('supplier_profiles', 'user_id'), ('supplier_profiles', 'verification_status'),
    ('supplier_documents', 'supplier_id'), ('supplier_documents', 'review_status')
  ) AS req(tbl, col)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = req.tbl AND c.column_name = req.col
  );

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'Migration 0001 schema incompatibility detected; missing columns: %', v_missing;
  END IF;
END;
$$;

INSERT INTO public.app_schema_migrations (version, name)
VALUES ('202611220001', 'identity_and_access')
ON CONFLICT (version) DO UPDATE
  SET name = EXCLUDED.name,
      applied_at = now(),
      applied_by = current_user;

COMMIT;
