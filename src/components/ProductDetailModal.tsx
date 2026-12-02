import {useEffect, useState} from 'react';
import {Check, Heart, ZoomIn, ZoomOut, X} from 'lucide-react';
import type {FinishName, JewelryPiece, PlatformSettings, ProductVariantRow} from '../types';
import {BRAND_NAME} from '../data/catalog';
import {formatCurrency} from '../utils/finance';
import {ResilientImage} from './ResilientImage';

interface ProductDetailModalProps {
  piece: JewelryPiece | null;
  isSaved: boolean;
  settings?: PlatformSettings;
  relatedPieces?: JewelryPiece[];
  onClose: () => void;
  onSelectPiece?: (piece: JewelryPiece) => void;
  onAddToCart: (
    piece: JewelryPiece,
    finish: FinishName,
    size: string,
    unitPrice: number,
    engravingNote?: string
  ) => void;
  onToggleSave: (pieceId: string) => void;
}

export function ProductDetailModal({
  piece,
  isSaved,
  settings,
  relatedPieces = [],
  onClose,
  onSelectPiece,
  onAddToCart,
  onToggleSave,
}: ProductDetailModalProps) {
  const [selectedFinish, setSelectedFinish] = useState<FinishName>('Standard');
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [engravingNote, setEngravingNote] = useState('');
  const [isZoomed, setIsZoomed] = useState(false);
  const [activeTab, setActiveTab] = useState<'specs' | 'care'>('specs');
  const [justAdded, setJustAdded] = useState(false);

  useEffect(() => {
    if (!piece) return;
    const safeFinishes = piece.finishes ?? [];
    const safeSizes = piece.sizes.length > 0 ? piece.sizes : ['One Size'];
    const firstVariant = piece.variants?.[0];
    setSelectedFinish(firstVariant?.finish ?? safeFinishes[0]?.name ?? 'Standard');
    setSelectedSize(firstVariant?.size ?? safeSizes[0]);
    setSelectedVariantId(firstVariant?.id ?? '');
    setEngravingNote('');
    setIsZoomed(false);
    setActiveTab('specs');
    setJustAdded(false);
  }, [piece]);

  useEffect(() => {
    if (!piece) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [piece, onClose]);

  if (!piece) return null;

  const safeFinishes = piece.finishes ?? [];
  const safeSizes = piece.sizes.length > 0 ? piece.sizes : ['One Size'];
  const activeVariant: ProductVariantRow | undefined = piece.variants?.find(
    (v) => v.id === selectedVariantId
  );
  const computedPrice = activeVariant ? piece.price + activeVariant.priceDelta : piece.price;

  const handleAcquire = () => {
    onAddToCart(
      piece,
      selectedFinish,
      selectedSize,
      computedPrice,
      engravingNote.trim() || undefined
    );
    setJustAdded(true);
    window.setTimeout(() => setJustAdded(false), 1800);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#3C1E0E]/45 backdrop-blur-sm p-0 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-6xl bg-[#FFFBF9] border border-[#E4C8BC] shadow-2xl my-auto max-h-[100dvh] sm:max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar inside PDP */}
        <div className="sticky top-0 z-20 flex items-center justify-between px-6 lg:px-10 py-4 bg-[#FDF5F2]/95 backdrop-blur-md border-b border-[#E4C8BC]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#78523B]">
            <span>{piece.category}</span>
            {piece.subcategoryName && (
              <>
                <span aria-hidden="true">·</span>
                <span>{piece.subcategoryName}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Reference {activeVariant?.sku || piece.sku}</span>
            {piece.editionNote && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#8C5A2B] font-medium">{piece.editionNote}</span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close piece details"
            className="inline-flex items-center justify-center w-10 h-10 text-[#78523B] hover:text-[#522B14] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B6824B]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2-Column Contiguous Purchase Module */}
        <div className="grid grid-cols-1 lg:grid-cols-12 items-start">
          {/* Left Column: Macro Gallery & Zoom */}
          <div className="lg:col-span-7 p-6 lg:p-10 lg:border-r border-[#E4C8BC]">
            <div className="relative aspect-square w-full overflow-hidden bg-[#F6E2DA] border border-[#E4C8BC]">
              <ResilientImage
                src={piece.image}
                alt={piece.imageAlt}
                title={piece.name}
                loading="eager"
                className={`w-full h-full object-cover transition-transform duration-300 ease-out cursor-zoom-in ${
                  isZoomed ? 'scale-150 cursor-zoom-out' : 'scale-100'
                }`}
              />
              <button
                type="button"
                onClick={() => setIsZoomed((prev) => !prev)}
                aria-label={isZoomed ? 'Reset zoom' : 'Inspect macro detail'}
                className="absolute bottom-4 right-4 inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-xs font-medium bg-[#FFFBF9]/92 text-[#522B14] border border-[#E4C8BC] hover:border-[#B6824B] transition-colors cursor-pointer shadow-sm"
              >
                {isZoomed ? (
                  <>
                    <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Standard View</span>
                  </>
                ) : (
                  <>
                    <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Macro Loupe</span>
                  </>
                )}
              </button>
            </div>

            {/* Specifications & Care Tabs */}
            <div className="mt-8">
              <div className="flex items-center gap-6 border-b border-[#E4C8BC]">
                <button
                  type="button"
                  onClick={() => setActiveTab('specs')}
                  className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === 'specs'
                      ? 'border-[#8C5A2B] text-[#522B14]'
                      : 'border-transparent text-[#78523B] hover:text-[#522B14]'
                  }`}
                >
                  Material &amp; Craft Specs
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('care')}
                  className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === 'care'
                      ? 'border-[#8C5A2B] text-[#522B14]'
                      : 'border-transparent text-[#78523B] hover:text-[#522B14]'
                  }`}
                >
                  Care & Lustre Guarantee
                </button>
              </div>

              {activeTab === 'specs' ? (
                <dl className="mt-5 divide-y divide-[#EFE0D8]">
                  {piece.specs.map((spec) => (
                    <div
                      key={spec.label}
                      className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-sm"
                    >
                      <dt className="text-[#78523B]">{spec.label}</dt>
                      <dd className="text-[#522B14] font-medium tabular-nums sm:text-right">
                        {spec.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <div className="mt-5 space-y-3 text-sm leading-relaxed text-[#6E4934]">
                  <p>
                    Every {BRAND_NAME} creation is crafted in hypoallergenic brass alloy with an
                    anti-tarnish electroplated finish, then sealed with a protective clear
                    e-coating.
                  </p>
                  <p>
                    Wipe gently after wear with the included chamois cloth and store inside your
                    lined blush velvet keepsake case away from direct perfume spray.
                  </p>
                  <p className="text-[#522B14] font-medium">
                    Backed by our complimentary Two-Year Lustre Guarantee, including one atelier
                    re-polishing and stone-tightening service at no charge.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Contiguous Purchase Module */}
          <div className="lg:col-span-5 p-6 lg:p-10 space-y-6 bg-[#FFFBF9]">
            <div>
              <h2
                id="pdp-title"
                className="font-display text-3xl sm:text-4xl font-medium text-[#522B14] leading-tight text-balance"
              >
                {piece.name}
              </h2>
              <p className="mt-2 text-sm text-[#78523B] leading-relaxed">{piece.subtitle}</p>
              <div className="mt-4 flex items-baseline justify-between gap-4">
                <span className="text-2xl font-medium text-[#522B14] tabular-nums">
                  {formatCurrency(computedPrice)}
                </span>
                <span className="text-xs font-medium text-[#8C5A2B]">{piece.availability}</span>
              </div>
            </div>

            <p className="text-sm text-[#6E4934] leading-relaxed border-t border-[#E4C8BC] pt-5">
              {piece.description}
            </p>

            {piece.tags && piece.tags.length > 0 && (
              <p className="text-xs text-[#8C5A2B]">
                {piece.tags.join(' · ')}
              </p>
            )}

            {piece.variants && piece.variants.length > 0 ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#78523B]">Select Variant</span>
                  <span className="text-[#522B14] font-medium">
                    {activeVariant?.label || 'Standard'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {piece.variants.map((variant) => {
                    const isActive = variant.id === selectedVariantId;
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        onClick={() => {
                          setSelectedVariantId(variant.id);
                          if (variant.finish) setSelectedFinish(variant.finish);
                          if (variant.size) setSelectedSize(variant.size);
                        }}
                        className={`px-3 py-2.5 text-left text-xs border transition-colors cursor-pointer ${
                          isActive
                            ? 'border-[#8C5A2B] bg-[#F8E6DF] text-[#522B14] font-medium'
                            : 'border-[#E4C8BC] bg-[#FFFDFC] text-[#78523B] hover:border-[#B6824B] hover:text-[#522B14]'
                        }`}
                      >
                        <p className="truncate">{variant.label}</p>
                        <p className="text-[11px] text-[#78523B] mt-0.5 tabular-nums">
                          {variant.priceDelta > 0
                            ? `+${formatCurrency(variant.priceDelta)}`
                            : 'Standard Price'}{' '}
                          · {variant.stockCount} in stock
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
                {/* Finish Selector (only shown when product specifies finishes) */}
                {safeFinishes.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#78523B]">Plating Finish</span>
                      <span className="text-[#522B14] font-medium">{selectedFinish}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {safeFinishes.map((finish) => {
                        const isActive = finish.name === selectedFinish;
                        return (
                          <button
                            key={finish.name}
                            type="button"
                            onClick={() => setSelectedFinish(finish.name)}
                            className={`flex items-center gap-2.5 min-h-[42px] px-3 py-2 text-left text-xs border transition-colors cursor-pointer ${
                              isActive
                                ? 'border-[#8C5A2B] bg-[#F8E6DF] text-[#522B14] font-medium'
                                : 'border-[#E4C8BC] bg-[#FFFDFC] text-[#78523B] hover:border-[#B6824B] hover:text-[#522B14]'
                            }`}
                          >
                            <span
                              className="w-3.5 h-3.5 rounded-full shrink-0 border border-[#522B14]/25"
                              style={{backgroundColor: finish.swatchHex}}
                              aria-hidden="true"
                            />
                            <span className="truncate">{finish.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Size Selector */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#78523B]">{piece.sizeLabel}</span>
                    <span className="text-[#522B14] font-medium tabular-nums">{selectedSize}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {safeSizes.map((size) => {
                      const isActive = size === selectedSize;
                      return (
                        <button
                          key={size}
                          type="button"
                          onClick={() => setSelectedSize(size)}
                          className={`min-h-[40px] px-4 py-2 text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                            isActive
                              ? 'border-[#8C5A2B] bg-[#F8E6DF] text-[#522B14]'
                              : 'border-[#E4C8BC] bg-[#FFFDFC] text-[#78523B] hover:border-[#B6824B] hover:text-[#522B14]'
                          }`}
                        >
                          {size}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {/* Complimentary Velvet Box Card Note */}
            <div className="space-y-2">
              <label htmlFor="gift-note-input" className="block text-xs text-[#78523B]">
                Complimentary Embossed Gift Card Note (Optional)
              </label>
              <input
                id="gift-note-input"
                type="text"
                maxLength={80}
                value={engravingNote}
                onChange={(e) => setEngravingNote(e.target.value)}
                placeholder="Write a personal note for the velvet box..."
                className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#E0C2B5] text-[#522B14] placeholder:text-[#A48372] focus:outline-none focus:border-[#8C5A2B] transition-colors"
              />
            </div>

            {/* Primary Action & Save to Vault */}
            <div className="pt-2 space-y-3">
              <button
                type="button"
                onClick={handleAcquire}
                className="w-full min-h-[48px] px-6 py-3 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors duration-200 flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B6824B] focus-visible:outline-offset-2"
              >
                {justAdded ? (
                  <>
                    <Check className="w-4 h-4" aria-hidden="true" />
                    <span>Added to Shopping Bag</span>
                  </>
                ) : (
                  <span className="tabular-nums">
                    Add to Bag — {formatCurrency(computedPrice)}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => onToggleSave(piece.id)}
                className="w-full min-h-[44px] px-6 py-2.5 text-sm font-medium border border-[#DFC1B4] text-[#522B14] hover:border-[#8C5A2B] hover:bg-[#FDF5F2] transition-colors duration-200 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Heart
                  className={`w-4 h-4 ${
                    isSaved ? 'fill-[#B6824B] text-[#B6824B]' : 'text-[#8C5A2B]'
                  }`}
                  aria-hidden="true"
                />
                <span>{isSaved ? 'Saved in Private Vault' : 'Save to Private Vault'}</span>
              </button>
            </div>

            {/* Delivery & Return Terms */}
            <div className="pt-4 border-t border-[#E4C8BC] text-xs text-[#78523B] space-y-1.5 leading-relaxed">
              <p>
                {(settings?.standardShippingFee ?? 60) <= 0
                  ? `Free Pan-India delivery · Blush velvet box included · Shipped by ${BRAND_NAME}.`
                  : (settings?.freeShippingThreshold ?? 699) > 0
                    ? `Free Pan-India delivery on orders ${formatCurrency(settings?.freeShippingThreshold ?? 699)}+ (${formatCurrency(settings?.standardShippingFee ?? 60)} under ${formatCurrency(settings?.freeShippingThreshold ?? 699)}) · Shipped by ${BRAND_NAME} in a blush velvet box.`
                    : `Flat ${formatCurrency(settings?.standardShippingFee ?? 60)} Pan-India delivery · Shipped by ${BRAND_NAME} in a blush velvet box.`}
              </p>
              <p className="text-[#522B14] font-medium">
                Prepaid only (No COD). ₹30 instant off via UPI on ₹499+ · Returns only for damaged
                items.
              </p>
            </div>
          </div>
        </div>

        {/* Pairs Beautifully With — Cross-Sell Recommendations */}
        {relatedPieces.length > 0 && (
          <div className="px-6 lg:px-10 py-6 border-t border-[#E4C8BC] bg-[#FDF5F2]">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
              <div>
                <p className="font-display italic text-sm text-[#8C5A2B]">Complete the Look</p>
                <h3 className="font-display text-2xl font-medium text-[#522B14]">
                  Pairs Beautifully With
                </h3>
              </div>
              <span className="text-xs text-[#78523B]">
                Combine pieces to unlock free Pan-India delivery
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {relatedPieces.map((rel) => {
                const relVariant = rel.variants?.[0];
                const relFinish = relVariant?.finish ?? rel.finishes[0]?.name ?? 'Standard';
                const relSize = relVariant?.size ?? rel.sizes[0] ?? 'One Size';
                const relPrice = relVariant ? rel.price + relVariant.priceDelta : rel.price;
                return (
                  <div
                    key={rel.id}
                    className="flex items-center gap-3.5 p-3 bg-[#FFFBF9] border border-[#E4C8BC] hover:border-[#B6824B] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectPiece?.(rel)}
                      className="w-16 h-16 shrink-0 overflow-hidden bg-[#F6E2DA] border border-[#EFE0D8] cursor-pointer"
                    >
                      <ResilientImage
                        src={rel.image}
                        alt={rel.imageAlt}
                        title={rel.name}
                        className="w-full h-full object-cover"
                      />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] text-[#8C5A2B] truncate">{rel.category}</p>
                      <button
                        type="button"
                        onClick={() => onSelectPiece?.(rel)}
                        className="font-display text-base font-medium text-[#522B14] hover:text-[#8C5A2B] truncate block text-left w-full cursor-pointer"
                      >
                        {rel.name}
                      </button>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#522B14] tabular-nums">
                          {formatCurrency(relPrice)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onAddToCart(rel, relFinish, relSize, relPrice)}
                          className="text-[11px] font-medium text-[#8C5A2B] underline underline-offset-2 hover:text-[#522B14] cursor-pointer"
                        >
                          + Add
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
