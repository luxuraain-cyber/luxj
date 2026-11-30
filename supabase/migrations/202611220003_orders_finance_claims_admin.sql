-- ============================================================================
-- LUXURAA MIGRATION 0003: ORDERS, PAYMENTS, SHIPMENTS, LEDGERS, CLAIMS & AUDIT
-- Currency: INR (numeric(12,2)), Prepaid-only, immutable ledgers & financial integrity.
-- Requires Migrations 0001 and 0002.
-- ============================================================================

BEGIN;

-- Dependency preflight: ensure Migrations 0001 & 0002 completed
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL
     OR to_regclass('public.reseller_profiles') IS NULL
     OR to_regclass('public.supplier_profiles') IS NULL
     OR to_regclass('public.products') IS NULL
     OR to_regclass('public.inventory_movements') IS NULL THEN
    RAISE EXCEPTION 'Migration 0003 requires Migrations 0001 and 0002 to be applied first.';
  END IF;
END;
$$;

CREATE SEQUENCE IF NOT EXISTS public.luxuraa_order_number_seq START WITH 5001;

-- 14. ORDERS (Immutable financial snapshot written server-side; prepaid only)
CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE DEFAULT ('LX-' || nextval('public.luxuraa_order_number_seq')::text),
  source text NOT NULL CHECK (source IN ('flagship', 'reseller_store', 'manual_reseller')),
  customer_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reseller_id uuid REFERENCES public.reseller_profiles(id) ON DELETE SET NULL,
  reseller_store_id uuid REFERENCES public.reseller_stores(id) ON DELETE SET NULL,
  reseller_store_name_snapshot text,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  customer_phone text NOT NULL,
  shipping_address_line1 text NOT NULL,
  shipping_address_line2 text DEFAULT '',
  city text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT '',
  postal_code text NOT NULL,
  gift_wrap boolean NOT NULL DEFAULT true,
  order_status text NOT NULL DEFAULT 'pending_payment' CHECK (
    order_status IN (
      'pending_payment',
      'payment_failed',
      'confirmed',
      'accepted',
      'qc_passed',
      'packed',
      'dispatched',
      'delivered',
      'cancelled',
      'refunded'
    )
  ),
  payment_status text NOT NULL DEFAULT 'pending' CHECK (
    payment_status IN ('pending', 'authorized', 'captured', 'failed', 'refunded', 'partially_refunded')
  ),
  currency char(3) NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  retail_subtotal numeric(12,2) NOT NULL CHECK (retail_subtotal >= 0),
  shipping_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
  tax_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  gateway_fee_estimate numeric(12,2) NOT NULL DEFAULT 0 CHECK (gateway_fee_estimate >= 0),
  grand_total numeric(12,2) NOT NULL CHECK (grand_total >= 0 AND grand_total >= retail_subtotal),
  reseller_base_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (reseller_base_total >= 0),
  wholesale_cost_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (wholesale_cost_total >= 0),
  platform_margin_total numeric(12,2) NOT NULL DEFAULT 0,
  packing_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (packing_total >= 0),
  delivery_allocation_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (delivery_allocation_total >= 0),
  reseller_earnings_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (reseller_earnings_total >= 0),
  reservation_expires_at timestamptz,
  delivered_at timestamptz,
  claim_window_ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orders_reseller ON public.orders(reseller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON public.orders(customer_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(order_status, payment_status);
CREATE INDEX IF NOT EXISTS idx_orders_number ON public.orders(order_number);

-- Enforce monotonic payment_status transitions & protect financial snapshots
CREATE OR REPLACE FUNCTION public.protect_order_payment_transitions()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.currency IS DISTINCT FROM NEW.currency THEN
    RAISE EXCEPTION 'Order currency is immutable (INR only).';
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

DROP TRIGGER IF EXISTS trg_protect_order_payment_transitions ON public.orders;
CREATE TRIGGER trg_protect_order_payment_transitions
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.protect_order_payment_transitions();

-- 19. SUPPLIER SETTLEMENTS (Created before order_items FK reference)
CREATE TABLE IF NOT EXISTS public.supplier_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code text NOT NULL UNIQUE,
  supplier_id uuid NOT NULL REFERENCES public.supplier_profiles(id) ON DELETE RESTRICT,
  period_start date,
  period_end date,
  gross_wholesale_amount numeric(12,2) NOT NULL CHECK (gross_wholesale_amount >= 0),
  deductions_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (deductions_amount >= 0),
  net_payable_amount numeric(12,2) NOT NULL CHECK (
    net_payable_amount >= 0
    AND net_payable_amount = gross_wholesale_amount - deductions_amount
  ),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'paid')),
  bank_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  bank_utr_reference text,
  payment_proof_path text,
  settled_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  settled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_supplier_settlement_paid_utr CHECK (
    status <> 'paid' OR (bank_utr_reference IS NOT NULL AND length(btrim(bank_utr_reference)) > 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_supplier_settlements_supplier
  ON public.supplier_settlements(supplier_id, created_at DESC);

-- 15. ORDER ITEMS (Immutable per-line snapshot for financial integrity & supplier attribution)
CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  supplier_id uuid REFERENCES public.supplier_profiles(id) ON DELETE SET NULL,
  supplier_settlement_id uuid REFERENCES public.supplier_settlements(id) ON DELETE SET NULL,
  sku text NOT NULL,
  product_name text NOT NULL,
  image_url text NOT NULL DEFAULT '',
  finish_name text NOT NULL DEFAULT '18K Champagne Gold',
  size_value text NOT NULL DEFAULT 'One Size',
  engraving_note text,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_retail_price numeric(12,2) NOT NULL CHECK (unit_retail_price >= 0),
  unit_reseller_base_price numeric(12,2) NOT NULL CHECK (unit_reseller_base_price >= 0),
  unit_wholesale_cost numeric(12,2) NOT NULL CHECK (unit_wholesale_cost >= 0),
  unit_platform_margin numeric(12,2) NOT NULL DEFAULT 0,
  unit_packing_charge numeric(12,2) NOT NULL DEFAULT 0 CHECK (unit_packing_charge >= 0),
  unit_delivery_allocation numeric(12,2) NOT NULL DEFAULT 0 CHECK (unit_delivery_allocation >= 0),
  unit_reseller_earnings numeric(12,2) NOT NULL DEFAULT 0 CHECK (unit_reseller_earnings >= 0),
  line_retail_total numeric(12,2) NOT NULL CHECK (line_retail_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order ON public.order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_supplier ON public.order_items(supplier_id, supplier_settlement_id);

-- 16. PAYMENTS (Prepaid gateway records; strictly server-managed)
CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  gateway text NOT NULL CHECK (gateway IN ('razorpay', 'cashfree')),
  gateway_order_id text NOT NULL UNIQUE,
  gateway_payment_id text UNIQUE,
  gateway_signature text,
  webhook_event_id text UNIQUE,
  method text CHECK (method IN ('upi', 'card', 'netbanking', 'wallet')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  gateway_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (gateway_fee >= 0),
  gst_on_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (gst_on_fee >= 0),
  status text NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'authorized', 'captured', 'failed', 'refunded')),
  raw_webhook_payload jsonb,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payments_order ON public.payments(order_id);
-- Prevent multiple active/captured payments on the same order
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_order_active_capture
  ON public.payments(order_id)
  WHERE status IN ('authorized', 'captured');

-- 16b. PAYMENT WEBHOOK EVENTS (Idempotent webhook deduplication across payment & refund lifecycle)
CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gateway text NOT NULL CHECK (gateway IN ('razorpay', 'cashfree')),
  event_id text NOT NULL,
  event_type text NOT NULL,
  gateway_order_id text,
  gateway_payment_id text,
  payment_id uuid REFERENCES public.payments(id) ON DELETE SET NULL,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  signature_verified boolean NOT NULL DEFAULT false,
  processing_status text NOT NULL DEFAULT 'received' CHECK (processing_status IN ('received', 'processed', 'ignored', 'failed')),
  payload jsonb NOT NULL,
  error_message text,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (gateway, event_id)
);

CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_order ON public.payment_webhook_events(order_id, created_at DESC);

-- 20. PAYOUT REQUESTS (Weekly Monday reseller bank payouts; created before commission_ledger FK)
CREATE TABLE IF NOT EXISTS public.payout_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code text NOT NULL UNIQUE,
  reseller_id uuid NOT NULL REFERENCES public.reseller_profiles(id) ON DELETE RESTRICT,
  requested_amount numeric(12,2) NOT NULL CHECK (requested_amount > 0),
  scheduled_monday date NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'approved', 'paid', 'rejected')),
  bank_snapshot jsonb NOT NULL,
  bank_utr_reference text,
  payment_proof_path text,
  processed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  processed_at timestamptz,
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_payout_paid_utr CHECK (
    status <> 'paid' OR (bank_utr_reference IS NOT NULL AND length(btrim(bank_utr_reference)) > 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_payout_requests_reseller ON public.payout_requests(reseller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payout_requests_status ON public.payout_requests(status, scheduled_monday);

-- 17. COMMISSION LEDGER (Append-only reseller earnings accounting — never edit balances directly)
CREATE TABLE IF NOT EXISTS public.commission_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reseller_id uuid NOT NULL REFERENCES public.reseller_profiles(id) ON DELETE RESTRICT,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  payout_request_id uuid REFERENCES public.payout_requests(id) ON DELETE SET NULL,
  entry_type text NOT NULL CHECK (
    entry_type IN (
      'order_accrual_pending',
      'commission_unlocked',
      'refund_reversal',
      'payout_reserved',
      'payout_paid',
      'payout_released',
      'admin_adjustment'
    )
  ),
  amount numeric(12,2) NOT NULL CHECK (
    (entry_type = 'admin_adjustment' AND amount <> 0)
    OR (entry_type <> 'admin_adjustment' AND amount > 0)
  ),
  eligible_at timestamptz,
  description text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_commission_order_ref CHECK (
    entry_type NOT IN ('order_accrual_pending', 'commission_unlocked', 'refund_reversal')
    OR order_id IS NOT NULL
  ),
  CONSTRAINT chk_commission_payout_ref CHECK (
    entry_type NOT IN ('payout_reserved', 'payout_paid', 'payout_released')
    OR payout_request_id IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_commission_ledger_reseller ON public.commission_ledger(reseller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_commission_ledger_order ON public.commission_ledger(order_id);

-- Idempotency guards against double-accrual, double-unlock, double-reservation, double-payout, or double-release
CREATE UNIQUE INDEX IF NOT EXISTS uq_commission_ledger_order_accrual
  ON public.commission_ledger(order_id)
  WHERE entry_type = 'order_accrual_pending' AND order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_commission_ledger_order_unlock
  ON public.commission_ledger(order_id)
  WHERE entry_type = 'commission_unlocked' AND order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_commission_ledger_payout_reserve
  ON public.commission_ledger(payout_request_id)
  WHERE entry_type = 'payout_reserved' AND payout_request_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_commission_ledger_payout_paid
  ON public.commission_ledger(payout_request_id)
  WHERE entry_type = 'payout_paid' AND payout_request_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_commission_ledger_payout_release
  ON public.commission_ledger(payout_request_id)
  WHERE entry_type = 'payout_released' AND payout_request_id IS NOT NULL;

-- Validate commission_ledger integrity before insert with transaction-safe per-reseller serialization.
-- Deterministic lock acquisition order (prevents deadlocks and double-spend race conditions):
--   1. pg_advisory_xact_lock(hashtext('luxuraa_reseller_ledger'), hashtext(NEW.reseller_id::text))
--   2. public.reseller_profiles (FOR KEY SHARE)
--   3. public.payout_requests (FOR UPDATE) when NEW.payout_request_id IS NOT NULL
--   4. public.orders (FOR SHARE) when NEW.order_id IS NOT NULL
CREATE OR REPLACE FUNCTION public.validate_commission_ledger_entry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_accrued numeric(12,2);
  v_reversed numeric(12,2);
  v_reserved_amt numeric(12,2);
  v_payout_amt numeric(12,2);
  v_payout_reseller uuid;
  v_payout_status text;
  v_unlocked numeric(12,2);
  v_adj numeric(12,2);
  v_paid numeric(12,2);
  v_open_reserved numeric(12,2);
  v_available numeric(12,2);
BEGIN
  IF NEW.reseller_id IS NULL THEN
    RAISE EXCEPTION 'Commission ledger entry requires reseller_id.';
  END IF;

  -- Step 1: Transaction-scoped per-reseller advisory lock serializes concurrent
  -- payout reservations, unlocks, reversals, and adjustments under READ COMMITTED.
  PERFORM pg_advisory_xact_lock(
    hashtext('luxuraa_reseller_ledger'),
    hashtext(NEW.reseller_id::text)
  );

  -- Step 2: Lock parent reseller profile row in consistent parent-before-child order.
  PERFORM 1
  FROM public.reseller_profiles
  WHERE id = NEW.reseller_id
  FOR KEY SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reseller profile % not found.', NEW.reseller_id;
  END IF;

  -- Step 3: Lock referenced payout_request row (if any) before reading balances.
  IF NEW.payout_request_id IS NOT NULL THEN
    SELECT requested_amount, reseller_id, status
      INTO v_payout_amt, v_payout_reseller, v_payout_status
    FROM public.payout_requests
    WHERE id = NEW.payout_request_id
    FOR UPDATE;

    IF NOT FOUND OR v_payout_reseller <> NEW.reseller_id THEN
      RAISE EXCEPTION 'Payout request % does not belong to reseller %.', NEW.payout_request_id, NEW.reseller_id;
    END IF;
  END IF;

  -- Step 4: Lock referenced order row in SHARE mode (if any).
  IF NEW.order_id IS NOT NULL THEN
    PERFORM 1
    FROM public.orders
    WHERE id = NEW.order_id
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referenced order % not found.', NEW.order_id;
    END IF;
  END IF;

  IF NEW.entry_type = 'commission_unlocked' THEN
    SELECT COALESCE(SUM(amount), 0) INTO v_accrued
    FROM public.commission_ledger
    WHERE order_id = NEW.order_id
      AND reseller_id = NEW.reseller_id
      AND entry_type = 'order_accrual_pending';

    IF v_accrued <= 0 THEN
      RAISE EXCEPTION 'Cannot unlock commission without a matching pending accrual for order %.', NEW.order_id;
    END IF;

    IF NEW.amount > v_accrued THEN
      RAISE EXCEPTION 'Unlocked commission (INR %) exceeds pending accrual (INR %).', NEW.amount, v_accrued;
    END IF;
  ELSIF NEW.entry_type = 'refund_reversal' THEN
    SELECT
      COALESCE(SUM(CASE WHEN entry_type = 'order_accrual_pending' THEN amount ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN entry_type = 'refund_reversal' THEN amount ELSE 0 END), 0)
    INTO v_accrued, v_reversed
    FROM public.commission_ledger
    WHERE order_id = NEW.order_id
      AND reseller_id = NEW.reseller_id;

    IF (v_reversed + NEW.amount) > v_accrued THEN
      RAISE EXCEPTION 'Refund reversal exceeds total accrued commission for order %.', NEW.order_id;
    END IF;
  ELSIF NEW.entry_type = 'payout_reserved' THEN
    IF v_payout_status NOT IN ('requested', 'approved') THEN
      RAISE EXCEPTION 'Cannot reserve funds for payout request % with status %.', NEW.payout_request_id, v_payout_status;
    END IF;

    IF NEW.amount <> v_payout_amt THEN
      RAISE EXCEPTION 'Reserved amount (INR %) must equal payout request amount (INR %).', NEW.amount, v_payout_amt;
    END IF;

    SELECT
      COALESCE(SUM(CASE WHEN entry_type = 'commission_unlocked' THEN amount ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN entry_type = 'admin_adjustment' THEN amount ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN entry_type = 'refund_reversal' THEN amount ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN entry_type = 'payout_paid' THEN amount ELSE 0 END), 0)
    INTO v_unlocked, v_adj, v_reversed, v_paid
    FROM public.commission_ledger
    WHERE reseller_id = NEW.reseller_id;

    SELECT COALESCE(SUM(r.amount), 0) INTO v_open_reserved
    FROM public.commission_ledger r
    WHERE r.reseller_id = NEW.reseller_id
      AND r.entry_type = 'payout_reserved'
      AND NOT EXISTS (
        SELECT 1 FROM public.commission_ledger t
        WHERE t.payout_request_id = r.payout_request_id
          AND t.entry_type IN ('payout_paid', 'payout_released')
      );

    v_available := GREATEST(0, v_unlocked + v_adj - v_reversed - v_paid - v_open_reserved);
    IF NEW.amount > v_available THEN
      RAISE EXCEPTION 'Insufficient available balance (INR %) to reserve payout of INR %.', v_available, NEW.amount;
    END IF;
  ELSIF NEW.entry_type IN ('payout_paid', 'payout_released') THEN
    IF NEW.entry_type = 'payout_paid' AND v_payout_status = 'rejected' THEN
      RAISE EXCEPTION 'Cannot mark rejected payout request % as paid.', NEW.payout_request_id;
    END IF;
    IF NEW.entry_type = 'payout_released' AND v_payout_status = 'paid' THEN
      RAISE EXCEPTION 'Cannot release already paid payout request %.', NEW.payout_request_id;
    END IF;

    SELECT amount INTO v_reserved_amt
    FROM public.commission_ledger
    WHERE payout_request_id = NEW.payout_request_id
      AND reseller_id = NEW.reseller_id
      AND entry_type = 'payout_reserved';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Cannot record % without prior payout_reserved entry.', NEW.entry_type;
    END IF;

    IF NEW.amount <> v_reserved_amt THEN
      RAISE EXCEPTION 'Settlement/release amount (INR %) must match reserved amount (INR %).', NEW.amount, v_reserved_amt;
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.commission_ledger
      WHERE payout_request_id = NEW.payout_request_id
        AND entry_type IN ('payout_paid', 'payout_released')
    ) THEN
      RAISE EXCEPTION 'Payout request % already has a terminal ledger entry (paid or released).', NEW.payout_request_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_commission_ledger_entry() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_validate_commission_ledger_entry ON public.commission_ledger;
CREATE TRIGGER trg_validate_commission_ledger_entry
  BEFORE INSERT ON public.commission_ledger
  FOR EACH ROW EXECUTE FUNCTION public.validate_commission_ledger_entry();

-- 18. PLATFORM LEDGER (Append-only Luxuraa revenue, packing/delivery, tax, gateway fees & outflows)
CREATE TABLE IF NOT EXISTS public.platform_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  entry_type text NOT NULL CHECK (
    entry_type IN (
      'customer_receipt',
      'platform_margin',
      'packing_allocation',
      'delivery_allocation',
      'gateway_fee',
      'tax_liability',
      'refund_outflow',
      'reseller_payout',
      'supplier_settlement'
    )
  ),
  direction text NOT NULL CHECK (direction IN ('credit', 'debit')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  reference_code text,
  notes text DEFAULT '',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_ledger_order ON public.platform_ledger(order_id);
CREATE INDEX IF NOT EXISTS idx_platform_ledger_type ON public.platform_ledger(entry_type, created_at DESC);

-- 21. SHIPMENTS (Centralised Luxuraa QC, packing, courier & tracking)
CREATE TABLE IF NOT EXISTS public.shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  qc_checked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  qc_checked_at timestamptz,
  packed_at timestamptz,
  courier_provider text NOT NULL DEFAULT 'manual' CHECK (
    courier_provider IN ('shiprocket', 'bluedart', 'delhivery', 'dtdc', 'xpressbees', 'manual')
  ),
  courier_name text DEFAULT '',
  awb_tracking_number text DEFAULT '',
  shipping_label_url text,
  external_shipment_id text,
  shipment_status text NOT NULL DEFAULT 'pending' CHECK (
    shipment_status IN ('pending', 'qc_passed', 'packed', 'dispatched', 'in_transit', 'delivered', 'rto_initiated', 'rto_delivered')
  ),
  dispatched_at timestamptz,
  delivered_at timestamptz,
  tracking_events jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shipments_awb ON public.shipments(awb_tracking_number) WHERE awb_tracking_number <> '';

-- 22. DAMAGE CLAIMS (Damaged, defective & incorrect-product claims with private unboxing proofs)
CREATE TABLE IF NOT EXISTS public.damage_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_number text NOT NULL UNIQUE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  order_item_id uuid REFERENCES public.order_items(id) ON DELETE SET NULL,
  claim_type text NOT NULL DEFAULT 'damaged_in_transit'
    CHECK (claim_type IN ('damaged_in_transit', 'defective', 'incorrect_product')),
  reason text NOT NULL,
  customer_notes text NOT NULL,
  proof_storage_paths text[] NOT NULL DEFAULT '{}'::text[],
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'under_review', 'approved_replacement', 'approved_refund', 'rejected')),
  refund_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (refund_amount >= 0),
  replacement_order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  admin_note text,
  resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_damage_claims_order ON public.damage_claims(order_id);
CREATE INDEX IF NOT EXISTS idx_damage_claims_status ON public.damage_claims(status, created_at DESC);

-- 23. AUDIT LOGS (Append-only governance log for financial & administrative changes)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role text NOT NULL DEFAULT 'system',
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  before_data jsonb,
  after_data jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address inet,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_user_id, created_at DESC);

-- Append-only immutability guard for ledgers, audit logs, and inventory movements
CREATE OR REPLACE FUNCTION public.prevent_append_only_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Table %.% is append-only; UPDATE and DELETE operations are prohibited.',
    TG_TABLE_SCHEMA, TG_TABLE_NAME;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_append_only_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_immutable_commission_ledger ON public.commission_ledger;
CREATE TRIGGER trg_immutable_commission_ledger
  BEFORE UPDATE OR DELETE ON public.commission_ledger
  FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_immutable_platform_ledger ON public.platform_ledger;
CREATE TRIGGER trg_immutable_platform_ledger
  BEFORE UPDATE OR DELETE ON public.platform_ledger
  FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_immutable_audit_logs ON public.audit_logs;
CREATE TRIGGER trg_immutable_audit_logs
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_immutable_inventory_movements ON public.inventory_movements;
CREATE TRIGGER trg_immutable_inventory_movements
  BEFORE UPDATE OR DELETE ON public.inventory_movements
  FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();

-- 24. PLATFORM SETTINGS (Single-row global configuration controlled by Admins)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  brand_name text NOT NULL DEFAULT 'Luxuraa',
  primary_domain text NOT NULL DEFAULT 'luxuraa.in',
  currency char(3) NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  weekly_payout_day text NOT NULL DEFAULT 'Every Monday',
  min_withdrawal_amount numeric(12,2) NOT NULL DEFAULT 500 CHECK (min_withdrawal_amount >= 0),
  default_platform_margin numeric(12,2) NOT NULL DEFAULT 250 CHECK (default_platform_margin >= 0),
  default_packing_charge numeric(12,2) NOT NULL DEFAULT 60 CHECK (default_packing_charge >= 0),
  default_delivery_allocation numeric(12,2) NOT NULL DEFAULT 90 CHECK (default_delivery_allocation >= 0),
  claim_window_hours integer NOT NULL DEFAULT 48 CHECK (claim_window_hours >= 24),
  stock_reservation_minutes integer NOT NULL DEFAULT 15 CHECK (stock_reservation_minutes BETWEEN 5 AND 60),
  standard_shipping_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (standard_shipping_fee >= 0),
  free_shipping_threshold numeric(12,2) NOT NULL DEFAULT 0 CHECK (free_shipping_threshold >= 0),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Updated_at triggers
DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_payments_updated_at ON public.payments;
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_shipments_updated_at ON public.shipments;
CREATE TRIGGER trg_shipments_updated_at BEFORE UPDATE ON public.shipments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_supplier_settlements_updated_at ON public.supplier_settlements;
CREATE TRIGGER trg_supplier_settlements_updated_at BEFORE UPDATE ON public.supplier_settlements
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_payout_requests_updated_at ON public.payout_requests;
CREATE TRIGGER trg_payout_requests_updated_at BEFORE UPDATE ON public.payout_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_damage_claims_updated_at ON public.damage_claims;
CREATE TRIGGER trg_damage_claims_updated_at BEFORE UPDATE ON public.damage_claims
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_platform_settings_updated_at ON public.platform_settings;
CREATE TRIGGER trg_platform_settings_updated_at BEFORE UPDATE ON public.platform_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Ledger-based reseller balance function with STRICT ownership enforcement
-- Only the owning reseller or an authenticated Luxuraa admin (or service_role) may query p_reseller_id.
CREATE OR REPLACE FUNCTION public.get_reseller_commission_summary(p_reseller_id uuid)
RETURNS TABLE (
  pending_earnings numeric(12,2),
  unlocked_earnings numeric(12,2),
  refund_reversals numeric(12,2),
  reserved_for_payout numeric(12,2),
  total_paid_out numeric(12,2),
  available_to_withdraw numeric(12,2)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_jwt_role text := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '');
  v_is_admin boolean := false;
  v_is_owner boolean := false;
BEGIN
  IF p_reseller_id IS NULL THEN
    RAISE EXCEPTION 'Reseller ID is required.' USING ERRCODE = '22023';
  END IF;

  IF v_jwt_role = 'service_role' OR (v_uid IS NULL AND session_user IN ('postgres', 'supabase_admin')) THEN
    v_is_admin := true;
  ELSIF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = v_uid AND ur.role = 'admin'
    ) INTO v_is_admin;

    SELECT EXISTS (
      SELECT 1 FROM public.reseller_profiles rp
      WHERE rp.id = p_reseller_id AND rp.user_id = v_uid
    ) INTO v_is_owner;
  END IF;

  IF NOT (v_is_admin OR v_is_owner) THEN
    RAISE EXCEPTION 'Forbidden: you are not authorized to view this reseller financial summary.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH base AS (
    SELECT
      COALESCE(SUM(CASE WHEN cl.entry_type = 'commission_unlocked' THEN cl.amount ELSE 0 END), 0) AS unlocked,
      COALESCE(SUM(CASE WHEN cl.entry_type = 'refund_reversal' THEN cl.amount ELSE 0 END), 0) AS reversals,
      COALESCE(SUM(CASE WHEN cl.entry_type = 'payout_paid' THEN cl.amount ELSE 0 END), 0) AS paid,
      COALESCE(SUM(CASE WHEN cl.entry_type = 'admin_adjustment' THEN cl.amount ELSE 0 END), 0) AS adjustments
    FROM public.commission_ledger cl
    WHERE cl.reseller_id = p_reseller_id
  ),
  pending_orders AS (
    SELECT
      COALESCE(SUM(
        GREATEST(
          0,
          acc.amount - COALESCE((
            SELECT SUM(rev.amount)
            FROM public.commission_ledger rev
            WHERE rev.order_id = acc.order_id
              AND rev.reseller_id = p_reseller_id
              AND rev.entry_type = 'refund_reversal'
          ), 0)
        )
      ), 0) AS pending_amt
    FROM public.commission_ledger acc
    WHERE acc.reseller_id = p_reseller_id
      AND acc.entry_type = 'order_accrual_pending'
      AND NOT EXISTS (
        SELECT 1 FROM public.commission_ledger unl
        WHERE unl.order_id = acc.order_id
          AND unl.reseller_id = p_reseller_id
          AND unl.entry_type = 'commission_unlocked'
      )
  ),
  open_reservations AS (
    SELECT COALESCE(SUM(resv.amount), 0) AS reserved_amt
    FROM public.commission_ledger resv
    WHERE resv.reseller_id = p_reseller_id
      AND resv.entry_type = 'payout_reserved'
      AND NOT EXISTS (
        SELECT 1 FROM public.commission_ledger term
        WHERE term.payout_request_id = resv.payout_request_id
          AND term.entry_type IN ('payout_paid', 'payout_released')
      )
  )
  SELECT
    pending_orders.pending_amt::numeric(12,2) AS pending_earnings,
    base.unlocked::numeric(12,2) AS unlocked_earnings,
    base.reversals::numeric(12,2) AS refund_reversals,
    open_reservations.reserved_amt::numeric(12,2) AS reserved_for_payout,
    base.paid::numeric(12,2) AS total_paid_out,
    GREATEST(
      0,
      base.unlocked + base.adjustments - base.reversals - base.paid - open_reservations.reserved_amt
    )::numeric(12,2) AS available_to_withdraw
  FROM base, pending_orders, open_reservations;
END;
$$;

REVOKE ALL ON FUNCTION public.get_reseller_commission_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_reseller_commission_summary(uuid) TO authenticated, service_role;

-- Verify schema compatibility
DO $$
DECLARE
  v_missing text[];
BEGIN
  SELECT array_agg(req.tbl || '.' || req.col)
    INTO v_missing
  FROM (VALUES
    ('orders', 'order_number'), ('orders', 'currency'), ('orders', 'payment_status'),
    ('order_items', 'unit_wholesale_cost'), ('order_items', 'unit_platform_margin'),
    ('payments', 'gateway_order_id'), ('payments', 'status'),
    ('payment_webhook_events', 'event_id'), ('payment_webhook_events', 'signature_verified'),
    ('supplier_settlements', 'net_payable_amount'), ('supplier_settlements', 'status'),
    ('payout_requests', 'requested_amount'), ('payout_requests', 'status'),
    ('commission_ledger', 'entry_type'), ('commission_ledger', 'amount'),
    ('platform_ledger', 'entry_type'), ('platform_ledger', 'direction'),
    ('shipments', 'shipment_status'),
    ('damage_claims', 'claim_number'), ('damage_claims', 'status'),
    ('audit_logs', 'action'), ('audit_logs', 'metadata'),
    ('platform_settings', 'currency')
  ) AS req(tbl, col)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = req.tbl AND c.column_name = req.col
  );

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'Migration 0003 schema incompatibility detected; missing columns: %', v_missing;
  END IF;
END;
$$;

INSERT INTO public.app_schema_migrations (version, name)
VALUES ('202611220003', 'orders_finance_claims_admin')
ON CONFLICT (version) DO UPDATE
  SET name = EXCLUDED.name,
      applied_at = now(),
      applied_by = current_user;

COMMIT;
