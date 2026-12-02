import {useEffect, useMemo, useState, type FormEvent} from 'react';
import {
  ArrowUpRight,
  Bell,
  BellRing,
  Building2,
  Calculator,
  Check,
  Copy,
  Globe,
  ImageDown,
  Landmark,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  Send,
  Share2,
  Store,
  TrendingUp,
  UserPlus,
  Wallet,
} from 'lucide-react';
import type {
  BankDetails,
  FinishName,
  FulfillmentStatus,
  JewelryPiece,
  PaymentMethod,
  PlatformOrder,
  PlatformSettings,
  ResellerAccount,
  ResellerNotification,
  WithdrawalRequest,
} from '../types';
import {BRAND_NAME} from '../data/catalog';
import {
  buildResellerCalculatorScenarios,
  calculateResellerStoreMetrics,
  calculateUnitSellerMargin,
  computeSellerBalances,
  formatCurrency,
  hasCompleteBankDetails,
  roundCurrency,
  slugifyBoutique,
} from '../utils/finance';
import {
  getNotificationPermission,
  requestNotificationPermission,
  type BrowserNotificationPermission,
} from '../utils/notifications';
import {shareOrDownloadResellerCard} from '../utils/shareCard';
import {ResilientImage} from './ResilientImage';

interface SignedInPartnerInfo {
  id?: string;
  email?: string;
  fullName?: string | null;
}

interface ResellerPortalProps {
  products: JewelryPiece[];
  resellers: ResellerAccount[];
  activeResellerId: string;
  orders: PlatformOrder[];
  withdrawals: WithdrawalRequest[];
  settings: PlatformSettings;
  signedInUser?: SignedInPartnerInfo;
  isAdminView?: boolean;
  onOpenAuth?: (mode?: 'signin' | 'signup') => void;
  onSelectReseller: (resellerId: string) => void;
  onRegisterReseller: (payload: {
    ownerName: string;
    email: string;
    boutiqueName: string;
    slug: string;
    bankDetails: BankDetails;
    customDomain?: string;
  }) => void;
  onUpdateBankDetails: (resellerId: string, bankDetails: BankDetails) => void;
  onUpdateStoreName: (resellerId: string, boutiqueName: string, slug: string) => void;
  onUpdateStoreProfile: (resellerId: string, storeTagline: string, whatsappNumber: string) => void;
  onUpdateCustomDomain: (resellerId: string, customDomain: string) => void;
  onVerifyCustomDomain: (resellerId: string) => void;
  onToggleListing: (resellerId: string, productId: string, retailPrice: number) => void;
  onUpdateListingPrice: (resellerId: string, productId: string, retailPrice: number) => void;
  onPreviewBoutique: (slug: string) => void;
  onRequestWithdrawal: (reseller: ResellerAccount, amount: number) => void;
  notifications?: ResellerNotification[];
  onMarkNotificationRead?: (notificationId: string, resellerId: string) => void;
  onMarkAllNotificationsRead?: (resellerId: string) => void;
  onPlaceManualOrder: (payload: {
    reseller: ResellerAccount;
    piece: JewelryPiece;
    finish: FinishName;
    size: string;
    quantity: number;
    unitRetailPrice: number;
    customerName: string;
    email: string;
    phone: string;
    address: string;
    postalCode: string;
    paymentMethod: PaymentMethod;
  }) => PlatformOrder;
}

type ResellerTab = 'store' | 'orders' | 'withdrawals' | 'manual_order';

const STATUS_META: Record<FulfillmentStatus, {label: string; colorClass: string}> = {
  new: {label: 'New Order · Awaiting Admin Acceptance', colorClass: 'text-[#B45309]'},
  accepted: {label: 'Accepted by Admin', colorClass: 'text-[#8C5A2B]'},
  packed: {label: 'Packed in Blush Box', colorClass: 'text-[#7C3AED]'},
  dispatched: {label: `Shipped by ${BRAND_NAME}`, colorClass: 'text-[#1D4ED8]'},
  delivered: {label: 'Delivered · Commission Unlocked', colorClass: 'text-[#15803D]'},
};

export function ResellerPortal({
  products,
  resellers,
  activeResellerId,
  orders,
  withdrawals,
  settings,
  signedInUser,
  isAdminView = false,
  onOpenAuth,
  onSelectReseller,
  onRegisterReseller,
  onUpdateBankDetails,
  onUpdateStoreName,
  onUpdateStoreProfile,
  onUpdateCustomDomain,
  onVerifyCustomDomain,
  onToggleListing,
  onUpdateListingPrice,
  onPreviewBoutique,
  onRequestWithdrawal,
  notifications = [],
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onPlaceManualOrder,
}: ResellerPortalProps) {
  const [activeTab, setActiveTab] = useState<ResellerTab>('store');
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [copiedType, setCopiedType] = useState<'link' | 'whatsapp' | 'cname' | null>(null);
  const [copiedProductId, setCopiedProductId] = useState<string | null>(null);
  const [storyCardStatus, setStoryCardStatus] = useState<{
    productId: string;
    state: 'busy' | 'ready';
  } | null>(null);
  const [sellingPriceDrafts, setSellingPriceDrafts] = useState<Record<string, string>>({});
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [calcProductId, setCalcProductId] = useState<string>('');
  const [calcTestSellingPrice, setCalcTestSellingPrice] = useState<string>('899');
  const [calcFeedback, setCalcFeedback] = useState<string>('');
  const [showMarginCalculator, setShowMarginCalculator] = useState(false);
  const [notifPermission, setNotifPermission] = useState<BrowserNotificationPermission>(() =>
    getNotificationPermission()
  );
  const [showAlertsPanel, setShowAlertsPanel] = useState(true);

  // Inline store rename, profile & custom domain state
  const [editingStoreName, setEditingStoreName] = useState(false);
  const [storeNameDraft, setStoreNameDraft] = useState('');
  const [showDomainPanel, setShowDomainPanel] = useState(false);
  const [customDomainDraft, setCustomDomainDraft] = useState('');
  const [showProfilePanel, setShowProfilePanel] = useState(false);
  const [taglineDraft, setTaglineDraft] = useState('');
  const [whatsappDraft, setWhatsappDraft] = useState('');

  // Registration form state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regBoutique, setRegBoutique] = useState('');
  const [regCustomDomain, setRegCustomDomain] = useState('');
  const [regHolder, setRegHolder] = useState('');
  const [regBankName, setRegBankName] = useState('');
  const [regAccountNum, setRegAccountNum] = useState('');
  const [regIfsc, setRegIfsc] = useState('');
  const [regAddBankLater, setRegAddBankLater] = useState(false);
  const [regError, setRegError] = useState('');

  // Bank Account update & Weekly Withdrawal state
  const [bankHolderDraft, setBankHolderDraft] = useState('');
  const [bankNameDraft, setBankNameDraft] = useState('');
  const [bankNumberDraft, setBankNumberDraft] = useState('');
  const [bankIfscDraft, setBankIfscDraft] = useState('');
  const [bankSavedNotice, setBankSavedNotice] = useState(false);
  const [withdrawAmountDraft, setWithdrawAmountDraft] = useState('');
  const [withdrawFeedback, setWithdrawFeedback] = useState('');

  // Manual prepaid order state
  const activeCatalog = useMemo(
    () =>
      products.filter(
        (p) => p.active && p.approvalStatus !== 'pending' && p.approvalStatus !== 'rejected'
      ),
    [products]
  );
  const [manualProductId, setManualProductId] = useState<string>(activeCatalog[0]?.id ?? '');
  const [manualFinish, setManualFinish] = useState<FinishName>('Standard');
  const [manualSize, setManualSize] = useState<string>('');
  const [manualQty, setManualQty] = useState<number>(1);
  const [manualSellingPriceDraft, setManualSellingPriceDraft] = useState<string>('');
  const [custName, setCustName] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [custPostal, setCustPostal] = useState('');
  const [custPayment, setCustPayment] = useState<PaymentMethod>('card');
  const [manualFeedback, setManualFeedback] = useState<string>('');

  const signedInEmail = (signedInUser?.email ?? '').trim().toLowerCase();
  const isSignedInPartner = Boolean(signedInEmail);

  const visibleResellers = useMemo(() => {
    if (isAdminView) return resellers;
    if (isSignedInPartner) {
      return resellers.filter(
        (r) =>
          (signedInUser?.id && r.userId === signedInUser.id) ||
          r.email.trim().toLowerCase() === signedInEmail
      );
    }
    return resellers;
  }, [isAdminView, isSignedInPartner, resellers, signedInEmail, signedInUser?.id]);

  const activeReseller = useMemo(() => {
    if (isSignedInPartner && !isAdminView) {
      return (
        visibleResellers.find((r) => r.id === activeResellerId) ??
        visibleResellers[0] ??
        undefined
      );
    }
    return resellers.find((r) => r.id === activeResellerId) ?? resellers[0];
  }, [activeResellerId, isAdminView, isSignedInPartner, resellers, visibleResellers]);

  const needsStoreSetup = isSignedInPartner && !isAdminView && !activeReseller;

  useEffect(() => {
    if (!signedInEmail) return;
    setRegEmail((prev) => prev || signedInEmail);
    const defaultName = (signedInUser?.fullName ?? '').trim() || signedInEmail.split('@')[0];
    if (defaultName) {
      setRegName((prev) => prev || defaultName);
      setRegHolder((prev) => prev || defaultName);
    }
  }, [signedInEmail, signedInUser?.fullName]);

  useEffect(() => {
    if (needsStoreSetup) {
      setShowRegisterModal(true);
    }
  }, [needsStoreSetup]);

  useEffect(() => {
    if (!activeReseller) return;
    setBankHolderDraft(activeReseller.bankDetails.accountHolderName);
    setBankNameDraft(activeReseller.bankDetails.bankName);
    setBankNumberDraft(activeReseller.bankDetails.accountNumber);
    setBankIfscDraft(activeReseller.bankDetails.routingOrIfsc);
    setStoreNameDraft(activeReseller.boutiqueName);
    setCustomDomainDraft(activeReseller.customDomain ?? '');
    setTaglineDraft(activeReseller.storeTagline ?? '');
    setWhatsappDraft(activeReseller.whatsappNumber ?? '');
    setEditingStoreName(false);
    setBankSavedNotice(false);
  }, [activeReseller]);

  const resellerOrders = useMemo(
    () => orders.filter((o) => o.resellerId === activeReseller?.id),
    [orders, activeReseller?.id]
  );

  const resellerWithdrawals = useMemo(
    () => withdrawals.filter((w) => w.resellerId === activeReseller?.id),
    [withdrawals, activeReseller?.id]
  );

  const balances = useMemo(() => {
    if (!activeReseller) {
      return {
        totalEarnedAllOrders: 0,
        pendingDeliveryEarnings: 0,
        unlockedDeliveredEarnings: 0,
        requestedWithdrawals: 0,
        totalPaidOut: 0,
        availableToWithdraw: 0,
      };
    }
    return computeSellerBalances(activeReseller.id, orders, withdrawals);
  }, [activeReseller, orders, withdrawals]);

  const listingMap = useMemo(() => {
    const map = new Map<string, number>();
    activeReseller?.listings.forEach((l) => map.set(l.productId, l.retailPrice));
    return map;
  }, [activeReseller]);

  const filteredCatalog = useMemo(() => {
    if (categoryFilter === 'All') return activeCatalog;
    if (categoryFilter === 'In My Store') {
      return activeCatalog.filter((p) => listingMap.has(p.id));
    }
    return activeCatalog.filter((p) => p.category === categoryFilter);
  }, [activeCatalog, categoryFilter, listingMap]);

  const resellerAlerts = useMemo(() => {
    if (!activeReseller) return [];
    return notifications.filter(
      (n) =>
        n.notifiedResellerIds.length === 0 ||
        n.notifiedResellerIds.includes(activeReseller.id)
    );
  }, [notifications, activeReseller]);

  const unreadAlerts = useMemo(() => {
    if (!activeReseller) return [];
    return resellerAlerts.filter((n) => !n.readByResellerIds.includes(activeReseller.id));
  }, [resellerAlerts, activeReseller]);

  const selectedManualPiece = useMemo(
    () => activeCatalog.find((p) => p.id === manualProductId) ?? activeCatalog[0],
    [activeCatalog, manualProductId]
  );

  const selectedCalcPiece = useMemo(
    () => activeCatalog.find((p) => p.id === calcProductId) ?? activeCatalog[0] ?? null,
    [activeCatalog, calcProductId]
  );

  const calcOfficialPurchasePrice = selectedCalcPiece?.resellerBasePrice ?? 580.06;
  const calcParsedSellingPrice = Number(calcTestSellingPrice) || 0;
  const calcLiveMetrics = calculateResellerStoreMetrics(
    calcParsedSellingPrice,
    calcOfficialPurchasePrice
  );
  const calcComparisonRows = useMemo(
    () => buildResellerCalculatorScenarios(calcOfficialPurchasePrice),
    [calcOfficialPurchasePrice]
  );

  const manualBasePrice = selectedManualPiece?.resellerBasePrice ?? 0;
  const manualDefaultSelling =
    (selectedManualPiece && listingMap.get(selectedManualPiece.id)) ??
    selectedManualPiece?.price ??
    manualBasePrice;
  const manualSellingPrice = roundCurrency(
    manualSellingPriceDraft.trim() !== ''
      ? Math.max(0, Number(manualSellingPriceDraft) || 0)
      : manualDefaultSelling
  );
  const manualUnitCalc = selectedManualPiece
    ? calculateUnitSellerMargin(manualSellingPrice, manualBasePrice)
    : null;

  const cleanBrandPathUrl = activeReseller
    ? `https://${settings.primaryDomain}/${activeReseller.slug}`
    : '';
  const livePreviewUrl = activeReseller
    ? `${window.location.origin}/${activeReseller.slug}`
    : '';
  const primaryDisplayUrl =
    activeReseller?.customDomain && activeReseller.customDomainStatus === 'verified'
      ? `https://${activeReseller.customDomain}`
      : cleanBrandPathUrl;
  const cnameTarget = `shops.${settings.primaryDomain}`;

  const handleCopyLink = () => {
    const linkToCopy =
      activeReseller?.customDomain && activeReseller.customDomainStatus === 'verified'
        ? `https://${activeReseller.customDomain}`
        : livePreviewUrl;
    if (!linkToCopy) return;
    navigator.clipboard?.writeText(linkToCopy).catch(() => {});
    setCopiedType('link');
    window.setTimeout(() => setCopiedType(null), 2200);
  };

  const handleCopyWhatsAppMessage = () => {
    if (!activeReseller || !primaryDisplayUrl) return;
    const deliveryNote =
      settings.standardShippingFee <= 0
        ? 'FREE Pan-India prepaid delivery across all pieces.'
        : settings.freeShippingThreshold > 0
          ? `FREE Pan-India delivery on orders ${formatCurrency(settings.freeShippingThreshold)}+ (prepaid only).`
          : `Pan-India prepaid delivery (${formatCurrency(settings.standardShippingFee)}).`;
    const msg = `Shop my curated jewellery collection at ${activeReseller.boutiqueName}: ${primaryDisplayUrl}\n\n${deliveryNote}`;
    navigator.clipboard?.writeText(msg).catch(() => {});
    setCopiedType('whatsapp');
    window.setTimeout(() => setCopiedType(null), 2400);
  };

  const handleCopyProductWhatsApp = (piece: JewelryPiece, sellingPrice: number) => {
    if (!activeReseller || !primaryDisplayUrl) return;
    const deliveryLine =
      settings.standardShippingFee <= 0
        ? 'Anti-Tarnish Artificial Jewellery · FREE Pan-India Delivery'
        : settings.freeShippingThreshold > 0
          ? `Anti-Tarnish Artificial Jewellery · Free Delivery on Orders ${formatCurrency(settings.freeShippingThreshold)}+`
          : `Anti-Tarnish Artificial Jewellery · Pan-India Prepaid Delivery`;
    const msg = [
      `*${piece.name}* — ${formatCurrency(sellingPrice)}`,
      piece.subtitle,
      deliveryLine,
      `Order directly from ${activeReseller.boutiqueName}: ${primaryDisplayUrl}`,
    ].join('\n');
    navigator.clipboard?.writeText(msg).catch(() => {});
    setCopiedProductId(piece.id);
    window.setTimeout(() => {
      setCopiedProductId((curr) => (curr === piece.id ? null : curr));
    }, 2200);
  };

  const handleShareStoryCard = async (piece: JewelryPiece, sellingPrice: number) => {
    if (!activeReseller || !primaryDisplayUrl) return;
    setStoryCardStatus({productId: piece.id, state: 'busy'});
    const result = await shareOrDownloadResellerCard({
      piece,
      sellingPrice,
      reseller: activeReseller,
      storeUrl: primaryDisplayUrl,
    });
    if (result === 'failed') {
      setStoryCardStatus(null);
      return;
    }
    setStoryCardStatus({productId: piece.id, state: 'ready'});
    window.setTimeout(() => {
      setStoryCardStatus((curr) => (curr?.productId === piece.id ? null : curr));
    }, 2400);
  };

  const handleSaveCustomDomain = (e: FormEvent) => {
    e.preventDefault();
    if (!activeReseller) return;
    onUpdateCustomDomain(activeReseller.id, customDomainDraft);
  };

  const handleSaveStoreProfile = (e: FormEvent) => {
    e.preventDefault();
    if (!activeReseller) return;
    onUpdateStoreProfile(activeReseller.id, taglineDraft.trim(), whatsappDraft.trim());
    setShowProfilePanel(false);
  };

  const handleSaveStoreRename = (e: FormEvent) => {
    e.preventDefault();
    if (!activeReseller) return;
    const trimmed = storeNameDraft.trim();
    if (!trimmed) return;
    const newSlug = slugifyBoutique(trimmed) || activeReseller.slug;
    onUpdateStoreName(activeReseller.id, trimmed, newSlug);
    setEditingStoreName(false);
  };

  const handleRegisterSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!regName.trim() || !regEmail.trim() || !regBoutique.trim()) {
      setRegError('Please fill in your full name, email address, and store name.');
      return;
    }
    if (
      !regAddBankLater &&
      (!regHolder.trim() || !regBankName.trim() || !regAccountNum.trim() || !regIfsc.trim())
    ) {
      setRegError(
        'Please complete bank account details or choose "Add bank account details later".'
      );
      return;
    }
    const baseSlug = slugifyBoutique(regBoutique);
    if (!baseSlug) {
      setRegError('Please choose a valid store name with letters or numbers.');
      return;
    }
    const uniqueSlug = resellers.some((r) => r.slug === baseSlug)
      ? `${baseSlug}-${Math.floor(10 + Math.random() * 89)}`
      : baseSlug;

    onRegisterReseller({
      ownerName: regName.trim(),
      email: regEmail.trim(),
      boutiqueName: regBoutique.trim(),
      slug: uniqueSlug,
      bankDetails: regAddBankLater
        ? {
            accountHolderName: regHolder.trim() || regName.trim(),
            bankName: '',
            accountNumber: '',
            routingOrIfsc: '',
          }
        : {
            accountHolderName: regHolder.trim(),
            bankName: regBankName.trim(),
            accountNumber: regAccountNum.trim(),
            routingOrIfsc: regIfsc.trim().toUpperCase(),
          },
      customDomain: regCustomDomain.trim() || undefined,
    });
    setRegName('');
    setRegEmail('');
    setRegBoutique('');
    setRegCustomDomain('');
    setRegHolder('');
    setRegBankName('');
    setRegAccountNum('');
    setRegIfsc('');
    setRegAddBankLater(false);
    setRegError('');
    setShowRegisterModal(false);
    setActiveTab('store');
  };

  const handleSaveBankDetails = (e: FormEvent) => {
    e.preventDefault();
    if (!activeReseller) return;
    if (
      !bankHolderDraft.trim() ||
      !bankNameDraft.trim() ||
      !bankNumberDraft.trim() ||
      !bankIfscDraft.trim()
    ) {
      return;
    }
    onUpdateBankDetails(activeReseller.id, {
      accountHolderName: bankHolderDraft.trim(),
      bankName: bankNameDraft.trim(),
      accountNumber: bankNumberDraft.trim(),
      routingOrIfsc: bankIfscDraft.trim().toUpperCase(),
    });
    setBankSavedNotice(true);
    window.setTimeout(() => setBankSavedNotice(false), 2400);
  };

  const handleSubmitWithdrawal = (e: FormEvent) => {
    e.preventDefault();
    if (!activeReseller) return;
    if (!hasCompleteBankDetails(activeReseller.bankDetails)) {
      setWithdrawFeedback('Please add your bank account details first so Admin can transfer your payout.');
      return;
    }
    const requested = Number(withdrawAmountDraft);
    if (!Number.isFinite(requested) || requested <= 0) {
      setWithdrawFeedback('Enter a valid withdrawal amount.');
      return;
    }
    if (requested > balances.availableToWithdraw) {
      setWithdrawFeedback(
        `Maximum available to withdraw right now is ${formatCurrency(balances.availableToWithdraw)}.`
      );
      return;
    }
    onRequestWithdrawal(activeReseller, requested);
    setWithdrawAmountDraft('');
    setWithdrawFeedback(
      `Withdrawal of ${formatCurrency(requested)} requested. Admin transfers to ${activeReseller.bankDetails.bankName} ${settings.weeklyPayoutDay}.`
    );
  };

  const handleManualOrderSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!activeReseller || !selectedManualPiece) return;
    if (
      !custName.trim() ||
      !custEmail.trim() ||
      !custPhone.trim() ||
      !custAddress.trim() ||
      !custPostal.trim()
    ) {
      setManualFeedback('Please complete all customer delivery fields.');
      return;
    }
    if (manualSellingPrice < selectedManualPiece.resellerBasePrice) {
      setManualFeedback(
        `Commission cannot be negative. Minimum price is ${formatCurrency(selectedManualPiece.resellerBasePrice)}.`
      );
      return;
    }

    const created = onPlaceManualOrder({
      reseller: activeReseller,
      piece: selectedManualPiece,
      finish: manualFinish,
      size: manualSize || selectedManualPiece.sizes[0],
      quantity: Math.max(1, manualQty),
      unitRetailPrice: manualSellingPrice,
      customerName: custName.trim(),
      email: custEmail.trim(),
      phone: custPhone.trim(),
      address: custAddress.trim(),
      postalCode: custPostal.trim(),
      paymentMethod: custPayment,
    });

    setManualFeedback(
      `Prepaid Order #${created.orderNumber} sent to ${BRAND_NAME} Admin for acceptance & packing. Your commission (${formatCurrency(created.sellerEarnings)}) unlocks on delivery for Monday bank payout.`
    );
    setCustName('');
    setCustEmail('');
    setCustPhone('');
    setCustAddress('');
    setCustPostal('');
  };

  const newOrdersCount = resellerOrders.filter((o) => o.fulfillmentStatus === 'new').length;

  return (
    <main className="flex-1 bg-[#FDF5F2] py-10 lg:py-14">
      <div className="max-w-7xl mx-auto px-6 lg:px-10 space-y-8">
        {/* Top Reseller Header Bar */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-7 border-b border-[#E4C8BC]">
          <div className="flex items-start gap-4">
            {activeReseller?.emblemUrl && (
              <img
                src={activeReseller.emblemUrl}
                alt={`${activeReseller.boutiqueName} emblem`}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-full object-cover border border-[#D4A67C] bg-[#FFFBF9] shrink-0 mt-1"
              />
            )}
            <div>
              <p className="font-display italic text-base text-[#8C5A2B]">
                {BRAND_NAME} Reseller Dashboard · Weekly Bank Payouts ({settings.weeklyPayoutDay})
              </p>
              <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-medium text-[#522B14]">
                {activeReseller ? activeReseller.boutiqueName : 'Open Your Jewellery Store'}
              </h1>
              {activeReseller && (
                <p className="mt-1 text-xs text-[#8C5A2B]">
                  Owner: {activeReseller.ownerName}
                  {activeReseller.managedByAdmin ? ` · Handled by ${BRAND_NAME} Admin` : ''}
                  {' · '}
                  {hasCompleteBankDetails(activeReseller.bankDetails)
                    ? `Bank: ${activeReseller.bankDetails.bankName}`
                    : 'Bank account pending (Add later)'}
                </p>
              )}
              <p className="mt-2 text-sm text-[#6E4934] max-w-2xl">
                Add jewellery to your personal store page, set your own commission, and share your
                link with customers. {BRAND_NAME} collects prepaid payment, accepts, packs & ships,
                and sends your commission to your bank {settings.weeklyPayoutDay.toLowerCase()}.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {onOpenAuth && !isSignedInPartner && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signin')}
                  className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-xs font-medium bg-[#FFFBF9] border border-[#DFC1B4] text-[#522B14] hover:border-[#8C5A2B] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>Partner Login</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup')}
                  className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-xs font-medium bg-[#FFFBF9] border border-[#B6824B] text-[#522B14] hover:bg-[#F8EAE3] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>Partner Sign Up</span>
                </button>
              </>
            )}

            {(isAdminView || visibleResellers.length > 1) && (
              <div className="flex items-center gap-2 bg-[#FFFBF9] border border-[#E0C2B5] px-3 py-1.5">
                <label htmlFor="reseller-switcher" className="text-xs text-[#78523B] whitespace-nowrap">
                  Switch Store:
                </label>
                <select
                  id="reseller-switcher"
                  value={activeReseller?.id ?? ''}
                  onChange={(e) => onSelectReseller(e.target.value)}
                  className="text-xs font-medium text-[#522B14] bg-transparent focus:outline-none cursor-pointer"
                >
                  {visibleResellers.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.boutiqueName}
                      {r.managedByAdmin ? ' (Admin-Handled)' : ''}
                      {r.status === 'pending_approval'
                        ? ' (Pending Approval)'
                        : r.status === 'paused'
                          ? ' (Paused)'
                          : r.status === 'rejected'
                            ? ' (Declined)'
                            : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowRegisterModal((prev) => !prev)}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors whitespace-nowrap cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{showRegisterModal ? 'Close Registration' : '+ Create New Store'}</span>
            </button>
          </div>
        </div>

        {needsStoreSetup && (
          <div className="bg-[#FFFBF9] border border-[#B6824B] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-[#522B14]">
                Signed in as {signedInEmail} — Complete your Reseller Store below
              </p>
              <p className="text-xs text-[#6E4934] mt-0.5">
                Choose your boutique name and optional bank account to generate your personal Luxuraa
                store link.
              </p>
            </div>
            {!showRegisterModal && (
              <button
                type="button"
                onClick={() => setShowRegisterModal(true)}
                className="min-h-[38px] px-4 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors shrink-0 cursor-pointer"
              >
                Open Store Setup
              </button>
            )}
          </div>
        )}

        {/* Fast 1-Step Store Creation & Bank Setup Form */}
        {showRegisterModal && (
          <section className="bg-[#FFFBF9] border-2 border-[#B6824B] p-6 lg:p-8 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#EFE0D8]">
              <div>
                <p className="text-xs font-medium text-[#8C5A2B]">Free Reseller Registration</p>
                <h2 className="mt-1 font-display text-2xl sm:text-3xl font-medium text-[#522B14]">
                  Open Your Own Jewellery Store in 60 Seconds
                </h2>
                <p className="mt-1 text-sm text-[#6E4934]">
                  Choose your custom store name and enter your bank account for weekly Monday
                  commission transfers.
                </p>
              </div>
              {regBoutique.trim() && (
                <div className="bg-[#FDF5F2] border border-[#E4C8BC] px-4 py-2.5 text-xs">
                  <span className="text-[#78523B] block">Your Instant Free Store Link</span>
                  <span className="font-medium text-[#522B14]">
                    {settings.primaryDomain}/{slugifyBoutique(regBoutique) || 'your-store'}
                  </span>
                </div>
              )}
            </div>

            {regError && (
              <div className="p-3 text-xs text-[#7A231E] bg-[#FDECEA] border border-[#E5A9A4]">
                {regError}
              </div>
            )}

            <form onSubmit={handleRegisterSubmit} className="space-y-6">
              <div className="space-y-3">
                <h3 className="text-xs font-medium text-[#522B14] uppercase tracking-wider">
                  1. Your Details, Store Name & Optional Own Domain
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label htmlFor="reg-name" className="block text-xs text-[#78523B] mb-1.5">
                      Your Full Name
                    </label>
                    <input
                      id="reg-name"
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => {
                        setRegName(e.target.value);
                        if (!regHolder) setRegHolder(e.target.value);
                      }}
                      placeholder="Priya Mehta"
                      className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-email" className="block text-xs text-[#78523B] mb-1.5">
                      Email Address
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="priya@mehtajewels.in"
                      className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-boutique" className="block text-xs text-[#78523B] mb-1.5">
                      Your Store Name
                    </label>
                    <input
                      id="reg-boutique"
                      type="text"
                      required
                      value={regBoutique}
                      onChange={(e) => setRegBoutique(e.target.value)}
                      placeholder="Priya Royal Jewels"
                      className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-domain" className="block text-xs text-[#78523B] mb-1.5">
                      Own Domain (Optional)
                    </label>
                    <input
                      id="reg-domain"
                      type="text"
                      value={regCustomDomain}
                      onChange={(e) => setRegCustomDomain(e.target.value)}
                      placeholder="e.g. shop.priyajewels.in"
                      className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3 pt-4 border-t border-[#EFE0D8]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Landmark className="w-4 h-4 text-[#8C5A2B]" aria-hidden="true" />
                    <h3 className="text-xs font-medium text-[#522B14] uppercase tracking-wider">
                      2. Bank Account for Weekly Monday Commission Transfers
                    </h3>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-[#522B14] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={regAddBankLater}
                      onChange={(e) => setRegAddBankLater(e.target.checked)}
                      className="accent-[#5A3118] w-4 h-4"
                    />
                    <span>Bank account will be added later</span>
                  </label>
                </div>
                {regAddBankLater ? (
                  <p className="text-xs text-[#78523B] bg-[#FDF5F2] border border-[#EFE0D8] p-3">
                    Your store can open immediately without bank details. Add your bank account
                    anytime later in the Payouts tab before requesting Monday transfers.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div>
                      <label htmlFor="reg-holder" className="block text-xs text-[#78523B] mb-1.5">
                        Account Holder Name
                      </label>
                      <input
                        id="reg-holder"
                        type="text"
                        required={!regAddBankLater}
                        value={regHolder}
                        onChange={(e) => setRegHolder(e.target.value)}
                        placeholder="Priya Mehta"
                        className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                      />
                    </div>
                    <div>
                      <label htmlFor="reg-bank" className="block text-xs text-[#78523B] mb-1.5">
                        Bank Name
                      </label>
                      <input
                        id="reg-bank"
                        type="text"
                        required={!regAddBankLater}
                        value={regBankName}
                        onChange={(e) => setRegBankName(e.target.value)}
                        placeholder="HDFC Bank / SBI / ICICI"
                        className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                      />
                    </div>
                    <div>
                      <label htmlFor="reg-acc" className="block text-xs text-[#78523B] mb-1.5">
                        Account Number / IBAN
                      </label>
                      <input
                        id="reg-acc"
                        type="text"
                        required={!regAddBankLater}
                        value={regAccountNum}
                        onChange={(e) => setRegAccountNum(e.target.value)}
                        placeholder="50100239847741"
                        className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums focus:outline-none focus:border-[#8C5A2B]"
                      />
                    </div>
                    <div>
                      <label htmlFor="reg-ifsc" className="block text-xs text-[#78523B] mb-1.5">
                        IFSC / Routing / SWIFT
                      </label>
                      <input
                        id="reg-ifsc"
                        type="text"
                        required={!regAddBankLater}
                        value={regIfsc}
                        onChange={(e) => setRegIfsc(e.target.value)}
                        placeholder="HDFC0001245"
                        className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] uppercase focus:outline-none focus:border-[#8C5A2B]"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                <p className="text-xs text-[#78523B]">
                  Free to join · Admin reviews & approves every seller sign-up · Withdraw every
                  Monday
                </p>
                <button
                  type="submit"
                  className="min-h-[46px] px-7 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
                >
                  Submit Store Application for Admin Approval
                </button>
              </div>
            </form>
          </section>
        )}

        {activeReseller && (
          <>
            {activeReseller.status !== 'active' && (
              <div
                className={`p-5 border-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  activeReseller.status === 'rejected'
                    ? 'bg-[#FDECEA] border-[#E5A9A4] text-[#7A231E]'
                    : 'bg-[#FFFBEB] border-[#D4A67C] text-[#522B14]'
                }`}
              >
                <div className="space-y-1">
                  <p className="text-sm font-medium">
                    {activeReseller.status === 'pending_approval' &&
                      'Seller Sign-Up Received · Awaiting Luxuraa Admin Approval'}
                    {activeReseller.status === 'paused' &&
                      'Store Temporarily Paused by Luxuraa Admin'}
                    {activeReseller.status === 'rejected' &&
                      'Seller Sign-Up Declined by Luxuraa Admin'}
                  </p>
                  <p className="text-xs opacity-90">
                    {activeReseller.status === 'pending_approval'
                      ? `Your store link (${cleanBrandPathUrl}) and bank account are saved. Once Owner Admin accepts your application, you can add products and open your live storefront.`
                      : activeReseller.status === 'paused'
                        ? 'Your store is currently hidden from shoppers. Contact Luxuraa Admin to reactivate.'
                        : 'This store application was not approved. Please contact Luxuraa Admin for assistance.'}
                  </p>
                </div>
                <span className="text-xs font-medium uppercase tracking-wider px-3 py-1.5 bg-[#FFFBF9] border border-current shrink-0 self-start sm:self-center">
                  {activeReseller.status === 'pending_approval'
                    ? 'Pending Approval'
                    : activeReseller.status === 'paused'
                      ? 'Paused'
                      : 'Declined'}
                </span>
              </div>
            )}

            {/* Quick Commission Summary Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-5">
                <p className="text-xs text-[#78523B]">My Store Products</p>
                <p className="mt-2 font-display text-3xl font-medium text-[#522B14] tabular-nums">
                  {activeReseller.listings.length}
                  <span className="text-base font-sans text-[#78523B] ml-1.5">
                    / {activeCatalog.length}
                  </span>
                </p>
                <p className="mt-1 text-xs text-[#8C5A2B]">Selected for your shop page</p>
              </div>

              <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-5">
                <p className="text-xs text-[#78523B]">Available to Withdraw ({settings.weeklyPayoutDay})</p>
                <p className="mt-2 font-display text-3xl font-medium text-[#15803D] tabular-nums">
                  {formatCurrency(balances.availableToWithdraw)}
                </p>
                <p className="mt-1 text-xs text-[#78523B]">Unlocked from delivered orders</p>
              </div>

              <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-5">
                <p className="text-xs text-[#78523B]">Pending Delivery Commission</p>
                <p className="mt-2 font-display text-3xl font-medium text-[#522B14] tabular-nums">
                  {formatCurrency(balances.pendingDeliveryEarnings)}
                </p>
                <p className="mt-1 text-xs text-[#78523B]">Unlocks when customer receives parcel</p>
              </div>

              <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-5">
                <p className="text-xs text-[#78523B]">Total Paid to Your Bank</p>
                <p className="mt-2 font-display text-3xl font-medium text-[#522B14] tabular-nums">
                  {formatCurrency(balances.totalPaidOut)}
                </p>
                <p className="mt-1 text-xs text-[#78523B] truncate">
                  {hasCompleteBankDetails(activeReseller.bankDetails)
                    ? activeReseller.bankDetails.bankName
                    : 'Bank account pending (Add later)'}
                </p>
              </div>
            </div>

            {/* Partner Milestone Tier Progress */}
            {(() => {
              const deliveredCount = resellerOrders.filter(
                (o) => o.fulfillmentStatus === 'delivered'
              ).length;
              const currentTier =
                deliveredCount >= 50
                  ? 'Atelier Elite'
                  : deliveredCount >= 25
                    ? 'Gold Partner'
                    : deliveredCount >= 10
                      ? 'Silver Partner'
                      : 'Starter Boutique';
              const nextGoal =
                deliveredCount >= 50 ? 50 : deliveredCount >= 25 ? 50 : deliveredCount >= 10 ? 25 : 10;
              const nextTierName =
                deliveredCount >= 50
                  ? 'Atelier Elite Unlocked'
                  : deliveredCount >= 25
                    ? 'Atelier Elite (50 orders)'
                    : deliveredCount >= 10
                      ? 'Gold Partner (25 orders)'
                      : 'Silver Partner (10 orders)';
              const pct = Math.min(100, Math.round((deliveredCount / nextGoal) * 100));
              return (
                <div className="bg-[#FFFBF9] border border-[#E4C8BC] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <span className="font-medium text-[#522B14]">
                        Partner Tier: {currentTier}
                      </span>
                      <span aria-hidden="true" className="text-[#D4A67C]">·</span>
                      <span className="text-[#78523B] tabular-nums">
                        {deliveredCount} delivered order{deliveredCount === 1 ? '' : 's'}
                      </span>
                      <span aria-hidden="true" className="text-[#D4A67C]">·</span>
                      <span className="text-[#8C5A2B]">
                        {deliveredCount >= 50
                          ? 'Top-tier priority dispatch & new launch previews active'
                          : `Next milestone: ${nextTierName}`}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-[#EFE0D8] overflow-hidden">
                      <div
                        className="h-full bg-[#8C5A2B] transition-all duration-300"
                        style={{width: `${pct}%`}}
                      />
                    </div>
                  </div>
                  <span className="text-xs font-medium text-[#8C5A2B] tabular-nums shrink-0">
                    {deliveredCount}/{nextGoal} orders
                  </span>
                </div>
              );
            })()}

            {/* Shareable Store Link & Custom Domain Card */}
            <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-5 lg:p-6 space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <div className="space-y-2 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8C5A2B]">
                      <Store className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Your Store Web Address</span>
                    </span>
                    {!editingStoreName && (
                      <button
                        type="button"
                        onClick={() => setEditingStoreName(true)}
                        className="inline-flex items-center gap-1 text-xs text-[#78523B] hover:text-[#522B14] underline cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" aria-hidden="true" />
                        <span>Rename Store / URL</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setShowDomainPanel((prev) => !prev);
                        setShowProfilePanel(false);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#8C5A2B] hover:text-[#522B14] underline cursor-pointer"
                    >
                      <Globe className="w-3 h-3" aria-hidden="true" />
                      <span>
                        {activeReseller.customDomain
                          ? showDomainPanel
                            ? 'Hide Domain Settings'
                            : `Custom Domain (${activeReseller.customDomainStatus === 'verified' ? 'Connected' : 'Pending DNS'})`
                          : showDomainPanel
                            ? 'Hide Domain Setup'
                            : '+ Connect Your Own Domain'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowProfilePanel((prev) => !prev);
                        setShowDomainPanel(false);
                      }}
                      className="inline-flex items-center gap-1 text-xs text-[#78523B] hover:text-[#522B14] underline cursor-pointer"
                    >
                      <MessageCircle className="w-3 h-3" aria-hidden="true" />
                      <span>
                        {showProfilePanel ? 'Hide Bio & WhatsApp' : 'Store Bio & WhatsApp'}
                      </span>
                    </button>
                  </div>

                  {editingStoreName ? (
                    <form onSubmit={handleSaveStoreRename} className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={storeNameDraft}
                        onChange={(e) => setStoreNameDraft(e.target.value)}
                        required
                        className="min-h-[38px] px-3 py-1.5 text-sm bg-[#FFFDFC] border border-[#B6824B] text-[#522B14] w-64 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="min-h-[38px] px-4 py-1.5 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer"
                      >
                        Save Name
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStoreNameDraft(activeReseller.boutiqueName);
                          setEditingStoreName(false);
                        }}
                        className="min-h-[38px] px-3 py-1.5 text-xs text-[#78523B] hover:text-[#522B14] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="text-sm font-medium text-[#522B14] truncate bg-[#FDF5F2] border border-[#EFE0D8] px-3.5 py-2">
                        {cleanBrandPathUrl}
                      </p>
                      {activeReseller.customDomain && (
                        <span
                          className={`text-xs px-3 py-2 border ${
                            activeReseller.customDomainStatus === 'verified'
                              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D] font-medium'
                              : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                          }`}
                        >
                          {activeReseller.customDomainStatus === 'verified'
                            ? `Custom Domain Live: https://${activeReseller.customDomain}`
                            : `Pending DNS: ${activeReseller.customDomain}`}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 text-xs font-medium border border-[#DFC1B4] bg-[#FDF5F2] text-[#522B14] hover:border-[#8C5A2B] transition-colors cursor-pointer"
                  >
                    {copiedType === 'link' ? (
                      <Check className="w-3.5 h-3.5 text-[#15803D]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedType === 'link' ? 'Link Copied' : 'Copy Store Link'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyWhatsAppMessage}
                    className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 text-xs font-medium border border-[#DFC1B4] bg-[#FFFBF9] text-[#522B14] hover:border-[#8C5A2B] transition-colors cursor-pointer"
                  >
                    {copiedType === 'whatsapp' ? (
                      <Check className="w-3.5 h-3.5 text-[#15803D]" />
                    ) : (
                      <Share2 className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {copiedType === 'whatsapp' ? 'Share Text Copied' : 'Copy Share Message'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={activeReseller.status !== 'active'}
                    onClick={() => onPreviewBoutique(activeReseller.slug)}
                    className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <span>
                      {activeReseller.status === 'active'
                        ? 'Open My Store Page'
                        : 'Awaiting Approval'}
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Optional Custom Domain & DNS Setup Panel */}
              {showDomainPanel && (
                <div className="pt-5 border-t border-[#EFE0D8] grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <form onSubmit={handleSaveCustomDomain} className="lg:col-span-6 space-y-3">
                    <div>
                      <p className="text-xs font-medium text-[#522B14]">
                        Connect Your Own Domain (GoDaddy, Hostinger, Namecheap, etc.)
                      </p>
                      <p className="text-xs text-[#78523B] mt-0.5">
                        Your free link <strong>{cleanBrandPathUrl}</strong> always stays active.
                        Add your own domain below if you want customers to shop at your brand URL.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={customDomainDraft}
                        onChange={(e) => setCustomDomainDraft(e.target.value)}
                        placeholder="shop.yourbrand.in"
                        className="flex-1 min-w-[200px] min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                      />
                      <button
                        type="submit"
                        className="min-h-[40px] px-4 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer"
                      >
                        Save Domain
                      </button>
                      {activeReseller.customDomain && (
                        <button
                          type="button"
                          onClick={() => {
                            setCustomDomainDraft('');
                            onUpdateCustomDomain(activeReseller.id, '');
                          }}
                          className="min-h-[40px] px-3 py-2 text-xs text-[#7A231E] hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </form>

                  <div className="lg:col-span-6 bg-[#FDF5F2] border border-[#E4C8BC] p-4 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#522B14]">
                        DNS Record to Add at Your Domain Registrar
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(cnameTarget).catch(() => {});
                          setCopiedType('cname');
                          window.setTimeout(() => setCopiedType(null), 2000);
                        }}
                        className="text-[#8C5A2B] hover:text-[#522B14] underline cursor-pointer"
                      >
                        {copiedType === 'cname' ? 'Target Copied' : 'Copy Target'}
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2 bg-[#FFFBF9] border border-[#EFE0D8] p-2.5 text-[11px] tabular-nums">
                      <div>
                        <span className="text-[#78523B] block">Type</span>
                        <strong className="text-[#522B14]">CNAME</strong>
                      </div>
                      <div>
                        <span className="text-[#78523B] block">Host / Name</span>
                        <strong className="text-[#522B14]">
                          {activeReseller.customDomain &&
                          activeReseller.customDomain.split('.').length > 2
                            ? activeReseller.customDomain.split('.')[0]
                            : 'www / @'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-[#78523B] block">Points To</span>
                        <strong className="text-[#522B14]">{cnameTarget}</strong>
                      </div>
                    </div>

                    {activeReseller.customDomain &&
                      activeReseller.customDomainStatus === 'pending_dns' && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="text-[#B45309]">
                            Waiting for CNAME propagation on {activeReseller.customDomain}
                          </span>
                          <button
                            type="button"
                            onClick={() => onVerifyCustomDomain(activeReseller.id)}
                            className="px-3 py-1.5 text-xs font-medium bg-[#15803D] text-white hover:bg-[#166534] cursor-pointer"
                          >
                            Verify DNS Connection
                          </button>
                        </div>
                      )}
                  </div>
                </div>
              )}

              {/* Store Bio & Customer WhatsApp Number Panel */}
              {showProfilePanel && (
                <form
                  onSubmit={handleSaveStoreProfile}
                  className="pt-5 border-t border-[#EFE0D8] grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
                >
                  <div className="md:col-span-6">
                    <label htmlFor="store-tagline" className="block text-xs text-[#78523B] mb-1.5">
                      Store Tagline (Shown on Your Storefront Banner)
                    </label>
                    <input
                      id="store-tagline"
                      type="text"
                      value={taglineDraft}
                      onChange={(e) => setTaglineDraft(e.target.value)}
                      placeholder="Bridal & festive artificial jewellery curated in Mumbai"
                      className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <label htmlFor="store-wa" className="block text-xs text-[#78523B] mb-1.5">
                      Customer WhatsApp Support Number
                    </label>
                    <input
                      id="store-wa"
                      type="tel"
                      value={whatsappDraft}
                      onChange={(e) => setWhatsappDraft(e.target.value)}
                      placeholder="+91 98204 51120"
                      className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <button
                      type="submit"
                      className="w-full min-h-[40px] px-4 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer"
                    >
                      Save Profile
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* New Jewellery Notifications from Admin */}
            <section
              aria-label="New Jewellery Notifications"
              className={`bg-[#FFFBF9] border p-4 sm:p-5 space-y-3 ${
                unreadAlerts.length > 0 ? 'border-[#B6824B]' : 'border-[#E4C8BC]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  {unreadAlerts.length > 0 ? (
                    <BellRing className="w-4 h-4 text-[#8C5A2B]" aria-hidden="true" />
                  ) : (
                    <Bell className="w-4 h-4 text-[#8C5A2B]" aria-hidden="true" />
                  )}
                  <div>
                    <p className="text-xs font-semibold text-[#522B14]">
                      New Jewellery Alerts{' '}
                      {unreadAlerts.length > 0 && (
                        <span className="ml-1.5 px-2 py-0.5 text-[11px] bg-[#5A3118] text-[#FFFBF9]">
                          {unreadAlerts.length} New
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-[#78523B]">
                      {unreadAlerts.length > 0
                        ? `Owner Admin uploaded ${unreadAlerts.length} new piece${unreadAlerts.length === 1 ? '' : 's'} ready to add to ${activeReseller.boutiqueName}.`
                        : 'Get notified instantly whenever Luxuraa Admin uploads new jewellery.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {notifPermission !== 'unsupported' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const result = await requestNotificationPermission();
                        setNotifPermission(result);
                      }}
                      className={`min-h-[34px] px-3 py-1.5 text-xs font-medium border cursor-pointer ${
                        notifPermission === 'granted'
                          ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                          : 'border-[#DFC1B4] bg-[#FDF5F2] text-[#522B14] hover:border-[#8C5A2B]'
                      }`}
                    >
                      {notifPermission === 'granted'
                        ? 'Browser Alerts Active'
                        : notifPermission === 'denied'
                          ? 'Alerts Blocked in Browser'
                          : 'Enable Browser Alerts'}
                    </button>
                  )}
                  {unreadAlerts.length > 0 && onMarkAllNotificationsRead && (
                    <button
                      type="button"
                      onClick={() => onMarkAllNotificationsRead(activeReseller.id)}
                      className="min-h-[34px] px-3 py-1.5 text-xs text-[#78523B] hover:text-[#522B14] underline cursor-pointer"
                    >
                      Mark All Read
                    </button>
                  )}
                  {resellerAlerts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAlertsPanel((prev) => !prev)}
                      className="min-h-[34px] px-3 py-1.5 text-xs border border-[#DFC1B4] text-[#522B14] hover:border-[#8C5A2B] cursor-pointer"
                    >
                      {showAlertsPanel ? 'Hide Alerts' : `Show Alerts (${resellerAlerts.length})`}
                    </button>
                  )}
                </div>
              </div>

              {showAlertsPanel && unreadAlerts.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[#EFE0D8]">
                  {unreadAlerts.slice(0, 4).map((alert) => {
                    const isAdded = listingMap.has(alert.productId);
                    const quickSellingPrice =
                      alert.suggestedRetail > alert.resellerBasePrice
                        ? alert.suggestedRetail
                        : roundCurrency(alert.resellerBasePrice + 150);
                    return (
                      <div
                        key={alert.id}
                        className="flex items-center justify-between gap-3 bg-[#FDF5F2] border border-[#E4C8BC] p-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-12 h-12 shrink-0 overflow-hidden bg-[#F6E2DA] border border-[#DFC1B4]">
                            <ResilientImage
                              src={alert.image}
                              alt={alert.productName}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[11px] text-[#8C5A2B]">
                              New · {alert.category} · {alert.sku}
                            </p>
                            <p className="text-xs font-medium text-[#522B14] truncate">
                              {alert.productName}
                            </p>
                            <p className="text-[11px] text-[#6E4934] tabular-nums">
                              Luxuraa Price: {formatCurrency(alert.resellerBasePrice)} · {alert.createdAt}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isAdded ? (
                            <span className="px-2.5 py-1 text-[11px] font-medium bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D]">
                              In My Store
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                onToggleListing(activeReseller.id, alert.productId, quickSellingPrice);
                                onMarkNotificationRead?.(alert.id, activeReseller.id);
                              }}
                              className="px-2.5 py-1.5 text-[11px] font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer whitespace-nowrap"
                            >
                              + Add to Store
                            </button>
                          )}
                          {onMarkNotificationRead && (
                            <button
                              type="button"
                              onClick={() => onMarkNotificationRead(alert.id, activeReseller.id)}
                              aria-label={`Dismiss ${alert.productName} alert`}
                              className="text-[11px] text-[#78523B] hover:text-[#522B14] underline cursor-pointer"
                            >
                              Dismiss
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Clean 4-Tab Dashboard Navigation */}
            <div className="flex items-center gap-6 border-b border-[#E4C8BC] overflow-x-auto">
              {(
                [
                  {
                    id: 'store',
                    label: `Add Products & Set Commission (${activeReseller.listings.length})`,
                  },
                  {
                    id: 'orders',
                    label:
                      newOrdersCount > 0
                        ? `Orders & Live Status (${resellerOrders.length} · ${newOrdersCount} New)`
                        : `Orders & Live Status (${resellerOrders.length})`,
                  },
                  {
                    id: 'withdrawals',
                    label: `Commission & Bank Payouts (${formatCurrency(balances.availableToWithdraw)})`,
                  },
                  {id: 'manual_order', label: 'Place Prepaid Client Order'},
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

            {/* TAB 1: SIMPLE 3-STEP RESELLER PRICING & ADD TO STORE */}
            {activeTab === 'store' && (
              <div className="space-y-6">
                {/* Clear 3-Step Rule Strip + Margin Calculator Toggle */}
                <div className="bg-[#FFFBF9] border border-[#E4C8BC] px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="text-xs text-[#522B14] space-y-1">
                    <p className="font-medium">
                      Simple 3-Step Reselling: 1. Luxuraa Price already includes delivery &amp;
                      packing → 2. Add Your Margin (+₹) → 3. Add to Your Store
                    </p>
                    <p className="text-[#78523B]">
                      {settings.standardShippingFee > 0 && settings.freeShippingThreshold > 0
                        ? `Customers get FREE Pan-India delivery on orders ${formatCurrency(settings.freeShippingThreshold)}+ (${formatCurrency(settings.standardShippingFee)} below ${formatCurrency(settings.freeShippingThreshold)}) — your margin is never reduced.`
                        : 'Your profit goes straight to your bank every Monday after delivery.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMarginCalculator((prev) => !prev)}
                    className="inline-flex items-center gap-2 min-h-[38px] px-4 py-2 text-xs font-medium border border-[#DFC1B4] bg-[#FDF5F2] text-[#522B14] hover:border-[#8C5A2B] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Calculator className="w-3.5 h-3.5 text-[#8C5A2B]" aria-hidden="true" />
                    <span>
                      {showMarginCalculator ? 'Hide Margin Calculator' : 'Open Margin Calculator'}
                    </span>
                  </button>
                </div>

                {/* Collapsible Interactive Margin & Profit Calculator */}
                {showMarginCalculator && (
                <section
                  aria-label="Reseller Markup Calculator"
                  className="bg-[#FFFBF9] border border-[#B6824B] p-5 lg:p-6 space-y-5"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#EFE0D8]">
                    <div>
                      <div className="flex items-center gap-2 text-[#8C5A2B]">
                        <Calculator className="w-4 h-4" aria-hidden="true" />
                        <span className="text-xs font-medium uppercase tracking-wider">
                          Reseller Margin Calculator
                        </span>
                      </div>
                      <h2 className="mt-1 font-display text-2xl font-medium text-[#522B14]">
                        Test Your Margin &amp; Save Selling Price
                      </h2>
                      <p className="text-xs text-[#78523B] mt-1">
                        Luxuraa Price includes delivery &amp; packing — enter any margin (+₹) or
                        selling price you want.
                      </p>
                    </div>

                    {activeCatalog.length > 0 && (
                      <div className="min-w-[240px]">
                        <label
                          htmlFor="calc-product-select"
                          className="block text-[11px] text-[#78523B] mb-1"
                        >
                          Calculate for Product
                        </label>
                        <select
                          id="calc-product-select"
                          value={selectedCalcPiece?.id ?? ''}
                          onChange={(e) => {
                            const next = activeCatalog.find((p) => p.id === e.target.value);
                            setCalcProductId(e.target.value);
                            setCalcFeedback('');
                            if (next) {
                              const existingOrSuggested =
                                listingMap.get(next.id) ??
                                (next.price > next.resellerBasePrice
                                  ? next.price
                                  : roundCurrency(next.resellerBasePrice + 250));
                              setCalcTestSellingPrice(String(existingOrSuggested));
                            }
                          }}
                          className="w-full min-h-[38px] px-3 text-xs bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                        >
                          {activeCatalog.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} (Luxuraa Price {formatCurrency(p.resellerBasePrice)})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <div className="lg:col-span-6 space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="bg-[#FDF5F2] border border-[#E4C8BC] p-3.5">
                          <span className="text-[11px] text-[#78523B] block">
                            Luxuraa Price (Inc. Deliv &amp; Pack)
                          </span>
                          <span className="mt-1 block font-display text-2xl font-medium text-[#522B14] tabular-nums">
                            {formatCurrency(calcOfficialPurchasePrice)}
                          </span>
                        </div>

                        <div className="bg-[#FFFDFC] border border-[#DFC1B4] p-3.5">
                          <label
                            htmlFor="calc-markup-rupees"
                            className="text-[11px] text-[#78523B] block mb-1"
                          >
                            Add Your Margin (+₹)
                          </label>
                          <input
                            id="calc-markup-rupees"
                            type="number"
                            min={0}
                            step="1"
                            value={roundCurrency(
                              Math.max(0, calcParsedSellingPrice - calcOfficialPurchasePrice)
                            )}
                            onChange={(e) => {
                              const markupAmt = Math.max(0, Number(e.target.value) || 0);
                              setCalcTestSellingPrice(
                                String(roundCurrency(calcOfficialPurchasePrice + markupAmt))
                              );
                              setCalcFeedback('');
                            }}
                            className="w-full min-h-[38px] px-2.5 text-lg font-medium bg-[#FFFBF9] border border-[#DFC1B4] text-[#15803D] tabular-nums focus:outline-none focus:border-[#8C5A2B]"
                          />
                        </div>

                        <div className="bg-[#FFFDFC] border border-[#B6824B] p-3.5">
                          <label
                            htmlFor="calc-selling-price"
                            className="text-[11px] text-[#78523B] block mb-1"
                          >
                            Customer Selling Price (₹)
                          </label>
                          <input
                            id="calc-selling-price"
                            type="number"
                            min={0}
                            step="0.01"
                            value={calcTestSellingPrice}
                            onChange={(e) => {
                              setCalcTestSellingPrice(e.target.value);
                              setCalcFeedback('');
                            }}
                            className="w-full min-h-[38px] px-2.5 text-lg font-medium bg-[#FFFBF9] border border-[#DFC1B4] text-[#522B14] tabular-nums focus:outline-none focus:border-[#8C5A2B]"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-[11px] text-[#78523B]">Quick Markup:</span>
                        {[150, 250, 350, 500].map((markupAmt) => (
                          <button
                            key={markupAmt}
                            type="button"
                            onClick={() => {
                              setCalcTestSellingPrice(
                                String(roundCurrency(calcOfficialPurchasePrice + markupAmt))
                              );
                              setCalcFeedback('');
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium border border-[#DFC1B4] bg-[#FDF5F2] text-[#522B14] hover:border-[#8C5A2B] cursor-pointer tabular-nums"
                          >
                            +₹{markupAmt}
                          </button>
                        ))}
                        {selectedCalcPiece &&
                          selectedCalcPiece.price > calcOfficialPurchasePrice && (
                            <button
                              type="button"
                              onClick={() => {
                                setCalcTestSellingPrice(String(selectedCalcPiece.price));
                                setCalcFeedback('');
                              }}
                              className="px-2.5 py-1 text-[11px] font-medium text-[#8C5A2B] underline underline-offset-2 hover:text-[#522B14] cursor-pointer tabular-nums"
                            >
                              Suggested ({formatCurrency(selectedCalcPiece.price)})
                            </button>
                          )}
                      </div>

                      <div className="grid grid-cols-2 gap-4 bg-[#FDF5F2] border border-[#E4C8BC] p-4 tabular-nums">
                        <div>
                          <span className="text-[11px] text-[#78523B] block">
                            Your Net Profit
                          </span>
                          <span
                            className={`mt-0.5 block font-display text-2xl font-medium ${
                              calcLiveMetrics.resellerEarnings < 0
                                ? 'text-[#7A231E]'
                                : 'text-[#15803D]'
                            }`}
                          >
                            {calcLiveMetrics.resellerEarnings >= 0 ? '+' : ''}
                            {formatCurrency(calcLiveMetrics.resellerEarnings)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[#78523B] block">
                            Profit Margin
                          </span>
                          <span className="mt-0.5 flex items-center gap-1.5 font-display text-2xl font-medium text-[#522B14]">
                            <TrendingUp className="w-4 h-4 text-[#8C5A2B]" aria-hidden="true" />
                            {calcLiveMetrics.marginPercent.toFixed(2)}%
                          </span>
                        </div>
                      </div>

                      {calcLiveMetrics.sellingPrice < calcOfficialPurchasePrice && (
                        <p className="text-xs text-[#7A231E] bg-[#FDECEA] border border-[#E5A9A4] px-3 py-2">
                          Selling price must be at least Luxuraa Price (
                          {formatCurrency(calcOfficialPurchasePrice)}) before saving to your store.
                        </p>
                      )}

                      {selectedCalcPiece && (
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <button
                            type="button"
                            disabled={
                              activeReseller.status !== 'active' ||
                              calcLiveMetrics.sellingPrice < selectedCalcPiece.resellerBasePrice
                            }
                            onClick={() => {
                              const cleanPrice = roundCurrency(calcLiveMetrics.sellingPrice);
                              setSellingPriceDrafts((prev) => ({
                                ...prev,
                                [selectedCalcPiece.id]: String(cleanPrice),
                              }));
                              onUpdateListingPrice(
                                activeReseller.id,
                                selectedCalcPiece.id,
                                cleanPrice
                              );
                              setCalcFeedback(
                                `Saved ${formatCurrency(cleanPrice)} for ${selectedCalcPiece.name} in ${activeReseller.boutiqueName}.`
                              );
                            }}
                            className="inline-flex items-center gap-2 min-h-[40px] px-5 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Save My Selling Price to Store</span>
                          </button>
                          {calcFeedback && (
                            <span className="text-xs text-[#15803D] font-medium">
                              {calcFeedback}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="lg:col-span-6 bg-[#FDF5F2] border border-[#E4C8BC] overflow-hidden">
                      <div className="px-4 py-2.5 border-b border-[#E4C8BC] flex items-center justify-between">
                        <span className="text-xs font-medium text-[#522B14]">
                          Quick Markup vs. Selling Price Guide
                        </span>
                        <span className="text-[11px] text-[#78523B]">Click any row to apply</span>
                      </div>
                      <table className="w-full text-left text-xs tabular-nums">
                        <thead>
                          <tr className="border-b border-[#EFE0D8] text-[#78523B]">
                            <th className="py-2 px-4 font-medium">Your Markup (+₹)</th>
                            <th className="py-2 px-4 font-medium text-right">Selling Price</th>
                            <th className="py-2 px-4 font-medium text-right">Profit Margin</th>
                            <th className="py-2 px-3 font-medium text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFE0D8]">
                          {calcComparisonRows.map((row) => (
                            <tr
                              key={row.sellingPrice}
                              className={`hover:bg-[#FFFBF9] ${
                                Math.abs(calcLiveMetrics.sellingPrice - row.sellingPrice) < 0.01
                                  ? 'bg-[#FFFBF9]'
                                  : ''
                              }`}
                            >
                              <td className="py-2.5 px-4 font-medium text-[#15803D]">
                                +{formatCurrency(row.resellerEarnings)}
                              </td>
                              <td className="py-2.5 px-4 text-right font-medium text-[#522B14]">
                                {formatCurrency(row.sellingPrice)}
                              </td>
                              <td className="py-2.5 px-4 text-right text-[#6E4934]">
                                {row.marginPercent.toFixed(2)}%
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCalcTestSellingPrice(String(row.sellingPrice));
                                    setCalcFeedback('');
                                  }}
                                  className="text-[11px] font-medium text-[#8C5A2B] hover:text-[#522B14] underline cursor-pointer"
                                >
                                  Use
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </section>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-2xl font-medium text-[#522B14]">
                      Pick Jewellery for {activeReseller.boutiqueName}
                    </h2>
                    <p className="text-xs text-[#78523B] mt-1">
                      Delivery &amp; packing are already included in every Luxuraa Price. Enter your
                      margin (+₹) or selling price and click “Add to My Store”.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {['All', 'In My Store', 'Necklaces', 'Earrings', 'Bracelets', 'Rings'].map(
                      (cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategoryFilter(cat)}
                          className={`min-h-[34px] px-3 py-1 border transition-colors cursor-pointer ${
                            categoryFilter === cat
                              ? 'border-[#8C5A2B] bg-[#5A3118] text-[#FFFBF9]'
                              : 'border-[#DFC1B4] bg-[#FFFBF9] text-[#78523B] hover:text-[#522B14]'
                          }`}
                        >
                          {cat}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {filteredCatalog.length === 0 ? (
                  <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-10 text-center space-y-2">
                    <p className="font-display text-2xl text-[#522B14]">
                      No approved Luxuraa pieces available in this view yet
                    </p>
                    <p className="text-xs text-[#78523B]">
                      Once Luxuraa Admin publishes jewellery items, they will appear here with their
                      All-Inclusive Luxuraa Price ready for your markup.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    {filteredCatalog.map((piece) => {
                      const isListed = listingMap.has(piece.id);
                      const savedRetailPrice =
                        listingMap.get(piece.id) ??
                        (piece.price > piece.resellerBasePrice
                          ? piece.price
                          : roundCurrency(piece.resellerBasePrice + 250));
                      const draftStr = sellingPriceDrafts[piece.id] ?? String(savedRetailPrice);
                      const parsedSelling = roundCurrency(Math.max(0, Number(draftStr) || 0));
                      const metrics = calculateResellerStoreMetrics(
                        parsedSelling,
                        piece.resellerBasePrice
                      );
                      const currentMarkup = roundCurrency(
                        Math.max(0, parsedSelling - piece.resellerBasePrice)
                      );
                      const isValidSelling = parsedSelling >= piece.resellerBasePrice;
                      const hasUnsavedPriceChange =
                        isListed && Math.abs(parsedSelling - savedRetailPrice) > 0.005;

                      return (
                        <div
                          key={piece.id}
                          className={`bg-[#FFFBF9] border p-5 flex flex-col justify-between gap-4 transition-colors ${
                            isListed ? 'border-[#B6824B]' : 'border-[#E4C8BC]'
                          }`}
                        >
                          <div className="flex gap-4">
                            <div className="w-24 aspect-square shrink-0 overflow-hidden bg-[#F6E2DA] border border-[#E4C8BC]">
                              <ResilientImage
                                src={piece.image}
                                alt={piece.imageAlt}
                                title={piece.name}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p className="text-[11px] text-[#8C5A2B]">
                                    {piece.category} · {piece.sku}
                                  </p>
                                  <h3 className="font-display text-xl font-medium text-[#522B14] leading-snug">
                                    {piece.name}
                                  </h3>
                                </div>
                                <span
                                  className={`text-[11px] font-medium px-2 py-0.5 shrink-0 ${
                                    isListed
                                      ? 'bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]'
                                      : 'bg-[#FDF5F2] text-[#78523B] border border-[#E4C8BC]'
                                  }`}
                                >
                                  {isListed ? 'In My Store' : 'Not Added'}
                                </span>
                              </div>

                              <div className="mt-2.5 space-y-1 text-xs text-[#6E4934] tabular-nums">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span>
                                    Luxuraa Price (Inc. Delivery &amp; Packing):{' '}
                                    <strong className="text-[#522B14]">
                                      {formatCurrency(piece.resellerBasePrice)}
                                    </strong>
                                  </span>
                                </div>
                                {piece.price > piece.resellerBasePrice && (
                                  <div className="flex items-center gap-2 text-[11px] text-[#78523B]">
                                    <span>
                                      Luxuraa Collection Price: {formatCurrency(piece.price)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setSellingPriceDrafts((prev) => ({
                                          ...prev,
                                          [piece.id]: String(piece.price),
                                        }))
                                      }
                                      className="text-[#8C5A2B] underline hover:text-[#522B14] cursor-pointer"
                                    >
                                      Match
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="pt-4 border-t border-[#EFE0D8] space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label
                                  htmlFor={`markup-${piece.id}`}
                                  className="block text-[11px] text-[#78523B] mb-1"
                                >
                                  Add Your Margin (+₹)
                                </label>
                                <input
                                  id={`markup-${piece.id}`}
                                  type="number"
                                  min={0}
                                  step="1"
                                  value={currentMarkup}
                                  onChange={(e) => {
                                    const m = Math.max(0, Number(e.target.value) || 0);
                                    setSellingPriceDrafts((prev) => ({
                                      ...prev,
                                      [piece.id]: String(
                                        roundCurrency(piece.resellerBasePrice + m)
                                      ),
                                    }));
                                  }}
                                  className="w-full min-h-[36px] px-2.5 py-1 text-sm font-medium bg-[#FFFDFC] border border-[#DFC1B4] text-[#15803D] tabular-nums focus:outline-none focus:border-[#8C5A2B]"
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor={`sell-${piece.id}`}
                                  className="block text-[11px] text-[#522B14] font-medium mb-1"
                                >
                                  Customer Selling Price (₹)
                                </label>
                                <input
                                  id={`sell-${piece.id}`}
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={draftStr}
                                  onChange={(e) => {
                                    setSellingPriceDrafts((prev) => ({
                                      ...prev,
                                      [piece.id]: e.target.value,
                                    }));
                                  }}
                                  className="w-full min-h-[36px] px-2.5 py-1 text-sm font-medium bg-[#FFFDFC] border border-[#B6824B] text-[#522B14] tabular-nums focus:outline-none focus:border-[#5A3118]"
                                />
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {[150, 250, 350, 500].map((chip) => (
                                  <button
                                    key={chip}
                                    type="button"
                                    onClick={() =>
                                      setSellingPriceDrafts((prev) => ({
                                        ...prev,
                                        [piece.id]: String(
                                          roundCurrency(piece.resellerBasePrice + chip)
                                        ),
                                      }))
                                    }
                                    className="px-2 py-1 text-[11px] font-medium border border-[#E4C8BC] bg-[#FDF5F2] text-[#522B14] hover:border-[#8C5A2B] cursor-pointer tabular-nums"
                                  >
                                    +₹{chip}
                                  </button>
                                ))}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setCalcProductId(piece.id);
                                  setCalcTestSellingPrice(String(parsedSelling));
                                  setCalcFeedback('');
                                  setShowMarginCalculator(true);
                                  window.scrollTo({top: 240, behavior: 'smooth'});
                                }}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8C5A2B] hover:text-[#522B14] cursor-pointer"
                              >
                                <Calculator className="w-3 h-3" />
                                <span>Calculator</span>
                              </button>
                            </div>

                            {!isValidSelling && (
                              <p className="text-[11px] text-[#7A231E] bg-[#FDECEA] border border-[#E5A9A4] px-2.5 py-1.5">
                                Minimum selling price is {formatCurrency(piece.resellerBasePrice)}.
                              </p>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#FDF5F2] px-3.5 py-2.5 text-xs tabular-nums">
                              <div>
                                <span className="text-[#78523B]">Your Profit: </span>
                                <strong
                                  className={`text-sm ${
                                    metrics.resellerEarnings < 0
                                      ? 'text-[#7A231E]'
                                      : 'text-[#15803D]'
                                  }`}
                                >
                                  {metrics.resellerEarnings >= 0 ? '+' : ''}
                                  {formatCurrency(metrics.resellerEarnings)}
                                </strong>
                              </div>
                              <div>
                                <span className="text-[#78523B]">Margin: </span>
                                <strong className="text-sm text-[#522B14]">
                                  {metrics.marginPercent.toFixed(1)}%
                                </strong>
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                {hasUnsavedPriceChange && isValidSelling && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onUpdateListingPrice(
                                        activeReseller.id,
                                        piece.id,
                                        parsedSelling
                                      )
                                    }
                                    className="inline-flex items-center gap-1 min-h-[36px] px-3 py-1.5 text-xs font-medium bg-[#15803D] text-white hover:bg-[#166534] cursor-pointer"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>Save Price</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleCopyProductWhatsApp(piece, parsedSelling)}
                                  title="Copy ready-to-send WhatsApp product pitch with your selling price"
                                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium border border-[#DFC1B4] bg-[#FFFBF9] text-[#522B14] hover:border-[#8C5A2B] transition-colors cursor-pointer"
                                >
                                  {copiedProductId === piece.id ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-[#15803D]" />
                                      <span>Pitch Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <MessageCircle className="w-3.5 h-3.5 text-[#8C5A2B]" />
                                      <span>WhatsApp</span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  disabled={
                                    storyCardStatus?.productId === piece.id &&
                                    storyCardStatus.state === 'busy'
                                  }
                                  onClick={() => handleShareStoryCard(piece, parsedSelling)}
                                  title="Generate & share or download a 1080×1350 WhatsApp Status / Instagram Story image card with your store name and price"
                                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium border border-[#DFC1B4] bg-[#FFFBF9] text-[#522B14] hover:border-[#8C5A2B] transition-colors cursor-pointer disabled:opacity-60"
                                >
                                  {storyCardStatus?.productId === piece.id &&
                                  storyCardStatus.state === 'ready' ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-[#15803D]" />
                                      <span>Card Ready</span>
                                    </>
                                  ) : (
                                    <>
                                      <ImageDown className="w-3.5 h-3.5 text-[#8C5A2B]" />
                                      <span>
                                        {storyCardStatus?.productId === piece.id &&
                                        storyCardStatus.state === 'busy'
                                          ? 'Creating...'
                                          : 'Story Card'}
                                      </span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  disabled={
                                    activeReseller.status !== 'active' ||
                                    (!isListed && !isValidSelling)
                                  }
                                  onClick={() =>
                                    onToggleListing(activeReseller.id, piece.id, parsedSelling)
                                  }
                                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                    isListed
                                      ? 'border border-[#8C5A2B] bg-[#FFFBF9] text-[#522B14] hover:bg-[#FDECEA] hover:text-[#7A231E] hover:border-[#E5A9A4]'
                                      : 'bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020]'
                                  }`}
                                >
                                  {isListed ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-[#15803D]" />
                                      <span>In My Store (Remove)</span>
                                    </>
                                  ) : (
                                    <>
                                      <Plus className="w-3.5 h-3.5" />
                                      <span>Add to My Store</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: INCOMING ORDERS & LIVE ADMIN STATUS */}
            {activeTab === 'orders' && (
              <div className="space-y-5">
                <div>
                  <h2 className="font-display text-2xl font-medium text-[#522B14]">
                    Orders From Your Store & Live Shipping Status
                  </h2>
                  <p className="text-xs text-[#78523B] mt-1">
                    Every customer order arrives simultaneously here and in {BRAND_NAME} Admin.
                    Admin accepts, packs, and ships directly — your commission unlocks on delivery.
                  </p>
                </div>

                {resellerOrders.length === 0 ? (
                  <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-12 text-center space-y-3">
                    <Package className="w-6 h-6 text-[#8C5A2B] mx-auto" />
                    <p className="font-display text-2xl text-[#522B14]">No orders yet</p>
                    <p className="text-xs text-[#78523B] max-w-md mx-auto">
                      Add pieces to your store page and share your store link with customers.
                      Orders will appear here immediately as soon as someone buys.
                    </p>
                  </div>
                ) : (
                  <div className="bg-[#FFFBF9] border border-[#E4C8BC] overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-[#E4C8BC] bg-[#FDF5F2] text-xs text-[#78523B]">
                          <th className="py-3 px-5 font-medium">Order</th>
                          <th className="py-3 px-4 font-medium">Customer & Items</th>
                          <th className="py-3 px-4 font-medium text-right">Prepaid Total</th>
                          <th className="py-3 px-4 font-medium text-right">Base Price</th>
                          <th className="py-3 px-4 font-medium text-right">Your Commission</th>
                          <th className="py-3 px-5 font-medium">Admin Fulfillment Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFE0D8]">
                        {resellerOrders.map((ord) => {
                          const status = STATUS_META[ord.fulfillmentStatus];
                          return (
                            <tr key={ord.id} className="hover:bg-[#FDF5F2]/60">
                              <td className="py-3.5 px-5 align-top">
                                <p className="font-medium text-[#522B14] tabular-nums">
                                  #{ord.orderNumber}
                                </p>
                                <p className="text-xs text-[#78523B]">{ord.placedAt}</p>
                              </td>
                              <td className="py-3.5 px-4 align-top">
                                <p className="text-[#522B14] font-medium">{ord.customerName}</p>
                                <p className="text-xs text-[#78523B]">{ord.postalCode}</p>
                                <p className="text-xs text-[#6E4934] mt-1">
                                  {ord.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}
                                </p>
                              </td>
                              <td className="py-3.5 px-4 align-top text-right tabular-nums text-[#522B14]">
                                {formatCurrency(ord.retailSubtotal)}
                              </td>
                              <td className="py-3.5 px-4 align-top text-right tabular-nums text-[#78523B]">
                                {formatCurrency(ord.resellerBaseTotal)}
                              </td>
                              <td className="py-3.5 px-4 align-top text-right tabular-nums font-medium text-[#15803D]">
                                +{formatCurrency(ord.sellerEarnings)}
                              </td>
                              <td className="py-3.5 px-5 align-top">
                                <p className={`text-xs font-medium ${status.colorClass}`}>
                                  {status.label}
                                </p>
                                {ord.trackingNumber && (
                                  <p className="text-xs text-[#78523B] tabular-nums mt-0.5">
                                    {ord.courierName} · {ord.trackingNumber}
                                  </p>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: COMMISSION WALLET, BANK ACCOUNT & MONDAY WITHDRAWALS */}
            {activeTab === 'withdrawals' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Left: Request Monday Withdrawal */}
                  <div className="lg:col-span-6 bg-[#FFFBF9] border border-[#E4C8BC] p-6 space-y-5">
                    <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#EFE0D8]">
                      <div>
                        <p className="text-xs font-medium text-[#8C5A2B]">
                          Weekly Bank Payout Schedule: {settings.weeklyPayoutDay}
                        </p>
                        <h2 className="mt-1 font-display text-2xl font-medium text-[#522B14]">
                          Withdraw Your Commission
                        </h2>
                      </div>
                      <Wallet className="w-5 h-5 text-[#8C5A2B] shrink-0" aria-hidden="true" />
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs bg-[#FDF5F2] border border-[#EFE0D8] p-4 tabular-nums">
                      <div>
                        <span className="text-[#78523B] block">Available Now</span>
                        <span className="text-lg font-medium text-[#15803D]">
                          {formatCurrency(balances.availableToWithdraw)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#78523B] block">Pending Monday Transfer</span>
                        <span className="text-lg font-medium text-[#B45309]">
                          {formatCurrency(balances.requestedWithdrawals)}
                        </span>
                      </div>
                    </div>

                    {withdrawFeedback && (
                      <div className="p-3 text-xs bg-[#F8E6DF] border border-[#DFC1B4] text-[#522B14]">
                        {withdrawFeedback}
                      </div>
                    )}

                    <form onSubmit={handleSubmitWithdrawal} className="space-y-4">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label htmlFor="wd-amount" className="text-xs text-[#78523B]">
                            Withdrawal Amount (₹)
                          </label>
                          {balances.availableToWithdraw > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setWithdrawAmountDraft(String(balances.availableToWithdraw))
                              }
                              className="text-xs font-medium text-[#8C5A2B] hover:text-[#522B14] underline cursor-pointer"
                            >
                              Withdraw Full ({formatCurrency(balances.availableToWithdraw)})
                            </button>
                          )}
                        </div>
                        <input
                          id="wd-amount"
                          type="number"
                          min={1}
                          step="0.01"
                          value={withdrawAmountDraft}
                          onChange={(e) => setWithdrawAmountDraft(e.target.value)}
                          placeholder={
                            balances.availableToWithdraw > 0
                              ? String(balances.availableToWithdraw)
                              : '0'
                          }
                          disabled={balances.availableToWithdraw <= 0}
                          className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums disabled:opacity-50"
                        />
                      </div>

                      <div className="text-xs text-[#78523B] bg-[#FDF5F2] border border-[#EFE0D8] p-3">
                        <span className="block font-medium text-[#522B14]">
                          Sending to Registered Bank Account:
                        </span>
                        {hasCompleteBankDetails(activeReseller.bankDetails) ? (
                          <span className="block mt-0.5 tabular-nums">
                            {activeReseller.bankDetails.accountHolderName} ·{' '}
                            {activeReseller.bankDetails.bankName} (
                            {activeReseller.bankDetails.accountNumber})
                          </span>
                        ) : (
                          <span className="block mt-0.5 text-[#B45309]">
                            Bank account pending — add bank details on the right before requesting
                            a Monday payout.
                          </span>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={
                          balances.availableToWithdraw <= 0 ||
                          !hasCompleteBankDetails(activeReseller.bankDetails)
                        }
                        className="w-full min-h-[46px] px-6 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      >
                        Request {settings.weeklyPayoutDay} Bank Payout
                      </button>
                    </form>
                  </div>

                  {/* Right: Registered Bank Account Details */}
                  <div className="lg:col-span-6 bg-[#FFFBF9] border border-[#E4C8BC] p-6 space-y-5">
                    <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#EFE0D8]">
                      <div>
                        <p className="text-xs font-medium text-[#8C5A2B]">Direct Bank Transfer</p>
                        <h2 className="mt-1 font-display text-2xl font-medium text-[#522B14]">
                          Your Bank Account Details
                        </h2>
                      </div>
                      <Building2 className="w-5 h-5 text-[#8C5A2B] shrink-0" aria-hidden="true" />
                    </div>

                    {!hasCompleteBankDetails(activeReseller.bankDetails) && (
                      <div className="p-3 text-xs bg-[#FFFBEB] border border-[#D4A67C] text-[#522B14]">
                        Bank account not added yet. Add {activeReseller.ownerName}&apos;s bank
                        details below whenever ready for weekly Monday transfers.
                      </div>
                    )}

                    <form onSubmit={handleSaveBankDetails} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="bk-holder" className="block text-xs text-[#78523B] mb-1.5">
                            Account Holder Name
                          </label>
                          <input
                            id="bk-holder"
                            type="text"
                            required
                            value={bankHolderDraft}
                            onChange={(e) => setBankHolderDraft(e.target.value)}
                            className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                          />
                        </div>
                        <div>
                          <label htmlFor="bk-name" className="block text-xs text-[#78523B] mb-1.5">
                            Bank Name
                          </label>
                          <input
                            id="bk-name"
                            type="text"
                            required
                            value={bankNameDraft}
                            onChange={(e) => setBankNameDraft(e.target.value)}
                            className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                          />
                        </div>
                        <div>
                          <label htmlFor="bk-num" className="block text-xs text-[#78523B] mb-1.5">
                            Account Number / IBAN
                          </label>
                          <input
                            id="bk-num"
                            type="text"
                            required
                            value={bankNumberDraft}
                            onChange={(e) => setBankNumberDraft(e.target.value)}
                            className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                          />
                        </div>
                        <div>
                          <label htmlFor="bk-ifsc" className="block text-xs text-[#78523B] mb-1.5">
                            IFSC / Routing / SWIFT Code
                          </label>
                          <input
                            id="bk-ifsc"
                            type="text"
                            required
                            value={bankIfscDraft}
                            onChange={(e) => setBankIfscDraft(e.target.value)}
                            className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] uppercase"
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-4 pt-2">
                        {bankSavedNotice ? (
                          <span className="text-xs font-medium text-[#15803D]">
                            Bank details saved for Monday transfers.
                          </span>
                        ) : (
                          <span className="text-xs text-[#78523B]">
                            Admin sends your weekly commission directly to this bank account.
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

                {/* Withdrawal History Table */}
                <div className="bg-[#FFFBF9] border border-[#E4C8BC] overflow-x-auto">
                  <div className="px-6 py-4 border-b border-[#E4C8BC] bg-[#FDF5F2]">
                    <h3 className="text-sm font-medium text-[#522B14]">
                      Weekly Monday Withdrawal History
                    </h3>
                  </div>
                  {resellerWithdrawals.length === 0 ? (
                    <p className="p-6 text-xs text-[#78523B]">
                      No withdrawal requests yet. Once your delivered orders unlock commission,
                      request a Monday bank transfer above.
                    </p>
                  ) : (
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-[#E4C8BC] text-xs text-[#78523B]">
                          <th className="py-3 px-6 font-medium">Reference</th>
                          <th className="py-3 px-4 font-medium">Requested</th>
                          <th className="py-3 px-4 font-medium">Bank Destination</th>
                          <th className="py-3 px-4 font-medium text-right">Amount</th>
                          <th className="py-3 px-6 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFE0D8]">
                        {resellerWithdrawals.map((wd) => (
                          <tr key={wd.id}>
                            <td className="py-3 px-6 font-medium text-[#522B14] tabular-nums">
                              {wd.reference}
                            </td>
                            <td className="py-3 px-4 text-xs text-[#78523B]">{wd.requestedAt}</td>
                            <td className="py-3 px-4 text-xs text-[#522B14]">{wd.payoutAccount}</td>
                            <td className="py-3 px-4 text-right font-medium text-[#522B14] tabular-nums">
                              {formatCurrency(wd.amount)}
                            </td>
                            <td className="py-3 px-6 text-xs">
                              {wd.status === 'paid' ? (
                                <span className="text-[#15803D] font-medium">
                                  Paid to Bank · {wd.settlementRef}
                                </span>
                              ) : (
                                <span className="text-[#B45309] font-medium">
                                  Queued for {settings.weeklyPayoutDay}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            )}

            {/* TAB 4: PLACE PREPAID CLIENT ORDER */}
            {activeTab === 'manual_order' && selectedManualPiece && (
              <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-6 lg:p-8 max-w-4xl space-y-6">
                <div>
                  <h2 className="font-display text-2xl font-medium text-[#522B14]">
                    Submit Prepaid Customer Order to {BRAND_NAME}
                  </h2>
                  <p className="mt-1 text-xs text-[#78523B]">
                    Use this if your customer ordered via WhatsApp or Instagram. Prepaid payment
                    goes to {BRAND_NAME} (No COD · Returns only if damaged), and Admin accepts,
                    packs, and ships directly to your customer.
                  </p>
                </div>

                {manualFeedback && (
                  <div className="p-3.5 text-xs bg-[#F8E6DF] border border-[#B6824B] text-[#522B14]">
                    {manualFeedback}
                  </div>
                )}

                <form onSubmit={handleManualOrderSubmit} className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="mo-product" className="block text-xs text-[#78523B] mb-1.5">
                        Select Jewellery Piece
                      </label>
                      <select
                        id="mo-product"
                        value={selectedManualPiece.id}
                        onChange={(e) => {
                          const next = activeCatalog.find((p) => p.id === e.target.value);
                          setManualProductId(e.target.value);
                          if (next) {
                            setManualSize(next.sizes[0]);
                            const listedPrice = listingMap.get(next.id);
                            setManualSellingPriceDraft(
                              String(listedPrice ?? Math.max(next.price, next.resellerBasePrice))
                            );
                          }
                        }}
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                      >
                        {activeCatalog.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} — Luxuraa Price {formatCurrency(p.resellerBasePrice)} (All-In)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label htmlFor="mo-markup" className="block text-xs text-[#78523B] mb-1.5">
                          Markup (+₹)
                        </label>
                        <input
                          id="mo-markup"
                          type="number"
                          min={0}
                          step="1"
                          value={roundCurrency(
                            Math.max(0, manualSellingPrice - manualBasePrice)
                          )}
                          onChange={(e) => {
                            const m = Math.max(0, Number(e.target.value) || 0);
                            setManualSellingPriceDraft(
                              String(roundCurrency(manualBasePrice + m))
                            );
                          }}
                          className="w-full min-h-[42px] px-2.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#15803D] font-medium tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor="mo-sell" className="block text-xs text-[#78523B] mb-1.5">
                          Selling Price (₹)
                        </label>
                        <input
                          id="mo-sell"
                          type="number"
                          min={manualBasePrice}
                          step="0.01"
                          required
                          value={
                            manualSellingPriceDraft !== ''
                              ? manualSellingPriceDraft
                              : String(manualSellingPrice)
                          }
                          onChange={(e) => setManualSellingPriceDraft(e.target.value)}
                          className="w-full min-h-[42px] px-2.5 py-2 text-sm bg-[#FFFDFC] border border-[#B6824B] text-[#522B14] font-medium tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor="mo-qty" className="block text-xs text-[#78523B] mb-1.5">
                          Qty
                        </label>
                        <input
                          id="mo-qty"
                          type="number"
                          min={1}
                          max={20}
                          value={manualQty}
                          onChange={(e) => setManualQty(Math.max(1, Number(e.target.value) || 1))}
                          className="w-full min-h-[42px] px-2.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="mo-finish" className="block text-xs text-[#78523B] mb-1.5">
                        Finish
                      </label>
                      <select
                        id="mo-finish"
                        value={
                          selectedManualPiece.finishes.length > 0
                            ? manualFinish
                            : 'Standard'
                        }
                        onChange={(e) => setManualFinish(e.target.value as FinishName)}
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                      >
                        {selectedManualPiece.finishes.length > 0 ? (
                          selectedManualPiece.finishes.map((f) => (
                            <option key={f.name} value={f.name}>
                              {f.name}
                            </option>
                          ))
                        ) : (
                          <option value="Standard">Standard</option>
                        )}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="mo-size" className="block text-xs text-[#78523B] mb-1.5">
                        {selectedManualPiece.sizeLabel}
                      </label>
                      <select
                        id="mo-size"
                        value={manualSize || selectedManualPiece.sizes[0]}
                        onChange={(e) => setManualSize(e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                      >
                        {selectedManualPiece.sizes.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="mo-pay" className="block text-xs text-[#78523B] mb-1.5">
                        Prepaid Method (No COD)
                      </label>
                      <select
                        id="mo-pay"
                        value={custPayment}
                        onChange={(e) => setCustPayment(e.target.value as PaymentMethod)}
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                      >
                        <option value="card">Prepaid Credit / Debit Card</option>
                        <option value="upi_bank">Prepaid UPI / Bank Transfer</option>
                      </select>
                    </div>
                  </div>

                  {manualUnitCalc && (() => {
                    const subtotal = roundCurrency(manualSellingPrice * manualQty);
                    const shippingFee =
                      subtotal === 0
                        ? 0
                        : settings.standardShippingFee > 0 &&
                            (settings.freeShippingThreshold <= 0 ||
                              subtotal < settings.freeShippingThreshold)
                          ? roundCurrency(settings.standardShippingFee)
                          : 0;
                    const customerTotal = roundCurrency(subtotal + shippingFee);
                    return (
                      <div className="bg-[#FDF5F2] border border-[#E4C8BC] p-4 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs tabular-nums">
                        <div>
                          <span className="text-[#78523B] block">
                            Luxuraa Price (All-In)
                          </span>
                          <span className="text-base font-medium text-[#522B14]">
                            {formatCurrency(manualBasePrice * manualQty)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#78523B] block">Your Net Profit</span>
                          <span className="text-base font-medium text-[#15803D]">
                            +{formatCurrency(manualUnitCalc.sellerProfit * manualQty)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#78523B] block">Customer Delivery</span>
                          <span className="text-base font-medium text-[#522B14]">
                            {shippingFee === 0
                              ? `FREE (${formatCurrency(settings.freeShippingThreshold)}+)`
                              : formatCurrency(shippingFee)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#78523B] block">Customer Pays Total</span>
                          <span className="text-base font-medium text-[#522B14]">
                            {formatCurrency(customerTotal)}
                          </span>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-[#EFE0D8]">
                    <div>
                      <label htmlFor="mo-cname" className="block text-xs text-[#78523B] mb-1.5">
                        Customer Full Name
                      </label>
                      <input
                        id="mo-cname"
                        type="text"
                        required
                        value={custName}
                        onChange={(e) => setCustName(e.target.value)}
                        placeholder="Customer name"
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                      />
                    </div>
                    <div>
                      <label htmlFor="mo-cemail" className="block text-xs text-[#78523B] mb-1.5">
                        Customer Email
                      </label>
                      <input
                        id="mo-cemail"
                        type="email"
                        required
                        value={custEmail}
                        onChange={(e) => setCustEmail(e.target.value)}
                        placeholder="customer@domain.com"
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                      />
                    </div>
                    <div>
                      <label htmlFor="mo-cphone" className="block text-xs text-[#78523B] mb-1.5">
                        Customer Phone
                      </label>
                      <input
                        id="mo-cphone"
                        type="tel"
                        required
                        value={custPhone}
                        onChange={(e) => setCustPhone(e.target.value)}
                        placeholder="+91 98201 44510"
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="mo-caddr" className="block text-xs text-[#78523B] mb-1.5">
                        Delivery Street Address
                      </label>
                      <input
                        id="mo-caddr"
                        type="text"
                        required
                        value={custAddress}
                        onChange={(e) => setCustAddress(e.target.value)}
                        placeholder="Street, building, apartment"
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                      />
                    </div>
                    <div>
                      <label htmlFor="mo-cpost" className="block text-xs text-[#78523B] mb-1.5">
                        City & Postal Code
                      </label>
                      <input
                        id="mo-cpost"
                        type="text"
                        required
                        value={custPostal}
                        onChange={(e) => setCustPostal(e.target.value)}
                        placeholder="Mumbai 400001"
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 min-h-[46px] px-7 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    <span>Submit Prepaid Order to {BRAND_NAME} Admin</span>
                  </button>
                </form>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
