-- ============================================================================
-- LUXURAA MIGRATION 0003: ORDERS, PAYMENTS, SHIPMENTS, LEDGERS, CLAIMS & AUDIT
-- Currency: INR (numeric(12,2)), Prepaid-only, immutable financial snapshots.
-- ============================================================================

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
  grand_total numeric(12,2) NOT NULL CHECK (grand_total >= 0),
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

-- 19. SUPPLIER SETTLEMENTS (Created before order_items FK reference)
CREATE TABLE IF NOT EXISTS public.supplier_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code text NOT NULL UNIQUE,
  supplier_id uuid NOT NULL REFERENCES public.supplier_profiles(id) ON DELETE RESTRICT,
  period_start date,
  period_end date,
  gross_wholesale_amount numeric(12,2) NOT NULL CHECK (gross_wholesale_amount >= 0),
  deductions_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (deductions_amount >= 0),
  net_payable_amount numeric(12,2) NOT NULL CHECK (net_payable_amount >= 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'paid')),
  bank_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  bank_utr_reference text,
  payment_proof_path text,
  settled_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  settled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_supplier_settlements_supplier ON public.supplier_settlements(supplier_id, created_at DESC);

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

-- 16. PAYMENTS (Prepaid gateway records + idempotent webhook deduplication)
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
  updated_at timestamptz NOT NULL DEFAULT now()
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
  amount numeric(12,2) NOT NULL,
  eligible_at timestamptz,
  description text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_commission_ledger_reseller ON public.commission_ledger(reseller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_commission_ledger_order ON public.commission_ledger(order_id);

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
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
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
  ip_address inet,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_user_id, created_at DESC);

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

-- Ledger-based reseller balance function (never relies on editable balance columns)
CREATE OR REPLACE FUNCTION public.get_reseller_commission_summary(p_reseller_id uuid)
RETURNS TABLE (
  pending_earnings numeric(12,2),
  unlocked_earnings numeric(12,2),
  refund_reversals numeric(12,2),
  reserved_for_payout numeric(12,2),
  total_paid_out numeric(12,2),
  available_to_withdraw numeric(12,2)
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH totals AS (
    SELECT
      COALESCE(SUM(CASE WHEN entry_type = 'order_accrual_pending' THEN amount ELSE 0 END), 0) AS accrued,
      COALESCE(SUM(CASE WHEN entry_type = 'commission_unlocked' THEN amount ELSE 0 END), 0) AS unlocked,
      COALESCE(SUM(CASE WHEN entry_type = 'refund_reversal' THEN ABS(amount) ELSE 0 END), 0) AS reversals,
      COALESCE(SUM(CASE WHEN entry_type = 'payout_reserved' THEN ABS(amount) ELSE 0 END), 0)
        - COALESCE(SUM(CASE WHEN entry_type IN ('payout_paid', 'payout_released') THEN ABS(amount) ELSE 0 END), 0) AS reserved,
      COALESCE(SUM(CASE WHEN entry_type = 'payout_paid' THEN ABS(amount) ELSE 0 END), 0) AS paid,
      COALESCE(SUM(CASE WHEN entry_type = 'admin_adjustment' THEN amount ELSE 0 END), 0) AS adjustments
    FROM public.commission_ledger
    WHERE reseller_id = p_reseller_id
  )
  SELECT
    GREATEST(0, accrued - unlocked)::numeric(12,2) AS pending_earnings,
    unlocked::numeric(12,2) AS unlocked_earnings,
    reversals::numeric(12,2) AS refund_reversals,
    GREATEST(0, reserved)::numeric(12,2) AS reserved_for_payout,
    paid::numeric(12,2) AS total_paid_out,
    GREATEST(0, unlocked + adjustments - reversals - paid - GREATEST(0, reserved))::numeric(12,2) AS available_to_withdraw
  FROM totals;
$$;
