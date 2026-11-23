import {useEffect} from 'react';
import {Printer, X} from 'lucide-react';
import type {PlatformOrder, PlatformSettings} from '../types';
import {BRAND_NAME} from '../data/catalog';
import {formatCurrency} from '../utils/finance';

interface PackingSlipModalProps {
  order: PlatformOrder | null;
  settings: PlatformSettings;
  onClose: () => void;
}

export function PackingSlipModal({order, settings, onClose}: PackingSlipModalProps) {
  useEffect(() => {
    if (!order) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [order, onClose]);

  if (!order) return null;

  const senderStoreName = order.resellerBoutiqueName || BRAND_NAME;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="slip-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#3C1E0E]/50 backdrop-blur-sm p-4 overflow-y-auto print:static print:bg-white print:p-0"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#FFFBF9] border border-[#E4C8BC] shadow-2xl my-auto max-h-[92vh] overflow-y-auto print:shadow-none print:border-none print:max-h-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Non-print Action Bar */}
        <div className="px-6 py-4 bg-[#FDF5F2] border-b border-[#E4C8BC] flex items-center justify-between gap-4 print:hidden">
          <div>
            <h2 id="slip-title" className="font-display text-2xl font-medium text-[#522B14]">
              White-Label Packing Slip & Tax Receipt
            </h2>
            <p className="text-xs text-[#78523B]">
              Displays <strong>{senderStoreName}</strong> as sender — wholesale costs & admin cut
              are completely hidden.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Save PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close packing slip"
              className="w-9 h-9 inline-flex items-center justify-center text-[#78523B] hover:text-[#522B14] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Document Body */}
        <div className="p-8 space-y-6 bg-white text-[#2B170B]">
          {/* Top Brand & Prepaid Badge */}
          <div className="flex items-start justify-between gap-6 pb-5 border-b border-[#D8C3B8]">
            <div>
              <p className="font-display text-3xl font-semibold tracking-wide text-[#522B14]">
                {senderStoreName}
              </p>
              <p className="text-xs text-[#78523B] mt-1">
                {order.resellerBoutiqueName
                  ? `Curated Boutique · Fulfilled & Quality Inspected by ${BRAND_NAME}`
                  : `${BRAND_NAME} Flagship Studio · India`}
              </p>
            </div>
            <div className="text-right space-y-1">
              <span className="inline-block px-3 py-1 text-[11px] font-semibold tracking-wider uppercase border border-[#522B14] text-[#522B14]">
                PREPAID · DO NOT COLLECT CASH
              </span>
              <p className="text-xs text-[#6E4934] tabular-nums">
                Invoice / Slip #{order.orderNumber}
              </p>
              <p className="text-xs text-[#78523B]">{order.placedAt}</p>
            </div>
          </div>

          {/* Ship To & Dispatch Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
            <div className="border border-[#E4C8BC] p-4 space-y-1">
              <p className="text-[11px] uppercase tracking-wider text-[#8C5A2B] font-medium">
                Deliver To (Customer)
              </p>
              <p className="text-sm font-semibold text-[#522B14] pt-1">{order.customerName}</p>
              <p className="text-[#522B14]">{order.address}</p>
              <p className="text-[#522B14] font-medium">{order.postalCode}</p>
              <p className="text-[#6E4934] tabular-nums pt-1">Phone: {order.phone}</p>
            </div>

            <div className="border border-[#E4C8BC] p-4 space-y-1.5">
              <p className="text-[11px] uppercase tracking-wider text-[#8C5A2B] font-medium">
                Shipment & Billing Summary
              </p>
              <div className="flex justify-between pt-1">
                <span className="text-[#78523B]">Payment Status:</span>
                <span className="font-medium text-[#15803D]">
                  Paid ({order.paymentMethod === 'upi_bank' ? 'Prepaid UPI / Bank' : 'Prepaid Card'})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#78523B]">Packaging:</span>
                <span className="text-[#522B14]">
                  {order.giftWrap ? 'Signature Blush Velvet Box' : 'Standard Protective Box'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#78523B]">Courier:</span>
                <span className="text-[#522B14]">
                  {order.courierName || 'Blue Dart Insured'}
                </span>
              </div>
              {order.trackingNumber && (
                <div className="flex justify-between">
                  <span className="text-[#78523B]">AWB / Tracking:</span>
                  <span className="font-medium text-[#522B14] tabular-nums">
                    {order.trackingNumber}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Itemized Customer Table */}
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-y border-[#D8C3B8] bg-[#FDF5F2] text-[#78523B]">
                <th className="py-2.5 px-3 font-medium">SKU</th>
                <th className="py-2.5 px-3 font-medium">Jewellery Description</th>
                <th className="py-2.5 px-3 font-medium text-center">Qty</th>
                <th className="py-2.5 px-3 font-medium text-right">Unit Price</th>
                <th className="py-2.5 px-3 font-medium text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFE0D8]">
              {order.items.map((item, idx) => (
                <tr key={`${item.productId}-${idx}`}>
                  <td className="py-3 px-3 tabular-nums text-[#78523B]">{item.sku}</td>
                  <td className="py-3 px-3">
                    <p className="font-medium text-[#522B14]">{item.name}</p>
                    <p className="text-[11px] text-[#78523B]">
                      {item.finish} · {item.size}
                      {item.engravingNote ? ` · Gift Note: “${item.engravingNote}”` : ''}
                    </p>
                  </td>
                  <td className="py-3 px-3 text-center tabular-nums">{item.quantity}</td>
                  <td className="py-3 px-3 text-right tabular-nums">
                    {formatCurrency(item.unitRetailPrice)}
                  </td>
                  <td className="py-3 px-3 text-right font-medium tabular-nums">
                    {formatCurrency(item.unitRetailPrice * item.quantity)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Totals */}
          <div className="flex justify-end">
            <div className="w-full sm:w-64 space-y-1.5 text-xs">
              <div className="flex justify-between text-[#78523B]">
                <span>Subtotal (Incl. Packing & Delivery)</span>
                <span className="tabular-nums text-[#522B14]">
                  {formatCurrency(order.retailSubtotal)}
                </span>
              </div>
              <div className="flex justify-between text-[#78523B]">
                <span>Shipping Fee</span>
                <span className="text-[#522B14]">Included</span>
              </div>
              <div className="flex justify-between text-sm font-semibold text-[#522B14] pt-2 border-t border-[#D8C3B8]">
                <span>Total Paid (INR)</span>
                <span className="tabular-nums">{formatCurrency(order.grandTotal)}</span>
              </div>
            </div>
          </div>

          {/* Policy Footer */}
          <div className="pt-4 border-t border-[#E4C8BC] text-[11px] text-[#78523B] space-y-1 leading-relaxed">
            <p className="font-medium text-[#522B14]">Unboxing & Replacement Policy</p>
            <p>
              Thank you for shopping with {senderStoreName}. All prepaid jewellery sales are final.
              In the rare event of transit damage, please record a quick unboxing video/photo and
              submit a replacement claim within {settings.damagedReturnWindowHours} hours using
              Order #{order.orderNumber} on {settings.primaryDomain}.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
