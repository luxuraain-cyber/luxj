import {useEffect, useMemo, useState, type ChangeEvent, type FormEvent} from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  Factory,
  Landmark,
  Package,
  Plus,
  Upload,
  XCircle,
} from 'lucide-react';
import type {
  BankDetails,
  JewelryCategory,
  JewelryPiece,
  PlatformOrder,
  PlatformSettings,
  SupplierAccount,
  SupplierBusinessType,
} from '../types';
import {BRAND_NAME, STANDARD_FINISHES, STUDIO_IMAGE_PRESETS} from '../data/catalog';
import {formatCurrency} from '../utils/finance';
import {formatProductImageTo800Square} from '../utils/image';
import {ResilientImage} from './ResilientImage';

interface SupplierPortalProps {
  suppliers: SupplierAccount[];
  activeSupplierId: string;
  products: JewelryPiece[];
  orders: PlatformOrder[];
  settings: PlatformSettings;
  onSelectSupplier: (supplierId: string) => void;
  onRegisterSupplier: (payload: {
    businessName: string;
    businessType: SupplierBusinessType;
    contactName: string;
    email: string;
    phone: string;
    city: string;
    gstNumber: string;
    bankDetails: BankDetails;
  }) => void;
  onSubmitSupplierProduct: (supplier: SupplierAccount, product: JewelryPiece) => void;
  onAdjustStock: (productId: string, delta: number) => void;
  onUpdateSupplierBank: (supplierId: string, bankDetails: BankDetails) => void;
}

type SupplierTab = 'catalog' | 'orders' | 'profile';

export function SupplierPortal({
  suppliers,
  activeSupplierId,
  products,
  orders,
  settings,
  onSelectSupplier,
  onRegisterSupplier,
  onSubmitSupplierProduct,
  onAdjustStock,
  onUpdateSupplierBank,
}: SupplierPortalProps) {
  const [activeTab, setActiveTab] = useState<SupplierTab>('catalog');
  const [showRegisterPanel, setShowRegisterPanel] = useState(false);

  // Business Registration Form State
  const [regBusinessName, setRegBusinessName] = useState('');
  const [regBusinessType, setRegBusinessType] = useState<SupplierBusinessType>('manufacturer');
  const [regContactName, setRegContactName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regCity, setRegCity] = useState('');
  const [regGst, setRegGst] = useState('');
  const [regHolder, setRegHolder] = useState('');
  const [regBankName, setRegBankName] = useState('');
  const [regAccNum, setRegAccNum] = useState('');
  const [regIfsc, setRegIfsc] = useState('');
  const [regError, setRegError] = useState('');

  // Product Submission Form State
  const [prodName, setProdName] = useState('');
  const [prodSku, setProdSku] = useState('');
  const [prodCategory, setProdCategory] = useState<Exclude<JewelryCategory, 'All'>>('Necklaces');
  const [prodSubtitle, setProdSubtitle] = useState('');
  const [prodWholesalePrice, setProdWholesalePrice] = useState('750');
  const [prodStock, setProdStock] = useState('35');
  const [prodLeadDays, setProdLeadDays] = useState('3');
  const [prodImagePreset, setProdImagePreset] = useState(STUDIO_IMAGE_PRESETS[1].url);
  const [uploadedPhotoDataUrl, setUploadedPhotoDataUrl] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [prodFeedback, setProdFeedback] = useState('');
  const [prodError, setProdError] = useState('');

  // Bank Profile Form State
  const [bankHolderDraft, setBankHolderDraft] = useState('');
  const [bankNameDraft, setBankNameDraft] = useState('');
  const [bankNumDraft, setBankNumDraft] = useState('');
  const [bankIfscDraft, setBankIfscDraft] = useState('');
  const [bankSaved, setBankSaved] = useState(false);

  const activeSupplier = useMemo(
    () => suppliers.find((s) => s.id === activeSupplierId) ?? suppliers[0],
    [suppliers, activeSupplierId]
  );

  useEffect(() => {
    if (!activeSupplier) return;
    setBankHolderDraft(activeSupplier.bankDetails.accountHolderName);
    setBankNameDraft(activeSupplier.bankDetails.bankName);
    setBankNumDraft(activeSupplier.bankDetails.accountNumber);
    setBankIfscDraft(activeSupplier.bankDetails.routingOrIfsc);
    setBankSaved(false);
  }, [activeSupplier]);

  const supplierProducts = useMemo(() => {
    if (!activeSupplier) return [];
    return products.filter(
      (p) =>
        p.supplier.supplierId === activeSupplier.id ||
        p.supplier.wholesalerName.toLowerCase() === activeSupplier.businessName.toLowerCase()
    );
  }, [products, activeSupplier]);

  const supplierProductIds = useMemo(
    () => new Set(supplierProducts.map((p) => p.id)),
    [supplierProducts]
  );

  const supplierOrderLines = useMemo(() => {
    if (!activeSupplier) return [];
    const lines: {
      orderId: string;
      orderNumber: string;
      placedAt: string;
      fulfillmentStatus: PlatformOrder['fulfillmentStatus'];
      productName: string;
      sku: string;
      quantity: number;
      unitWholesaleCost: number;
      lineWholesalePayout: number;
      resellerStore: string;
    }[] = [];

    orders.forEach((ord) => {
      ord.items.forEach((item) => {
        const belongsToSupplier =
          item.supplierId === activeSupplier.id || supplierProductIds.has(item.productId);
        if (belongsToSupplier) {
          lines.push({
            orderId: ord.id,
            orderNumber: ord.orderNumber,
            placedAt: ord.placedAt,
            fulfillmentStatus: ord.fulfillmentStatus,
            productName: item.name,
            sku: item.sku,
            quantity: item.quantity,
            unitWholesaleCost: item.unitRawWholesaleCost,
            lineWholesalePayout: item.unitRawWholesaleCost * item.quantity,
            resellerStore: ord.resellerBoutiqueName || `${BRAND_NAME} Flagship`,
          });
        }
      });
    });

    return lines;
  }, [orders, activeSupplier, supplierProductIds]);

  const stats = useMemo(() => {
    const approvedCount = supplierProducts.filter(
      (p) => p.active && p.approvalStatus !== 'pending' && p.approvalStatus !== 'rejected'
    ).length;
    const pendingCount = supplierProducts.filter((p) => p.approvalStatus === 'pending').length;
    const totalUnitsSold = supplierOrderLines.reduce((sum, l) => sum + l.quantity, 0);
    const totalWholesaleEarned = supplierOrderLines.reduce(
      (sum, l) => sum + l.lineWholesalePayout,
      0
    );
    const deliveredWholesaleEarned = supplierOrderLines
      .filter((l) => l.fulfillmentStatus === 'delivered')
      .reduce((sum, l) => sum + l.lineWholesalePayout, 0);

    return {
      approvedCount,
      pendingCount,
      totalUnitsSold,
      totalWholesaleEarned,
      deliveredWholesaleEarned,
    };
  }, [supplierProducts, supplierOrderLines]);

  const handleRegisterSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (
      !regBusinessName.trim() ||
      !regContactName.trim() ||
      !regEmail.trim() ||
      !regPhone.trim() ||
      !regCity.trim() ||
      !regGst.trim() ||
      !regHolder.trim() ||
      !regBankName.trim() ||
      !regAccNum.trim() ||
      !regIfsc.trim()
    ) {
      setRegError('Please fill in all business, GSTIN, and bank settlement fields.');
      return;
    }

    onRegisterSupplier({
      businessName: regBusinessName.trim(),
      businessType: regBusinessType,
      contactName: regContactName.trim(),
      email: regEmail.trim(),
      phone: regPhone.trim(),
      city: regCity.trim(),
      gstNumber: regGst.trim().toUpperCase(),
      bankDetails: {
        accountHolderName: regHolder.trim(),
        bankName: regBankName.trim(),
        accountNumber: regAccNum.trim(),
        routingOrIfsc: regIfsc.trim().toUpperCase(),
      },
    });

    setRegBusinessName('');
    setRegContactName('');
    setRegEmail('');
    setRegPhone('');
    setRegCity('');
    setRegGst('');
    setRegHolder('');
    setRegBankName('');
    setRegAccNum('');
    setRegIfsc('');
    setRegError('');
    setShowRegisterPanel(false);
    setActiveTab('catalog');
  };

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProdError('');
    setUploadedFileName(file.name);
    try {
      const square = await formatProductImageTo800Square(file, 'crop');
      setUploadedPhotoDataUrl(square.dataUrl);
    } catch (err) {
      setProdError(
        err instanceof Error
          ? err.message
          : 'Could not process product photo. Upload JPG, PNG, or WebP.'
      );
      setUploadedFileName('');
    }
  };

  const handleSubmitProduct = (e: FormEvent) => {
    e.preventDefault();
    if (!activeSupplier) return;
    const wholesalePrice = Number(prodWholesalePrice);
    const stock = Number(prodStock);
    const leadDays = Number(prodLeadDays);

    if (!prodName.trim() || !prodSku.trim()) {
      setProdError('Please enter the jewellery product name and SKU.');
      return;
    }
    if (!Number.isFinite(wholesalePrice) || wholesalePrice <= 0) {
      setProdError('Enter a valid factory / wholesale price in ₹.');
      return;
    }

    const today = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    });

    const submitted: JewelryPiece = {
      id: `sup-prod-${Date.now()}`,
      sku: prodSku.trim().toUpperCase(),
      name: prodName.trim(),
      category: prodCategory,
      subtitle:
        prodSubtitle.trim() ||
        `Direct ${activeSupplier.businessType} batch · 18K gold vermeil`,
      price: Math.round(wholesalePrice * 2.1),
      resellerBasePrice: wholesalePrice,
      stockCount: Math.max(1, stock || 20),
      active: false,
      approvalStatus: 'pending',
      submittedAt: today,
      image: uploadedPhotoDataUrl || prodImagePreset,
      imageAlt: `${prodName.trim()} listed by ${activeSupplier.businessName}`,
      availability: 'Pending Admin Commission & Approval',
      description: `Direct-from-${activeSupplier.businessType} jewellery listed by ${activeSupplier.businessName} (${activeSupplier.city}). Quality inspected, packed, and shipped nationwide by ${BRAND_NAME}.`,
      finishes: STANDARD_FINISHES,
      sizes:
        prodCategory === 'Rings'
          ? ['Indian 10', 'Indian 12', 'Indian 14', 'Adjustable']
          : prodCategory === 'Necklaces'
            ? ['16 in', '18 in']
            : ['One Size'],
      sizeLabel: prodCategory === 'Rings' ? 'Ring Size' : 'Dimension',
      specs: [
        {label: 'Gold Plating', value: '3.0 µm 18K Gold Vermeil'},
        {label: 'Supply Source', value: `Verified Indian ${activeSupplier.businessType}`},
        {label: 'Fulfillment', value: `Packed & Shipped by ${BRAND_NAME} (Prepaid Only)`},
      ],
      supplier: {
        supplierId: activeSupplier.id,
        businessType: activeSupplier.businessType,
        wholesalerName: activeSupplier.businessName,
        wholesalerCity: activeSupplier.city,
        wholesalerContact: activeSupplier.email,
        rawWholesaleCost: wholesalePrice,
        adminCommission: Math.max(150, Math.round(wholesalePrice * 0.3)),
        packingCharge: 60,
        deliveryCharge: 90,
        leadTimeDays: Math.max(1, leadDays || 3),
      },
    };

    onSubmitSupplierProduct(activeSupplier, submitted);
    setProdName('');
    setProdSku('');
    setProdSubtitle('');
    setUploadedPhotoDataUrl(null);
    setUploadedFileName('');
    setProdError('');
    setProdFeedback(
      `“${submitted.name}” submitted at ${formatCurrency(wholesalePrice)} wholesale price. ${BRAND_NAME} Admin will add platform commission, packing & delivery and publish it to all resellers.`
    );
  };

  const handleSaveBank = (e: FormEvent) => {
    e.preventDefault();
    if (!activeSupplier) return;
    if (
      !bankHolderDraft.trim() ||
      !bankNameDraft.trim() ||
      !bankNumDraft.trim() ||
      !bankIfscDraft.trim()
    ) {
      return;
    }
    onUpdateSupplierBank(activeSupplier.id, {
      accountHolderName: bankHolderDraft.trim(),
      bankName: bankNameDraft.trim(),
      accountNumber: bankNumDraft.trim(),
      routingOrIfsc: bankIfscDraft.trim().toUpperCase(),
    });
    setBankSaved(true);
    window.setTimeout(() => setBankSaved(false), 2400);
  };

  return (
    <main className="flex-1 bg-[#FDF5F2] py-10 lg:py-14">
      <div className="max-w-7xl mx-auto px-6 lg:px-10 space-y-8">
        {/* Top Supplier Portal Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-7 border-b border-[#E4C8BC]">
          <div>
            <p className="font-display italic text-base text-[#8C5A2B]">
              {BRAND_NAME} B2B Supply Partner Portal · Manufacturers & Wholesalers
            </p>
            <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-medium text-[#522B14]">
              {activeSupplier ? activeSupplier.businessName : 'List Your Wholesale Jewellery'}
            </h1>
            <p className="mt-2 text-sm text-[#6E4934] max-w-2xl">
              List your factory or wholesale jewellery once. {BRAND_NAME} Admin reviews and adds
              platform commission + packing/delivery, and our network of resellers sells your
              catalogue across India on prepaid checkout.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {suppliers.length > 0 && (
              <div className="flex items-center gap-2 bg-[#FFFBF9] border border-[#E0C2B5] px-3 py-1.5">
                <label htmlFor="supplier-switcher" className="text-xs text-[#78523B] whitespace-nowrap">
                  Switch Business:
                </label>
                <select
                  id="supplier-switcher"
                  value={activeSupplier?.id ?? ''}
                  onChange={(e) => onSelectSupplier(e.target.value)}
                  className="text-xs font-medium text-[#522B14] bg-transparent focus:outline-none cursor-pointer"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.businessName} (
                      {s.status === 'pending_verification'
                        ? 'Pending Verification'
                        : s.status === 'paused'
                          ? 'Paused'
                          : s.status === 'rejected'
                            ? 'Declined'
                            : s.businessType === 'manufacturer'
                              ? 'Manufacturer'
                              : 'Wholesaler'}
                      )
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowRegisterPanel((prev) => !prev)}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Factory className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {showRegisterPanel ? 'Close Registration' : '+ Register as Manufacturer / Wholesaler'}
              </span>
            </button>
          </div>
        </div>

        {/* Business Registration Form */}
        {showRegisterPanel && (
          <section className="bg-[#FFFBF9] border-2 border-[#B6824B] p-6 lg:p-8 space-y-6">
            <div className="pb-4 border-b border-[#EFE0D8]">
              <p className="text-xs font-medium text-[#8C5A2B]">B2B Supplier Onboarding</p>
              <h2 className="mt-1 font-display text-2xl sm:text-3xl font-medium text-[#522B14]">
                Register Your Manufacturing Unit or Wholesale Business
              </h2>
              <p className="mt-1 text-sm text-[#6E4934]">
                Zero upfront listing fee. Enter your factory/wholesale prices in ₹ — {BRAND_NAME}{' '}
                handles central billing, resellers, and bank settlements.
              </p>
            </div>

            {regError && (
              <div className="p-3 text-xs text-[#7A231E] bg-[#FDECEA] border border-[#E5A9A4]">
                {regError}
              </div>
            )}

            <form onSubmit={handleRegisterSubmit} className="space-y-6">
              <div className="space-y-3">
                <h3 className="text-xs font-medium text-[#522B14] uppercase tracking-wider">
                  1. Business Identity & GST Details
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label htmlFor="sup-bname" className="block text-xs text-[#78523B] mb-1.5">
                      Business / Factory Name
                    </label>
                    <input
                      id="sup-bname"
                      type="text"
                      required
                      value={regBusinessName}
                      onChange={(e) => {
                        setRegBusinessName(e.target.value);
                        if (!regHolder) setRegHolder(e.target.value);
                      }}
                      placeholder="Rajputana Jewels Mfg"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="sup-btype" className="block text-xs text-[#78523B] mb-1.5">
                      Business Type
                    </label>
                    <select
                      id="sup-btype"
                      value={regBusinessType}
                      onChange={(e) => setRegBusinessType(e.target.value as SupplierBusinessType)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                    >
                      <option value="manufacturer">Jewellery Manufacturer / Factory</option>
                      <option value="wholesaler">Wholesale Jewellery Supplier</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="sup-city" className="block text-xs text-[#78523B] mb-1.5">
                      City & State
                    </label>
                    <input
                      id="sup-city"
                      type="text"
                      required
                      value={regCity}
                      onChange={(e) => setRegCity(e.target.value)}
                      placeholder="Jaipur, Rajasthan"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="sup-gst" className="block text-xs text-[#78523B] mb-1.5">
                      GSTIN / Trade Reg Number
                    </label>
                    <input
                      id="sup-gst"
                      type="text"
                      required
                      value={regGst}
                      onChange={(e) => setRegGst(e.target.value)}
                      placeholder="08AABCR1234M1Z5"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] uppercase tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="sup-cname" className="block text-xs text-[#78523B] mb-1.5">
                      Primary Contact Person
                    </label>
                    <input
                      id="sup-cname"
                      type="text"
                      required
                      value={regContactName}
                      onChange={(e) => setRegContactName(e.target.value)}
                      placeholder="Vikram Rathore"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="sup-email" className="block text-xs text-[#78523B] mb-1.5">
                      Business Email
                    </label>
                    <input
                      id="sup-email"
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="trade@rajputanajewels.in"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="sup-phone" className="block text-xs text-[#78523B] mb-1.5">
                      Business Phone / WhatsApp
                    </label>
                    <input
                      id="sup-phone"
                      type="tel"
                      required
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="+91 98290 55102"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3 pt-4 border-t border-[#EFE0D8]">
                <div className="flex items-center gap-2">
                  <Landmark className="w-4 h-4 text-[#8C5A2B]" aria-hidden="true" />
                  <h3 className="text-xs font-medium text-[#522B14] uppercase tracking-wider">
                    2. Business Bank Account (For Wholesale Payouts)
                  </h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label htmlFor="sup-holder" className="block text-xs text-[#78523B] mb-1.5">
                      Account Name
                    </label>
                    <input
                      id="sup-holder"
                      type="text"
                      required
                      value={regHolder}
                      onChange={(e) => setRegHolder(e.target.value)}
                      placeholder="Rajputana Jewels Pvt Ltd"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="sup-bank" className="block text-xs text-[#78523B] mb-1.5">
                      Bank Name
                    </label>
                    <input
                      id="sup-bank"
                      type="text"
                      required
                      value={regBankName}
                      onChange={(e) => setRegBankName(e.target.value)}
                      placeholder="HDFC / Axis / SBI"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="sup-acc" className="block text-xs text-[#78523B] mb-1.5">
                      Current Account Number
                    </label>
                    <input
                      id="sup-acc"
                      type="text"
                      required
                      value={regAccNum}
                      onChange={(e) => setRegAccNum(e.target.value)}
                      placeholder="921020048192045"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="sup-ifsc" className="block text-xs text-[#78523B] mb-1.5">
                      IFSC Code
                    </label>
                    <input
                      id="sup-ifsc"
                      type="text"
                      required
                      value={regIfsc}
                      onChange={(e) => setRegIfsc(e.target.value)}
                      placeholder="HDFC0000182"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] uppercase"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                <p className="text-xs text-[#78523B]">
                  {BRAND_NAME} Admin verifies your GSTIN & business account before unlocking
                  product listings for resellers.
                </p>
                <button
                  type="submit"
                  className="min-h-[46px] px-7 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
                >
                  Submit Business Application for Admin Approval
                </button>
              </div>
            </form>
          </section>
        )}

        {!activeSupplier && !showRegisterPanel && (
          <section className="bg-[#FFFBF9] border border-[#E4C8BC] p-10 text-center space-y-4">
            <Factory className="w-8 h-8 text-[#8C5A2B] mx-auto" aria-hidden="true" />
            <h2 className="font-display text-2xl font-medium text-[#522B14]">
              No Manufacturers or Wholesalers Registered Yet
            </h2>
            <p className="text-sm text-[#6E4934] max-w-lg mx-auto">
              Register your manufacturing unit or wholesale jewellery business to submit factory
              pieces for Luxuraa Admin approval and reseller distribution.
            </p>
            <button
              type="button"
              onClick={() => setShowRegisterPanel(true)}
              className="inline-flex items-center gap-2 min-h-[44px] px-6 py-2.5 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer"
            >
              <Factory className="w-4 h-4" aria-hidden="true" />
              <span>Register as Manufacturer / Wholesaler</span>
            </button>
          </section>
        )}

        {activeSupplier && (
          <>
            {activeSupplier.status !== 'active' && (
              <div
                className={`p-5 border-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  activeSupplier.status === 'rejected'
                    ? 'bg-[#FDECEA] border-[#E5A9A4] text-[#7A231E]'
                    : 'bg-[#FFFBEB] border-[#D4A67C] text-[#522B14]'
                }`}
              >
                <div className="space-y-1">
                  <p className="text-sm font-medium">
                    {activeSupplier.status === 'pending_verification' &&
                      'Business Application Received · Awaiting Luxuraa Admin Verification'}
                    {activeSupplier.status === 'paused' &&
                      'Business Account Temporarily Paused by Admin'}
                    {activeSupplier.status === 'rejected' &&
                      'Business Application Declined by Luxuraa Admin'}
                  </p>
                  <p className="text-xs opacity-90">
                    {activeSupplier.status === 'pending_verification'
                      ? `GSTIN ${activeSupplier.gstNumber} and bank settlement details are queued for review. Once Owner Admin accepts your business, you can submit wholesale products immediately.`
                      : 'Contact Luxuraa Admin for business account status details.'}
                  </p>
                </div>
                <span className="text-xs font-medium uppercase tracking-wider px-3 py-1.5 bg-[#FFFBF9] border border-current shrink-0 self-start sm:self-center">
                  {activeSupplier.status === 'pending_verification'
                    ? 'Pending Review'
                    : activeSupplier.status === 'paused'
                      ? 'Paused'
                      : 'Declined'}
                </span>
              </div>
            )}

            {/* Supplier KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-5">
                <p className="text-xs text-[#78523B]">Live Approved Products</p>
                <p className="mt-2 font-display text-3xl font-medium text-[#15803D] tabular-nums">
                  {stats.approvedCount}
                </p>
                <p className="mt-1 text-xs text-[#78523B]">Visible to all Luxuraa resellers</p>
              </div>

              <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-5">
                <p className="text-xs text-[#78523B]">Pending Admin Approval</p>
                <p className="mt-2 font-display text-3xl font-medium text-[#B45309] tabular-nums">
                  {stats.pendingCount}
                </p>
                <p className="mt-1 text-xs text-[#78523B]">Awaiting Admin commission & review</p>
              </div>

              <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-5">
                <p className="text-xs text-[#78523B]">Units Sold by Resellers</p>
                <p className="mt-2 font-display text-3xl font-medium text-[#522B14] tabular-nums">
                  {stats.totalUnitsSold}
                </p>
                <p className="mt-1 text-xs text-[#8C5A2B]">
                  Across {supplierOrderLines.length} prepaid orders
                </p>
              </div>

              <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-5">
                <p className="text-xs text-[#78523B]">Wholesale Payout Earned</p>
                <p className="mt-2 font-display text-3xl font-medium text-[#522B14] tabular-nums">
                  {formatCurrency(stats.totalWholesaleEarned)}
                </p>
                <p className="mt-1 text-xs text-[#15803D] tabular-nums">
                  {formatCurrency(stats.deliveredWholesaleEarned)} unlocked on delivered orders
                </p>
              </div>
            </div>

            {/* 3-Tab Supplier Navigation */}
            <div className="flex items-center gap-6 border-b border-[#E4C8BC] overflow-x-auto">
              {(
                [
                  {id: 'catalog', label: `List Jewellery & My Catalogue (${supplierProducts.length})`},
                  {id: 'orders', label: `Orders & Wholesale Payouts (${supplierOrderLines.length})`},
                  {id: 'profile', label: 'Business Profile & Bank Account'},
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`pb-3.5 text-sm whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    activeTab === tab.id
                      ? 'border-[#8C5A2B] text-[#522B14] font-medium'
                      : 'border-transparent text-[#78523B] hover:text-[#522B14]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* TAB 1: LIST NEW PRODUCT & SUPPLIER CATALOG */}
            {activeTab === 'catalog' && (
              <div className="space-y-8">
                {/* Submit New Product Card */}
                <section className="bg-[#FFFBF9] border border-[#E4C8BC] p-6 lg:p-7 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#EFE0D8]">
                    <div>
                      <p className="text-xs font-medium text-[#8C5A2B]">
                        Direct {activeSupplier.businessType === 'manufacturer' ? 'Factory' : 'Wholesale'} Listing
                      </p>
                      <h2 className="mt-1 font-display text-2xl font-medium text-[#522B14]">
                        Submit Jewellery Piece for Resellers
                      </h2>
                      <p className="mt-1 text-xs text-[#78523B]">
                        Enter your wholesale price in ₹. {BRAND_NAME} Admin reviews the submission,
                        adds Admin commission + packing/delivery, and publishes it to all reseller
                        stores.
                      </p>
                    </div>
                    <span className="text-xs px-3 py-1.5 bg-[#FDF5F2] border border-[#E4C8BC] text-[#522B14]">
                      GSTIN: <strong className="tabular-nums">{activeSupplier.gstNumber}</strong>
                    </span>
                  </div>

                  {prodError && (
                    <div className="p-3 text-xs text-[#7A231E] bg-[#FDECEA] border border-[#E5A9A4]">
                      {prodError}
                    </div>
                  )}
                  {prodFeedback && (
                    <div className="p-3.5 text-xs text-[#522B14] bg-[#F8E6DF] border border-[#B6824B]">
                      {prodFeedback}
                    </div>
                  )}

                  <form onSubmit={handleSubmitProduct} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      <div className="lg:col-span-2">
                        <label htmlFor="sp-name" className="block text-xs text-[#78523B] mb-1.5">
                          Jewellery Name
                        </label>
                        <input
                          id="sp-name"
                          type="text"
                          required
                          value={prodName}
                          onChange={(e) => setProdName(e.target.value)}
                          placeholder="e.g. Royal Kundan Chandbali Earrings"
                          className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                        />
                      </div>
                      <div>
                        <label htmlFor="sp-sku" className="block text-xs text-[#78523B] mb-1.5">
                          Factory / Wholesale SKU
                        </label>
                        <input
                          id="sp-sku"
                          type="text"
                          required
                          value={prodSku}
                          onChange={(e) => setProdSku(e.target.value)}
                          placeholder="JP-ER-804"
                          className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] uppercase"
                        />
                      </div>
                      <div>
                        <label htmlFor="sp-cat" className="block text-xs text-[#78523B] mb-1.5">
                          Category
                        </label>
                        <select
                          id="sp-cat"
                          value={prodCategory}
                          onChange={(e) =>
                            setProdCategory(e.target.value as Exclude<JewelryCategory, 'All'>)
                          }
                          className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                        >
                          <option value="Necklaces">Necklaces</option>
                          <option value="Earrings">Earrings</option>
                          <option value="Bracelets">Bracelets</option>
                          <option value="Rings">Rings</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      <div>
                        <label htmlFor="sp-price" className="block text-xs text-[#78523B] mb-1.5">
                          Your Wholesale Price (₹)
                        </label>
                        <input
                          id="sp-price"
                          type="number"
                          min={50}
                          required
                          value={prodWholesalePrice}
                          onChange={(e) => setProdWholesalePrice(e.target.value)}
                          className="w-full min-h-[40px] px-3 py-2 text-sm font-medium bg-[#FFFDFC] border border-[#DFC1B4] text-[#15803D] tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor="sp-stock" className="block text-xs text-[#78523B] mb-1.5">
                          Ready Stock (Units)
                        </label>
                        <input
                          id="sp-stock"
                          type="number"
                          min={1}
                          required
                          value={prodStock}
                          onChange={(e) => setProdStock(e.target.value)}
                          className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor="sp-lead" className="block text-xs text-[#78523B] mb-1.5">
                          Dispatch Ready (Days)
                        </label>
                        <input
                          id="sp-lead"
                          type="number"
                          min={1}
                          max={14}
                          value={prodLeadDays}
                          onChange={(e) => setProdLeadDays(e.target.value)}
                          className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor="sp-img" className="block text-xs text-[#78523B] mb-1.5">
                          Studio Photo Preset
                        </label>
                        <select
                          id="sp-img"
                          value={prodImagePreset}
                          onChange={(e) => setProdImagePreset(e.target.value)}
                          className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                        >
                          {STUDIO_IMAGE_PRESETS.map((preset) => (
                            <option key={preset.url} value={preset.url}>
                              {preset.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
                      <div className="lg:col-span-6">
                        <label htmlFor="sp-sub" className="block text-xs text-[#78523B] mb-1.5">
                          Short Material & Craft Description
                        </label>
                        <input
                          id="sp-sub"
                          type="text"
                          value={prodSubtitle}
                          onChange={(e) => setProdSubtitle(e.target.value)}
                          placeholder="3.0 µm 18K gold vermeil over brass · hand-set AAA stones"
                          className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                        />
                      </div>
                      <div className="lg:col-span-3">
                        <label className="inline-flex items-center justify-center gap-2 w-full min-h-[40px] px-3 py-2 text-xs border border-[#DFC1B4] bg-[#FDF5F2] text-[#522B14] hover:border-[#8C5A2B] cursor-pointer">
                          <Upload className="w-3.5 h-3.5 text-[#8C5A2B]" />
                          <span className="truncate">
                            {uploadedFileName || 'Or Upload Photo'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handlePhotoUpload}
                            className="sr-only"
                          />
                        </label>
                      </div>
                      <div className="lg:col-span-3">
                        <button
                          type="submit"
                          disabled={activeSupplier.status !== 'active'}
                          className="w-full inline-flex items-center justify-center gap-2 min-h-[40px] px-5 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>
                            {activeSupplier.status === 'active'
                              ? 'Submit for Admin Approval'
                              : 'Awaiting Business Verification'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </form>
                </section>

                {/* Supplier's Listed Products */}
                <div className="bg-[#FFFBF9] border border-[#E4C8BC] overflow-x-auto">
                  <div className="px-6 py-4 border-b border-[#E4C8BC] bg-[#FDF5F2]">
                    <h3 className="text-sm font-medium text-[#522B14]">
                      Products Listed by {activeSupplier.businessName}
                    </h3>
                  </div>

                  {supplierProducts.length === 0 ? (
                    <div className="p-10 text-center space-y-2">
                      <Package className="w-6 h-6 text-[#8C5A2B] mx-auto" />
                      <p className="font-display text-2xl text-[#522B14]">No products listed yet</p>
                      <p className="text-xs text-[#78523B]">
                        Use the form above to submit your first wholesale jewellery piece.
                      </p>
                    </div>
                  ) : (
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-[#E4C8BC] text-xs text-[#78523B]">
                          <th className="py-3 px-6 font-medium">Jewellery Piece</th>
                          <th className="py-3 px-4 font-medium">Category</th>
                          <th className="py-3 px-4 font-medium text-right">Your Wholesale Price</th>
                          <th className="py-3 px-4 font-medium text-center">Ready Stock</th>
                          <th className="py-3 px-6 font-medium text-right">Marketplace Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFE0D8]">
                        {supplierProducts.map((p) => {
                          const status = p.approvalStatus ?? 'approved';
                          return (
                            <tr key={p.id} className="hover:bg-[#FDF5F2]/50">
                              <td className="py-3.5 px-6">
                                <div className="flex items-center gap-3">
                                  <div className="w-12 aspect-square shrink-0 overflow-hidden bg-[#F6E2DA] border border-[#E4C8BC]">
                                    <ResilientImage
                                      src={p.image}
                                      alt={p.imageAlt}
                                      title={p.name}
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="font-medium text-[#522B14] truncate max-w-[230px]">
                                      {p.name}
                                    </p>
                                    <p className="text-xs text-[#78523B] tabular-nums">{p.sku}</p>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3.5 px-4 text-xs text-[#6E4934]">{p.category}</td>
                              <td className="py-3.5 px-4 text-right font-medium text-[#522B14] tabular-nums">
                                {formatCurrency(p.supplier.rawWholesaleCost)}
                              </td>
                              <td className="py-3.5 px-4 text-center">
                                <div className="inline-flex items-center border border-[#DFC1B4] bg-[#FFFDFC]">
                                  <button
                                    type="button"
                                    onClick={() => onAdjustStock(p.id, -1)}
                                    className="w-6 h-7 text-xs text-[#78523B] hover:text-[#522B14] cursor-pointer"
                                  >
                                    −
                                  </button>
                                  <span className="w-9 text-center text-xs tabular-nums text-[#522B14]">
                                    {p.stockCount}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => onAdjustStock(p.id, 1)}
                                    className="w-6 h-7 text-xs text-[#78523B] hover:text-[#522B14] cursor-pointer"
                                  >
                                    +
                                  </button>
                                </div>
                              </td>
                              <td className="py-3.5 px-6 text-right text-xs">
                                {status === 'pending' && (
                                  <span className="inline-flex items-center gap-1.5 text-[#B45309] font-medium">
                                    <Clock className="w-3.5 h-3.5" />
                                    Pending Admin Approval
                                  </span>
                                )}
                                {status === 'rejected' && (
                                  <span className="inline-flex items-center gap-1.5 text-[#7A231E] font-medium">
                                    <XCircle className="w-3.5 h-3.5" />
                                    Declined by Admin
                                  </span>
                                )}
                                {status === 'approved' && (
                                  <span className="inline-flex items-center gap-1.5 text-[#15803D] font-medium">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    {p.active ? 'Live for Resellers' : 'Paused by Admin'}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: ORDERS & WHOLESALE PAYOUTS */}
            {activeTab === 'orders' && (
              <div className="bg-[#FFFBF9] border border-[#E4C8BC] overflow-x-auto">
                <div className="px-6 py-4 border-b border-[#E4C8BC] bg-[#FDF5F2]">
                  <h2 className="text-sm font-medium text-[#522B14]">
                    Orders Containing Your Jewellery & Wholesale Payouts
                  </h2>
                  <p className="text-xs text-[#78523B] mt-0.5">
                    Every prepaid order placed through resellers credits your wholesale price for{' '}
                    {settings.weeklyPayoutDay} bank settlement upon delivery.
                  </p>
                </div>

                {supplierOrderLines.length === 0 ? (
                  <p className="p-8 text-center text-xs text-[#78523B]">
                    No reseller orders for your products yet. Once Admin approves your listings,
                    resellers across India can sell them immediately.
                  </p>
                ) : (
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-[#E4C8BC] text-xs text-[#78523B]">
                        <th className="py-3 px-6 font-medium">Order #</th>
                        <th className="py-3 px-4 font-medium">Jewellery Piece</th>
                        <th className="py-3 px-4 font-medium">Sold Via</th>
                        <th className="py-3 px-4 font-medium text-center">Qty</th>
                        <th className="py-3 px-4 font-medium text-right">Your Wholesale Payout</th>
                        <th className="py-3 px-6 font-medium text-right">Settlement Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE0D8]">
                      {supplierOrderLines.map((line, idx) => (
                        <tr key={`${line.orderId}-${line.sku}-${idx}`}>
                          <td className="py-3.5 px-6 tabular-nums">
                            <p className="font-medium text-[#522B14]">#{line.orderNumber}</p>
                            <p className="text-xs text-[#78523B]">{line.placedAt}</p>
                          </td>
                          <td className="py-3.5 px-4">
                            <p className="font-medium text-[#522B14]">{line.productName}</p>
                            <p className="text-xs text-[#78523B] tabular-nums">{line.sku}</p>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-[#6E4934]">
                            {line.resellerStore}
                          </td>
                          <td className="py-3.5 px-4 text-center tabular-nums text-[#522B14]">
                            {line.quantity}
                          </td>
                          <td className="py-3.5 px-4 text-right font-medium text-[#15803D] tabular-nums">
                            {formatCurrency(line.lineWholesalePayout)}
                          </td>
                          <td className="py-3.5 px-6 text-right text-xs">
                            {line.fulfillmentStatus === 'delivered' ? (
                              <span className="text-[#15803D] font-medium">
                                Delivered · Ready for Bank Payout
                              </span>
                            ) : (
                              <span className="text-[#8C5A2B] capitalize">
                                {line.fulfillmentStatus} · Pending Delivery
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {/* TAB 3: BUSINESS PROFILE & BANK ACCOUNT */}
            {activeTab === 'profile' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 bg-[#FFFBF9] border border-[#E4C8BC] p-6 space-y-4">
                  <div className="flex items-start justify-between pb-3 border-b border-[#EFE0D8]">
                    <div>
                      <p className="text-xs font-medium text-[#8C5A2B] capitalize">
                        Registered {activeSupplier.businessType}
                      </p>
                      <h2 className="mt-1 font-display text-2xl font-medium text-[#522B14]">
                        {activeSupplier.businessName}
                      </h2>
                    </div>
                    <Building2 className="w-5 h-5 text-[#8C5A2B]" />
                  </div>

                  <dl className="space-y-2.5 text-xs">
                    <div className="flex justify-between gap-4">
                      <dt className="text-[#78523B]">Primary Contact</dt>
                      <dd className="font-medium text-[#522B14]">{activeSupplier.contactName}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-[#78523B]">Location</dt>
                      <dd className="text-[#522B14]">{activeSupplier.city}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-[#78523B]">GSTIN / Trade Reg</dt>
                      <dd className="font-medium text-[#522B14] tabular-nums">
                        {activeSupplier.gstNumber}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-[#78523B]">Email & Phone</dt>
                      <dd className="text-[#522B14] text-right">
                        {activeSupplier.email}
                        <span className="block tabular-nums text-[#78523B]">
                          {activeSupplier.phone}
                        </span>
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4 pt-2 border-t border-[#EFE0D8]">
                      <dt className="text-[#78523B]">Account Status</dt>
                      <dd
                        className={`font-medium ${
                          activeSupplier.status === 'active'
                            ? 'text-[#15803D]'
                            : 'text-[#B45309]'
                        }`}
                      >
                        {activeSupplier.status === 'active'
                          ? 'Verified Business Partner'
                          : activeSupplier.status === 'pending_verification'
                            ? 'Pending Admin Verification'
                            : 'Paused'}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="lg:col-span-7 bg-[#FFFBF9] border border-[#E4C8BC] p-6 space-y-5">
                  <div className="flex items-start justify-between pb-3 border-b border-[#EFE0D8]">
                    <div>
                      <p className="text-xs font-medium text-[#8C5A2B]">Wholesale Bank Settlement</p>
                      <h2 className="mt-1 font-display text-2xl font-medium text-[#522B14]">
                        Business Bank Account Details
                      </h2>
                    </div>
                    <Landmark className="w-5 h-5 text-[#8C5A2B]" />
                  </div>

                  <form onSubmit={handleSaveBank} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="sb-holder" className="block text-xs text-[#78523B] mb-1.5">
                          Account Holder / Company Name
                        </label>
                        <input
                          id="sb-holder"
                          type="text"
                          required
                          value={bankHolderDraft}
                          onChange={(e) => setBankHolderDraft(e.target.value)}
                          className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                        />
                      </div>
                      <div>
                        <label htmlFor="sb-bank" className="block text-xs text-[#78523B] mb-1.5">
                          Bank Name
                        </label>
                        <input
                          id="sb-bank"
                          type="text"
                          required
                          value={bankNameDraft}
                          onChange={(e) => setBankNameDraft(e.target.value)}
                          className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                        />
                      </div>
                      <div>
                        <label htmlFor="sb-num" className="block text-xs text-[#78523B] mb-1.5">
                          Account Number
                        </label>
                        <input
                          id="sb-num"
                          type="text"
                          required
                          value={bankNumDraft}
                          onChange={(e) => setBankNumDraft(e.target.value)}
                          className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor="sb-ifsc" className="block text-xs text-[#78523B] mb-1.5">
                          IFSC Code
                        </label>
                        <input
                          id="sb-ifsc"
                          type="text"
                          required
                          value={bankIfscDraft}
                          onChange={(e) => setBankIfscDraft(e.target.value)}
                          className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] uppercase"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 pt-2">
                      {bankSaved ? (
                        <span className="text-xs font-medium text-[#15803D]">
                          Business bank account saved.
                        </span>
                      ) : (
                        <span className="text-xs text-[#78523B]">
                          {BRAND_NAME} Admin settles your wholesale payouts to this account.
                        </span>
                      )}
                      <button
                        type="submit"
                        className="min-h-[42px] px-5 py-2 text-xs font-medium border border-[#5A3118] text-[#522B14] hover:bg-[#5A3118] hover:text-[#FFFBF9] transition-colors cursor-pointer shrink-0"
                      >
                        Save Bank Details
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
