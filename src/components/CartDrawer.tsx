import {useEffect, useState, type FormEvent} from 'react';
import {CheckCircle2, Minus, Plus, ShieldCheck, Trash2, X, ArrowLeft} from 'lucide-react';
import type {
  CartItem,
  PaymentMethod,
  PlatformOrder,
  PlatformSettings,
  ResellerAccount,
} from '../types';
import {BRAND_NAME} from '../data/catalog';
import {formatCurrency, roundCurrency} from '../utils/finance';
import {ResilientImage} from './ResilientImage';

interface CartDrawerProps {
  isOpen: boolean;
  items: CartItem[];
  settings: PlatformSettings;
  activeBoutique: ResellerAccount | null;
  onClose: () => void;
  onUpdateQuantity: (key: string, delta: number) => void;
  onRemoveItem: (key: string) => void;
  onCompleteOrder: (payload: {
    customerName: string;
    email: string;
    phone: string;
    address: string;
    postalCode: string;
    paymentMethod: PaymentMethod;
    giftWrap: boolean;
  }) => PlatformOrder;
}

type DrawerStep = 'bag' | 'checkout' | 'confirmed';

export function CartDrawer({
  isOpen,
  items,
  settings,
  activeBoutique,
  onClose,
  onUpdateQuantity,
  onRemoveItem,
  onCompleteOrder,
}: CartDrawerProps) {
  const [step, setStep] = useState<DrawerStep>('bag');
  const [giftWrap, setGiftWrap] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('upi_bank');
  const [customerName, setCustomerName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [policyAccepted, setPolicyAccepted] = useState(true);
  const [formError, setFormError] = useState('');
  const [receipt, setReceipt] = useState<PlatformOrder | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    if (items.length === 0 && step === 'checkout') {
      setStep('bag');
    } else if (items.length > 0 && step === 'confirmed') {
      setStep('bag');
      setReceipt(null);
    }
  }, [isOpen, items.length, step]);

  if (!isOpen) return null;

  const subtotal = roundCurrency(
    items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
  );
  const threshold = roundCurrency(Math.max(0, settings.freeShippingThreshold));
  const stdFee = roundCurrency(Math.max(0, settings.standardShippingFee));
  const shipping =
    subtotal === 0
      ? 0
      : stdFee > 0 && (threshold <= 0 || subtotal < threshold)
        ? stdFee
        : 0;
  const amountForFreeShipping =
    threshold > 0 && stdFee > 0 ? Math.max(0, roundCurrency(threshold - subtotal)) : 0;
  const freeProgressPct =
    threshold > 0 ? Math.min(100, Math.round((subtotal / threshold) * 100)) : 100;
  const upiEligible = subtotal >= 499;
  const upiDiscount = upiEligible && paymentMethod === 'upi_bank' ? 30 : 0;
  const total = roundCurrency(Math.max(0, subtotal - upiDiscount + shipping));

  const handleCheckoutSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (
      !customerName.trim() ||
      !email.trim() ||
      !phone.trim() ||
      !address.trim() ||
      !postalCode.trim()
    ) {
      setFormError('Please complete all required delivery fields before paying.');
      return;
    }
    if (!policyAccepted) {
      setFormError('Please confirm the Prepaid-Only & Damage-Only Return Policy to proceed.');
      return;
    }
    setFormError('');
    const createdOrder = onCompleteOrder({
      customerName: customerName.trim(),
      email: email.trim(),
      phone: phone.trim(),
      address: address.trim(),
      postalCode: postalCode.trim(),
      paymentMethod,
      giftWrap,
    });
    setReceipt(createdOrder);
    setStep('confirmed');
  };

  const handleCloseReset = () => {
    if (step === 'confirmed') {
      setStep('bag');
      setReceipt(null);
    }
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Shopping Bag"
      className="fixed inset-0 z-50 flex justify-end bg-[#3C1E0E]/45 backdrop-blur-sm"
      onClick={handleCloseReset}
    >
      <div
        className="w-full max-w-lg h-full bg-[#FFFBF9] border-l border-[#E4C8BC] shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-5 bg-[#FDF5F2] border-b border-[#E4C8BC] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {step === 'checkout' && (
              <button
                type="button"
                onClick={() => setStep('bag')}
                aria-label="Return to shopping bag"
                className="w-9 h-9 inline-flex items-center justify-center text-[#78523B] hover:text-[#522B14] cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div>
              <h2 className="font-display text-2xl font-medium text-[#522B14]">
                {step === 'bag' && 'Shopping Bag'}
                {step === 'checkout' && 'Prepaid Checkout'}
                {step === 'confirmed' && 'Order Confirmed'}
              </h2>
              {activeBoutique && step !== 'confirmed' && (
                <p className="text-xs text-[#8C5A2B]">
                  Store: {activeBoutique.boutiqueName} · Paid & Shipped via {BRAND_NAME}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={handleCloseReset}
            aria-label="Close shopping bag"
            className="w-10 h-10 inline-flex items-center justify-center text-[#78523B] hover:text-[#522B14] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {step === 'bag' && (
          <>
            {items.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center px-8 text-center">
                <p className="font-display text-2xl text-[#522B14]">Your bag is empty</p>
                <p className="mt-2 text-sm text-[#78523B] max-w-xs leading-relaxed">
                  Explore our artificial jewellery creations to begin your personal jewellery suite.
                </p>
                <button
                  type="button"
                  onClick={handleCloseReset}
                  className="mt-6 min-h-[44px] px-6 py-2.5 text-sm font-medium border border-[#8C5A2B] text-[#522B14] hover:bg-[#5A3118] hover:text-[#FFFBF9] hover:border-[#5A3118] transition-colors cursor-pointer"
                >
                  Continue Exploring
                </button>
              </div>
            ) : (
              <>
                <div className="px-6 py-3 bg-[#F8E6DF] border-b border-[#E4C8BC] text-xs text-[#522B14] space-y-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#8C5A2B] shrink-0" aria-hidden="true" />
                    <span>
                      {stdFee <= 0
                        ? `FREE Pan-India Delivery · Prepaid only (No COD)`
                        : threshold > 0 && amountForFreeShipping === 0
                          ? `FREE Pan-India Delivery Unlocked (${formatCurrency(threshold)}+) · Prepaid only (No COD)`
                          : threshold > 0
                            ? `Add ${formatCurrency(amountForFreeShipping)} more for FREE Pan-India Delivery (Free above ${formatCurrency(threshold)}) · Prepaid only`
                            : `Delivery ${formatCurrency(stdFee)} · Prepaid only (No COD)`}
                    </span>
                  </div>
                  {threshold > 0 && stdFee > 0 && (
                    <div className="w-full h-1.5 bg-[#E4C8BC] overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          amountForFreeShipping === 0 ? 'bg-[#15803D]' : 'bg-[#8C5A2B]'
                        }`}
                        style={{width: `${freeProgressPct}%`}}
                      />
                    </div>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto px-6 divide-y divide-[#EFE0D8]">
                  {items.map((item) => (
                    <div key={item.key} className="py-5 flex gap-4">
                      <div className="w-20 aspect-square shrink-0 overflow-hidden bg-[#F6E2DA] border border-[#E4C8BC]">
                        <ResilientImage
                          src={item.piece.image}
                          alt={item.piece.imageAlt}
                          title={item.piece.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-display text-lg font-medium text-[#522B14] truncate">
                            {item.piece.name}
                          </h3>
                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.key)}
                            aria-label={`Remove ${item.piece.name}`}
                            className="p-1 text-[#9E7B67] hover:text-[#522B14] transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        <p className="mt-0.5 text-xs text-[#78523B]">
                          {item.finish && item.finish !== 'Standard'
                            ? `${item.finish} · ${item.size}`
                            : item.size}
                        </p>
                        {item.engravingNote && (
                          <p className="mt-1 text-xs italic text-[#8C5A2B] truncate">
                            Card: “{item.engravingNote}”
                          </p>
                        )}
                        <div className="mt-3 flex items-center justify-between">
                          <div className="inline-flex items-center border border-[#DFC1B4] bg-[#FFFDFC]">
                            <button
                              type="button"
                              onClick={() => onUpdateQuantity(item.key, -1)}
                              aria-label="Decrease quantity"
                              className="w-8 h-8 inline-flex items-center justify-center text-[#78523B] hover:text-[#522B14] cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-8 text-center text-xs font-medium text-[#522B14] tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateQuantity(item.key, 1)}
                              aria-label="Increase quantity"
                              className="w-8 h-8 inline-flex items-center justify-center text-[#78523B] hover:text-[#522B14] cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <span className="text-sm font-medium text-[#522B14] tabular-nums">
                            {formatCurrency(item.unitPrice * item.quantity)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="p-6 border-t border-[#E4C8BC] bg-[#FDF5F2] space-y-4">
                  <label className="flex items-center justify-between text-xs text-[#6E4934] cursor-pointer">
                    <span>Include signature blush velvet presentation box & ribbon</span>
                    <input
                      type="checkbox"
                      checked={giftWrap}
                      onChange={(e) => setGiftWrap(e.target.checked)}
                      className="w-4 h-4 accent-[#5A3118]"
                    />
                  </label>

                  <div className="space-y-2 text-sm pt-2 border-t border-[#E4C8BC]">
                    <div className="flex justify-between text-[#78523B]">
                      <span>Subtotal</span>
                      <span className="tabular-nums text-[#522B14]">
                        {formatCurrency(subtotal)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#78523B]">
                      <span>Delivery</span>
                      <span className="tabular-nums text-[#522B14]">
                        {shipping === 0 ? (
                          <span className="text-[#15803D] font-medium">FREE</span>
                        ) : threshold > 0 ? (
                          `${formatCurrency(shipping)} (Free above ${formatCurrency(threshold)})`
                        ) : (
                          formatCurrency(shipping)
                        )}
                      </span>
                    </div>
                    {upiEligible ? (
                      <div className="flex justify-between text-[#15803D] text-xs font-medium">
                        <span>Instant UPI Prepaid Privilege</span>
                        <span className="tabular-nums">−{formatCurrency(30)} at checkout</span>
                      </div>
                    ) : (
                      <div className="flex justify-between text-[#8C5A2B] text-xs">
                        <span>Instant UPI Privilege (₹499+)</span>
                        <span className="tabular-nums">
                          Add {formatCurrency(roundCurrency(499 - subtotal))} for −₹30
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-base font-medium text-[#522B14] pt-2 border-t border-[#E4C8BC]">
                      <span>Total Payable</span>
                      <span className="tabular-nums">{formatCurrency(total)}</span>
                    </div>
                  </div>

                  <p className="text-[11px] text-[#78523B] leading-relaxed">
                    Prepaid only (No COD). All sales are final — returns or replacements are
                    accepted only if the piece arrives damaged.
                  </p>

                  <button
                    type="button"
                    onClick={() => setStep('checkout')}
                    className="w-full min-h-[48px] px-6 py-3 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
                  >
                    Proceed to Prepaid Checkout
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {step === 'checkout' && (
          <form onSubmit={handleCheckoutSubmit} className="flex-1 flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="space-y-1">
                <h3 className="font-display text-xl text-[#522B14]">Delivery & Prepaid Billing</h3>
                <p className="text-xs text-[#78523B]">
                  Payment goes directly to {BRAND_NAME}’s central account. Admin accepts, packs,
                  and ships your jewellery directly.
                </p>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="p-3.5 text-xs text-[#7A231E] bg-[#FDECEA] border border-[#E5A9A4]"
                >
                  {formError}
                </div>
              )}

              <div className="space-y-3.5">
                <div>
                  <label htmlFor="co-name" className="block text-xs text-[#78523B] mb-1.5">
                    Full Name
                  </label>
                  <input
                    id="co-name"
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Riya Kapoor"
                    className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] placeholder:text-[#A48372] focus:outline-none focus:border-[#8C5A2B]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label htmlFor="co-email" className="block text-xs text-[#78523B] mb-1.5">
                      Email Address
                    </label>
                    <input
                      id="co-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="riya@domain.in"
                      className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] placeholder:text-[#A48372] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                  <div>
                    <label htmlFor="co-phone" className="block text-xs text-[#78523B] mb-1.5">
                      Phone Number
                    </label>
                    <input
                      id="co-phone"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98201 44510"
                      className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] placeholder:text-[#A48372] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="co-address" className="block text-xs text-[#78523B] mb-1.5">
                    Street Address & Apartment
                  </label>
                  <input
                    id="co-address"
                    type="text"
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="14 Linking Road, Bandra West"
                    className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] placeholder:text-[#A48372] focus:outline-none focus:border-[#8C5A2B]"
                  />
                </div>

                <div>
                  <label htmlFor="co-postal" className="block text-xs text-[#78523B] mb-1.5">
                    City & PIN Code
                  </label>
                  <input
                    id="co-postal"
                    type="text"
                    required
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="Mumbai 400050"
                    className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] placeholder:text-[#A48372] focus:outline-none focus:border-[#8C5A2B]"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-[#E4C8BC] space-y-3">
                <span className="block text-xs font-medium text-[#522B14]">
                  Prepaid Payment Method (No COD Available)
                </span>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('card')}
                    className={`min-h-[44px] px-4 py-2.5 text-xs font-medium border text-left transition-colors cursor-pointer ${
                      paymentMethod === 'card'
                        ? 'border-[#8C5A2B] bg-[#F8E6DF] text-[#522B14]'
                        : 'border-[#DFC1B4] bg-[#FFFDFC] text-[#78523B] hover:text-[#522B14]'
                    }`}
                  >
                    Credit / Debit Card
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('upi_bank')}
                    className={`min-h-[44px] px-4 py-2.5 text-xs font-medium border text-left transition-colors cursor-pointer ${
                      paymentMethod === 'upi_bank'
                        ? 'border-[#8C5A2B] bg-[#F8E6DF] text-[#522B14]'
                        : 'border-[#DFC1B4] bg-[#FFFDFC] text-[#78523B] hover:text-[#522B14]'
                    }`}
                  >
                    {upiEligible ? 'Instant UPI / Bank Pay (Save ₹30)' : 'Instant UPI / Bank Pay'}
                  </button>
                </div>

                <div className="p-3.5 bg-[#FDF5F2] border border-[#E4C8BC] space-y-2 text-xs text-[#6E4934]">
                  <p className="font-medium text-[#522B14]">
                    No Cash on Delivery · Returns Only for Damaged Items
                  </p>
                  <p className="leading-relaxed">
                    All orders are prepaid directly to {BRAND_NAME}. Returns or replacements are
                    only approved for items damaged in transit (report within{' '}
                    {settings.damagedReturnWindowHours} hours of delivery with unboxing proof).
                  </p>
                  <label className="flex items-start gap-2 pt-1 cursor-pointer text-[#522B14]">
                    <input
                      type="checkbox"
                      checked={policyAccepted}
                      onChange={(e) => setPolicyAccepted(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[#5A3118]"
                    />
                    <span>I understand this order is prepaid and non-returnable unless damaged.</span>
                  </label>
                </div>
              </div>
            </div>

            <div className="p-6 border-t border-[#E4C8BC] bg-[#FDF5F2] space-y-3">
              {upiDiscount > 0 && (
                <div className="flex items-center justify-between text-xs text-[#15803D] font-medium">
                  <span>UPI Prepaid Privilege Applied</span>
                  <span className="tabular-nums">−{formatCurrency(upiDiscount)}</span>
                </div>
              )}
              <div className="flex items-center justify-between text-sm">
                <span className="text-[#78523B]">Total Paid to {BRAND_NAME}</span>
                <span className="text-lg font-medium text-[#522B14] tabular-nums">
                  {formatCurrency(total)}
                </span>
              </div>
              <button
                type="submit"
                className="w-full min-h-[48px] px-6 py-3 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
              >
                Pay & Place Order — {formatCurrency(total)}
              </button>
            </div>
          </form>
        )}

        {step === 'confirmed' && receipt && (
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            <div className="pb-5 border-b border-[#E4C8BC] space-y-2">
              <div className="flex items-center gap-2.5 text-[#8C5A2B]">
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                <span className="text-sm font-medium tabular-nums">
                  Order #{receipt.orderNumber} Paid & Sent to {BRAND_NAME}
                </span>
              </div>
              <p className="text-sm text-[#6E4934] leading-relaxed">
                Thank you, {receipt.customerName}. Your prepaid payment has been received in{' '}
                {BRAND_NAME}’s central account. The order has been sent to both {BRAND_NAME} Admin
                {receipt.resellerBoutiqueName ? ` and ${receipt.resellerBoutiqueName}` : ''} —
                Admin will accept, pack, and dispatch your parcel shortly.
              </p>
            </div>

            <dl className="space-y-2.5 text-xs border-b border-[#E4C8BC] pb-5">
              <div className="flex justify-between gap-4">
                <dt className="text-[#78523B]">Date</dt>
                <dd className="text-[#522B14]">{receipt.placedAt}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#78523B]">Order Status</dt>
                <dd className="text-[#B45309] font-medium">Awaiting Admin Acceptance</dd>
              </div>
              {receipt.resellerBoutiqueName && (
                <div className="flex justify-between gap-4">
                  <dt className="text-[#78523B]">Seller Store</dt>
                  <dd className="text-[#8C5A2B] font-medium">{receipt.resellerBoutiqueName}</dd>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <dt className="text-[#78523B]">Destination</dt>
                <dd className="text-[#522B14] text-right">
                  {receipt.address}, {receipt.postalCode}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#78523B]">Payment Method</dt>
                <dd className="text-[#522B14]">
                  {receipt.paymentMethod === 'upi_bank'
                    ? `Prepaid UPI / Bank (${BRAND_NAME} Central Account)`
                    : `Prepaid Card (${BRAND_NAME} Central Account)`}
                </dd>
              </div>
            </dl>

            <div className="space-y-3">
              <h3 className="text-xs text-[#78523B]">Itemized Summary</h3>
              <ul className="divide-y divide-[#EFE0D8]">
                {receipt.items.map((item, idx) => (
                  <li
                    key={`${item.productId}-${idx}`}
                    className="py-2.5 flex justify-between gap-4 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="text-[#522B14] truncate">
                        {item.name} × {item.quantity}
                      </p>
                      <p className="text-xs text-[#78523B]">
                        {item.finish && item.finish !== 'Standard'
                          ? `${item.finish} · ${item.size}`
                          : item.size}
                      </p>
                    </div>
                    <span className="text-[#522B14] tabular-nums shrink-0">
                      {formatCurrency(item.unitRetailPrice * item.quantity)}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="pt-3 border-t border-[#E4C8BC] space-y-1.5 text-xs text-[#78523B] tabular-nums">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="text-[#522B14]">{formatCurrency(receipt.retailSubtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Delivery</span>
                  <span className={receipt.shippingFee === 0 ? 'text-[#15803D] font-medium' : 'text-[#522B14]'}>
                    {receipt.shippingFee === 0 ? 'FREE' : formatCurrency(receipt.shippingFee)}
                  </span>
                </div>
                {(receipt.discountAmount ?? 0) > 0 && (
                  <div className="flex justify-between text-[#15803D] font-medium">
                    <span>{receipt.discountLabel || 'UPI Prepaid Privilege'}</span>
                    <span>−{formatCurrency(receipt.discountAmount ?? 0)}</span>
                  </div>
                )}
              </div>
              <div className="pt-2 border-t border-[#E4C8BC] flex justify-between text-base font-medium text-[#522B14]">
                <span>Total Paid</span>
                <span className="tabular-nums">{formatCurrency(receipt.grandTotal)}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCloseReset}
              className="w-full min-h-[46px] px-6 py-3 text-sm font-medium border border-[#5A3118] text-[#522B14] hover:bg-[#5A3118] hover:text-[#FFFBF9] transition-colors cursor-pointer"
            >
              Return to {BRAND_NAME}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
