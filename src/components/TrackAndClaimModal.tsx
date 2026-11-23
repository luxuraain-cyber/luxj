import {useEffect, useMemo, useState, type ChangeEvent, type FormEvent} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Package,
  Search,
  ShieldCheck,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import type {
  DamageClaim,
  FulfillmentStatus,
  PlatformOrder,
  PlatformSettings,
} from '../types';
import {BRAND_NAME} from '../data/catalog';
import {formatCurrency} from '../utils/finance';

interface TrackAndClaimModalProps {
  isOpen: boolean;
  orders: PlatformOrder[];
  damageClaims: DamageClaim[];
  settings: PlatformSettings;
  onClose: () => void;
  onSubmitDamageClaim: (payload: {
    order: PlatformOrder;
    reason: string;
    notes: string;
    proofImageDataUrl?: string;
  }) => DamageClaim;
}

const TIMELINE_STEPS: {id: FulfillmentStatus; label: string}[] = [
  {id: 'new', label: 'Order Paid'},
  {id: 'accepted', label: 'Accepted'},
  {id: 'packed', label: 'Packed'},
  {id: 'dispatched', label: 'Shipped'},
  {id: 'delivered', label: 'Delivered'},
];

const DAMAGE_REASONS = [
  'Stone loose or missing on arrival',
  'Clasp or hinge broken in transit',
  'Visible scratch or plating damage on unboxing',
  'Parcel box crushed / item bent',
];

export function TrackAndClaimModal({
  isOpen,
  orders,
  damageClaims,
  settings,
  onClose,
  onSubmitDamageClaim,
}: TrackAndClaimModalProps) {
  const [query, setQuery] = useState('');
  const [searchedQuery, setSearchedQuery] = useState('');
  const [showClaimForm, setShowClaimForm] = useState(false);
  const [reason, setReason] = useState(DAMAGE_REASONS[0]);
  const [notes, setNotes] = useState('');
  const [proofDataUrl, setProofDataUrl] = useState<string | undefined>(undefined);
  const [proofFileName, setProofFileName] = useState('');
  const [claimError, setClaimError] = useState('');
  const [justSubmittedClaim, setJustSubmittedClaim] = useState<DamageClaim | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const matchedOrder = useMemo(() => {
    const clean = searchedQuery.trim().toLowerCase().replace(/^#/, '');
    if (!clean) return null;
    return (
      orders.find(
        (o) =>
          o.orderNumber.toLowerCase() === clean ||
          o.phone.replace(/\D/g, '').endsWith(clean.replace(/\D/g, '') || '___')
      ) ?? null
    );
  }, [orders, searchedQuery]);

  const existingClaim = useMemo(() => {
    if (!matchedOrder) return null;
    return damageClaims.find((c) => c.orderId === matchedOrder.id) ?? null;
  }, [damageClaims, matchedOrder]);

  if (!isOpen) return null;

  const handleLookup = (e: FormEvent) => {
    e.preventDefault();
    setSearchedQuery(query);
    setShowClaimForm(false);
    setJustSubmittedClaim(null);
    setClaimError('');
  };

  const handleQuickLookup = (orderNum: string) => {
    setQuery(orderNum);
    setSearchedQuery(orderNum);
    setShowClaimForm(false);
    setJustSubmittedClaim(null);
    setClaimError('');
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      setClaimError('Please upload an unboxing photo under 3 MB.');
      return;
    }
    setClaimError('');
    setProofFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProofDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleClaimSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!matchedOrder) return;
    if (!notes.trim()) {
      setClaimError('Please briefly describe the damage seen during unboxing.');
      return;
    }
    setClaimError('');
    const created = onSubmitDamageClaim({
      order: matchedOrder,
      reason,
      notes: notes.trim(),
      proofImageDataUrl: proofDataUrl,
    });
    setJustSubmittedClaim(created);
    setShowClaimForm(false);
    setNotes('');
    setProofDataUrl(undefined);
    setProofFileName('');
  };

  const currentStepIndex = matchedOrder
    ? TIMELINE_STEPS.findIndex((s) => s.id === matchedOrder.fulfillmentStatus)
    : -1;

  const activeClaim = existingClaim ?? justSubmittedClaim;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="track-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#3C1E0E]/45 backdrop-blur-sm p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#FFFBF9] border border-[#E4C8BC] shadow-2xl my-auto max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 bg-[#FDF5F2] border-b border-[#E4C8BC] flex items-center justify-between gap-4">
          <div>
            <p className="font-display italic text-sm text-[#8C5A2B]">
              {BRAND_NAME} Customer Support
            </p>
            <h2
              id="track-modal-title"
              className="font-display text-2xl sm:text-3xl font-medium text-[#522B14]"
            >
              Track Order & Damaged-Item Claim
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order tracker"
            className="w-10 h-10 inline-flex items-center justify-center text-[#78523B] hover:text-[#522B14] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Search Form */}
          <form onSubmit={handleLookup} className="space-y-3">
            <label htmlFor="track-query" className="block text-xs text-[#78523B]">
              Enter your Order Number (e.g. LX-4824) or Mobile Number
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 text-[#9E7B67] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="track-query"
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="LX-4820 or +91 98110 66340"
                  className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                />
              </div>
              <button
                type="submit"
                className="min-h-[44px] px-6 py-2 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors whitespace-nowrap cursor-pointer"
              >
                Track Order
              </button>
            </div>

            {orders.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#78523B] pt-1">
                <span>Try sample order:</span>
                {orders.slice(0, 4).map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => handleQuickLookup(o.orderNumber)}
                    className="px-2.5 py-1 border border-[#E4C8BC] bg-[#FDF5F2] text-[#522B14] hover:border-[#8C5A2B] tabular-nums cursor-pointer"
                  >
                    {o.orderNumber}
                  </button>
                ))}
              </div>
            )}
          </form>

          {/* Not found */}
          {searchedQuery && !matchedOrder && (
            <div className="p-5 bg-[#FDF5F2] border border-[#E4C8BC] text-center space-y-1.5">
              <p className="text-sm font-medium text-[#522B14]">
                No order found for “{searchedQuery}”.
              </p>
              <p className="text-xs text-[#78523B]">
                Double-check your order code (for example, LX-4820) or phone number.
              </p>
            </div>
          )}

          {/* Matched Order View */}
          {matchedOrder && (
            <div className="space-y-5 border-t border-[#EFE0D8] pt-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="font-display text-2xl font-medium text-[#522B14] tabular-nums">
                    Order #{matchedOrder.orderNumber}
                  </p>
                  <p className="text-xs text-[#78523B] mt-0.5">
                    Placed {matchedOrder.placedAt} · {matchedOrder.customerName} (
                    {matchedOrder.postalCode})
                  </p>
                  {matchedOrder.resellerBoutiqueName && (
                    <p className="text-xs text-[#8C5A2B] font-medium mt-0.5">
                      Store: {matchedOrder.resellerBoutiqueName} · Shipped by {BRAND_NAME}
                    </p>
                  )}
                </div>
                <div className="text-right tabular-nums">
                  <span className="block text-xs text-[#78523B]">Prepaid Total</span>
                  <span className="text-lg font-medium text-[#522B14]">
                    {formatCurrency(matchedOrder.grandTotal)}
                  </span>
                </div>
              </div>

              {/* 5-Step Progress Bar */}
              <div className="bg-[#FDF5F2] border border-[#E4C8BC] p-4">
                <div className="grid grid-cols-5 gap-2">
                  {TIMELINE_STEPS.map((step, idx) => {
                    const reached = idx <= currentStepIndex;
                    return (
                      <div key={step.id} className="space-y-2">
                        <div
                          className={`h-1.5 w-full ${
                            reached ? 'bg-[#8C5A2B]' : 'bg-[#E4C8BC]'
                          }`}
                        />
                        <p
                          className={`text-[11px] leading-tight ${
                            reached ? 'text-[#522B14] font-medium' : 'text-[#9E7B67]'
                          }`}
                        >
                          {step.label}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {matchedOrder.trackingNumber ? (
                  <div className="mt-4 pt-3 border-t border-[#E4C8BC] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-[#522B14] font-medium">
                      <Truck className="w-3.5 h-3.5 text-[#8C5A2B]" />
                      <span>{matchedOrder.courierName}</span>
                    </span>
                    <span className="text-[#78523B] tabular-nums">
                      Tracking ID: <strong className="text-[#522B14]">{matchedOrder.trackingNumber}</strong>
                    </span>
                  </div>
                ) : (
                  <p className="mt-3 pt-3 border-t border-[#E4C8BC] text-xs text-[#78523B] flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-[#8C5A2B]" />
                    <span>
                      {matchedOrder.fulfillmentStatus === 'new'
                        ? 'Order received by Luxuraa Admin and awaiting acceptance.'
                        : matchedOrder.fulfillmentStatus === 'accepted'
                          ? 'Accepted by Admin — preparing blush velvet box.'
                          : 'Packed and awaiting courier pickup scan.'}
                    </span>
                  </p>
                )}
              </div>

              {/* Items */}
              <ul className="divide-y divide-[#EFE0D8] border border-[#EFE0D8] bg-[#FFFDFC] px-4">
                {matchedOrder.items.map((item, idx) => (
                  <li
                    key={`${item.productId}-${idx}`}
                    className="py-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={item.image}
                        alt={item.name}
                        className="w-11 h-9 object-cover border border-[#E4C8BC] shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="font-medium text-[#522B14] truncate">
                          {item.name} × {item.quantity}
                        </p>
                        <p className="text-[#78523B]">
                          {item.finish} · {item.size}
                        </p>
                      </div>
                    </div>
                    <span className="text-[#522B14] font-medium tabular-nums shrink-0">
                      {formatCurrency(item.unitRetailPrice * item.quantity)}
                    </span>
                  </li>
                ))}
              </ul>

              {/* 48-Hour Damaged-Item Claim Section */}
              <div className="border border-[#E4C8BC] bg-[#FDF5F2] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#522B14]">
                    <ShieldCheck className="w-4 h-4 text-[#8C5A2B]" />
                    <span>Return Policy: Damaged Items Only ({settings.damagedReturnWindowHours}h Window)</span>
                  </div>

                  {matchedOrder.fulfillmentStatus === 'delivered' &&
                    !activeClaim &&
                    !showClaimForm && (
                      <button
                        type="button"
                        onClick={() => setShowClaimForm(true)}
                        className="px-3.5 py-1.5 text-xs font-medium border border-[#8C5A2B] bg-[#FFFBF9] text-[#522B14] hover:bg-[#5A3118] hover:text-[#FFFBF9] transition-colors cursor-pointer"
                      >
                        Report Damaged Item
                      </button>
                    )}
                </div>

                {matchedOrder.fulfillmentStatus !== 'delivered' && (
                  <p className="text-xs text-[#78523B]">
                    All orders are prepaid and non-returnable unless damaged. Once delivered, you
                    can submit unboxing photo proof here within {settings.damagedReturnWindowHours}{' '}
                    hours if anything arrives damaged.
                  </p>
                )}

                {activeClaim && (
                  <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-4 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-[#522B14] tabular-nums">
                        Damage Claim {activeClaim.claimNumber} · {activeClaim.reason}
                      </span>
                      <span
                        className={`font-medium ${
                          activeClaim.status === 'approved_replacement'
                            ? 'text-[#15803D]'
                            : activeClaim.status === 'rejected'
                              ? 'text-[#7A231E]'
                              : 'text-[#B45309]'
                        }`}
                      >
                        {activeClaim.status === 'approved_replacement' && (
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Free Replacement Approved
                          </span>
                        )}
                        {activeClaim.status === 'rejected' && 'Claim Declined (Not Eligible)'}
                        {activeClaim.status === 'open' && (
                          <span className="inline-flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5" /> Under Admin Review
                          </span>
                        )}
                      </span>
                    </div>
                    <p className="text-[#6E4934]">{activeClaim.notes}</p>
                    {activeClaim.adminNote && (
                      <p className="text-[#522B14] pt-1.5 border-t border-[#EFE0D8]">
                        <strong>{BRAND_NAME} Admin Response:</strong> {activeClaim.adminNote}
                      </p>
                    )}
                  </div>
                )}

                {showClaimForm && matchedOrder.fulfillmentStatus === 'delivered' && !activeClaim && (
                  <form onSubmit={handleClaimSubmit} className="space-y-3 pt-2 border-t border-[#E4C8BC]">
                    {claimError && (
                      <p className="p-2.5 text-xs text-[#7A231E] bg-[#FDECEA] border border-[#E5A9A4]">
                        {claimError}
                      </p>
                    )}

                    <div>
                      <label htmlFor="clm-reason" className="block text-xs text-[#78523B] mb-1">
                        Damage Type
                      </label>
                      <select
                        id="clm-reason"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-2 text-xs bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                      >
                        {DAMAGE_REASONS.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="clm-notes" className="block text-xs text-[#78523B] mb-1">
                        Describe the damage seen on unboxing
                      </label>
                      <textarea
                        id="clm-notes"
                        rows={2}
                        required
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Share exact details of the transit damage..."
                        className="w-full px-3 py-2 text-xs bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-[#78523B] mb-1">
                        Unboxing Photo Proof (Recommended)
                      </label>
                      <label className="inline-flex items-center gap-2 min-h-[38px] px-4 py-1.5 text-xs border border-[#DFC1B4] bg-[#FFFBF9] text-[#522B14] hover:border-[#8C5A2B] cursor-pointer">
                        <Upload className="w-3.5 h-3.5 text-[#8C5A2B]" />
                        <span>{proofFileName || 'Upload Unboxing Photo'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleFileChange}
                          className="sr-only"
                        />
                      </label>
                      {proofDataUrl && (
                        <img
                          src={proofDataUrl}
                          alt="Uploaded damage proof preview"
                          className="mt-2 w-24 h-20 object-cover border border-[#E4C8BC]"
                        />
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowClaimForm(false)}
                        className="px-4 py-2 text-xs text-[#78523B] hover:text-[#522B14] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-5 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer"
                      >
                        Submit Damage Claim to Admin
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
