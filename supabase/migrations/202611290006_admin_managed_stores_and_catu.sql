-- ============================================================================
-- LUXURAA MIGRATION 0006: ADMIN-MANAGED STORES, DEFERRED BANK SETUP & CATU'S JEWELLERY
-- Production-hardened, transactional, idempotent; requires Migrations 0001..0004.
-- ============================================================================

BEGIN;

-- Dependency preflight: ensure core migrations 0001..0004 are applied
DO $$
BEGIN
  IF to_regclass('public.reseller_profiles') IS NULL
     OR to_regclass('public.reseller_stores') IS NULL
     OR to_regclass('public.reseller_listings') IS NULL
     OR to_regclass('public.payout_requests') IS NULL THEN
    RAISE EXCEPTION 'Migration 0006 requires Migrations 0001..0004 to be applied first.';
  END IF;
END;
$$;

-- 1. EXTEND reseller_profiles FOR ADMIN-HANDLED STORES & OPTIONAL OWNER LOGIN
-- Allowing NULL user_id lets Luxuraa Admin launch and operate real stores
-- (such as Catu's Jewellery) before the store owner claims a Supabase Auth account.
-- Postgres UNIQUE(user_id) permits multiple NULLs while keeping linked accounts 1:1.
ALTER TABLE public.reseller_profiles
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE public.reseller_profiles
  ADD COLUMN IF NOT EXISTS owner_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS owner_email text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS managed_by_admin boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS managed_by_admin_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_reseller_profiles_managed_by_admin
  ON public.reseller_profiles(managed_by_admin)
  WHERE managed_by_admin = true;

-- Harden reseller_profiles self-registration so non-admins cannot mark themselves managed_by_admin
DROP POLICY IF EXISTS reseller_profiles_insert_pending ON public.reseller_profiles;
CREATE POLICY reseller_profiles_insert_pending ON public.reseller_profiles
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND approval_status = 'pending_approval'
    AND approved_by IS NULL
    AND approved_at IS NULL
    AND rejection_reason IS NULL
    AND managed_by_admin = false
    AND managed_by_admin_user_id IS NULL
  );

-- Extend BEFORE UPDATE protection trigger so non-admins cannot flip admin-managed or owner metadata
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
       OR NEW.managed_by_admin IS DISTINCT FROM OLD.managed_by_admin
       OR NEW.managed_by_admin_user_id IS DISTINCT FROM OLD.managed_by_admin_user_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Forbidden: cannot modify reseller approval status or administrative fields.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_reseller_profile_admin_fields() FROM PUBLIC, anon, authenticated;

-- 2. DEFERRED BANK ACCOUNT SAFETY GUARD ON PAYOUT REQUESTS
-- Stores launched with "bank account will add later" have blank bank fields on
-- reseller_profiles. Block creating or paying payout_requests until complete
-- bank details are present in bank_snapshot.
CREATE OR REPLACE FUNCTION public.validate_payout_request_bank_details()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_holder text;
  v_bank text;
  v_account text;
  v_ifsc text;
BEGIN
  IF NEW.status IN ('requested', 'approved', 'paid') THEN
    v_holder := btrim(COALESCE(
      NEW.bank_snapshot ->> 'accountHolderName',
      NEW.bank_snapshot ->> 'account_holder_name',
      NEW.bank_snapshot ->> 'bank_account_holder',
      ''
    ));
    v_bank := btrim(COALESCE(
      NEW.bank_snapshot ->> 'bankName',
      NEW.bank_snapshot ->> 'bank_name',
      ''
    ));
    v_account := btrim(COALESCE(
      NEW.bank_snapshot ->> 'accountNumber',
      NEW.bank_snapshot ->> 'account_number',
      NEW.bank_snapshot ->> 'bank_account_number',
      ''
    ));
    v_ifsc := btrim(COALESCE(
      NEW.bank_snapshot ->> 'routingOrIfsc',
      NEW.bank_snapshot ->> 'ifsc',
      NEW.bank_snapshot ->> 'bank_ifsc',
      ''
    ));

    IF v_holder = '' OR v_bank = '' OR v_account = '' OR v_ifsc = '' THEN
      RAISE EXCEPTION 'Cannot queue or release payout: complete store bank account details must be added first.'
        USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_payout_request_bank_details() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_validate_payout_request_bank_details ON public.payout_requests;
CREATE TRIGGER trg_validate_payout_request_bank_details
  BEFORE INSERT OR UPDATE ON public.payout_requests
  FOR EACH ROW EXECUTE FUNCTION public.validate_payout_request_bank_details();

-- 3. SEED REAL ADMIN-HANDLED STORE: CATU'S JEWELLERY (OWNER: CATHERINE)
-- Bank details remain blank initially ("bank account will add later").
INSERT INTO public.reseller_profiles (
  id,
  user_id,
  owner_name,
  owner_email,
  approval_status,
  approved_at,
  managed_by_admin,
  bank_account_holder,
  bank_name,
  bank_account_number,
  bank_account_last4,
  bank_ifsc
)
VALUES (
  'c7a01001-0000-4000-8000-000000000001'::uuid,
  NULL,
  'Catherine',
  'catherine@catusjewellery.in',
  'active',
  now(),
  true,
  'Catherine',
  '',
  '',
  '',
  ''
)
ON CONFLICT (id) DO UPDATE
  SET owner_name = EXCLUDED.owner_name,
      owner_email = EXCLUDED.owner_email,
      approval_status = 'active',
      managed_by_admin = true,
      updated_at = now();

INSERT INTO public.reseller_stores (
  id,
  reseller_id,
  store_name,
  slug,
  tagline,
  whatsapp_number,
  logo_path,
  is_live
)
VALUES (
  'c7a02001-0000-4000-8000-000000000001'::uuid,
  'c7a01001-0000-4000-8000-000000000001'::uuid,
  'Catu''s Jewellery',
  'catus-jewellery',
  'Curated 18K gold-vermeil jewellery by Catherine · Handled by Luxuraa',
  '',
  '/src/assets/images/Catu_s_Blush_Gold_Jewelry_Emblem_53b647bd.png',
  true
)
ON CONFLICT (slug) DO UPDATE
  SET store_name = EXCLUDED.store_name,
      tagline = EXCLUDED.tagline,
      logo_path = EXCLUDED.logo_path,
      is_live = true,
      updated_at = now();

-- Pre-list any approved & published Luxuraa products into Catu's Jewellery
INSERT INTO public.reseller_listings (
  reseller_store_id,
  product_id,
  retail_price,
  is_active
)
SELECT
  rs.id,
  p.id,
  GREATEST(p.flagship_retail_price, p.reseller_base_price, p.min_retail_price, 1),
  true
FROM public.reseller_stores rs
JOIN public.products p
  ON p.approval_status = 'approved'
 AND p.is_active = true
 AND p.is_published = true
WHERE rs.slug = 'catus-jewellery'
ON CONFLICT (reseller_store_id, product_id) DO NOTHING;

-- 4. RECORD MIGRATION VERSION
INSERT INTO public.app_schema_migrations (version, name)
VALUES ('202611290006', 'admin_managed_stores_and_catu')
ON CONFLICT (version) DO NOTHING;

COMMIT;
