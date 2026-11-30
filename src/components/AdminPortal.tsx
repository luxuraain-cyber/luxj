import {useMemo, useState, type ChangeEvent, type FormEvent} from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Factory,
  Landmark,
  PackageCheck,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  ShieldCheck,
  Store,
  Truck,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  BankDetails,
  DamageClaim,
  DamageClaimStatus,
  FulfillmentStatus,
  JewelryCategory,
  JewelryPiece,
  PlatformOrder,
  PlatformSettings,
  ResellerAccount,
  SupplierAccount,
  SupplierSettlement,
  WithdrawalRequest,
} from '../types';
import {BRAND_NAME, STANDARD_FINISHES, STUDIO_IMAGE_PRESETS} from '../data/catalog';
import {
  computeSellerBalances,
  formatBankSummary,
  formatCurrency,
  hasCompleteBankDetails,
  slugifyBoutique,
} from '../utils/finance';
import {supabase} from '../lib/supabase';
import {ResilientImage} from './ResilientImage';
import {PackingSlipModal} from './PackingSlipModal';

interface AdminPortalProps {
  products: JewelryPiece[];
  resellers: ResellerAccount[];
  suppliers: SupplierAccount[];
  orders: PlatformOrder[];
  withdrawals: WithdrawalRequest[];
  supplierSettlements: SupplierSettlement[];
  damageClaims: DamageClaim[];
  settings: PlatformSettings;
  onAddWholesaleProduct: (product: JewelryPiece) => void;
  onApproveSupplierProduct: (
    productId: string,
    pricing: {
      adminCommission: number;
      packingCharge: number;
      deliveryCharge: number;
      suggestedRetail: number;
    }
  ) => void;
  onRejectSupplierProduct: (productId: string) => void;
  onApproveSupplier: (supplierId: string) => void;
  onRejectSupplier: (supplierId: string) => void;
  onToggleSupplierStatus: (supplierId: string) => void;
  onSettleSupplierPayout: (
    supplier: SupplierAccount,
    amount: number,
    settlementRef: string
  ) => void;
  onUpdateProductPricing: (
    productId: string,
    pricing: {
      rawWholesaleCost: number;
      adminCommission: number;
      packingCharge: number;
      deliveryCharge: number;
    }
  ) => void;
  onAdjustStock: (productId: string, delta: number) => void;
  onToggleProductActive: (productId: string) => void;
  onUpdateShipment: (
    orderId: string,
    status: FulfillmentStatus,
    courierName?: string,
    trackingNumber?: string
  ) => void;
  onResolveDamageClaim: (
    claimId: string,
    status: Exclude<DamageClaimStatus, 'open'>,
    adminNote: string
  ) => void;
  onSettleWithdrawal: (withdrawalId: string, settlementRef: string) => void;
  onApproveReseller: (resellerId: string) => void;
  onRejectReseller: (resellerId: string) => void;
  onToggleResellerStatus: (resellerId: string) => void;
  onVerifyResellerDomain: (resellerId: string) => void;
  onAdminCreateStore: (payload: {
    ownerName: string;
    email: string;
    boutiqueName: string;
    slug: string;
    managedByAdmin: boolean;
    bankDetails: BankDetails;
    storeTagline?: string;
    whatsappNumber?: string;
    customDomain?: string;
    includeFlagshipCatalog?: boolean;
  }) => void;
  onToggleResellerManagedByAdmin: (resellerId: string) => void;
  onUpdateResellerBankDetails: (resellerId: string, bankDetails: BankDetails) => void;
  onUpdateResellerStoreName: (resellerId: string, boutiqueName: string, slug: string) => void;
  onUpdateResellerStoreProfile: (
    resellerId: string,
    storeTagline: string,
    whatsappNumber: string
  ) => void;
  onToggleResellerListing: (resellerId: string, productId: string, retailPrice: number) => void;
  onUpdateResellerListingPrice: (
    resellerId: string,
    productId: string,
    retailPrice: number
  ) => void;
  onRequestWithdrawal: (reseller: ResellerAccount, amount: number) => void;
  onPreviewBoutique: (slug: string) => void;
  onSaveSettings: (settings: PlatformSettings) => void;
  onResetDemoData: () => void;
}

type AdminTab = 'orders' | 'suppliers' | 'claims' | 'catalog' | 'payouts' | 'resellers';

const FULFILLMENT_LABELS: Record<FulfillmentStatus, {label: string; colorClass: string}> = {
  new: {label: 'New Order · Accept Needed', colorClass: 'text-[#B45309]'},
  accepted: {label: 'Accepted · Ready to Pack', colorClass: 'text-[#8C5A2B]'},
  packed: {label: 'Packed · Ready to Ship', colorClass: 'text-[#7C3AED]'},
  dispatched: {label: 'Shipped to Customer', colorClass: 'text-[#1D4ED8]'},
  delivered: {label: 'Delivered (Unlocked)', colorClass: 'text-[#15803D]'},
};

export function AdminPortal({
  products,
  resellers,
  suppliers,
  orders,
  withdrawals,
  supplierSettlements,
  damageClaims,
  settings,
  onAddWholesaleProduct,
  onApproveSupplierProduct,
  onRejectSupplierProduct,
  onApproveSupplier,
  onRejectSupplier,
  onToggleSupplierStatus,
  onSettleSupplierPayout,
  onUpdateProductPricing,
  onAdjustStock,
  onToggleProductActive,
  onUpdateShipment,
  onResolveDamageClaim,
  onSettleWithdrawal,
  onApproveReseller,
  onRejectReseller,
  onToggleResellerStatus,
  onVerifyResellerDomain,
  onAdminCreateStore,
  onToggleResellerManagedByAdmin,
  onUpdateResellerBankDetails,
  onUpdateResellerStoreName,
  onUpdateResellerStoreProfile,
  onToggleResellerListing,
  onUpdateResellerListingPrice,
  onRequestWithdrawal,
  onPreviewBoutique,
  onSaveSettings,
  onResetDemoData,
}: AdminPortalProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('orders');
  const [orderFilter, setOrderFilter] = useState<'all' | FulfillmentStatus>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [slipOrder, setSlipOrder] = useState<PlatformOrder | null>(null);
  const [claimNoteDrafts, setClaimNoteDrafts] = useState<Record<string, string>>({});
  const [supplierUtrDrafts, setSupplierUtrDrafts] = useState<Record<string, string>>({});
  const [approvalDrafts, setApprovalDrafts] = useState<
    Record<
      string,
      {adminCommission: string; packingCharge: string; deliveryCharge: string; suggestedRetail: string}
    >
  >({});
  const [dispatchDrafts, setDispatchDrafts] = useState<
    Record<string, {courier: string; tracking: string}>
  >({});
  const [settlementRefs, setSettlementRefs] = useState<Record<string, string>>({});

  // Inline pricing edit drafts per product
  const [pricingDrafts, setPricingDrafts] = useState<
    Record<
      string,
      {rawWholesaleCost: string; adminCommission: string; packingCharge: string; deliveryCharge: string}
    >
  >({});

  // Add Wholesale Product Modal
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSku, setNewSku] = useState('');
  const [newCategory, setNewCategory] = useState<Exclude<JewelryCategory, 'All'>>('Necklaces');
  const [newSubtitle, setNewSubtitle] = useState('');
  const [newImage, setNewImage] = useState(STUDIO_IMAGE_PRESETS[0].url);
  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [newWholesalerName, setNewWholesalerName] = useState('');
  const [newWholesalerCity, setNewWholesalerCity] = useState('');
  const [newWholesalerContact, setNewWholesalerContact] = useState('');
  const [newRawCost, setNewRawCost] = useState('650');
  const [newAdminCut, setNewAdminCut] = useState('250');
  const [newPackingCharge, setNewPackingCharge] = useState('60');
  const [newDeliveryCharge, setNewDeliveryCharge] = useState('90');
  const [newSuggestedRetail, setNewSuggestedRetail] = useState('1699');
  const [newStock, setNewStock] = useState('25');
  const [addError, setAddError] = useState('');

  // Settings drafts
  const [primaryDomainDraft, setPrimaryDomainDraft] = useState(settings.primaryDomain);
  const [payoutDayDraft, setPayoutDayDraft] = useState(settings.weeklyPayoutDay);
  const [damageWindowDraft, setDamageWindowDraft] = useState(
    String(settings.damagedReturnWindowHours)
  );
  const [settingsSaved, setSettingsSaved] = useState(false);

  // Admin Create Store Modal
  const [isCreateStoreOpen, setIsCreateStoreOpen] = useState(false);
  const [csOwnerName, setCsOwnerName] = useState('');
  const [csEmail, setCsEmail] = useState('');
  const [csStoreName, setCsStoreName] = useState('');
  const [csSlug, setCsSlug] = useState('');
  const [csSlugEdited, setCsSlugEdited] = useState(false);
  const [csTagline, setCsTagline] = useState('');
  const [csWhatsapp, setCsWhatsapp] = useState('');
  const [csCustomDomain, setCsCustomDomain] = useState('');
  const [csManagedByAdmin, setCsManagedByAdmin] = useState(true);
  const [csAddBankLater, setCsAddBankLater] = useState(true);
  const [csIncludeFlagshipCatalog, setCsIncludeFlagshipCatalog] = useState(true);
  const [csBankHolder, setCsBankHolder] = useState('');
  const [csBankName, setCsBankName] = useState('');
  const [csBankAccount, setCsBankAccount] = useState('');
  const [csBankIfsc, setCsBankIfsc] = useState('');
  const [csError, setCsError] = useState('');

  // Admin Store Management Desk Modal
  const [managingStoreId, setManagingStoreId] = useState<string | null>(null);
  const [msStoreName, setMsStoreName] = useState('');
  const [msSlug, setMsSlug] = useState('');
  const [msTagline, setMsTagline] = useState('');
  const [msWhatsapp, setMsWhatsapp] = useState('');
  const [msBankHolder, setMsBankHolder] = useState('');
  const [msBankName, setMsBankName] = useState('');
  const [msBankAccount, setMsBankAccount] = useState('');
  const [msBankIfsc, setMsBankIfsc] = useState('');
  const [msRetailPriceDrafts, setMsRetailPriceDrafts] = useState<Record<string, string>>({});
  const [msCatalogSearch, setMsCatalogSearch] = useState('');
  const [msError, setMsError] = useState('');
  const [msFeedback, setMsFeedback] = useState('');

  const computedNewBasePrice =
    (Number(newRawCost) || 0) +
    (Number(newAdminCut) || 0) +
    (Number(newPackingCharge) || 0) +
    (Number(newDeliveryCharge) || 0);

  const metrics = useMemo(() => {
    const newCount = orders.filter((o) => o.fulfillmentStatus === 'new').length;
    const toShipCount = orders.filter(
      (o) =>
        o.fulfillmentStatus === 'new' ||
        o.fulfillmentStatus === 'accepted' ||
        o.fulfillmentStatus === 'packed'
    ).length;
    const totalPrepaidCollected = orders.reduce((s, o) => s + o.grandTotal, 0);
    const totalAdminCommission = orders.reduce((s, o) => s + o.adminCommissionTotal, 0);
    const totalPackingDelivery = orders.reduce(
      (s, o) => s + o.packingTotal + o.deliveryTotal,
      0
    );
    const totalSellerCommission = orders.reduce((s, o) => s + o.sellerEarnings, 0);
    const pendingWithdrawalRequests = withdrawals.filter((w) => w.status === 'requested');
    const pendingWithdrawalAmount = pendingWithdrawalRequests.reduce((s, w) => s + w.amount, 0);
    const totalPaidToSellers = withdrawals
      .filter((w) => w.status === 'paid')
      .reduce((s, w) => s + w.amount, 0);

    const openClaimsCount = damageClaims.filter((c) => c.status === 'open').length;
    const pendingSupplierProductsCount = products.filter(
      (p) => p.approvalStatus === 'pending'
    ).length;
    const pendingSuppliersCount = suppliers.filter(
      (s) => s.status === 'pending_verification'
    ).length;
    const pendingResellersCount = resellers.filter(
      (r) => r.status === 'pending_approval'
    ).length;

    return {
      newCount,
      toShipCount,
      totalPrepaidCollected,
      totalAdminCommission,
      totalPackingDelivery,
      totalSellerCommission,
      pendingWithdrawalCount: pendingWithdrawalRequests.length,
      pendingWithdrawalAmount,
      totalPaidToSellers,
      openClaimsCount,
      pendingSupplierProductsCount,
      pendingSuppliersCount,
      pendingResellersCount,
      totalSupplierApprovals: pendingSupplierProductsCount + pendingSuppliersCount,
    };
  }, [orders, withdrawals, damageClaims, products, suppliers, resellers]);

  const pendingResellers = useMemo(
    () => resellers.filter((r) => r.status === 'pending_approval'),
    [resellers]
  );

  const reviewedResellers = useMemo(
    () => resellers.filter((r) => r.status !== 'pending_approval'),
    [resellers]
  );

  const pendingSuppliers = useMemo(
    () => suppliers.filter((s) => s.status === 'pending_verification'),
    [suppliers]
  );

  const reviewedSuppliers = useMemo(
    () => suppliers.filter((s) => s.status !== 'pending_verification'),
    [suppliers]
  );

  const pendingSupplierProducts = useMemo(
    () => products.filter((p) => p.approvalStatus === 'pending'),
    [products]
  );

  const approvedCatalogProducts = useMemo(
    () => products.filter((p) => p.approvalStatus !== 'pending' && p.approvalStatus !== 'rejected'),
    [products]
  );

  const handleExportOrdersCsv = () => {
    const headers = [
      'Order Number',
      'Date',
      'Store',
      'Customer',
      'City / PIN',
      'Payment Method',
      'Prepaid Total (INR)',
      'Wholesale Cost (INR)',
      'Admin Cut (INR)',
      'Packing + Delivery (INR)',
      'Reseller Commission (INR)',
      'Status',
      'Courier',
      'Tracking',
    ];
    const escapeCsv = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    const rows = orders.map((o) => [
      o.orderNumber,
      o.placedAt,
      o.resellerBoutiqueName || `${BRAND_NAME} Flagship`,
      o.customerName,
      o.postalCode,
      o.paymentMethod === 'upi_bank' ? 'Prepaid UPI/Bank' : 'Prepaid Card',
      o.grandTotal,
      o.rawWholesaleTotal,
      o.adminCommissionTotal,
      o.packingTotal + o.deliveryTotal,
      o.sellerEarnings,
      o.fulfillmentStatus,
      o.courierName || '-',
      o.trackingNumber || '-',
    ]);
    const csvContent = [headers, ...rows]
      .map((row) => row.map(escapeCsv).join(','))
      .join('\n');
    const blob = new Blob([csvContent], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `luxuraa-orders-gst-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((ord) => {
      if (orderFilter !== 'all' && ord.fulfillmentStatus !== orderFilter) return false;
      if (!q) return true;
      return (
        ord.orderNumber.toLowerCase().includes(q) ||
        ord.customerName.toLowerCase().includes(q) ||
        (ord.resellerBoutiqueName ?? '').toLowerCase().includes(q)
      );
    });
  }, [orders, orderFilter, orderSearch]);

  const handleAdminImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const allowedTypes: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    };
    const ext = allowedTypes[file.type];
    if (!ext) {
      setAddError('Please upload a JPG, PNG, or WebP jewellery photograph.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setAddError('Please upload a jewellery image under 5 MB.');
      return;
    }

    setAddError('');
    setUploadedFileName(file.name);
    setIsUploadingImage(true);

    try {
      const localDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            resolve(reader.result);
          } else {
            reject(new Error('Could not read image file.'));
          }
        };
        reader.onerror = () => reject(new Error('Could not read image file.'));
        reader.readAsDataURL(file);
      });

      setUploadedImageUrl(localDataUrl);

      if (supabase) {
        const safePath = `admin-catalog/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const {error: uploadError} = await supabase.storage
          .from('product-images')
          .upload(safePath, file, {contentType: file.type, upsert: false});
        if (!uploadError) {
          const {data: publicData} = supabase.storage
            .from('product-images')
            .getPublicUrl(safePath);
          if (publicData?.publicUrl) {
            setUploadedImageUrl(publicData.publicUrl);
          }
        }
      }
    } catch {
      setAddError('Could not read the selected image file. Please try another photo.');
      setUploadedFileName('');
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleCreateProduct = (e: FormEvent) => {
    e.preventDefault();
    if (isUploadingImage) {
      return;
    }
    const rawCost = Number(newRawCost);
    const adminCut = Number(newAdminCut);
    const packing = Number(newPackingCharge);
    const delivery = Number(newDeliveryCharge);
    const basePrice = rawCost + adminCut + packing + delivery;
    const suggestedRetail = Number(newSuggestedRetail);
    const stock = Number(newStock);

    if (!newName.trim() || !newSku.trim() || !newWholesalerName.trim()) {
      setAddError('Please enter product name, SKU, and wholesaler name.');
      return;
    }
    if (
      !Number.isFinite(rawCost) ||
      rawCost <= 0 ||
      !Number.isFinite(adminCut) ||
      adminCut < 0 ||
      !Number.isFinite(packing) ||
      packing < 0 ||
      !Number.isFinite(delivery) ||
      delivery < 0
    ) {
      setAddError('Please enter valid numbers for cost, your cut, packing, and delivery charges.');
      return;
    }

    const resolvedImage = uploadedImageUrl || newImage;

    const created: JewelryPiece = {
      id: `wh-${Date.now()}`,
      sku: newSku.trim().toUpperCase(),
      name: newName.trim(),
      category: newCategory,
      subtitle:
        newSubtitle.trim() || `18K gold-vermeil creation listed on ${BRAND_NAME}`,
      price: Math.max(suggestedRetail || basePrice + 40, basePrice),
      resellerBasePrice: basePrice,
      stockCount: Math.max(0, stock || 10),
      active: true,
      image: resolvedImage,
      imageAlt: `${newName.trim()} studio photograph`,
      availability: stock > 0 ? 'In Stock · Delivery Included' : 'Restocking Soon',
      description: `Curated jewellery listed by ${BRAND_NAME} Admin, plated in 3.0 microns of 18K gold vermeil over hypoallergenic recycled brass, packed in our signature blush velvet box with insured delivery included.`,
      finishes: STANDARD_FINISHES,
      sizes:
        newCategory === 'Rings'
          ? ['Size 6', 'Size 7', 'Size 8']
          : newCategory === 'Necklaces'
            ? ['16 in', '18 in']
            : ['One Size'],
      sizeLabel: newCategory === 'Rings' ? 'Ring Size (US)' : 'Dimension',
      specs: [
        {label: 'Gold Plating', value: '3.0 µm 18K Gold Vermeil'},
        {label: 'Core Metal', value: 'Hypoallergenic Recycled Brass'},
        {label: 'Fulfillment', value: `Packed & Shipped by ${BRAND_NAME} (Prepaid Only)`},
      ],
      supplier: {
        wholesalerName: newWholesalerName.trim(),
        wholesalerCity: newWholesalerCity.trim() || 'Mumbai',
        wholesalerContact: newWholesalerContact.trim() || 'wholesale@supplier.com',
        rawWholesaleCost: rawCost,
        adminCommission: adminCut,
        packingCharge: packing,
        deliveryCharge: delivery,
        leadTimeDays: 4,
      },
    };

    onAddWholesaleProduct(created);
    setNewName('');
    setNewSku('');
    setNewSubtitle('');
    setUploadedImageUrl(null);
    setUploadedFileName('');
    setIsUploadingImage(false);
    setNewWholesalerName('');
    setNewWholesalerCity('');
    setNewWholesalerContact('');
    setAddError('');
    setIsAddModalOpen(false);
  };

  const handleSaveSettingsForm = (e: FormEvent) => {
    e.preventDefault();
    const cleanDomain =
      primaryDomainDraft
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, '') || 'luxuraa.in';
    onSaveSettings({
      ...settings,
      primaryDomain: cleanDomain,
      weeklyPayoutDay: payoutDayDraft.trim() || 'Every Monday',
      damagedReturnWindowHours: Math.max(12, Number(damageWindowDraft) || 48),
    });
    setSettingsSaved(true);
    window.setTimeout(() => setSettingsSaved(false), 2200);
  };

  const managedStore = useMemo(
    () => resellers.find((r) => r.id === managingStoreId) ?? null,
    [resellers, managingStoreId]
  );

  const openManageStoreModal = (store: ResellerAccount) => {
    setManagingStoreId(store.id);
    setMsStoreName(store.boutiqueName);
    setMsSlug(store.slug);
    setMsTagline(store.storeTagline || '');
    setMsWhatsapp(store.whatsappNumber || '');
    setMsBankHolder(store.bankDetails.accountHolderName || store.ownerName);
    setMsBankName(store.bankDetails.bankName);
    setMsBankAccount(store.bankDetails.accountNumber);
    setMsBankIfsc(store.bankDetails.routingOrIfsc);
    setMsRetailPriceDrafts({});
    setMsCatalogSearch('');
    setMsError('');
    setMsFeedback('');
  };

  const handleSubmitCreateStore = (e: FormEvent) => {
    e.preventDefault();
    const owner = csOwnerName.trim();
    const storeName = csStoreName.trim();
    const cleanSlug = slugifyBoutique(csSlug || storeName);

    if (!owner || !storeName || cleanSlug.length < 2) {
      setCsError('Enter an owner name, store name, and valid store link slug (min 2 characters).');
      return;
    }
    if (resellers.some((r) => r.slug.toLowerCase() === cleanSlug.toLowerCase())) {
      setCsError(`Store link "${cleanSlug}" is already taken. Choose a different slug.`);
      return;
    }

    let bankDetails: BankDetails = {
      accountHolderName: owner,
      bankName: '',
      accountNumber: '',
      routingOrIfsc: '',
    };

    if (!csAddBankLater) {
      if (
        !csBankHolder.trim() ||
        !csBankName.trim() ||
        !csBankAccount.trim() ||
        !csBankIfsc.trim()
      ) {
        setCsError('Complete all bank fields or tick "Add bank account later".');
        return;
      }
      bankDetails = {
        accountHolderName: csBankHolder.trim(),
        bankName: csBankName.trim(),
        accountNumber: csBankAccount.trim(),
        routingOrIfsc: csBankIfsc.trim().toUpperCase(),
      };
    }

    onAdminCreateStore({
      ownerName: owner,
      email: csEmail.trim() || `${cleanSlug}@${settings.primaryDomain}`,
      boutiqueName: storeName,
      slug: cleanSlug,
      managedByAdmin: csManagedByAdmin,
      bankDetails,
      storeTagline: csTagline.trim() || undefined,
      whatsappNumber: csWhatsapp.trim() || undefined,
      customDomain: csCustomDomain.trim() || undefined,
      includeFlagshipCatalog: csIncludeFlagshipCatalog,
    });

    setCsOwnerName('');
    setCsEmail('');
    setCsStoreName('');
    setCsSlug('');
    setCsSlugEdited(false);
    setCsTagline('');
    setCsWhatsapp('');
    setCsCustomDomain('');
    setCsManagedByAdmin(true);
    setCsAddBankLater(true);
    setCsIncludeFlagshipCatalog(true);
    setCsBankHolder('');
    setCsBankName('');
    setCsBankAccount('');
    setCsBankIfsc('');
    setCsError('');
    setIsCreateStoreOpen(false);
  };

  const handleSaveManagedStoreIdentity = (e: FormEvent) => {
    e.preventDefault();
    if (!managedStore) return;
    const cleanName = msStoreName.trim();
    const cleanSlug = slugifyBoutique(msSlug || cleanName);
    if (!cleanName || cleanSlug.length < 2) {
      setMsError('Store name and valid store link slug (min 2 characters) are required.');
      return;
    }
    if (
      resellers.some(
        (r) => r.id !== managedStore.id && r.slug.toLowerCase() === cleanSlug.toLowerCase()
      )
    ) {
      setMsError(`Store link "${cleanSlug}" is already assigned to another store.`);
      return;
    }
    setMsError('');
    onUpdateResellerStoreName(managedStore.id, cleanName, cleanSlug);
    onUpdateResellerStoreProfile(managedStore.id, msTagline.trim(), msWhatsapp.trim());
    setMsSlug(cleanSlug);
    setMsFeedback('Store identity, link, and support profile saved.');
  };

  const handleSaveManagedStoreBank = (e: FormEvent) => {
    e.preventDefault();
    if (!managedStore) return;
    if (
      !msBankHolder.trim() ||
      !msBankName.trim() ||
      !msBankAccount.trim() ||
      !msBankIfsc.trim()
    ) {
      setMsError('Enter account holder, bank name, account number, and IFSC to save bank details.');
      return;
    }
    setMsError('');
    onUpdateResellerBankDetails(managedStore.id, {
      accountHolderName: msBankHolder.trim(),
      bankName: msBankName.trim(),
      accountNumber: msBankAccount.trim(),
      routingOrIfsc: msBankIfsc.trim().toUpperCase(),
    });
    setMsFeedback('Bank account saved. Weekly Monday payouts are now unlocked for this store.');
  };

  return (
    <main className="flex-1 bg-[#FDF5F2] py-10 lg:py-14">
      <div className="max-w-7xl mx-auto px-6 lg:px-10 space-y-8">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-7 border-b border-[#E4C8BC]">
          <div>
            <p className="font-display italic text-base text-[#8C5A2B]">
              {BRAND_NAME} Owner Admin · Central Account & Shipping Control
            </p>
            <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-medium text-[#522B14]">
              Admin Orders, Listing Costs & Monday Bank Payouts
            </h1>
            <p className="mt-2 text-sm text-[#6E4934] max-w-2xl">
              List jewellery with your cut, packing & delivery baked in. Accept, pack, and ship
              every prepaid order, and transfer reseller commissions to their bank accounts{' '}
              {settings.weeklyPayoutDay.toLowerCase()}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0 self-start lg:self-auto">
            <button
              type="button"
              onClick={handleExportOrdersCsv}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 text-xs font-medium border border-[#DFC1B4] bg-[#FFFBF9] text-[#522B14] hover:border-[#8C5A2B] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#8C5A2B]" aria-hidden="true" />
              <span>Export Orders CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>List New Jewellery</span>
            </button>
          </div>
        </div>

        {/* Owner KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-5">
            <p className="text-xs text-[#78523B]">Prepaid Money in Your Account</p>
            <p className="mt-2 font-display text-3xl font-medium text-[#522B14] tabular-nums">
              {formatCurrency(metrics.totalPrepaidCollected)}
            </p>
            <p className="mt-1 text-xs text-[#8C5A2B] tabular-nums">
              {orders.length} prepaid orders (No COD)
            </p>
          </div>

          <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-5">
            <p className="text-xs text-[#78523B]">Your Net Cut + Packing/Delivery</p>
            <p className="mt-2 font-display text-3xl font-medium text-[#15803D] tabular-nums">
              {formatCurrency(metrics.totalAdminCommission)}
            </p>
            <p className="mt-1 text-xs text-[#78523B] tabular-nums">
              + {formatCurrency(metrics.totalPackingDelivery)} packing & delivery pool
            </p>
          </div>

          <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-5">
            <p className="text-xs text-[#78523B]">Orders to Accept / Pack / Ship</p>
            <p className="mt-2 font-display text-3xl font-medium text-[#B45309] tabular-nums">
              {metrics.toShipCount}
            </p>
            <p className="mt-1 text-xs text-[#78523B] tabular-nums">
              {metrics.newCount} new awaiting your acceptance
            </p>
          </div>

          <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-5">
            <p className="text-xs text-[#78523B]">Pending {settings.weeklyPayoutDay} Transfers</p>
            <p className="mt-2 font-display text-3xl font-medium text-[#522B14] tabular-nums">
              {formatCurrency(metrics.pendingWithdrawalAmount)}
            </p>
            <p className="mt-1 text-xs text-[#78523B] tabular-nums">
              {metrics.pendingWithdrawalCount} requests · {formatCurrency(metrics.totalPaidToSellers)}{' '}
              sent
            </p>
          </div>
        </div>

        {/* Admin Tabs */}
        <div className="flex items-center gap-6 border-b border-[#E4C8BC] overflow-x-auto">
          {(
            [
              {
                id: 'orders',
                label:
                  metrics.newCount > 0
                    ? `Accept, Pack & Ship (${metrics.newCount} New)`
                    : `Accept, Pack & Ship (${orders.length})`,
              },
              {
                id: 'suppliers',
                label:
                  metrics.totalSupplierApprovals > 0
                    ? `Suppliers & Approvals (${metrics.totalSupplierApprovals} Pending)`
                    : `Suppliers & Approvals (${suppliers.length})`,
              },
              {
                id: 'resellers',
                label:
                  metrics.pendingResellersCount > 0
                    ? `Seller Sign-Ups & Policies (${metrics.pendingResellersCount} Pending)`
                    : `Sellers & Policies (${resellers.length})`,
              },
              {
                id: 'claims',
                label:
                  metrics.openClaimsCount > 0
                    ? `Damage Claims (${metrics.openClaimsCount} Open)`
                    : `Damage Claims (${damageClaims.length})`,
              },
              {id: 'catalog', label: `Jewellery & Cost Breakdown (${approvedCatalogProducts.length})`},
              {
                id: 'payouts',
                label: `Central Account & Payouts (${metrics.pendingWithdrawalCount})`,
              },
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

        {/* TAB 1: ORDERS — ACCEPT, PACK & SHIP */}
        {activeTab === 'orders' && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {(
                  [
                    {id: 'all', label: 'All Orders'},
                    {id: 'new', label: 'New (Accept)'},
                    {id: 'accepted', label: 'Accepted'},
                    {id: 'packed', label: 'Packed'},
                    {id: 'dispatched', label: 'Shipped'},
                    {id: 'delivered', label: 'Delivered'},
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setOrderFilter(f.id)}
                    className={`min-h-[34px] px-3 py-1 border transition-colors cursor-pointer ${
                      orderFilter === f.id
                        ? 'border-[#8C5A2B] bg-[#5A3118] text-[#FFFBF9]'
                        : 'border-[#DFC1B4] bg-[#FFFBF9] text-[#78523B] hover:text-[#522B14]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <input
                type="search"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Search order #, customer, or store..."
                className="w-full sm:w-64 min-h-[38px] px-3 py-1.5 text-xs bg-[#FFFBF9] border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
              />
            </div>

            <div className="space-y-4">
              {filteredOrders.length === 0 ? (
                <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-10 text-center text-sm text-[#78523B]">
                  No orders in this stage right now.
                </div>
              ) : (
                filteredOrders.map((ord) => {
                  const statusMeta = FULFILLMENT_LABELS[ord.fulfillmentStatus];
                  const draft = dispatchDrafts[ord.id] ?? {
                    courier: ord.courierName || 'Blue Dart Insured',
                    tracking: ord.trackingNumber || `TRK-${ord.orderNumber.replace('LX-', '')}92`,
                  };

                  return (
                    <div
                      key={ord.id}
                      className={`bg-[#FFFBF9] border p-5 space-y-4 ${
                        ord.fulfillmentStatus === 'new' ? 'border-[#B6824B]' : 'border-[#E4C8BC]'
                      }`}
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#EFE0D8]">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="font-display text-xl font-medium text-[#522B14] tabular-nums">
                              Order #{ord.orderNumber}
                            </span>
                            <span className={`text-xs font-medium ${statusMeta.colorClass}`}>
                              · {statusMeta.label}
                            </span>
                            <span className="text-xs text-[#78523B]">· {ord.placedAt}</span>
                          </div>
                          <p className="text-xs text-[#6E4934]">
                            {ord.resellerBoutiqueName ? (
                              <>
                                Reseller Store:{' '}
                                <strong className="text-[#8C5A2B]">
                                  {ord.resellerBoutiqueName}
                                </strong>{' '}
                                ·{' '}
                              </>
                            ) : (
                              <>Direct {BRAND_NAME} Flagship · </>
                            )}
                            Prepaid ({ord.paymentMethod === 'upi_bank' ? 'UPI / Bank' : 'Card'}) —
                            Received in Your Account
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
                          <div>
                            <span className="text-[#78523B] block">Collected</span>
                            <span className="font-medium text-[#522B14]">
                              {formatCurrency(ord.grandTotal)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[#78523B] block">Your Cut</span>
                            <span className="font-medium text-[#15803D]">
                              +{formatCurrency(ord.adminCommissionTotal)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[#78523B] block">Pack + Deliv</span>
                            <span className="font-medium text-[#522B14]">
                              {formatCurrency(ord.packingTotal + ord.deliveryTotal)}
                            </span>
                          </div>
                          {ord.resellerId && (
                            <div>
                              <span className="text-[#78523B] block">Seller Commission</span>
                              <span className="font-medium text-[#8C5A2B]">
                                {formatCurrency(ord.sellerEarnings)}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                        {/* Customer & Items */}
                        <div className="lg:col-span-6 space-y-2.5 text-xs">
                          <div className="bg-[#FDF5F2] border border-[#EFE0D8] p-3.5 space-y-1">
                            <p className="font-medium text-[#522B14]">{ord.customerName}</p>
                            <p className="text-[#6E4934]">
                              {ord.address}, {ord.postalCode}
                            </p>
                            <p className="text-[#78523B] tabular-nums">
                              {ord.phone} · {ord.email}
                            </p>
                          </div>
                          <ul className="divide-y divide-[#EFE0D8]">
                            {ord.items.map((item, idx) => (
                              <li
                                key={`${item.productId}-${idx}`}
                                className="py-2 flex items-center justify-between gap-3"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <img
                                    src={item.image}
                                    alt={item.name}
                                    className="w-10 h-8 object-cover border border-[#E4C8BC] shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-medium text-[#522B14] truncate">
                                      {item.name} × {item.quantity}
                                    </p>
                                    <p className="text-[#78523B]">
                                      {item.sku} · {item.finish} · {item.size}
                                    </p>
                                  </div>
                                </div>
                                <span className="text-[#522B14] tabular-nums shrink-0">
                                  {formatCurrency(item.unitRetailPrice * item.quantity)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        {/* Step-by-Step Admin Action Panel: Accept -> Pack -> Ship -> Deliver */}
                        <div className="lg:col-span-6 bg-[#FDF5F2] border border-[#E4C8BC] p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-medium text-[#522B14]">
                              Admin Fulfillment Actions
                            </p>
                            <button
                              type="button"
                              onClick={() => setSlipOrder(ord)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium border border-[#DFC1B4] bg-[#FFFBF9] text-[#522B14] hover:border-[#8C5A2B] transition-colors cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5 text-[#8C5A2B]" />
                              <span>Print White-Label Slip</span>
                            </button>
                          </div>

                          {ord.fulfillmentStatus === 'new' && (
                            <div className="space-y-2.5">
                              <p className="text-xs text-[#6E4934]">
                                New prepaid order received. Accept this order to confirm stock and
                                begin packing (seller sees status update immediately).
                              </p>
                              <button
                                type="button"
                                onClick={() => onUpdateShipment(ord.id, 'accepted')}
                                className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                <span>Accept Order</span>
                              </button>
                            </div>
                          )}

                          {ord.fulfillmentStatus === 'accepted' && (
                            <div className="space-y-2.5">
                              <p className="text-xs text-[#6E4934]">
                                Order accepted. Inspect jewellery, place in blush velvet box, and
                                mark packed.
                              </p>
                              <button
                                type="button"
                                onClick={() => onUpdateShipment(ord.id, 'packed')}
                                className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
                              >
                                <PackageCheck className="w-4 h-4" />
                                <span>Mark Packed (Blush Box Ready)</span>
                              </button>
                            </div>
                          )}

                          {ord.fulfillmentStatus === 'packed' && (
                            <div className="space-y-3">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-[11px] text-[#78523B] mb-1">
                                    Courier Partner
                                  </label>
                                  <input
                                    type="text"
                                    value={draft.courier}
                                    onChange={(e) =>
                                      setDispatchDrafts((prev) => ({
                                        ...prev,
                                        [ord.id]: {...draft, courier: e.target.value},
                                      }))
                                    }
                                    className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#FFFBF9] border border-[#DFC1B4] text-[#522B14]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] text-[#78523B] mb-1">
                                    Tracking Number
                                  </label>
                                  <input
                                    type="text"
                                    value={draft.tracking}
                                    onChange={(e) =>
                                      setDispatchDrafts((prev) => ({
                                        ...prev,
                                        [ord.id]: {...draft, tracking: e.target.value},
                                      }))
                                    }
                                    className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#FFFBF9] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                                  />
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateShipment(
                                    ord.id,
                                    'dispatched',
                                    draft.courier.trim() || 'Blue Dart Insured',
                                    draft.tracking.trim() || `TRK-${ord.orderNumber}`
                                  )
                                }
                                className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
                              >
                                <Truck className="w-4 h-4" />
                                <span>Ship Order & Send Tracking</span>
                              </button>
                            </div>
                          )}

                          {ord.fulfillmentStatus === 'dispatched' && (
                            <div className="space-y-2.5">
                              <p className="text-xs text-[#6E4934] tabular-nums">
                                Shipped via <strong>{ord.courierName}</strong> · Tracking:{' '}
                                <strong>{ord.trackingNumber}</strong>
                              </p>
                              <button
                                type="button"
                                onClick={() => onUpdateShipment(ord.id, 'delivered')}
                                className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 text-xs font-medium bg-[#15803D] text-white hover:bg-[#166534] transition-colors cursor-pointer"
                              >
                                <Check className="w-4 h-4" />
                                <span>Mark Delivered & Unlock Seller Commission</span>
                              </button>
                            </div>
                          )}

                          {ord.fulfillmentStatus === 'delivered' && (
                            <div className="text-xs text-[#15803D] space-y-1">
                              <p className="font-medium">
                                Delivered · Seller commission unlocked for Monday bank payout.
                              </p>
                              <p className="text-[#78523B] tabular-nums">
                                {ord.courierName} · {ord.trackingNumber} · Updated {ord.updatedAt}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 2: MANUFACTURER & WHOLESALER APPROVALS + BUSINESS DIRECTORY */}
        {activeTab === 'suppliers' && (
          <div className="space-y-8">
            {/* Section 0: Pending Manufacturer / Wholesaler Business Sign-Ups */}
            {pendingSuppliers.length > 0 && (
              <div className="space-y-4">
                <div>
                  <p className="text-xs font-medium text-[#8C5A2B]">
                    B2B Verification Required
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-medium text-[#522B14]">
                    Pending Manufacturer & Wholesaler Business Sign-Ups ({pendingSuppliers.length})
                  </h2>
                </div>

                <div className="space-y-3">
                  {pendingSuppliers.map((sup) => (
                    <div
                      key={sup.id}
                      className="bg-[#FFFBF9] border-2 border-[#B6824B] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
                    >
                      <div className="space-y-1.5 text-xs">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-display text-2xl font-medium text-[#522B14]">
                            {sup.businessName}
                          </span>
                          <span className="px-2 py-0.5 bg-[#FDF5F2] border border-[#E4C8BC] text-[#8C5A2B] font-medium capitalize">
                            {sup.businessType}
                          </span>
                          <span className="text-[#78523B]">Applied {sup.joinedAt}</span>
                        </div>
                        <p className="text-[#6E4934]">
                          Contact: <strong>{sup.contactName}</strong> ({sup.phone} · {sup.email}) ·{' '}
                          {sup.city}
                        </p>
                        <p className="text-[#78523B] tabular-nums">
                          GSTIN: <strong className="text-[#522B14]">{sup.gstNumber}</strong> · Bank:{' '}
                          {sup.bankDetails.bankName} ({sup.bankDetails.accountNumber} /{' '}
                          {sup.bankDetails.routingOrIfsc})
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onRejectSupplier(sup.id)}
                          className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-medium border border-[#E5A9A4] bg-[#FDECEA] text-[#7A231E] hover:bg-[#FAD6D2] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Decline</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onApproveSupplier(sup.id)}
                          className="inline-flex items-center gap-1.5 min-h-[40px] px-5 py-2 text-xs font-medium bg-[#15803D] text-white hover:bg-[#166534] cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Accept Business</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Section A: Pending Product Submissions */}
            <div className="space-y-4">
              <div>
                <p className="text-xs font-medium text-[#8C5A2B]">
                  Set Your Commission & Approve Manufacturer / Wholesaler Listings
                </p>
                <h2 className="mt-1 font-display text-2xl font-medium text-[#522B14]">
                  Pending Product Submissions ({pendingSupplierProducts.length})
                </h2>
                <p className="text-xs text-[#78523B] mt-1">
                  Manufacturers & wholesalers submit their factory price in ₹. Add your Admin
                  Commission, Packing & Delivery below — once approved, every reseller can add it
                  to their store and sell.
                </p>
              </div>

              {pendingSupplierProducts.length === 0 ? (
                <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-10 text-center space-y-2">
                  <Factory className="w-6 h-6 text-[#15803D] mx-auto" />
                  <p className="font-display text-2xl text-[#522B14]">
                    All supplier submissions reviewed
                  </p>
                  <p className="text-xs text-[#78523B]">
                    When a registered manufacturer or wholesaler lists a new jewellery piece, it
                    will appear here for your commission review.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {pendingSupplierProducts.map((piece) => {
                    const draft = approvalDrafts[piece.id] ?? {
                      adminCommission: String(piece.supplier.adminCommission || 300),
                      packingCharge: String(piece.supplier.packingCharge || 70),
                      deliveryCharge: String(piece.supplier.deliveryCharge || 100),
                      suggestedRetail: String(
                        Math.max(
                          piece.price,
                          piece.supplier.rawWholesaleCost +
                            (piece.supplier.adminCommission || 300) +
                            (piece.supplier.packingCharge || 70) +
                            (piece.supplier.deliveryCharge || 100) +
                            500
                        )
                      ),
                    };
                    const raw = piece.supplier.rawWholesaleCost;
                    const cut = Math.max(0, Number(draft.adminCommission) || 0);
                    const pack = Math.max(0, Number(draft.packingCharge) || 0);
                    const deliv = Math.max(0, Number(draft.deliveryCharge) || 0);
                    const baseTotal = raw + cut + pack + deliv;
                    const retail = Math.max(baseTotal, Number(draft.suggestedRetail) || baseTotal);

                    const updateApprovalField = (
                      field: keyof typeof draft,
                      value: string
                    ) => {
                      setApprovalDrafts((prev) => ({
                        ...prev,
                        [piece.id]: {...draft, [field]: value},
                      }));
                    };

                    return (
                      <div
                        key={piece.id}
                        className="bg-[#FFFBF9] border-2 border-[#B6824B] p-5 space-y-4"
                      >
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#EFE0D8]">
                          <div className="flex items-center gap-4">
                            <div className="w-20 aspect-[4/3] shrink-0 overflow-hidden bg-[#F6E2DA] border border-[#E4C8BC]">
                              <ResilientImage
                                src={piece.image}
                                alt={piece.imageAlt}
                                title={piece.name}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[11px] font-medium px-2 py-0.5 bg-[#FDF5F2] border border-[#E4C8BC] text-[#8C5A2B] capitalize">
                                  {piece.supplier.businessType || 'wholesaler'}
                                </span>
                                <span className="text-xs text-[#78523B] tabular-nums">
                                  {piece.sku} · {piece.category} · Stock: {piece.stockCount}
                                </span>
                              </div>
                              <h3 className="font-display text-2xl font-medium text-[#522B14]">
                                {piece.name}
                              </h3>
                              <p className="text-xs text-[#6E4934]">
                                Submitted by <strong>{piece.supplier.wholesalerName}</strong> (
                                {piece.supplier.wholesalerCity}) · Factory/Wholesale Price:{' '}
                                <strong className="text-[#522B14] tabular-nums">
                                  {formatCurrency(raw)}
                                </strong>
                              </p>
                            </div>
                          </div>

                          <div className="text-left lg:text-right tabular-nums shrink-0">
                            <span className="block text-[11px] text-[#78523B]">
                              All-In Reseller Base Price
                            </span>
                            <span className="font-display text-2xl font-medium text-[#522B14]">
                              {formatCurrency(baseTotal)}
                            </span>
                            <span className="block text-[11px] text-[#15803D] font-medium">
                              Your Admin Cut: +{formatCurrency(cut)} / unit
                            </span>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#FDF5F2] border border-[#EFE0D8] p-4">
                          <div>
                            <label className="block text-[11px] text-[#78523B] mb-1">
                              Your Admin Cut (₹)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={draft.adminCommission}
                              onChange={(e) =>
                                updateApprovalField('adminCommission', e.target.value)
                              }
                              className="w-full min-h-[38px] px-2.5 text-sm font-medium bg-[#FFFBF9] border border-[#DFC1B4] text-[#15803D] tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#78523B] mb-1">
                              Packing Charge (₹)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={draft.packingCharge}
                              onChange={(e) =>
                                updateApprovalField('packingCharge', e.target.value)
                              }
                              className="w-full min-h-[38px] px-2.5 text-sm bg-[#FFFBF9] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#78523B] mb-1">
                              Delivery Charge (₹)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={draft.deliveryCharge}
                              onChange={(e) =>
                                updateApprovalField('deliveryCharge', e.target.value)
                              }
                              className="w-full min-h-[38px] px-2.5 text-sm bg-[#FFFBF9] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#78523B] mb-1">
                              Flagship Price (₹)
                            </label>
                            <input
                              type="number"
                              min={baseTotal}
                              value={draft.suggestedRetail}
                              onChange={(e) =>
                                updateApprovalField('suggestedRetail', e.target.value)
                              }
                              className="w-full min-h-[38px] px-2.5 text-sm bg-[#FFFBF9] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-3">
                          <button
                            type="button"
                            onClick={() => onRejectSupplierProduct(piece.id)}
                            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-medium border border-[#E5A9A4] bg-[#FDECEA] text-[#7A231E] hover:bg-[#FAD6D2] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Decline Listing</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onApproveSupplierProduct(piece.id, {
                                adminCommission: cut,
                                packingCharge: pack,
                                deliveryCharge: deliv,
                                suggestedRetail: retail,
                              })
                            }
                            className="inline-flex items-center gap-1.5 min-h-[40px] px-5 py-2 text-xs font-medium bg-[#15803D] text-white hover:bg-[#166534] cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve & Publish to Resellers</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Section B: Registered Manufacturers & Wholesalers Directory */}
            <div className="bg-[#FFFBF9] border border-[#E4C8BC] overflow-x-auto">
              <div className="px-6 py-4 border-b border-[#E4C8BC] bg-[#FDF5F2]">
                <h3 className="text-sm font-medium text-[#522B14]">
                  Registered Manufacturers & Wholesalers ({suppliers.length})
                </h3>
              </div>
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#E4C8BC] text-xs text-[#78523B]">
                    <th className="py-3 px-6 font-medium">Business & Type</th>
                    <th className="py-3 px-4 font-medium">City & GSTIN</th>
                    <th className="py-3 px-4 font-medium">Bank Account</th>
                    <th className="py-3 px-4 font-medium text-right">Listed</th>
                    <th className="py-3 px-4 font-medium text-right">Wholesale Earned</th>
                    <th className="py-3 px-6 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE0D8]">
                  {reviewedSuppliers.map((sup) => {
                    const supProducts = products.filter(
                      (p) =>
                        p.supplier.supplierId === sup.id ||
                        p.supplier.wholesalerName.toLowerCase() === sup.businessName.toLowerCase()
                    );
                    const supProductIds = new Set(supProducts.map((p) => p.id));
                    const wholesaleEarned = orders.reduce((sum, ord) => {
                      const matching = ord.items.filter(
                        (item) =>
                          item.supplierId === sup.id || supProductIds.has(item.productId)
                      );
                      return (
                        sum +
                        matching.reduce(
                          (s, i) => s + i.unitRawWholesaleCost * i.quantity,
                          0
                        )
                      );
                    }, 0);

                    return (
                      <tr key={sup.id}>
                        <td className="py-3.5 px-6">
                          <p className="font-medium text-[#522B14]">{sup.businessName}</p>
                          <p className="text-xs text-[#8C5A2B] capitalize">
                            {sup.businessType} · {sup.contactName}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          <p className="text-[#522B14]">{sup.city}</p>
                          <p className="text-[#78523B] tabular-nums">{sup.gstNumber}</p>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#6E4934]">
                          <p>{sup.bankDetails.bankName}</p>
                          <p className="text-[#78523B] tabular-nums">
                            {sup.bankDetails.accountNumber} ({sup.bankDetails.routingOrIfsc})
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums text-[#522B14]">
                          {supProducts.length}
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums font-medium text-[#522B14]">
                          {formatCurrency(wholesaleEarned)}
                        </td>
                        <td className="py-3.5 px-6 text-right">
                          <button
                            type="button"
                            onClick={() => onToggleSupplierStatus(sup.id)}
                            className={`text-xs font-medium underline cursor-pointer ${
                              sup.status === 'active'
                                ? 'text-[#15803D]'
                                : 'text-[#B45309]'
                            }`}
                          >
                            {sup.status === 'active'
                              ? 'Active (Pause)'
                              : sup.status === 'pending_verification'
                                ? 'Verify & Activate'
                                : 'Paused (Activate)'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: DAMAGED-ITEM CLAIMS REVIEW DESK */}
        {activeTab === 'claims' && (
          <div className="space-y-5">
            <div>
              <h2 className="font-display text-2xl font-medium text-[#522B14]">
                Damaged-Item Replacement Claims ({settings.damagedReturnWindowHours}h Window)
              </h2>
              <p className="text-xs text-[#78523B] mt-1">
                All sales are final except verified transit damage. Inspect customer unboxing
                proof below to approve a free replacement or decline ineligible requests.
              </p>
            </div>

            {damageClaims.length === 0 ? (
              <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-12 text-center space-y-2">
                <ShieldCheck className="w-6 h-6 text-[#15803D] mx-auto" />
                <p className="font-display text-2xl text-[#522B14]">No damage claims reported</p>
                <p className="text-xs text-[#78523B]">
                  When a customer submits unboxing damage proof via Track Order, it appears here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {damageClaims.map((claim) => {
                  const noteDraft =
                    claimNoteDrafts[claim.id] ??
                    claim.adminNote ??
                    'Verified transit damage. Dispatching a fresh replacement piece via Blue Dart Insured.';
                  return (
                    <div
                      key={claim.id}
                      className={`bg-[#FFFBF9] border p-5 space-y-4 ${
                        claim.status === 'open' ? 'border-[#B6824B]' : 'border-[#E4C8BC]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-[#EFE0D8]">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="font-display text-xl font-medium text-[#522B14] tabular-nums">
                              {claim.claimNumber} · Order #{claim.orderNumber}
                            </span>
                            <span
                              className={`text-xs font-medium ${
                                claim.status === 'approved_replacement'
                                  ? 'text-[#15803D]'
                                  : claim.status === 'rejected'
                                    ? 'text-[#7A231E]'
                                    : 'text-[#B45309]'
                              }`}
                            >
                              {claim.status === 'open' && (
                                <span className="inline-flex items-center gap-1">
                                  <AlertTriangle className="w-3.5 h-3.5" /> Open · Needs Review
                                </span>
                              )}
                              {claim.status === 'approved_replacement' &&
                                'Approved · Free Replacement'}
                              {claim.status === 'rejected' && 'Declined · Not Eligible'}
                            </span>
                          </div>
                          <p className="text-xs text-[#6E4934]">
                            Customer: <strong>{claim.customerName}</strong> ({claim.phone})
                            {claim.resellerBoutiqueName && (
                              <>
                                {' '}
                                · Store:{' '}
                                <strong className="text-[#8C5A2B]">
                                  {claim.resellerBoutiqueName}
                                </strong>
                              </>
                            )}{' '}
                            · Submitted {claim.submittedAt}
                          </p>
                        </div>

                        <span className="text-xs font-medium px-3 py-1 bg-[#FDF5F2] border border-[#E4C8BC] text-[#522B14]">
                          {claim.reason}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                        <div className="lg:col-span-6 flex gap-4 items-start">
                          {claim.proofImageDataUrl && (
                            <img
                              src={claim.proofImageDataUrl}
                              alt={`Unboxing proof for ${claim.orderNumber}`}
                              className="w-28 h-24 object-cover border border-[#E4C8BC] shrink-0 bg-[#F6E2DA]"
                            />
                          )}
                          <div className="space-y-1.5 text-xs">
                            <p className="font-medium text-[#522B14]">Customer Unboxing Note</p>
                            <p className="text-[#6E4934] leading-relaxed">{claim.notes}</p>
                            {!claim.proofImageDataUrl && (
                              <p className="text-[11px] text-[#9E7B67]">
                                No photo uploaded with this claim.
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="lg:col-span-6 bg-[#FDF5F2] border border-[#E4C8BC] p-4 space-y-3 text-xs">
                          {claim.status === 'open' ? (
                            <>
                              <div>
                                <label
                                  htmlFor={`claim-note-${claim.id}`}
                                  className="block text-[11px] text-[#78523B] mb-1"
                                >
                                  Admin Decision Note (Shown to Customer on Track Order)
                                </label>
                                <input
                                  id={`claim-note-${claim.id}`}
                                  type="text"
                                  value={noteDraft}
                                  onChange={(e) =>
                                    setClaimNoteDrafts((prev) => ({
                                      ...prev,
                                      [claim.id]: e.target.value,
                                    }))
                                  }
                                  className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[#FFFBF9] border border-[#DFC1B4] text-[#522B14]"
                                />
                              </div>
                              <div className="flex flex-wrap items-center gap-2.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onResolveDamageClaim(
                                      claim.id,
                                      'approved_replacement',
                                      noteDraft.trim() ||
                                        'Replacement approved — fresh piece shipping via Blue Dart Insured.'
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 text-xs font-medium bg-[#15803D] text-white hover:bg-[#166534] cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Approve Free Replacement</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onResolveDamageClaim(
                                      claim.id,
                                      'rejected',
                                      noteDraft.trim() ||
                                        'Claim declined: outside 48-hour unboxing damage policy.'
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 text-xs font-medium border border-[#E5A9A4] bg-[#FDECEA] text-[#7A231E] hover:bg-[#FAD6D2] cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                  <span>Reject Claim</span>
                                </button>
                              </div>
                            </>
                          ) : (
                            <div className="space-y-1">
                              <p className="font-medium text-[#522B14]">
                                Resolution Recorded ({claim.resolvedAt})
                              </p>
                              <p className="text-[#6E4934]">{claim.adminNote}</p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: JEWELLERY & ADMIN COST / CUT / PACKING / DELIVERY BREAKDOWN */}
        {activeTab === 'catalog' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-xs text-[#78523B]">
                Set your private Wholesaler Cost, Your Cut/Commission, Packing Charge, and Delivery
                Charge. They automatically sum into the All-In Base Price shown to resellers.
              </p>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(true)}
                className="text-xs font-medium text-[#8C5A2B] hover:text-[#522B14] underline cursor-pointer"
              >
                + List Another Jewellery Piece
              </button>
            </div>

            <div className="bg-[#FFFBF9] border border-[#E4C8BC] overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#E4C8BC] bg-[#FDF5F2] text-xs text-[#78523B]">
                    <th className="py-3 px-4 font-medium">Piece & Wholesaler</th>
                    <th className="py-3 px-3 font-medium text-right">Wholesaler Cost</th>
                    <th className="py-3 px-3 font-medium text-right">Your Cut</th>
                    <th className="py-3 px-3 font-medium text-right">Packing</th>
                    <th className="py-3 px-3 font-medium text-right">Delivery</th>
                    <th className="py-3 px-3 font-medium text-right">All-In Base Price</th>
                    <th className="py-3 px-3 font-medium text-center">Stock</th>
                    <th className="py-3 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE0D8]">
                  {approvedCatalogProducts.map((p) => {
                    const draft = pricingDrafts[p.id] ?? {
                      rawWholesaleCost: String(p.supplier.rawWholesaleCost),
                      adminCommission: String(p.supplier.adminCommission),
                      packingCharge: String(p.supplier.packingCharge),
                      deliveryCharge: String(p.supplier.deliveryCharge),
                    };
                    const liveRaw = Number(draft.rawWholesaleCost) || 0;
                    const liveCut = Number(draft.adminCommission) || 0;
                    const livePack = Number(draft.packingCharge) || 0;
                    const liveDeliv = Number(draft.deliveryCharge) || 0;
                    const liveTotal = liveRaw + liveCut + livePack + liveDeliv;
                    const hasChanges =
                      liveRaw !== p.supplier.rawWholesaleCost ||
                      liveCut !== p.supplier.adminCommission ||
                      livePack !== p.supplier.packingCharge ||
                      liveDeliv !== p.supplier.deliveryCharge;

                    const updateField = (
                      field: keyof typeof draft,
                      value: string
                    ) => {
                      setPricingDrafts((prev) => ({
                        ...prev,
                        [p.id]: {...draft, [field]: value},
                      }));
                    };

                    return (
                      <tr key={p.id} className="hover:bg-[#FDF5F2]/50">
                        <td className="py-3.5 px-4 align-middle">
                          <div className="flex items-center gap-3">
                            <div className="w-12 aspect-[4/3] shrink-0 overflow-hidden bg-[#F6E2DA] border border-[#E4C8BC]">
                              <ResilientImage
                                src={p.image}
                                alt={p.imageAlt}
                                title={p.name}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="font-medium text-[#522B14] truncate max-w-[200px]">
                                {p.name}
                              </p>
                              <p className="text-[11px] text-[#78523B] truncate max-w-[200px]">
                                {p.sku} · {p.supplier.wholesalerName} ({p.supplier.wholesalerCity})
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-3 text-right">
                          <input
                            type="number"
                            min={1}
                            value={draft.rawWholesaleCost}
                            onChange={(e) => updateField('rawWholesaleCost', e.target.value)}
                            aria-label={`Wholesaler cost for ${p.name}`}
                            className="w-16 min-h-[32px] px-2 text-xs text-right bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                          />
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <input
                            type="number"
                            min={0}
                            value={draft.adminCommission}
                            onChange={(e) => updateField('adminCommission', e.target.value)}
                            aria-label={`Admin commission cut for ${p.name}`}
                            className="w-16 min-h-[32px] px-2 text-xs text-right bg-[#FFFDFC] border border-[#DFC1B4] text-[#15803D] font-medium tabular-nums"
                          />
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <input
                            type="number"
                            min={0}
                            value={draft.packingCharge}
                            onChange={(e) => updateField('packingCharge', e.target.value)}
                            aria-label={`Packing charge for ${p.name}`}
                            className="w-14 min-h-[32px] px-2 text-xs text-right bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                          />
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <input
                            type="number"
                            min={0}
                            value={draft.deliveryCharge}
                            onChange={(e) => updateField('deliveryCharge', e.target.value)}
                            aria-label={`Delivery charge for ${p.name}`}
                            className="w-14 min-h-[32px] px-2 text-xs text-right bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                          />
                        </td>
                        <td className="py-3.5 px-3 text-right font-medium text-[#522B14] tabular-nums">
                          {formatCurrency(liveTotal)}
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          <div className="inline-flex items-center border border-[#DFC1B4] bg-[#FFFDFC]">
                            <button
                              type="button"
                              onClick={() => onAdjustStock(p.id, -1)}
                              className="w-6 h-7 text-xs text-[#78523B] hover:text-[#522B14] cursor-pointer"
                            >
                              −
                            </button>
                            <span
                              className={`w-8 text-center text-xs tabular-nums ${
                                p.stockCount <= 15
                                  ? 'text-[#B45309] font-semibold'
                                  : 'text-[#522B14]'
                              }`}
                              title={p.stockCount <= 15 ? 'Low stock — consider restocking' : ''}
                            >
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
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {hasChanges && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateProductPricing(p.id, {
                                    rawWholesaleCost: Math.max(1, liveRaw),
                                    adminCommission: Math.max(0, liveCut),
                                    packingCharge: Math.max(0, livePack),
                                    deliveryCharge: Math.max(0, liveDeliv),
                                  })
                                }
                                className="px-2.5 py-1 text-[11px] font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer"
                              >
                                Save
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onToggleProductActive(p.id)}
                              className="text-xs underline text-[#78523B] hover:text-[#522B14] cursor-pointer"
                            >
                              {p.active ? 'Hide' : 'Publish'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: CENTRAL ACCOUNT & MONDAY BANK PAYOUT QUEUE */}
        {activeTab === 'payouts' && (
          <div className="space-y-6">
            <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#EFE0D8]">
                <div>
                  <p className="text-xs font-medium text-[#8C5A2B]">
                    Weekly Bank Settlement Desk · {settings.weeklyPayoutDay}
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-medium text-[#522B14]">
                    Seller Commission Bank Payout Queue
                  </h2>
                </div>
                <Landmark className="w-5 h-5 text-[#8C5A2B]" aria-hidden="true" />
              </div>

              {withdrawals.length === 0 ? (
                <p className="text-sm text-[#78523B]">No withdrawal requests submitted yet.</p>
              ) : (
                <div className="space-y-4">
                  {withdrawals.map((wd) => {
                    const refVal =
                      settlementRefs[wd.id] ?? `MON-UTR-${wd.reference.replace('WD-', '')}`;
                    const storeMatch = resellers.find((r) => r.id === wd.resellerId);
                    const effectiveBank = hasCompleteBankDetails(wd.bankDetails)
                      ? wd.bankDetails
                      : (storeMatch?.bankDetails ?? wd.bankDetails);
                    const bankReady = hasCompleteBankDetails(effectiveBank);
                    return (
                      <div
                        key={wd.id}
                        className="border border-[#E4C8BC] bg-[#FDF5F2] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
                      >
                        <div className="space-y-1.5 text-xs">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="font-display text-xl font-medium text-[#522B14]">
                              {wd.boutiqueName}
                            </span>
                            <span className="text-[#78523B] tabular-nums">
                              {wd.reference} · Requested {wd.requestedAt}
                            </span>
                          </div>

                          {bankReady ? (
                            <div className="bg-[#FFFBF9] border border-[#EFE0D8] p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                              <div>
                                <span className="text-[#78523B] block">Account Holder</span>
                                <span className="font-medium text-[#522B14]">
                                  {effectiveBank.accountHolderName}
                                </span>
                              </div>
                              <div>
                                <span className="text-[#78523B] block">Bank Name</span>
                                <span className="font-medium text-[#522B14]">
                                  {effectiveBank.bankName}
                                </span>
                              </div>
                              <div>
                                <span className="text-[#78523B] block">Account / IBAN</span>
                                <span className="font-medium text-[#522B14] tabular-nums">
                                  {effectiveBank.accountNumber}
                                </span>
                              </div>
                              <div>
                                <span className="text-[#78523B] block">IFSC / Routing</span>
                                <span className="font-medium text-[#522B14] uppercase">
                                  {effectiveBank.routingOrIfsc}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div className="bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#92400E]">
                              <span>
                                Bank account pending for {wd.ownerName} — add bank details before
                                releasing transfer.
                              </span>
                              {storeMatch && (
                                <button
                                  type="button"
                                  onClick={() => openManageStoreModal(storeMatch)}
                                  className="font-medium underline text-[#522B14] cursor-pointer"
                                >
                                  Add Bank Details
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 shrink-0">
                          <div className="text-right">
                            <span className="block text-[11px] text-[#78523B]">Payout Amount</span>
                            <span className="font-display text-2xl font-medium text-[#522B14] tabular-nums">
                              {formatCurrency(wd.amount)}
                            </span>
                          </div>

                          {wd.status === 'paid' ? (
                            <span className="px-3.5 py-2 text-xs font-medium bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]">
                              Paid · {wd.settlementRef}
                            </span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                value={refVal}
                                onChange={(e) =>
                                  setSettlementRefs((prev) => ({
                                    ...prev,
                                    [wd.id]: e.target.value,
                                  }))
                                }
                                placeholder="Bank UTR / Ref"
                                disabled={!bankReady}
                                className="w-36 min-h-[40px] px-2.5 py-1.5 text-xs bg-[#FFFBF9] border border-[#DFC1B4] text-[#522B14] disabled:opacity-50"
                              />
                              <button
                                type="button"
                                disabled={!bankReady}
                                onClick={() => onSettleWithdrawal(wd.id, refVal.trim())}
                                className="min-h-[40px] px-4 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                              >
                                Send & Mark Paid
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Seller Balances Ledger */}
            <div className="bg-[#FFFBF9] border border-[#E4C8BC] overflow-x-auto">
              <div className="px-6 py-4 border-b border-[#E4C8BC] bg-[#FDF5F2]">
                <h3 className="text-sm font-medium text-[#522B14]">
                  Reseller Commission Ledger (Unlocked vs Pending)
                </h3>
              </div>
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#E4C8BC] text-xs text-[#78523B]">
                    <th className="py-3 px-6 font-medium">Store & Owner</th>
                    <th className="py-3 px-4 font-medium">Registered Bank</th>
                    <th className="py-3 px-4 font-medium text-right">Pending Delivery</th>
                    <th className="py-3 px-4 font-medium text-right">Available (Monday)</th>
                    <th className="py-3 px-6 font-medium text-right">Total Paid</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE0D8]">
                  {resellers.map((r) => {
                    const b = computeSellerBalances(r.id, orders, withdrawals);
                    const bankReady = hasCompleteBankDetails(r.bankDetails);
                    return (
                      <tr key={r.id}>
                        <td className="py-3.5 px-6">
                          <p className="font-medium text-[#522B14]">{r.boutiqueName}</p>
                          <p className="text-xs text-[#78523B]">
                            {r.ownerName}
                            {r.managedByAdmin ? ' · Handled by Admin' : ''}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#6E4934]">
                          {bankReady ? (
                            <span className="tabular-nums">
                              {r.bankDetails.bankName} · {r.bankDetails.accountNumber} (
                              {r.bankDetails.routingOrIfsc})
                            </span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[#B45309]">Bank account pending</span>
                              <button
                                type="button"
                                onClick={() => openManageStoreModal(r)}
                                className="text-[#522B14] font-medium underline hover:text-[#8C5A2B] cursor-pointer"
                              >
                                Add Bank
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums text-[#78523B]">
                          {formatCurrency(b.pendingDeliveryEarnings)}
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums font-medium text-[#15803D]">
                          {formatCurrency(b.availableToWithdraw)}
                        </td>
                        <td className="py-3.5 px-6 text-right tabular-nums text-[#522B14]">
                          {formatCurrency(b.totalPaidOut)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Manufacturer & Wholesaler Wholesale Settlement Desk */}
            <div className="bg-[#FFFBF9] border border-[#E4C8BC] overflow-x-auto">
              <div className="px-6 py-4 border-b border-[#E4C8BC] bg-[#FDF5F2] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium text-[#522B14]">
                    Manufacturer & Wholesaler Bank Settlements (Delivered Orders)
                  </h3>
                  <p className="text-xs text-[#78523B] mt-0.5">
                    Settle factory/wholesale payouts directly to each supplier’s bank account once
                    prepaid orders are delivered.
                  </p>
                </div>
                <Factory className="w-4 h-4 text-[#8C5A2B]" aria-hidden="true" />
              </div>
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#E4C8BC] text-xs text-[#78523B]">
                    <th className="py-3 px-6 font-medium">Business & Bank</th>
                    <th className="py-3 px-4 font-medium text-right">Delivered Wholesale</th>
                    <th className="py-3 px-4 font-medium text-right">Already Settled</th>
                    <th className="py-3 px-4 font-medium text-right">Balance Due</th>
                    <th className="py-3 px-6 font-medium text-right">Settle to Bank</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE0D8]">
                  {suppliers
                    .filter((s) => s.status === 'active')
                    .map((sup) => {
                      const supProductIds = new Set(
                        products
                          .filter(
                            (p) =>
                              p.supplier.supplierId === sup.id ||
                              p.supplier.wholesalerName.toLowerCase() ===
                                sup.businessName.toLowerCase()
                          )
                          .map((p) => p.id)
                      );
                      const deliveredWholesale = orders
                        .filter((o) => o.fulfillmentStatus === 'delivered')
                        .reduce((sum, ord) => {
                          const matching = ord.items.filter(
                            (i) => i.supplierId === sup.id || supProductIds.has(i.productId)
                          );
                          return (
                            sum +
                            matching.reduce(
                              (s, i) => s + i.unitRawWholesaleCost * i.quantity,
                              0
                            )
                          );
                        }, 0);
                      const alreadySettled = supplierSettlements
                        .filter((s) => s.supplierId === sup.id)
                        .reduce((sum, s) => sum + s.amount, 0);
                      const balanceDue = Math.max(0, deliveredWholesale - alreadySettled);
                      const utrVal =
                        supplierUtrDrafts[sup.id] ??
                        `NEFT-${sup.businessName.slice(0, 3).toUpperCase()}-${Math.floor(
                          100 + (balanceDue % 899)
                        )}`;

                      return (
                        <tr key={sup.id}>
                          <td className="py-3.5 px-6">
                            <p className="font-medium text-[#522B14]">{sup.businessName}</p>
                            <p className="text-xs text-[#78523B] tabular-nums">
                              {sup.bankDetails.bankName} · {sup.bankDetails.accountNumber} (
                              {sup.bankDetails.routingOrIfsc})
                            </p>
                          </td>
                          <td className="py-3.5 px-4 text-right tabular-nums text-[#522B14]">
                            {formatCurrency(deliveredWholesale)}
                          </td>
                          <td className="py-3.5 px-4 text-right tabular-nums text-[#78523B]">
                            {formatCurrency(alreadySettled)}
                          </td>
                          <td className="py-3.5 px-4 text-right tabular-nums font-medium text-[#15803D]">
                            {formatCurrency(balanceDue)}
                          </td>
                          <td className="py-3.5 px-6 text-right">
                            {balanceDue > 0 ? (
                              <div className="inline-flex items-center gap-2">
                                <input
                                  type="text"
                                  value={utrVal}
                                  onChange={(e) =>
                                    setSupplierUtrDrafts((prev) => ({
                                      ...prev,
                                      [sup.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="NEFT / UTR"
                                  className="w-32 min-h-[36px] px-2 text-xs bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSettleSupplierPayout(sup, balanceDue, utrVal.trim())
                                  }
                                  className="min-h-[36px] px-3.5 py-1.5 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer whitespace-nowrap"
                                >
                                  Pay {formatCurrency(balanceDue)}
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-[#78523B]">Settled</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: PENDING SELLER SIGN-UPS, ACTIVE RESELLERS & POLICIES */}
        {activeTab === 'resellers' && (
          <div className="space-y-6">
            {/* Pending Seller Sign-Up Approval Queue */}
            <div className="bg-[#FFFBF9] border border-[#E4C8BC] p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#EFE0D8]">
                <div>
                  <p className="text-xs font-medium text-[#8C5A2B]">
                    Seller Onboarding Gate · Review Before Going Live
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-medium text-[#522B14]">
                    Pending Reseller Sign-Up Requests ({pendingResellers.length})
                  </h2>
                </div>
                <UserCheck className="w-5 h-5 text-[#8C5A2B]" aria-hidden="true" />
              </div>

              {pendingResellers.length === 0 ? (
                <p className="text-xs text-[#78523B]">
                  No pending seller sign-ups right now. Every new reseller registration will appear
                  here for your approval before their store goes live.
                </p>
              ) : (
                <div className="space-y-4">
                  {pendingResellers.map((seller) => (
                    <div
                      key={seller.id}
                      className="border-2 border-[#B6824B] bg-[#FDF5F2] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
                    >
                      <div className="space-y-2 text-xs flex-1">
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="font-display text-2xl font-medium text-[#522B14]">
                            {seller.boutiqueName}
                          </span>
                          <span className="px-2.5 py-0.5 bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309] font-medium">
                            Pending Approval
                          </span>
                          <span className="text-[#78523B]">Applied {seller.joinedAt}</span>
                        </div>
                        <p className="text-[#6E4934]">
                          Applicant: <strong>{seller.ownerName}</strong> ({seller.email}) ·
                          Requested Store Link:{' '}
                          <strong className="text-[#522B14]">
                            {settings.primaryDomain}/{seller.slug}
                          </strong>
                          {seller.customDomain && <> · Own Domain: {seller.customDomain}</>}
                        </p>
                        {hasCompleteBankDetails(seller.bankDetails) ? (
                          <div className="bg-[#FFFBF9] border border-[#EFE0D8] p-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                            <div>
                              <span className="text-[#78523B] block">Account Holder</span>
                              <span className="font-medium text-[#522B14]">
                                {seller.bankDetails.accountHolderName}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#78523B] block">Bank & Account</span>
                              <span className="font-medium text-[#522B14] tabular-nums">
                                {seller.bankDetails.bankName} · {seller.bankDetails.accountNumber}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#78523B] block">IFSC Code</span>
                              <span className="font-medium text-[#522B14] uppercase">
                                {seller.bankDetails.routingOrIfsc}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 text-xs text-[#92400E]">
                            Bank account pending (to be added later — payouts held until bank
                            details are saved)
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onRejectReseller(seller.id)}
                          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 text-xs font-medium border border-[#E5A9A4] bg-[#FDECEA] text-[#7A231E] hover:bg-[#FAD6D2] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Decline Sign-Up</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onApproveReseller(seller.id)}
                          className="inline-flex items-center gap-1.5 min-h-[42px] px-5 py-2 text-xs font-medium bg-[#15803D] text-white hover:bg-[#166534] cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Accept Seller Sign-Up</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#FFFBF9] border border-[#E4C8BC] overflow-x-auto">
              <div className="px-6 py-4 border-b border-[#E4C8BC] bg-[#FDF5F2] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-medium text-[#522B14]">
                    Approved & Managed Stores ({reviewedResellers.length})
                  </h2>
                  <p className="text-xs text-[#78523B] mt-0.5">
                    Create partner stores directly, operate Admin-handled storefronts, curate their
                    catalog prices, or add pending bank accounts later.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCsError('');
                    setIsCreateStoreOpen(true);
                  }}
                  className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Store</span>
                </button>
              </div>
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#E4C8BC] text-xs text-[#78523B]">
                    <th className="py-3 px-6 font-medium">Store Name & Link</th>
                    <th className="py-3 px-4 font-medium">Management & Domain</th>
                    <th className="py-3 px-4 font-medium">Owner & Bank</th>
                    <th className="py-3 px-4 font-medium text-right">Products</th>
                    <th className="py-3 px-6 font-medium text-right">Actions & Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE0D8]">
                  {reviewedResellers.map((r) => {
                    const bankReady = hasCompleteBankDetails(r.bankDetails);
                    return (
                      <tr key={r.id}>
                        <td className="py-3.5 px-6">
                          <div className="flex items-center gap-3">
                            {r.emblemUrl && (
                              <img
                                src={r.emblemUrl}
                                alt={`${r.boutiqueName} emblem`}
                                className="w-9 h-9 rounded-full object-cover border border-[#DFC1B4] shrink-0"
                              />
                            )}
                            <div>
                              <p className="font-medium text-[#522B14]">{r.boutiqueName}</p>
                              <button
                                type="button"
                                onClick={() => onPreviewBoutique(r.slug)}
                                className="text-xs text-[#8C5A2B] hover:text-[#522B14] underline cursor-pointer"
                              >
                                {settings.primaryDomain}/{r.slug}
                              </button>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs space-y-1">
                          <p className="font-medium text-[#522B14]">
                            {r.managedByAdmin ? 'Handled by Admin' : 'Partner Self-Managed'}
                          </p>
                          {r.customDomain ? (
                            <div className="space-y-0.5">
                              <p className="text-[#6E4934]">{r.customDomain}</p>
                              {r.customDomainStatus === 'verified' ? (
                                <span className="text-[#15803D] font-medium">DNS Verified</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onVerifyResellerDomain(r.id)}
                                  className="text-[#B45309] underline hover:text-[#522B14] cursor-pointer"
                                >
                                  Pending DNS (Verify)
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[#78523B] block">Official storefront link</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          <p className="text-[#522B14] font-medium">Owner: {r.ownerName}</p>
                          {bankReady ? (
                            <p className="text-[#78523B] tabular-nums">
                              {r.bankDetails.bankName} · {r.bankDetails.accountNumber}
                            </p>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2 mt-0.5">
                              <span className="text-[#B45309]">Bank account pending</span>
                              <button
                                type="button"
                                onClick={() => openManageStoreModal(r)}
                                className="text-[#522B14] font-medium underline hover:text-[#8C5A2B] cursor-pointer"
                              >
                                Add Bank
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums text-[#522B14]">
                          {r.listings.length}
                        </td>
                        <td className="py-3.5 px-6 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-3">
                            <button
                              type="button"
                              onClick={() => openManageStoreModal(r)}
                              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 text-xs font-medium bg-[#F6E2DA] border border-[#DFC1B4] text-[#522B14] hover:border-[#8C5A2B] cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Manage Store</span>
                            </button>
                            {r.status === 'rejected' ? (
                              <button
                                type="button"
                                onClick={() => onApproveReseller(r.id)}
                                className="text-xs font-medium text-[#7A231E] underline cursor-pointer"
                              >
                                Declined (Approve)
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onToggleResellerStatus(r.id)}
                                className={`text-xs font-medium underline cursor-pointer ${
                                  r.status === 'active' ? 'text-[#15803D]' : 'text-[#B45309]'
                                }`}
                              >
                                {r.status === 'active' ? 'Active (Pause)' : 'Paused (Activate)'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleSaveSettingsForm}
                className="lg:col-span-7 bg-[#FFFBF9] border border-[#E4C8BC] p-6 space-y-4"
              >
                <div className="flex items-center gap-2 text-[#522B14]">
                  <ShieldCheck className="w-4 h-4 text-[#8C5A2B]" />
                  <h3 className="text-sm font-medium">Domain, Billing, Return & Payout Rules</h3>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="set-domain" className="block text-xs text-[#78523B] mb-1.5">
                      Primary Brand Domain
                    </label>
                    <input
                      id="set-domain"
                      type="text"
                      value={primaryDomainDraft}
                      onChange={(e) => setPrimaryDomainDraft(e.target.value)}
                      placeholder="luxuraa.in"
                      className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="set-day" className="block text-xs text-[#78523B] mb-1.5">
                      Weekly Bank Payout Day
                    </label>
                    <input
                      id="set-day"
                      type="text"
                      value={payoutDayDraft}
                      onChange={(e) => setPayoutDayDraft(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="set-dmg" className="block text-xs text-[#78523B] mb-1.5">
                      Damaged Claim Window (Hrs)
                    </label>
                    <input
                      id="set-dmg"
                      type="number"
                      min={12}
                      value={damageWindowDraft}
                      onChange={(e) => setDamageWindowDraft(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                    />
                  </div>
                </div>

                <div className="text-xs text-[#6E4934] bg-[#FDF5F2] border border-[#EFE0D8] p-3.5 space-y-1">
                  <p className="font-medium text-[#522B14]">Active Policies Enforced at Checkout:</p>
                  <p>• Prepaid Only — Cash on Delivery (COD) is disabled across all stores.</p>
                  <p>
                    • All Sales Final — Returns or replacements are approved only for damaged
                    items with unboxing proof.
                  </p>
                  <p>
                    • Central Account — All customer payments come directly to {BRAND_NAME}’s
                    account.
                  </p>
                </div>

                <div className="flex items-center justify-between pt-2">
                  {settingsSaved ? (
                    <span className="text-xs font-medium text-[#15803D]">Policies saved.</span>
                  ) : (
                    <span className="text-xs text-[#78523B]">Applies immediately sitewide.</span>
                  )}
                  <button
                    type="submit"
                    className="min-h-[40px] px-5 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer"
                  >
                    Save Rules
                  </button>
                </div>
              </form>

              <div className="lg:col-span-5 bg-[#FFFBF9] border border-[#E4C8BC] p-6 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <h3 className="text-sm font-medium text-[#522B14]">Reset Demo Workspace</h3>
                  <p className="text-xs text-[#78523B] leading-relaxed">
                    Restore the default {BRAND_NAME} catalogue, sample reseller stores, orders, and
                    Monday payout records.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onResetDemoData}
                  className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 py-2 text-xs font-medium border border-[#DFC1B4] text-[#522B14] hover:border-[#8C5A2B] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Sample Data</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* LIST NEW JEWELLERY MODAL WITH COST + CUT + PACKING + DELIVERY BREAKDOWN */}
      {isAddModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-jewel-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#3C1E0E]/45 backdrop-blur-sm p-4 overflow-y-auto"
          onClick={() => setIsAddModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl bg-[#FFFBF9] border border-[#E4C8BC] shadow-2xl my-auto max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-[#FDF5F2] border-b border-[#E4C8BC] flex items-center justify-between">
              <div>
                <h2 id="add-jewel-title" className="font-display text-2xl font-medium text-[#522B14]">
                  List New Jewellery Piece
                </h2>
                <p className="text-xs text-[#78523B]">
                  Add your cost, commission cut, packing & delivery charges to auto-set the
                  reseller base price.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                aria-label="Close modal"
                className="w-9 h-9 inline-flex items-center justify-center text-[#78523B] hover:text-[#522B14] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateProduct} className="p-6 space-y-5">
              {addError && (
                <div className="p-3 text-xs text-[#7A231E] bg-[#FDECEA] border border-[#E5A9A4]">
                  {addError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="wh-name" className="block text-xs text-[#78523B] mb-1">
                    Jewellery Name
                  </label>
                  <input
                    id="wh-name"
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Étoile Pavé Bangle"
                    className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
                <div>
                  <label htmlFor="wh-sku" className="block text-xs text-[#78523B] mb-1">
                    SKU Code
                  </label>
                  <input
                    id="wh-sku"
                    type="text"
                    required
                    value={newSku}
                    onChange={(e) => setNewSku(e.target.value)}
                    placeholder="LX-BR-512"
                    className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="wh-cat" className="block text-xs text-[#78523B] mb-1">
                    Category
                  </label>
                  <select
                    id="wh-cat"
                    value={newCategory}
                    onChange={(e) =>
                      setNewCategory(e.target.value as Exclude<JewelryCategory, 'All'>)
                    }
                    className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  >
                    <option value="Necklaces">Necklaces</option>
                    <option value="Earrings">Earrings</option>
                    <option value="Bracelets">Bracelets</option>
                    <option value="Rings">Rings</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="wh-img" className="block text-xs text-[#78523B] mb-1">
                    Studio Photograph Preset
                  </label>
                  <select
                    id="wh-img"
                    value={newImage}
                    onChange={(e) => {
                      setNewImage(e.target.value);
                      setUploadedImageUrl(null);
                      setUploadedFileName('');
                    }}
                    className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  >
                    {STUDIO_IMAGE_PRESETS.map((img) => (
                      <option key={img.url} value={img.url}>
                        {img.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Upload Jewellery Photograph + Live Preview */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-3.5 bg-[#FDF5F2] border border-[#E4C8BC]">
                <div className="w-20 h-20 shrink-0 overflow-hidden bg-[#F6E2DA] border border-[#DFC1B4]">
                  <ResilientImage
                    key={uploadedImageUrl || newImage}
                    src={uploadedImageUrl || newImage}
                    alt={newName.trim() || 'Jewellery preview'}
                    title={newName.trim() || BRAND_NAME}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-[#522B14]">
                      Upload Jewellery Photo
                    </p>
                    <span className="text-[11px] text-[#78523B]">
                      {uploadedImageUrl ? 'Custom photo selected' : 'Using studio preset'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label className="inline-flex items-center justify-center gap-2 min-h-[38px] px-4 py-1.5 text-xs font-medium border border-[#DFC1B4] bg-[#FFFDFC] text-[#522B14] hover:border-[#8C5A2B] cursor-pointer">
                      <Upload className="w-3.5 h-3.5 text-[#8C5A2B]" />
                      <span className="truncate max-w-[210px]">
                        {isUploadingImage
                          ? 'Uploading photo...'
                          : uploadedFileName || 'Choose Image (JPG, PNG, WebP)'}
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleAdminImageUpload}
                        className="sr-only"
                      />
                    </label>
                    {uploadedImageUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setUploadedImageUrl(null);
                          setUploadedFileName('');
                        }}
                        className="min-h-[38px] px-3 py-1.5 text-xs text-[#7A231E] hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-[#78523B]">
                    Upload your own product photograph (up to 5 MB) or pick a studio preset above.
                  </p>
                </div>
              </div>

              <div>
                <label htmlFor="wh-sub" className="block text-xs text-[#78523B] mb-1">
                  Short Subtitle
                </label>
                <input
                  id="wh-sub"
                  type="text"
                  value={newSubtitle}
                  onChange={(e) => setNewSubtitle(e.target.value)}
                  placeholder="3.0 µm 18K gold vermeil with hand-set AAA zirconia"
                  className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                />
              </div>

              {/* Explicit Admin Cost + Cut + Packing + Delivery Breakdown */}
              <div className="bg-[#FDF5F2] border border-[#E4C8BC] p-4 space-y-4">
                <p className="text-xs font-medium text-[#522B14]">
                  Admin Pricing Breakdown (Private — Auto-Calculates Reseller Base Price)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label htmlFor="wh-raw" className="block text-[11px] text-[#78523B] mb-1">
                      Wholesaler Cost (₹)
                    </label>
                    <input
                      id="wh-raw"
                      type="number"
                      min={1}
                      required
                      value={newRawCost}
                      onChange={(e) => setNewRawCost(e.target.value)}
                      className="w-full min-h-[38px] px-2.5 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="wh-cut" className="block text-[11px] text-[#78523B] mb-1">
                      Your Cut / Comm (₹)
                    </label>
                    <input
                      id="wh-cut"
                      type="number"
                      min={0}
                      required
                      value={newAdminCut}
                      onChange={(e) => setNewAdminCut(e.target.value)}
                      className="w-full min-h-[38px] px-2.5 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#15803D] font-medium tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="wh-pack" className="block text-[11px] text-[#78523B] mb-1">
                      Packing Charge (₹)
                    </label>
                    <input
                      id="wh-pack"
                      type="number"
                      min={0}
                      required
                      value={newPackingCharge}
                      onChange={(e) => setNewPackingCharge(e.target.value)}
                      className="w-full min-h-[38px] px-2.5 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="wh-deliv" className="block text-[11px] text-[#78523B] mb-1">
                      Delivery Charge (₹)
                    </label>
                    <input
                      id="wh-deliv"
                      type="number"
                      min={0}
                      required
                      value={newDeliveryCharge}
                      onChange={(e) => setNewDeliveryCharge(e.target.value)}
                      className="w-full min-h-[38px] px-2.5 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#E4C8BC] text-xs tabular-nums">
                  <span>
                    All-In Reseller Base Price:{' '}
                    <strong className="text-base text-[#522B14]">
                      {formatCurrency(computedNewBasePrice)}
                    </strong>
                  </span>
                  <div className="flex items-center gap-3">
                    <label htmlFor="wh-retail" className="text-[#78523B]">
                      Flagship Price (₹):
                    </label>
                    <input
                      id="wh-retail"
                      type="number"
                      min={computedNewBasePrice}
                      value={newSuggestedRetail}
                      onChange={(e) => setNewSuggestedRetail(e.target.value)}
                      className="w-20 min-h-[34px] px-2 text-xs bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                    />
                    <label htmlFor="wh-stock" className="text-[#78523B]">
                      Stock:
                    </label>
                    <input
                      id="wh-stock"
                      type="number"
                      min={1}
                      value={newStock}
                      onChange={(e) => setNewStock(e.target.value)}
                      className="w-16 min-h-[34px] px-2 text-xs bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="wh-sup" className="block text-xs text-[#78523B] mb-1">
                    Wholesaler Name (Private)
                  </label>
                  <input
                    id="wh-sup"
                    type="text"
                    required
                    value={newWholesalerName}
                    onChange={(e) => setNewWholesalerName(e.target.value)}
                    placeholder="Jaipur Vermeil House"
                    className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
                <div>
                  <label htmlFor="wh-city" className="block text-xs text-[#78523B] mb-1">
                    City
                  </label>
                  <input
                    id="wh-city"
                    type="text"
                    value={newWholesalerCity}
                    onChange={(e) => setNewWholesalerCity(e.target.value)}
                    placeholder="Jaipur"
                    className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
                <div>
                  <label htmlFor="wh-contact" className="block text-xs text-[#78523B] mb-1">
                    Wholesaler Contact
                  </label>
                  <input
                    id="wh-contact"
                    type="text"
                    value={newWholesalerContact}
                    onChange={(e) => setNewWholesalerContact(e.target.value)}
                    placeholder="trade@jaipurvermeil.in"
                    className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="min-h-[42px] px-5 py-2 text-xs text-[#78523B] hover:text-[#522B14] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUploadingImage}
                  className="min-h-[42px] px-6 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isUploadingImage ? 'Uploading Photo...' : 'Publish Jewellery Piece'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREATE STORE MODAL (ADMIN-CREATED / ADMIN-HANDLED STORES) */}
      {isCreateStoreOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-create-store-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#3C1E0E]/45 backdrop-blur-sm p-4 overflow-y-auto"
          onClick={() => setIsCreateStoreOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-[#FFFBF9] border border-[#DFC1B4] p-6 sm:p-8 shadow-2xl my-auto"
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#E4C8BC]">
              <div>
                <p className="font-display italic text-sm text-[#8C5A2B]">
                  {BRAND_NAME} Store Provisioning
                </p>
                <h2
                  id="admin-create-store-title"
                  className="font-display text-2xl font-medium text-[#522B14]"
                >
                  Create Live Store
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateStoreOpen(false)}
                aria-label="Close modal"
                className="w-9 h-9 flex items-center justify-center border border-[#DFC1B4] text-[#522B14] hover:border-[#8C5A2B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitCreateStore} className="mt-5 space-y-4">
              {csError && (
                <div className="p-3 text-xs text-[#7A231E] bg-[#FDECEA] border border-[#E5A9A4]">
                  {csError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cs-store" className="block text-xs text-[#78523B] mb-1">
                    Store Name *
                  </label>
                  <input
                    id="cs-store"
                    type="text"
                    required
                    value={csStoreName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCsStoreName(val);
                      if (!csSlugEdited) {
                        setCsSlug(slugifyBoutique(val));
                      }
                    }}
                    placeholder="e.g. Catu's Jewellery"
                    className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
                <div>
                  <label htmlFor="cs-owner" className="block text-xs text-[#78523B] mb-1">
                    Store Owner Name *
                  </label>
                  <input
                    id="cs-owner"
                    type="text"
                    required
                    value={csOwnerName}
                    onChange={(e) => setCsOwnerName(e.target.value)}
                    placeholder="e.g. Catherine"
                    className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cs-slug" className="block text-xs text-[#78523B] mb-1">
                    Storefront Link ({settings.primaryDomain}/…)
                  </label>
                  <input
                    id="cs-slug"
                    type="text"
                    required
                    value={csSlug}
                    onChange={(e) => {
                      setCsSlugEdited(true);
                      setCsSlug(slugifyBoutique(e.target.value));
                    }}
                    placeholder="catus-jewellery"
                    className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
                <div>
                  <label htmlFor="cs-email" className="block text-xs text-[#78523B] mb-1">
                    Owner Contact Email (Optional)
                  </label>
                  <input
                    id="cs-email"
                    type="email"
                    value={csEmail}
                    onChange={(e) => setCsEmail(e.target.value)}
                    placeholder="owner@store.in"
                    className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cs-tagline" className="block text-xs text-[#78523B] mb-1">
                    Store Tagline (Optional)
                  </label>
                  <input
                    id="cs-tagline"
                    type="text"
                    value={csTagline}
                    onChange={(e) => setCsTagline(e.target.value)}
                    placeholder="Curated 18K gold-vermeil jewellery"
                    className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
                <div>
                  <label htmlFor="cs-whatsapp" className="block text-xs text-[#78523B] mb-1">
                    WhatsApp Support Number (Optional)
                  </label>
                  <input
                    id="cs-whatsapp"
                    type="text"
                    value={csWhatsapp}
                    onChange={(e) => setCsWhatsapp(e.target.value)}
                    placeholder="+91 98XXXXXXXX"
                    className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="cs-domain" className="block text-xs text-[#78523B] mb-1">
                  Custom Domain (Optional)
                </label>
                <input
                  id="cs-domain"
                  type="text"
                  value={csCustomDomain}
                  onChange={(e) => setCsCustomDomain(e.target.value)}
                  placeholder="shop.brandname.in"
                  className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                />
              </div>

              <div className="bg-[#FDF5F2] border border-[#EFE0D8] p-4 space-y-2.5 text-xs text-[#522B14]">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={csManagedByAdmin}
                    onChange={(e) => setCsManagedByAdmin(e.target.checked)}
                    className="mt-0.5 accent-[#5A3118]"
                  />
                  <span>
                    <strong>Handled by Admin:</strong> Luxuraa Admin curates products, sets selling
                    prices, manages store details, and oversees payouts on the owner&apos;s behalf.
                  </span>
                </label>
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={csIncludeFlagshipCatalog}
                    onChange={(e) => setCsIncludeFlagshipCatalog(e.target.checked)}
                    className="mt-0.5 accent-[#5A3118]"
                  />
                  <span>
                    Pre-list all approved Luxuraa jewellery pieces at standard flagship retail
                    prices immediately.
                  </span>
                </label>
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={csAddBankLater}
                    onChange={(e) => setCsAddBankLater(e.target.checked)}
                    className="mt-0.5 accent-[#5A3118]"
                  />
                  <span>
                    <strong>Bank account will add later:</strong> Launch the store right away and
                    add payout bank details later before releasing Monday transfers.
                  </span>
                </label>
              </div>

              {!csAddBankLater && (
                <div className="bg-[#FDF5F2] border border-[#E4C8BC] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="cs-bank-holder" className="block text-xs text-[#78523B] mb-1">
                      Account Holder Name *
                    </label>
                    <input
                      id="cs-bank-holder"
                      type="text"
                      value={csBankHolder}
                      onChange={(e) => setCsBankHolder(e.target.value)}
                      placeholder={csOwnerName || 'Account holder'}
                      className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="cs-bank-name" className="block text-xs text-[#78523B] mb-1">
                      Bank Name *
                    </label>
                    <input
                      id="cs-bank-name"
                      type="text"
                      value={csBankName}
                      onChange={(e) => setCsBankName(e.target.value)}
                      placeholder="HDFC Bank"
                      className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="cs-bank-acc" className="block text-xs text-[#78523B] mb-1">
                      Account Number *
                    </label>
                    <input
                      id="cs-bank-acc"
                      type="text"
                      value={csBankAccount}
                      onChange={(e) => setCsBankAccount(e.target.value)}
                      placeholder="004190812345"
                      className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="cs-bank-ifsc" className="block text-xs text-[#78523B] mb-1">
                      IFSC / Routing Code *
                    </label>
                    <input
                      id="cs-bank-ifsc"
                      type="text"
                      value={csBankIfsc}
                      onChange={(e) => setCsBankIfsc(e.target.value.toUpperCase())}
                      placeholder="HDFC0000412"
                      className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] uppercase"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreateStoreOpen(false)}
                  className="min-h-[42px] px-5 py-2 text-xs text-[#78523B] hover:text-[#522B14] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-6 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer"
                >
                  Create & Launch Store
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADMIN STORE MANAGEMENT DESK MODAL (OPERATE STORE, BANK ACCOUNT & CATALOG) */}
      {managedStore && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="manage-store-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#3C1E0E]/45 backdrop-blur-sm p-4 overflow-y-auto"
          onClick={() => setManagingStoreId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl bg-[#FFFBF9] border border-[#DFC1B4] p-6 sm:p-8 shadow-2xl my-auto max-h-[92vh] overflow-y-auto space-y-6"
          >
            {/* Header */}
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#E4C8BC]">
              <div className="flex items-center gap-3.5">
                {managedStore.emblemUrl ? (
                  <img
                    src={managedStore.emblemUrl}
                    alt={`${managedStore.boutiqueName} emblem`}
                    className="w-12 h-12 rounded-full object-cover border border-[#DFC1B4]"
                  />
                ) : (
                  <div className="w-12 h-12 bg-[#F6E2DA] border border-[#DFC1B4] flex items-center justify-center text-[#8C5A2B]">
                    <Store className="w-5 h-5" />
                  </div>
                )}
                <div>
                  <p className="font-display italic text-sm text-[#8C5A2B]">
                    Admin Store Management Desk · Owner: {managedStore.ownerName}
                  </p>
                  <h2
                    id="manage-store-title"
                    className="font-display text-2xl font-medium text-[#522B14]"
                  >
                    {managedStore.boutiqueName}
                  </h2>
                  <p className="text-xs text-[#78523B]">
                    {settings.primaryDomain}/{managedStore.slug} ·{' '}
                    {managedStore.managedByAdmin ? 'Handled by Admin' : 'Partner Self-Managed'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setManagingStoreId(null);
                    onPreviewBoutique(managedStore.slug);
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Storefront</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleResellerManagedByAdmin(managedStore.id)}
                  className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium border border-[#DFC1B4] bg-[#FDF5F2] text-[#522B14] hover:border-[#8C5A2B] cursor-pointer"
                >
                  {managedStore.managedByAdmin
                    ? 'Switch to Partner-Managed'
                    : 'Mark Handled by Admin'}
                </button>
                <button
                  type="button"
                  onClick={() => setManagingStoreId(null)}
                  aria-label="Close modal"
                  className="w-9 h-9 flex items-center justify-center border border-[#DFC1B4] text-[#522B14] hover:border-[#8C5A2B] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {msError && (
              <div className="p-3 text-xs text-[#7A231E] bg-[#FDECEA] border border-[#E5A9A4]">
                {msError}
              </div>
            )}
            {msFeedback && (
              <div className="p-3 text-xs text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0]">
                {msFeedback}
              </div>
            )}

            {/* Earnings & Payout Summary */}
            {(() => {
              const bal = computeSellerBalances(managedStore.id, orders, withdrawals);
              const bankComplete = hasCompleteBankDetails(managedStore.bankDetails);
              return (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-[#FDF5F2] border border-[#EFE0D8] p-4">
                  <div>
                    <p className="text-xs text-[#78523B]">Available Commission</p>
                    <p className="mt-1 font-display text-2xl font-medium text-[#15803D] tabular-nums">
                      {formatCurrency(bal.availableToWithdraw)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#78523B]">Pending Delivery / Paid</p>
                    <p className="mt-1 font-display text-xl font-medium text-[#522B14] tabular-nums">
                      {formatCurrency(bal.pendingDeliveryEarnings)} · Paid{' '}
                      {formatCurrency(bal.totalPaidOut)}
                    </p>
                  </div>
                  <div className="flex flex-col justify-between items-start sm:items-end">
                    <span className="text-xs text-[#78523B]">
                      {formatBankSummary(managedStore.bankDetails)}
                    </span>
                    <button
                      type="button"
                      disabled={!bankComplete || bal.availableToWithdraw <= 0}
                      onClick={() => {
                        onRequestWithdrawal(managedStore, bal.availableToWithdraw);
                        setMsFeedback(
                          `Queued payout of ${formatCurrency(bal.availableToWithdraw)} for ${settings.weeklyPayoutDay}.`
                        );
                      }}
                      className="mt-2 min-h-[36px] px-3.5 py-1.5 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      Queue Monday Payout
                    </button>
                  </div>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Store Identity Form */}
              <form
                onSubmit={handleSaveManagedStoreIdentity}
                className="border border-[#E4C8BC] bg-[#FDF5F2] p-5 space-y-3.5"
              >
                <h3 className="text-sm font-medium text-[#522B14]">Store Name, Link & Profile</h3>
                <div>
                  <label htmlFor="ms-name" className="block text-xs text-[#78523B] mb-1">
                    Store Name
                  </label>
                  <input
                    id="ms-name"
                    type="text"
                    required
                    value={msStoreName}
                    onChange={(e) => setMsStoreName(e.target.value)}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
                <div>
                  <label htmlFor="ms-slug" className="block text-xs text-[#78523B] mb-1">
                    Store Link Slug ({settings.primaryDomain}/…)
                  </label>
                  <input
                    id="ms-slug"
                    type="text"
                    required
                    value={msSlug}
                    onChange={(e) => setMsSlug(slugifyBoutique(e.target.value))}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
                <div>
                  <label htmlFor="ms-tagline" className="block text-xs text-[#78523B] mb-1">
                    Storefront Tagline
                  </label>
                  <input
                    id="ms-tagline"
                    type="text"
                    value={msTagline}
                    onChange={(e) => setMsTagline(e.target.value)}
                    placeholder="Curated 18K gold-vermeil jewellery"
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
                <div>
                  <label htmlFor="ms-whatsapp" className="block text-xs text-[#78523B] mb-1">
                    WhatsApp Support Number
                  </label>
                  <input
                    id="ms-whatsapp"
                    type="text"
                    value={msWhatsapp}
                    onChange={(e) => setMsWhatsapp(e.target.value)}
                    placeholder="+91 98XXXXXXXX"
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[38px] px-4 py-1.5 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer"
                >
                  Save Store Profile
                </button>
              </form>

              {/* Bank Account Desk ("Add Later") */}
              <form
                onSubmit={handleSaveManagedStoreBank}
                className="border border-[#E4C8BC] bg-[#FDF5F2] p-5 space-y-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium text-[#522B14]">
                    Owner Bank Account (Payouts)
                  </h3>
                  <span
                    className={`text-xs font-medium ${
                      hasCompleteBankDetails(managedStore.bankDetails)
                        ? 'text-[#15803D]'
                        : 'text-[#B45309]'
                    }`}
                  >
                    {hasCompleteBankDetails(managedStore.bankDetails)
                      ? 'Verified for Payouts'
                      : 'Pending — Add Later'}
                  </span>
                </div>
                <div>
                  <label htmlFor="ms-bank-holder" className="block text-xs text-[#78523B] mb-1">
                    Account Holder Name
                  </label>
                  <input
                    id="ms-bank-holder"
                    type="text"
                    value={msBankHolder}
                    onChange={(e) => setMsBankHolder(e.target.value)}
                    placeholder={managedStore.ownerName}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
                <div>
                  <label htmlFor="ms-bank-name" className="block text-xs text-[#78523B] mb-1">
                    Bank Name
                  </label>
                  <input
                    id="ms-bank-name"
                    type="text"
                    value={msBankName}
                    onChange={(e) => setMsBankName(e.target.value)}
                    placeholder="e.g. HDFC Bank / ICICI Bank"
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="ms-bank-acc" className="block text-xs text-[#78523B] mb-1">
                      Account Number
                    </label>
                    <input
                      id="ms-bank-acc"
                      type="text"
                      value={msBankAccount}
                      onChange={(e) => setMsBankAccount(e.target.value)}
                      placeholder="Account number"
                      className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="ms-bank-ifsc" className="block text-xs text-[#78523B] mb-1">
                      IFSC Code
                    </label>
                    <input
                      id="ms-bank-ifsc"
                      type="text"
                      value={msBankIfsc}
                      onChange={(e) => setMsBankIfsc(e.target.value.toUpperCase())}
                      placeholder="HDFC0000412"
                      className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] uppercase"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="min-h-[38px] px-4 py-1.5 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer"
                >
                  Save Bank Details
                </button>
              </form>
            </div>

            {/* Store Catalog Curation & Pricing */}
            <div className="border border-[#E4C8BC] bg-[#FDF5F2] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium text-[#522B14]">
                    Curated Jewellery & Selling Prices ({managedStore.listings.length} listed)
                  </h3>
                  <p className="text-xs text-[#78523B]">
                    Toggle pieces shown in {managedStore.boutiqueName} and adjust retail selling
                    prices above the Luxuraa base price.
                  </p>
                </div>
                <input
                  type="search"
                  value={msCatalogSearch}
                  onChange={(e) => setMsCatalogSearch(e.target.value)}
                  placeholder="Filter pieces..."
                  className="w-52 min-h-[36px] px-3 py-1.5 text-xs bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14]"
                />
              </div>

              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {approvedCatalogProducts
                  .filter((p) => {
                    const q = msCatalogSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      p.name.toLowerCase().includes(q) ||
                      p.sku.toLowerCase().includes(q) ||
                      p.category.toLowerCase().includes(q)
                    );
                  })
                  .map((piece) => {
                    const listing = managedStore.listings.find((l) => l.productId === piece.id);
                    const draftVal =
                      msRetailPriceDrafts[piece.id] ??
                      String(listing ? listing.retailPrice : piece.price);
                    const numPrice = Math.max(
                      piece.resellerBasePrice,
                      Number(draftVal) || piece.resellerBasePrice
                    );
                    const storeMargin = numPrice - piece.resellerBasePrice;

                    return (
                      <div
                        key={piece.id}
                        className="bg-[#FFFBF9] border border-[#EFE0D8] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <ResilientImage
                            src={piece.image}
                            alt={piece.name}
                            className="w-11 h-11 object-cover border border-[#EFE0D8] shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="font-medium text-[#522B14] truncate">{piece.name}</p>
                            <p className="text-[#78523B] tabular-nums">
                              {piece.sku} · Base {formatCurrency(piece.resellerBasePrice)} · Margin{' '}
                              <span className="text-[#15803D] font-medium">
                                +{formatCurrency(storeMargin)}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <label className="sr-only" htmlFor={`ms-price-${piece.id}`}>
                            Retail price for {piece.name}
                          </label>
                          <input
                            id={`ms-price-${piece.id}`}
                            type="number"
                            min={piece.resellerBasePrice}
                            value={draftVal}
                            onChange={(e) =>
                              setMsRetailPriceDrafts((prev) => ({
                                ...prev,
                                [piece.id]: e.target.value,
                              }))
                            }
                            className="w-24 min-h-[34px] px-2 py-1 text-xs bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] tabular-nums"
                          />
                          {listing && (
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateResellerListingPrice(
                                  managedStore.id,
                                  piece.id,
                                  Math.max(piece.resellerBasePrice, Number(draftVal) || piece.price)
                                );
                                setMsFeedback(`Updated selling price for ${piece.name}.`);
                              }}
                              className="min-h-[34px] px-2.5 py-1 text-xs border border-[#DFC1B4] text-[#522B14] hover:border-[#8C5A2B] cursor-pointer"
                            >
                              Update Price
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              onToggleResellerListing(
                                managedStore.id,
                                piece.id,
                                Math.max(piece.resellerBasePrice, Number(draftVal) || piece.price)
                              )
                            }
                            className={`min-h-[34px] px-3 py-1 text-xs font-medium cursor-pointer ${
                              listing
                                ? 'bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D]'
                                : 'bg-[#5A3118] text-[#FFFBF9]'
                            }`}
                          >
                            {listing ? 'Listed (Remove)' : 'Add to Store'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* White-Label Printable Packing Slip Modal */}
      <PackingSlipModal
        order={slipOrder}
        settings={settings}
        onClose={() => setSlipOrder(null)}
      />
    </main>
  );
}
