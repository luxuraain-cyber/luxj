import {Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ArrowRight, Heart, Search, X} from 'lucide-react';
import {
  BRAND_LOGO,
  BRAND_NAME,
  BRAND_TAGLINE,
  DEFAULT_CATALOG_TAXONOMY,
  DEFAULT_PLATFORM_SETTINGS,
  HERO_IMAGE,
  INITIAL_CATALOG_PIECES,
  INITIAL_DAMAGE_CLAIMS,
  INITIAL_ORDERS,
  INITIAL_RESELLERS,
  INITIAL_SUPPLIERS,
  INITIAL_SUPPLIER_SETTLEMENTS,
  INITIAL_WITHDRAWALS,
} from './data/catalog';
import type {
  AppView,
  BankDetails,
  CartItem,
  CatalogTaxonomy,
  DamageClaim,
  DamageClaimStatus,
  FinishName,
  FulfillmentStatus,
  JewelryCategory,
  JewelryPiece,
  OrderItemSnapshot,
  PaymentMethod,
  PlatformOrder,
  PlatformSettings,
  ResellerAccount,
  ResellerNotification,
  SupplierAccount,
  SupplierBusinessType,
  SupplierSettlement,
  WithdrawalRequest,
} from './types';
import {
  calculateLuxuraaPricing,
  calculateUnitSellerMargin,
  formatBankSummary,
  formatCurrency,
  hasCompleteBankDetails,
  roundCurrency,
} from './utils/finance';
import {
  RESELLER_ALERT_CHANNEL,
  buildNewProductNotification,
  dispatchResellerProductNotification,
} from './utils/notifications';
import {Header} from './components/Header';
import {ResilientImage} from './components/ResilientImage';
import {OfflineIndicator, PWAInstallBanner} from './components/PWAInstallPrompt';
import {useAuth} from './context/AuthContext';
import {SUPER_ADMIN_EMAIL} from './lib/supabase';

const ProductDetailModal = lazy(() =>
  import('./components/ProductDetailModal').then((m) => ({default: m.ProductDetailModal}))
);
const CartDrawer = lazy(() =>
  import('./components/CartDrawer').then((m) => ({default: m.CartDrawer}))
);
const VaultDrawer = lazy(() =>
  import('./components/VaultDrawer').then((m) => ({default: m.VaultDrawer}))
);
const SalonModal = lazy(() =>
  import('./components/SalonModal').then((m) => ({default: m.SalonModal}))
);
const ResellerPortal = lazy(() =>
  import('./components/ResellerPortal').then((m) => ({default: m.ResellerPortal}))
);
const SupplierPortal = lazy(() =>
  import('./components/SupplierPortal').then((m) => ({default: m.SupplierPortal}))
);
const AdminPortal = lazy(() =>
  import('./components/AdminPortal').then((m) => ({default: m.AdminPortal}))
);
const TrackAndClaimModal = lazy(() =>
  import('./components/TrackAndClaimModal').then((m) => ({default: m.TrackAndClaimModal}))
);
const AuthModal = lazy(() =>
  import('./components/AuthModal').then((m) => ({default: m.AuthModal}))
);
const ProtectedPortalGate = lazy(() =>
  import('./components/ProtectedPortalGate').then((m) => ({default: m.ProtectedPortalGate}))
);

const STORAGE_KEY = 'luxuraa_jewellery_platform_clean_v10';
const CART_STORAGE_KEY = 'luxuraa_cart_v1';
const VAULT_STORAGE_KEY = 'luxuraa_vault_v1';

type SortOption = 'featured' | 'price-asc' | 'price-desc';

interface PersistedPlatformState {
  products: JewelryPiece[];
  resellers: ResellerAccount[];
  suppliers: SupplierAccount[];
  orders: PlatformOrder[];
  withdrawals: WithdrawalRequest[];
  supplierSettlements: SupplierSettlement[];
  damageClaims: DamageClaim[];
  notifications: ResellerNotification[];
  settings: PlatformSettings;
  taxonomy: CatalogTaxonomy;
}

function normalizeDomain(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '')
    .replace(/[^a-z0-9.-]/g, '');
}

function detectInitialBoutiqueSlug(resellers: ResellerAccount[]): string | null {
  const hostname = window.location.hostname.toLowerCase().replace(/^www\./, '');
  const domainMatch = resellers.find(
    (r) =>
      r.status === 'active' &&
      r.customDomain &&
      r.customDomain.toLowerCase() === hostname
  );
  if (domainMatch) return domainMatch.slug;

  const cleanPath = window.location.pathname
    .replace(/^\/+|\/+$/g, '')
    .replace(/^store\//, '');
  if (
    cleanPath &&
    !cleanPath.includes('/') &&
    !['index.html', 'assets', 'src'].includes(cleanPath) &&
    resellers.some((r) => r.slug === cleanPath && r.status === 'active')
  ) {
    return cleanPath;
  }

  const params = new URLSearchParams(window.location.search);
  const boutiqueParam = params.get('boutique');
  if (
    boutiqueParam &&
    resellers.some((r) => r.slug === boutiqueParam && r.status === 'active')
  ) {
    return boutiqueParam;
  }
  return null;
}

function mapServerStoreToResellerAccount(
  raw: {
    id: string;
    userId?: string;
    ownerName: string;
    email: string;
    boutiqueName: string;
    slug: string;
    status?: string;
    managedByAdmin?: boolean;
    joinedAt?: string;
    bankDetails?: Partial<BankDetails>;
    customDomain?: string;
    customDomainStatus?: string;
    storeTagline?: string;
    whatsappNumber?: string;
    listings?: {productId: string; retailPrice: number}[];
  },
  existing?: ResellerAccount
): ResellerAccount {
  const bankDetails: BankDetails = {
    accountHolderName:
      raw.bankDetails?.accountHolderName ?? existing?.bankDetails.accountHolderName ?? '',
    bankName: raw.bankDetails?.bankName ?? existing?.bankDetails.bankName ?? '',
    accountNumber: raw.bankDetails?.accountNumber ?? existing?.bankDetails.accountNumber ?? '',
    routingOrIfsc: raw.bankDetails?.routingOrIfsc ?? existing?.bankDetails.routingOrIfsc ?? '',
  };
  const parsedDate = raw.joinedAt ? new Date(raw.joinedAt) : null;
  const formattedJoin =
    parsedDate && !Number.isNaN(parsedDate.getTime())
      ? parsedDate.toLocaleDateString('en-US', {
          month: 'short',
          day: '2-digit',
          year: 'numeric',
        })
      : existing?.joinedAt ||
        new Date().toLocaleDateString('en-US', {
          month: 'short',
          day: '2-digit',
          year: 'numeric',
        });
  const status: ResellerAccount['status'] =
    raw.status === 'active' ||
    raw.status === 'paused' ||
    raw.status === 'rejected' ||
    raw.status === 'pending_approval'
      ? raw.status
      : existing?.status ?? 'pending_approval';
  const customDomainStatus: ResellerAccount['customDomainStatus'] =
    raw.customDomainStatus === 'pending_dns' || raw.customDomainStatus === 'verified'
      ? raw.customDomainStatus
      : existing?.customDomainStatus ?? 'none';

  return {
    id: raw.id,
    userId: raw.userId ?? existing?.userId,
    ownerName: raw.ownerName,
    email: raw.email.trim().toLowerCase(),
    boutiqueName: raw.boutiqueName,
    slug: raw.slug,
    status,
    managedByAdmin: raw.managedByAdmin ?? existing?.managedByAdmin,
    emblemUrl: existing?.emblemUrl,
    joinedAt: formattedJoin,
    bankDetails,
    payoutAccount: formatBankSummary(bankDetails),
    customDomain: raw.customDomain ?? existing?.customDomain ?? '',
    customDomainStatus,
    storeTagline: raw.storeTagline || existing?.storeTagline,
    whatsappNumber: raw.whatsappNumber || existing?.whatsappNumber,
    listings: raw.listings && raw.listings.length > 0 ? raw.listings : existing?.listings ?? [],
  };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mergeServerResellers(
  prevList: ResellerAccount[],
  serverRows: Parameters<typeof mapServerStoreToResellerAccount>[0][]
): ResellerAccount[] {
  const remainingLocal = [...prevList];
  const merged: ResellerAccount[] = [];

  for (const raw of serverRows) {
    const cleanEmail = raw.email.trim().toLowerCase();
    const cleanSlug = raw.slug.trim().toLowerCase();
    const matchIdx = remainingLocal.findIndex(
      (r) =>
        r.id === raw.id ||
        (raw.userId && r.userId === raw.userId) ||
        (cleanSlug && r.slug.trim().toLowerCase() === cleanSlug) ||
        (cleanEmail && r.email.trim().toLowerCase() === cleanEmail)
    );
    const existing = matchIdx >= 0 ? remainingLocal.splice(matchIdx, 1)[0] : undefined;
    merged.push(mapServerStoreToResellerAccount(raw, existing));
  }

  // Keep any local-only stores that haven't been synced to Supabase yet
  for (const leftover of remainingLocal) {
    if (!merged.some((m) => m.id === leftover.id || m.slug === leftover.slug)) {
      merged.push(leftover);
    }
  }

  return merged;
}

function loadInitialState(): PersistedPlatformState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        products: INITIAL_CATALOG_PIECES,
        resellers: INITIAL_RESELLERS,
        suppliers: INITIAL_SUPPLIERS,
        orders: INITIAL_ORDERS,
        withdrawals: INITIAL_WITHDRAWALS,
        supplierSettlements: INITIAL_SUPPLIER_SETTLEMENTS,
        damageClaims: INITIAL_DAMAGE_CLAIMS,
        notifications: [],
        settings: DEFAULT_PLATFORM_SETTINGS,
        taxonomy: DEFAULT_CATALOG_TAXONOMY,
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedPlatformState>;
    const catuDefault = INITIAL_RESELLERS.find((r) => r.id === 'res-catu');
    const normalizedResellers: ResellerAccount[] =
      Array.isArray(parsed.resellers) && parsed.resellers.length > 0
        ? parsed.resellers.map((r) => {
            const rawEmblem = r.emblemUrl ?? (r.id === 'res-catu' ? catuDefault?.emblemUrl : undefined);
            const optimizedEmblem = rawEmblem?.includes('Catu_s_Blush_Gold_Jewelry_Emblem')
              ? '/catu-emblem.webp'
              : rawEmblem;
            return {
              ...r,
              managedByAdmin: r.managedByAdmin ?? false,
              emblemUrl: optimizedEmblem,
              payoutAccount: formatBankSummary(r.bankDetails),
              customDomain: r.customDomain ?? '',
              customDomainStatus: r.customDomainStatus ?? 'none',
            };
          })
        : INITIAL_RESELLERS;

    const resellersWithCatu =
      catuDefault &&
      !normalizedResellers.some((r) => r.id === catuDefault.id || r.slug === catuDefault.slug)
        ? [catuDefault, ...normalizedResellers]
        : normalizedResellers;

    const mergedSettings: PlatformSettings = {
      ...DEFAULT_PLATFORM_SETTINGS,
      ...(parsed.settings ?? {}),
    };
    const shouldApply699Default =
      parsed.settings?.standardShippingFee === 0 &&
      parsed.settings?.freeShippingThreshold === 0 &&
      window.localStorage.getItem('luxuraa_shipping_699_v1') !== 'applied';
    if (shouldApply699Default) {
      mergedSettings.standardShippingFee = 60;
      mergedSettings.freeShippingThreshold = 699;
      window.localStorage.setItem('luxuraa_shipping_699_v1', 'applied');
    }

    const cleanCopy = (text: string): string =>
      text
        .replace(/3\.0\s*µm\s*18K\s*gold[- ]vermeil/gi, 'anti-tarnish electroplated')
        .replace(/18K\s*gold[- ]vermeil/gi, 'artificial jewellery')
        .replace(/plated in 3\.0 microns of 18K gold vermeil over hypoallergenic recycled brass/gi, 'crafted in hypoallergenic brass alloy with an anti-tarnish finish')
        .replace(/18K\s*Champagne\s*Gold/gi, 'Champagne Tone')
        .replace(/18K\s*Rose\s*Vermeil/gi, 'Rose Blush Tone')
        .replace(/Platinum\s*Rhodium/gi, 'Rhodium Tone')
        .replace(/925\s*Sterling\s*Silver/gi, 'Copper & Zinc Alloy')
        .replace(/Gold\s*Plating/gi, 'Plating & Finish')
        .replace(/Core\s*Metal/gi, 'Base Alloy');

    const normalizedProducts: JewelryPiece[] = Array.isArray(parsed.products)
      ? parsed.products.map((p) => ({
          ...p,
          subtitle: cleanCopy(p.subtitle || ''),
          description: cleanCopy(p.description || ''),
          specs: Array.isArray(p.specs)
            ? p.specs.map((s) => ({label: cleanCopy(s.label), value: cleanCopy(s.value)}))
            : [],
          attributes: p.attributes
            ? Object.fromEntries(
                Object.entries(p.attributes).map(([k, v]) => [cleanCopy(k), cleanCopy(v)])
              )
            : undefined,
          finishes: Array.isArray(p.finishes)
            ? p.finishes.map((f) => ({
                ...f,
                name: cleanCopy(f.name) as FinishName,
                priceDelta: 0,
              }))
            : [],
        }))
      : INITIAL_CATALOG_PIECES;

    const cleanedResellers = resellersWithCatu.map((r) => ({
      ...r,
      storeTagline: r.storeTagline ? cleanCopy(r.storeTagline) : r.storeTagline,
    }));

    return {
      products: normalizedProducts,
      resellers: cleanedResellers,
      suppliers: Array.isArray(parsed.suppliers) ? parsed.suppliers : INITIAL_SUPPLIERS,
      orders: Array.isArray(parsed.orders) ? parsed.orders : INITIAL_ORDERS,
      withdrawals: Array.isArray(parsed.withdrawals)
        ? parsed.withdrawals
        : INITIAL_WITHDRAWALS,
      supplierSettlements: Array.isArray(parsed.supplierSettlements)
        ? parsed.supplierSettlements
        : INITIAL_SUPPLIER_SETTLEMENTS,
      damageClaims: Array.isArray(parsed.damageClaims)
        ? parsed.damageClaims
        : INITIAL_DAMAGE_CLAIMS,
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      settings: mergedSettings,
      taxonomy: {
        categories:
          parsed.taxonomy?.categories && Object.keys(parsed.taxonomy.categories).length > 0
            ? parsed.taxonomy.categories
            : DEFAULT_CATALOG_TAXONOMY.categories,
        variantOptions: Array.isArray(parsed.taxonomy?.variantOptions)
          ? parsed.taxonomy.variantOptions.map((opt) => ({
              ...opt,
              name: cleanCopy(opt.name),
              values: opt.values.map(cleanCopy),
            }))
          : DEFAULT_CATALOG_TAXONOMY.variantOptions,
        attributes: Array.isArray(parsed.taxonomy?.attributes)
          ? parsed.taxonomy.attributes.map((attr) => ({
              ...attr,
              name: cleanCopy(attr.name),
              options: attr.options.map(cleanCopy),
            }))
          : DEFAULT_CATALOG_TAXONOMY.attributes,
        tags: Array.isArray(parsed.taxonomy?.tags)
          ? parsed.taxonomy.tags
          : DEFAULT_CATALOG_TAXONOMY.tags,
      },
    };
  } catch {
    return {
      products: INITIAL_CATALOG_PIECES,
      resellers: INITIAL_RESELLERS,
      suppliers: INITIAL_SUPPLIERS,
      orders: INITIAL_ORDERS,
      withdrawals: INITIAL_WITHDRAWALS,
      supplierSettlements: INITIAL_SUPPLIER_SETTLEMENTS,
      damageClaims: INITIAL_DAMAGE_CLAIMS,
      notifications: [],
      settings: DEFAULT_PLATFORM_SETTINGS,
      taxonomy: DEFAULT_CATALOG_TAXONOMY,
    };
  }
}

function loadSavedIds(): string[] {
  try {
    const raw = window.localStorage.getItem(VAULT_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function loadCartItems(): CartItem[] {
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as CartItem[]) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [initial] = useState<PersistedPlatformState>(() => loadInitialState());
  const [products, setProducts] = useState<JewelryPiece[]>(initial.products);
  const [resellers, setResellers] = useState<ResellerAccount[]>(initial.resellers);
  const [suppliers, setSuppliers] = useState<SupplierAccount[]>(initial.suppliers);
  const [orders, setOrders] = useState<PlatformOrder[]>(initial.orders);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>(initial.withdrawals);
  const [supplierSettlements, setSupplierSettlements] = useState<SupplierSettlement[]>(
    initial.supplierSettlements
  );
  const [damageClaims, setDamageClaims] = useState<DamageClaim[]>(initial.damageClaims);
  const [notifications, setNotifications] = useState<ResellerNotification[]>(initial.notifications);
  const [settings, setSettings] = useState<PlatformSettings>(initial.settings);
  const [taxonomy, setTaxonomy] = useState<CatalogTaxonomy>(initial.taxonomy);

  const [activeView, setActiveView] = useState<AppView>('storefront');
  const [activeResellerId, setActiveResellerId] = useState<string>(
    initial.resellers[0]?.id ?? 'res-catu'
  );
  const [activeSupplierId, setActiveSupplierId] = useState<string>(
    initial.suppliers[0]?.id ?? ''
  );
  const [activeBoutiqueSlug, setActiveBoutiqueSlug] = useState<string | null>(() =>
    detectInitialBoutiqueSlug(initial.resellers)
  );

  const [selectedCategory, setSelectedCategory] = useState<JewelryCategory>('All');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('All');
  const [selectedTag, setSelectedTag] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('featured');

  const [activePiece, setActivePiece] = useState<JewelryPiece | null>(null);
  const [cartItems, setCartItems] = useState<CartItem[]>(() => loadCartItems());
  const [savedIds, setSavedIds] = useState<string[]>(() => loadSavedIds());

  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isVaultOpen, setIsVaultOpen] = useState(false);
  const [isTrackModalOpen, setIsTrackModalOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');
  const [salonModalMode, setSalonModalMode] = useState<'consultation' | 'care' | null>(null);
  const [pendingScrollSection, setPendingScrollSection] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const {
    user,
    profile,
    loading: authLoading,
    isPasswordRecovery,
    getAccessToken,
  } = useAuth();
  const canAccessAdmin = useMemo(
    () => Boolean(user?.email && user.email.trim().toLowerCase() === SUPER_ADMIN_EMAIL),
    [user?.email]
  );

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    window.setTimeout(() => {
      setToastMessage((current) => (current === message ? null : current));
    }, 3400);
  }, []);

  const resellersRef = useRef<ResellerAccount[]>(resellers);
  resellersRef.current = resellers;
  const attemptedBackfillIdsRef = useRef<Set<string>>(new Set());

  const refreshAdminResellers = useCallback(
    async (options?: {quiet?: boolean}): Promise<boolean> => {
      if (!canAccessAdmin || !user?.id) return false;
      try {
        const token = await getAccessToken();
        if (!token) {
          if (!options?.quiet) {
            showToast('Please sign in again to refresh seller requests.');
          }
          return false;
        }
        const adminRes = await fetch('/api/auth/admin/resellers', {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        const adminPayload = (await adminRes.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          resellers?: Parameters<typeof mapServerStoreToResellerAccount>[0][];
        };
        if (!adminRes.ok || !adminPayload.ok || !Array.isArray(adminPayload.resellers)) {
          if (!options?.quiet) {
            showToast(adminPayload.error || 'Could not refresh seller sign-up requests.');
          }
          return false;
        }
        setResellers((prev) => mergeServerResellers(prev, adminPayload.resellers!));
        if (!options?.quiet) {
          const pendingCount = adminPayload.resellers.filter(
            (r) => r.status === 'pending_approval'
          ).length;
          showToast(
            pendingCount > 0
              ? `Synced ${pendingCount} pending reseller sign-up request${pendingCount === 1 ? '' : 's'}.`
              : `Checked server (${adminPayload.resellers.length} synced store${adminPayload.resellers.length === 1 ? '' : 's'}) — 0 pending requests found yet.`
          );
        }
        return true;
      } catch {
        if (!options?.quiet) {
          showToast('Network issue while refreshing seller sign-up requests.');
        }
        return false;
      }
    },
    [canAccessAdmin, getAccessToken, showToast, user?.id]
  );

  useEffect(() => {
    if (!authLoading && activeView === 'admin' && !canAccessAdmin) {
      setActiveView('storefront');
    }
  }, [activeView, authLoading, canAccessAdmin]);

  const signedInPartnerStoreId = useMemo(() => {
    if (!user?.id) return null;
    const cleanEmail = (user.email ?? '').trim().toLowerCase();
    return (
      resellers.find(
        (r) =>
          r.userId === user.id || (cleanEmail && r.email.trim().toLowerCase() === cleanEmail)
      )?.id ?? null
    );
  }, [resellers, user?.email, user?.id]);

  useEffect(() => {
    if (signedInPartnerStoreId) {
      setActiveResellerId(signedInPartnerStoreId);
    }
  }, [signedInPartnerStoreId]);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;

    if (!user?.id) {
      const localPendingStores = resellersRef.current.filter(
        (r) =>
          !UUID_REGEX.test(r.id) &&
          r.id !== 'res-catu' &&
          !attemptedBackfillIdsRef.current.has(r.id)
      );
      if (localPendingStores.length === 0) return;

      void (async () => {
        for (const localStore of localPendingStores.slice(0, 3)) {
          if (cancelled) return;
          attemptedBackfillIdsRef.current.add(localStore.id);
          try {
            const syncRes = await fetch('/api/auth/reseller-application', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({
                ownerName: localStore.ownerName || 'Seller',
                email: localStore.email,
                boutiqueName: localStore.boutiqueName,
                ...(localStore.slug.trim().length >= 2 ? {slug: localStore.slug.trim()} : {}),
                ...(localStore.customDomain ? {customDomain: localStore.customDomain} : {}),
                ...(localStore.storeTagline ? {storeTagline: localStore.storeTagline} : {}),
                ...(localStore.whatsappNumber
                  ? {whatsappNumber: localStore.whatsappNumber}
                  : {}),
                bankDetails: localStore.bankDetails,
              }),
            });
            const syncPayload = (await syncRes.json().catch(() => ({}))) as {
              ok?: boolean;
              store?: Parameters<typeof mapServerStoreToResellerAccount>[0];
            };
            if (syncRes.ok && syncPayload.ok && syncPayload.store && !cancelled) {
              const syncedStore = syncPayload.store;
              setResellers((prev) =>
                prev.map((r) =>
                  r.id === localStore.id ? mapServerStoreToResellerAccount(syncedStore, r) : r
                )
              );
              setActiveResellerId((curr) => (curr === localStore.id ? syncedStore.id : curr));
            }
          } catch {
            // Keep local store on transient error
          }
        }
      })();

      return () => {
        cancelled = true;
      };
    }

    const userEmail = (user.email ?? '').trim().toLowerCase();

    if (canAccessAdmin) {
      const localUnsyncedForAdmin = resellersRef.current.filter(
        (r) =>
          !UUID_REGEX.test(r.id) &&
          r.id !== 'res-catu' &&
          !attemptedBackfillIdsRef.current.has(r.id)
      );

      void (async () => {
        if (localUnsyncedForAdmin.length > 0) {
          const token = await getAccessToken();
          if (token && !cancelled) {
            for (const localStore of localUnsyncedForAdmin.slice(0, 3)) {
              attemptedBackfillIdsRef.current.add(localStore.id);
              try {
                const syncRes = await fetch('/api/auth/reseller-store', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                  },
                  body: JSON.stringify({
                    ownerName: localStore.ownerName || 'Seller',
                    email: localStore.email,
                    boutiqueName: localStore.boutiqueName,
                    createNew: true,
                    ...(localStore.slug.trim().length >= 2 ? {slug: localStore.slug.trim()} : {}),
                    ...(localStore.customDomain ? {customDomain: localStore.customDomain} : {}),
                    bankDetails: localStore.bankDetails,
                  }),
                });
                const syncPayload = (await syncRes.json().catch(() => ({}))) as {
                  ok?: boolean;
                  store?: Parameters<typeof mapServerStoreToResellerAccount>[0];
                };
                if (syncRes.ok && syncPayload.ok && syncPayload.store && !cancelled) {
                  const syncedStore = syncPayload.store;
                  setResellers((prev) =>
                    prev.map((r) =>
                      r.id === localStore.id ? mapServerStoreToResellerAccount(syncedStore, r) : r
                    )
                  );
                }
              } catch {
                // Ignore transient error
              }
            }
          }
        }
        if (!cancelled) {
          void refreshAdminResellers({quiet: true});
        }
      })();

      const handleFocusOrVisible = () => {
        if (document.visibilityState === 'visible') {
          void refreshAdminResellers({quiet: true});
        }
      };
      window.addEventListener('focus', handleFocusOrVisible);
      document.addEventListener('visibilitychange', handleFocusOrVisible);
      return () => {
        cancelled = true;
        window.removeEventListener('focus', handleFocusOrVisible);
        document.removeEventListener('visibilitychange', handleFocusOrVisible);
      };
    }

    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token || cancelled) return;

        const response = await fetch('/api/auth/reseller-store', {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        if (!response.ok || cancelled) return;
        const payload = (await response.json()) as {
          ok?: boolean;
          store?: Parameters<typeof mapServerStoreToResellerAccount>[0] | null;
        };
        if (!payload.ok || cancelled) return;

        // Auto-backfill a local-only reseller store created before DB sync or while token was stale
        if (!payload.store) {
          const localOwnStore = resellersRef.current.find(
            (r) =>
              !UUID_REGEX.test(r.id) &&
              r.id !== 'res-catu' &&
              (r.userId === user.id ||
                (userEmail && r.email.trim().toLowerCase() === userEmail) ||
                (r.id === activeResellerId && !r.userId))
          );
          if (!localOwnStore) return;

          const fallbackName =
            (localOwnStore.ownerName || '').trim() ||
            profile?.full_name?.trim() ||
            userEmail.split('@')[0] ||
            'Seller';

          const syncRes = await fetch('/api/auth/reseller-store', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              ownerName: fallbackName,
              boutiqueName: localOwnStore.boutiqueName,
              ...(localOwnStore.slug.trim().length >= 2 ? {slug: localOwnStore.slug.trim()} : {}),
              ...(localOwnStore.customDomain ? {customDomain: localOwnStore.customDomain} : {}),
              ...(localOwnStore.storeTagline ? {storeTagline: localOwnStore.storeTagline} : {}),
              ...(localOwnStore.whatsappNumber
                ? {whatsappNumber: localOwnStore.whatsappNumber}
                : {}),
              bankDetails: localOwnStore.bankDetails,
            }),
          });
          const syncPayload = (await syncRes.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
            store?: Parameters<typeof mapServerStoreToResellerAccount>[0];
          };
          if (!syncRes.ok) {
            if (!cancelled) {
              showToast(
                syncPayload.error ||
                  `Could not sync "${localOwnStore.boutiqueName}" to Admin approval queue.`
              );
            }
            return;
          }
          if (!syncPayload.ok || !syncPayload.store || cancelled) return;

          const syncedStore = syncPayload.store;
          setResellers((prev) => {
            const existingIdx = prev.findIndex(
              (r) =>
                r.id === syncedStore.id ||
                r.id === localOwnStore.id ||
                (syncedStore.userId && r.userId === syncedStore.userId) ||
                (userEmail && r.email.trim().toLowerCase() === userEmail)
            );
            const mapped = mapServerStoreToResellerAccount(
              syncedStore,
              existingIdx >= 0 ? prev[existingIdx] : localOwnStore
            );
            if (existingIdx >= 0) {
              const next = [...prev];
              next[existingIdx] = mapped;
              return next;
            }
            return [mapped, ...prev];
          });
          setActiveResellerId(syncedStore.id);
          return;
        }

        const storePayload = payload.store;
        const localUnsyncedMatch = resellersRef.current.find(
          (r) =>
            !UUID_REGEX.test(r.id) &&
            r.id !== 'res-catu' &&
            (r.userId === user.id || (userEmail && r.email.trim().toLowerCase() === userEmail))
        );
        const serverHasBank = Boolean(
          storePayload.bankDetails?.bankName ||
            storePayload.bankDetails?.accountNumber ||
            storePayload.bankDetails?.routingOrIfsc
        );
        const localHasBank = Boolean(
          localUnsyncedMatch &&
            (localUnsyncedMatch.bankDetails.bankName ||
              localUnsyncedMatch.bankDetails.accountNumber ||
              localUnsyncedMatch.bankDetails.routingOrIfsc)
        );
        if (localUnsyncedMatch && localHasBank && !serverHasBank) {
          void fetch('/api/auth/reseller-store', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              ownerName: storePayload.ownerName || localUnsyncedMatch.ownerName,
              boutiqueName: storePayload.boutiqueName || localUnsyncedMatch.boutiqueName,
              slug: storePayload.slug || localUnsyncedMatch.slug,
              bankDetails: localUnsyncedMatch.bankDetails,
            }),
          }).catch(() => undefined);
        }

        setResellers((prev) => {
          const existingIdx = prev.findIndex(
            (r) =>
              r.id === storePayload.id ||
              (storePayload.slug && r.slug.trim().toLowerCase() === storePayload.slug.trim().toLowerCase()) ||
              (storePayload.userId && r.userId === storePayload.userId && !r.id.startsWith('res-')) ||
              (userEmail &&
                r.email.trim().toLowerCase() === userEmail &&
                prev.filter((x) => x.email.trim().toLowerCase() === userEmail).length <= 1)
          );
          const existing = existingIdx >= 0 ? prev[existingIdx] : undefined;
          const mapped = mapServerStoreToResellerAccount(storePayload, existing);
          const preservedMapped =
            localUnsyncedMatch &&
            existingIdx >= 0 &&
            prev[existingIdx].id === localUnsyncedMatch.id &&
            localHasBank &&
            !serverHasBank
              ? {
                  ...mapped,
                  bankDetails: localUnsyncedMatch.bankDetails,
                  payoutAccount: formatBankSummary(localUnsyncedMatch.bankDetails),
                }
              : mapped;
          if (existingIdx >= 0) {
            const next = [...prev];
            next[existingIdx] = preservedMapped;
            return next;
          }
          return [preservedMapped, ...prev];
        });
        setActiveResellerId(storePayload.id);

        // Also backfill any additional local-only non-UUID stores (e.g. second store submitted locally)
        const extraLocalStores = resellersRef.current.filter(
          (r) =>
            !UUID_REGEX.test(r.id) &&
            r.id !== 'res-catu' &&
            r.slug.trim().toLowerCase() !== storePayload.slug.trim().toLowerCase() &&
            !attemptedBackfillIdsRef.current.has(r.id)
        );
        for (const extraStore of extraLocalStores.slice(0, 2)) {
          if (cancelled) break;
          attemptedBackfillIdsRef.current.add(extraStore.id);
          try {
            const extraRes = await fetch('/api/auth/reseller-store', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                ownerName: extraStore.ownerName || 'Seller',
                email: extraStore.email,
                boutiqueName: extraStore.boutiqueName,
                createNew: true,
                ...(extraStore.slug.trim().length >= 2 ? {slug: extraStore.slug.trim()} : {}),
                ...(extraStore.customDomain ? {customDomain: extraStore.customDomain} : {}),
                bankDetails: extraStore.bankDetails,
              }),
            });
            const extraPayload = (await extraRes.json().catch(() => ({}))) as {
              ok?: boolean;
              store?: Parameters<typeof mapServerStoreToResellerAccount>[0];
            };
            if (extraRes.ok && extraPayload.ok && extraPayload.store && !cancelled) {
              const syncedExtra = extraPayload.store;
              setResellers((prev) =>
                prev.map((r) =>
                  r.id === extraStore.id ? mapServerStoreToResellerAccount(syncedExtra, r) : r
                )
              );
            }
          } catch {
            // Keep local copy on transient failure
          }
        }
      } catch {
        // Non-blocking sync fallback to local state
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeResellerId, activeView, authLoading, canAccessAdmin, getAccessToken, profile?.full_name, refreshAdminResellers, showToast, user?.email, user?.id]);

  const openAuthModal = (mode: 'signin' | 'signup' = 'signin') => {
    setAuthModalMode(mode);
    setIsAuthModalOpen(true);
  };

  useEffect(() => {
    if (isPasswordRecovery) {
      setIsAuthModalOpen(true);
    }
  }, [isPasswordRecovery]);

  const headerAuthLabel = useMemo(() => {
    if (!user) return 'Sign In';
    const first = profile?.full_name?.trim().split(/\s+/)[0];
    return first || user.email?.split('@')[0] || 'Account';
  }, [profile, user]);

  useEffect(() => {
    try {
      const payload: PersistedPlatformState = {
        products,
        resellers,
        suppliers,
        orders,
        withdrawals,
        supplierSettlements,
        damageClaims,
        notifications,
        settings,
        taxonomy,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [
    products,
    resellers,
    suppliers,
    orders,
    withdrawals,
    supplierSettlements,
    damageClaims,
    notifications,
    settings,
    taxonomy,
  ]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartItems));
    } catch {
      // Ignore storage quota errors
    }
  }, [cartItems]);

  useEffect(() => {
    try {
      window.localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(savedIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedIds]);

  // Real-time cross-tab sync for reseller notifications & catalog updates
  useEffect(() => {
    if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
    const channel = new BroadcastChannel(RESELLER_ALERT_CHANNEL);
    channel.onmessage = (event: MessageEvent) => {
      const incoming = event.data?.notification as ResellerNotification | undefined;
      if (event.data?.type === 'NEW_PRODUCT_ALERT' && incoming) {
        setNotifications((prev) =>
          prev.some((n) => n.id === incoming.id) ? prev : [incoming, ...prev].slice(0, 40)
        );
        setToastMessage(
          `New jewellery uploaded: ${incoming.productName} (${formatCurrency(incoming.resellerBasePrice)} all-in)`
        );
      }
    };
    return () => channel.close();
  }, []);


  const activeBoutique = useMemo(() => {
    if (!activeBoutiqueSlug) return null;
    return (
      resellers.find(
        (r) => r.slug === activeBoutiqueSlug && r.status === 'active'
      ) ?? null
    );
  }, [activeBoutiqueSlug, resellers]);

  const storefrontPieces = useMemo(() => {
    const activeCatalog = products.filter(
      (p) => p.active && p.approvalStatus !== 'pending' && p.approvalStatus !== 'rejected'
    );
    if (!activeBoutique) {
      return activeCatalog;
    }
    const listingMap = new Map(
      activeBoutique.listings.map((l) => [l.productId, l.retailPrice])
    );
    return activeCatalog
      .filter((p) => listingMap.has(p.id))
      .map((p) => ({
        ...p,
        price: listingMap.get(p.id) ?? p.price,
      }));
  }, [products, activeBoutique]);

  const heroSpotlightPiece = useMemo(() => {
    const activeApproved = products.filter(
      (p) => p.active && p.approvalStatus !== 'pending' && p.approvalStatus !== 'rejected'
    );
    const baseHero =
      activeApproved.find((p) => p.isHeroSpotlight) ?? activeApproved[0] ?? null;
    if (!baseHero) return null;
    if (!activeBoutique) return baseHero;
    const override = activeBoutique.listings.find((l) => l.productId === baseHero.id);
    return override ? {...baseHero, price: override.retailPrice} : baseHero;
  }, [products, activeBoutique]);

  const totalBagCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );

  const savedPieces = useMemo(() => {
    const activePriceMap = new Map(storefrontPieces.map((p) => [p.id, p]));
    return products
      .filter((piece) => savedIds.includes(piece.id))
      .map((piece) => activePriceMap.get(piece.id) ?? piece);
  }, [products, storefrontPieces, savedIds]);

  const storefrontCategories = useMemo(() => {
    const names = new Set<string>(Object.keys(taxonomy.categories));
    for (const p of storefrontPieces) {
      if (p.category) names.add(p.category);
    }
    return ['All', ...Array.from(names)];
  }, [taxonomy.categories, storefrontPieces]);

  const availableSubcategories = useMemo(() => {
    if (selectedCategory === 'All') return [];
    const subSet = new Set<string>(taxonomy.categories[selectedCategory] ?? []);
    for (const p of storefrontPieces) {
      if (p.category === selectedCategory && p.subcategoryName) {
        subSet.add(p.subcategoryName);
      }
    }
    return Array.from(subSet);
  }, [selectedCategory, taxonomy.categories, storefrontPieces]);

  const availableTags = useMemo(() => {
    const tagSet = new Set<string>();
    for (const p of storefrontPieces) {
      for (const t of p.tags ?? []) {
        if (t.trim()) tagSet.add(t.trim());
      }
    }
    return Array.from(tagSet);
  }, [storefrontPieces]);

  const filteredPieces = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = storefrontPieces.filter((piece) => {
      const matchesCategory =
        selectedCategory === 'All' || piece.category === selectedCategory;
      if (!matchesCategory) return false;
      const matchesSubcategory =
        selectedSubcategory === 'All' || piece.subcategoryName === selectedSubcategory;
      if (!matchesSubcategory) return false;
      const matchesTag =
        selectedTag === 'All' || (piece.tags ?? []).includes(selectedTag);
      if (!matchesTag) return false;
      if (!query) return true;
      return (
        piece.name.toLowerCase().includes(query) ||
        piece.subtitle.toLowerCase().includes(query) ||
        piece.category.toLowerCase().includes(query) ||
        (piece.subcategoryName ?? '').toLowerCase().includes(query) ||
        (piece.tags ?? []).some((t) => t.toLowerCase().includes(query)) ||
        piece.description.toLowerCase().includes(query)
      );
    });

    if (sortBy === 'price-asc') {
      return [...list].sort((a, b) => a.price - b.price);
    }
    if (sortBy === 'price-desc') {
      return [...list].sort((a, b) => b.price - a.price);
    }
    return list;
  }, [storefrontPieces, selectedCategory, selectedSubcategory, selectedTag, searchQuery, sortBy]);

  const relatedPiecesForModal = useMemo(() => {
    if (!activePiece) return [];
    const others = storefrontPieces.filter((p) => p.id !== activePiece.id);
    const crossCategory = others.filter((p) => p.category !== activePiece.category);
    const sameCategory = others.filter((p) => p.category === activePiece.category);
    return [...crossCategory, ...sameCategory].slice(0, 3);
  }, [activePiece, storefrontPieces]);

  const updateBoutiqueUrl = (slug: string | null) => {
    setActiveBoutiqueSlug(slug);
    const nextPath = slug ? `/${slug}` : '/';
    window.history.replaceState({}, '', nextPath);
  };

  const handleSelectView = (view: AppView) => {
    if (view === 'admin' && !canAccessAdmin) {
      setActiveView('storefront');
      return;
    }
    if (view === 'storefront' && activeView !== 'storefront') {
      updateBoutiqueUrl(null);
    }
    setActiveView(view);
  };

  const handleOpenMainStorefront = () => {
    updateBoutiqueUrl(null);
    setSelectedCategory('All');
    setSelectedSubcategory('All');
    setSelectedTag('All');
    setSearchQuery('');
    setActiveView('storefront');
    window.scrollTo({top: 0, behavior: 'smooth'});
  };

  useEffect(() => {
    if (activeView === 'storefront' && pendingScrollSection) {
      const target = pendingScrollSection;
      setPendingScrollSection(null);
      window.requestAnimationFrame(() => {
        if (target === 'top') {
          window.scrollTo({top: 0, behavior: 'smooth'});
          return;
        }
        const el = document.getElementById(target);
        if (el) {
          el.scrollIntoView({behavior: 'smooth', block: 'start'});
        }
      });
    }
  }, [activeView, pendingScrollSection]);

  const handleNavigateSection = (sectionId: string) => {
    if (sectionId === 'top') {
      setPendingScrollSection('top');
      window.scrollTo({top: 0, behavior: 'smooth'});
      return;
    }
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({behavior: 'smooth', block: 'start'});
    } else {
      setPendingScrollSection(sectionId);
    }
  };

  const handleAddToCart = (
    piece: JewelryPiece,
    finish: FinishName,
    size: string,
    unitPrice: number,
    engravingNote?: string
  ) => {
    const key = `${piece.id}__${finish}__${size}__${engravingNote ?? ''}`;
    setCartItems((prev) => {
      const existing = prev.find((item) => item.key === key);
      if (existing) {
        return prev.map((item) =>
          item.key === key ? {...item, quantity: item.quantity + 1} : item
        );
      }
      return [
        ...prev,
        {
          key,
          piece,
          finish,
          size,
          quantity: 1,
          unitPrice,
          engravingNote,
        },
      ];
    });
    showToast(`Added ${piece.name} to Shopping Bag`);
  };

  const handleQuickAdd = (piece: JewelryPiece) => {
    const firstVariant = piece.variants?.[0];
    const defaultFinish = firstVariant?.finish ?? piece.finishes[0]?.name ?? 'Standard';
    const defaultSize = firstVariant?.size ?? piece.sizes[0] ?? 'One Size';
    const quickUnitPrice = firstVariant ? piece.price + firstVariant.priceDelta : piece.price;
    handleAddToCart(piece, defaultFinish, defaultSize, quickUnitPrice);
  };

  const handleUpdateQuantity = (key: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((item) =>
          item.key === key ? {...item, quantity: item.quantity + delta} : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleRemoveCartItem = (key: string) => {
    setCartItems((prev) => prev.filter((item) => item.key !== key));
  };

  const handleToggleSave = (pieceId: string) => {
    const piece = products.find((p) => p.id === pieceId);
    setSavedIds((prev) => {
      const exists = prev.includes(pieceId);
      if (exists) {
        if (piece) showToast(`Removed ${piece.name} from Private Vault`);
        return prev.filter((id) => id !== pieceId);
      }
      if (piece) showToast(`Saved ${piece.name} to Private Vault`);
      return [...prev, pieceId];
    });
  };

  // Central Prepaid Checkout -> lands immediately in Admin's Accept queue AND Seller's dashboard
  const handleCompleteCartOrder = (payload: {
    customerName: string;
    email: string;
    phone: string;
    address: string;
    postalCode: string;
    paymentMethod: PaymentMethod;
    giftWrap: boolean;
  }): PlatformOrder => {
    const snapshots: OrderItemSnapshot[] = cartItems.map((item) => {
      const unitDeliveryCost = roundCurrency(item.piece.supplier.deliveryCharge);
      const unitLandedCost = roundCurrency(
        item.piece.supplier.landedCost ??
          item.piece.supplier.rawWholesaleCost + unitDeliveryCost
      );
      const unitMarkupPercent = roundCurrency(
        item.piece.supplier.markupPercent ?? settings.defaultMarkupPercent
      );
      const unitLuxuraaProfit = roundCurrency(
        item.piece.supplier.luxuraaProfit ?? item.piece.supplier.adminCommission
      );

      return {
        productId: item.piece.id,
        sku: item.piece.sku,
        name: item.piece.name,
        image: item.piece.image,
        finish: item.finish,
        size: item.size,
        quantity: item.quantity,
        unitRetailPrice: roundCurrency(item.unitPrice),
        unitResellerBasePrice: roundCurrency(item.piece.resellerBasePrice),
        unitRawWholesaleCost: roundCurrency(item.piece.supplier.rawWholesaleCost),
        unitAdminCommission: unitLuxuraaProfit,
        unitPackingCharge: roundCurrency(item.piece.supplier.packingCharge),
        unitDeliveryCharge: unitDeliveryCost,
        unitDeliveryCost,
        unitLandedCost,
        unitMarkupPercent,
        unitLuxuraaProfit,
        supplierId: item.piece.supplier.supplierId,
        supplierName: item.piece.supplier.wholesalerName,
        engravingNote: item.engravingNote,
      };
    });

    const retailSubtotal = roundCurrency(
      snapshots.reduce((sum, i) => sum + i.unitRetailPrice * i.quantity, 0)
    );
    const resellerBaseTotal = roundCurrency(
      snapshots.reduce((sum, i) => sum + i.unitResellerBasePrice * i.quantity, 0)
    );
    const rawWholesaleTotal = roundCurrency(
      snapshots.reduce((sum, i) => sum + i.unitRawWholesaleCost * i.quantity, 0)
    );
    const adminCommissionTotal = roundCurrency(
      snapshots.reduce((sum, i) => sum + i.unitAdminCommission * i.quantity, 0)
    );
    const packingTotal = roundCurrency(
      snapshots.reduce((sum, i) => sum + i.unitPackingCharge * i.quantity, 0)
    );
    const deliveryTotal = roundCurrency(
      snapshots.reduce((sum, i) => sum + i.unitDeliveryCharge * i.quantity, 0)
    );
    // Delivery cost inside Landed Cost is never double-charged; only apply extra customer shipping if explicitly configured
    const shippingFee =
      settings.standardShippingFee > 0 &&
      (settings.freeShippingThreshold <= 0 || retailSubtotal < settings.freeShippingThreshold)
        ? roundCurrency(settings.standardShippingFee)
        : 0;
    const upiPrivilegeDiscount =
      payload.paymentMethod === 'upi_bank' && retailSubtotal >= 499 ? 30 : 0;
    const grandTotal = roundCurrency(Math.max(0, retailSubtotal - upiPrivilegeDiscount + shippingFee));

    let sellerEarnings = 0;
    let ownerMarkupProfit = adminCommissionTotal;

    if (activeBoutique) {
      // Reseller margin is never reduced by platform UPI privilege discounts
      sellerEarnings = roundCurrency(
        snapshots.reduce((sum, i) => {
          const calc = calculateUnitSellerMargin(i.unitRetailPrice, i.unitResellerBasePrice);
          return sum + Math.max(0, calc.sellerProfit) * i.quantity;
        }, 0)
      );
      ownerMarkupProfit = roundCurrency(Math.max(0, adminCommissionTotal - upiPrivilegeDiscount));
    } else {
      ownerMarkupProfit = roundCurrency(
        Math.max(0, retailSubtotal - upiPrivilegeDiscount - rawWholesaleTotal - packingTotal - deliveryTotal)
      );
    }

    const nowDate = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    });

    const newOrder: PlatformOrder = {
      id: `ord-${Date.now()}`,
      orderNumber: `LX-${Math.floor(5000 + Math.random() * 4900)}`,
      placedAt: nowDate,
      source: activeBoutique ? 'boutique' : 'flagship',
      resellerId: activeBoutique ? activeBoutique.id : null,
      resellerBoutiqueName: activeBoutique ? activeBoutique.boutiqueName : null,
      customerName: payload.customerName,
      email: payload.email,
      phone: payload.phone,
      address: payload.address,
      postalCode: payload.postalCode,
      paymentMethod: payload.paymentMethod,
      giftWrap: payload.giftWrap,
      items: snapshots,
      rawWholesaleTotal,
      adminCommissionTotal: activeBoutique ? ownerMarkupProfit : ownerMarkupProfit,
      packingTotal,
      deliveryTotal,
      resellerBaseTotal,
      retailSubtotal,
      ownerMarkupProfit,
      sellerEarnings,
      shippingFee,
      discountAmount: upiPrivilegeDiscount > 0 ? upiPrivilegeDiscount : undefined,
      discountLabel: upiPrivilegeDiscount > 0 ? 'Instant UPI Prepaid Privilege' : undefined,
      grandTotal,
      fulfillmentStatus: 'new',
      courierName: '',
      trackingNumber: '',
      updatedAt: nowDate,
    };

    setProducts((prev) =>
      prev.map((prod) => {
        const soldQty = snapshots
          .filter((s) => s.productId === prod.id)
          .reduce((sum, s) => sum + s.quantity, 0);
        if (soldQty === 0) return prod;
        return {...prod, stockCount: Math.max(0, prod.stockCount - soldQty)};
      })
    );

    setOrders((prev) => [newOrder, ...prev]);
    setCartItems([]);
    return newOrder;
  };

  // Manual Prepaid Order submitted from Reseller Dashboard
  const handlePlaceManualResellerOrder = (payload: {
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
  }): PlatformOrder => {
    const cleanSellingPrice = roundCurrency(
      Math.max(payload.piece.resellerBasePrice, payload.unitRetailPrice)
    );
    const unitMargin = calculateUnitSellerMargin(
      cleanSellingPrice,
      payload.piece.resellerBasePrice
    );
    const unitDeliveryCost = roundCurrency(payload.piece.supplier.deliveryCharge);
    const unitLandedCost = roundCurrency(
      payload.piece.supplier.landedCost ??
        payload.piece.supplier.rawWholesaleCost + unitDeliveryCost
    );
    const unitMarkupPercent = roundCurrency(
      payload.piece.supplier.markupPercent ?? settings.defaultMarkupPercent
    );
    const unitLuxuraaProfit = roundCurrency(
      payload.piece.supplier.luxuraaProfit ?? payload.piece.supplier.adminCommission
    );

    const retailSubtotal = roundCurrency(cleanSellingPrice * payload.quantity);
    const shippingFee =
      settings.standardShippingFee > 0 &&
      (settings.freeShippingThreshold <= 0 || retailSubtotal < settings.freeShippingThreshold)
        ? roundCurrency(settings.standardShippingFee)
        : 0;
    const grandTotal = roundCurrency(retailSubtotal + shippingFee);
    const resellerBaseTotal = roundCurrency(payload.piece.resellerBasePrice * payload.quantity);
    const rawWholesaleTotal = roundCurrency(
      payload.piece.supplier.rawWholesaleCost * payload.quantity
    );
    const adminCommissionTotal = roundCurrency(unitLuxuraaProfit * payload.quantity);
    const packingTotal = roundCurrency(payload.piece.supplier.packingCharge * payload.quantity);
    const deliveryTotal = roundCurrency(unitDeliveryCost * payload.quantity);
    const sellerEarnings = roundCurrency(Math.max(0, unitMargin.sellerProfit) * payload.quantity);

    const nowDate = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    });

    const newOrder: PlatformOrder = {
      id: `ord-${Date.now()}`,
      orderNumber: `LX-${Math.floor(5000 + Math.random() * 4900)}`,
      placedAt: nowDate,
      source: 'manual_reseller',
      resellerId: payload.reseller.id,
      resellerBoutiqueName: payload.reseller.boutiqueName,
      customerName: payload.customerName,
      email: payload.email,
      phone: payload.phone,
      address: payload.address,
      postalCode: payload.postalCode,
      paymentMethod: payload.paymentMethod,
      giftWrap: true,
      items: [
        {
          productId: payload.piece.id,
          sku: payload.piece.sku,
          name: payload.piece.name,
          image: payload.piece.image,
          finish: payload.finish,
          size: payload.size,
          quantity: payload.quantity,
          unitRetailPrice: cleanSellingPrice,
          unitResellerBasePrice: roundCurrency(payload.piece.resellerBasePrice),
          unitRawWholesaleCost: roundCurrency(payload.piece.supplier.rawWholesaleCost),
          unitAdminCommission: unitLuxuraaProfit,
          unitPackingCharge: roundCurrency(payload.piece.supplier.packingCharge),
          unitDeliveryCharge: unitDeliveryCost,
          unitDeliveryCost,
          unitLandedCost,
          unitMarkupPercent,
          unitLuxuraaProfit,
          supplierId: payload.piece.supplier.supplierId,
          supplierName: payload.piece.supplier.wholesalerName,
        },
      ],
      rawWholesaleTotal,
      adminCommissionTotal,
      packingTotal,
      deliveryTotal,
      resellerBaseTotal,
      retailSubtotal,
      ownerMarkupProfit: adminCommissionTotal,
      sellerEarnings,
      shippingFee,
      grandTotal,
      fulfillmentStatus: 'new',
      courierName: '',
      trackingNumber: '',
      updatedAt: nowDate,
    };

    setProducts((prev) =>
      prev.map((prod) =>
        prod.id === payload.piece.id
          ? {...prod, stockCount: Math.max(0, prod.stockCount - payload.quantity)}
          : prod
      )
    );
    setOrders((prev) => [newOrder, ...prev]);
    showToast(`Order #${newOrder.orderNumber} sent to ${BRAND_NAME} Admin for acceptance`);
    return newOrder;
  };

  // Reseller handlers
  const handleRegisterReseller = (payload: {
    ownerName: string;
    email: string;
    boutiqueName: string;
    slug: string;
    bankDetails: BankDetails;
    customDomain?: string;
  }) => {
    const cleanEmail = payload.email.trim().toLowerCase();
    const cleanSlug = payload.slug.trim().toLowerCase();
    const cleanedDomain = payload.customDomain ? normalizeDomain(payload.customDomain) : '';
    const existingSameStore = resellers.find(
      (r) =>
        r.slug.trim().toLowerCase() === cleanSlug &&
        ((user?.id && r.userId === user.id) || r.email.trim().toLowerCase() === cleanEmail)
    );
    const hasPriorStoreForUserOrEmail = resellers.some(
      (r) => (user?.id && r.userId === user.id) || r.email.trim().toLowerCase() === cleanEmail
    );
    const isAdditionalStore = Boolean(!existingSameStore && hasPriorStoreForUserOrEmail);
    const localId = existingSameStore?.id ?? `res-${Date.now()}`;
    const newAccount: ResellerAccount = {
      id: localId,
      userId: isAdditionalStore ? undefined : user?.id ?? existingSameStore?.userId,
      ownerName: payload.ownerName.trim(),
      email: cleanEmail,
      boutiqueName: payload.boutiqueName.trim(),
      slug: payload.slug,
      status: existingSameStore?.status ?? 'pending_approval',
      managedByAdmin: existingSameStore?.managedByAdmin,
      emblemUrl: existingSameStore?.emblemUrl,
      joinedAt:
        existingSameStore?.joinedAt ??
        new Date().toLocaleDateString('en-US', {
          month: 'short',
          day: '2-digit',
          year: 'numeric',
        }),
      bankDetails: payload.bankDetails,
      payoutAccount: formatBankSummary(payload.bankDetails),
      customDomain: cleanedDomain || existingSameStore?.customDomain || '',
      customDomainStatus: cleanedDomain
        ? 'pending_dns'
        : existingSameStore?.customDomainStatus ?? 'none',
      storeTagline: existingSameStore?.storeTagline,
      whatsappNumber: existingSameStore?.whatsappNumber,
      listings: existingSameStore?.listings ?? [],
    };
    setResellers((prev) => {
      const idx = prev.findIndex((r) => r.id === localId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = newAccount;
        return next;
      }
      return [newAccount, ...prev];
    });
    setActiveResellerId(localId);
    showToast(
      `Seller sign-up submitted for ${newAccount.boutiqueName}! Awaiting ${BRAND_NAME} Admin approval.`
    );

    void (async () => {
      try {
        const token = await getAccessToken();
        const endpoint = token ? '/api/auth/reseller-store' : '/api/auth/reseller-application';
        const headers: Record<string, string> = {'Content-Type': 'application/json'};
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }

        const response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            ownerName: newAccount.ownerName,
            email: newAccount.email,
            boutiqueName: newAccount.boutiqueName,
            ...(token ? {createNew: isAdditionalStore} : {}),
            ...(newAccount.slug.trim().length >= 2 ? {slug: newAccount.slug.trim()} : {}),
            customDomain: cleanedDomain,
            bankDetails: newAccount.bankDetails,
          }),
        });
        const result = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          store?: Parameters<typeof mapServerStoreToResellerAccount>[0];
        };
        if (!response.ok) {
          showToast(result.error || 'Store saved locally, but could not sync to Admin queue.');
          return;
        }
        if (!result.ok || !result.store) return;

        const serverStore = result.store;
        setResellers((prev) => {
          const idx = prev.findIndex((r) => r.id === serverStore.id || r.id === localId);
          const mapped = mapServerStoreToResellerAccount(
            serverStore,
            idx >= 0 ? prev[idx] : newAccount
          );
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = mapped;
            return next;
          }
          return [mapped, ...prev];
        });
        setActiveResellerId(serverStore.id);
      } catch {
        showToast('Network issue — store saved locally, please refresh when online.');
      }
    })();
  };

  const syncAdminResellerPatch = (
    resellerId: string,
    patch: Record<string, unknown>,
    resellerSnapshot?: ResellerAccount
  ) => {
    if (!user?.id) return;

    if (canAccessAdmin && UUID_REGEX.test(resellerId)) {
      void (async () => {
        try {
          const token = await getAccessToken();
          if (!token) return;
          const res = await fetch(`/api/auth/admin/resellers/${encodeURIComponent(resellerId)}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(patch),
          });
          if (!res.ok) return;
          const payload = (await res.json()) as {
            ok?: boolean;
            store?: Parameters<typeof mapServerStoreToResellerAccount>[0];
          };
          if (payload.ok && payload.store) {
            const updatedStore = payload.store;
            setResellers((prev) =>
              prev.map((r) =>
                r.id === updatedStore.id ? mapServerStoreToResellerAccount(updatedStore, r) : r
              )
            );
          }
        } catch {
          // Retain optimistic local update on transient error
        }
      })();
      return;
    }

    const userEmail = (user.email ?? '').trim().toLowerCase();
    const isOwnStore =
      resellerSnapshot &&
      (resellerSnapshot.userId === user.id ||
        (userEmail && resellerSnapshot.email.trim().toLowerCase() === userEmail));

    if (isOwnStore && resellerSnapshot) {
      void (async () => {
        try {
          const token = await getAccessToken();
          if (!token) return;
          await fetch('/api/auth/reseller-store', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              ownerName: resellerSnapshot.ownerName,
              boutiqueName:
                typeof patch.boutiqueName === 'string'
                  ? patch.boutiqueName
                  : resellerSnapshot.boutiqueName,
              slug: typeof patch.slug === 'string' ? patch.slug : resellerSnapshot.slug,
              customDomain:
                typeof patch.customDomain === 'string'
                  ? patch.customDomain
                  : resellerSnapshot.customDomain,
              storeTagline:
                typeof patch.storeTagline === 'string'
                  ? patch.storeTagline
                  : resellerSnapshot.storeTagline,
              whatsappNumber:
                typeof patch.whatsappNumber === 'string'
                  ? patch.whatsappNumber
                  : resellerSnapshot.whatsappNumber,
              bankDetails:
                (patch.bankDetails as BankDetails | undefined) ?? resellerSnapshot.bankDetails,
            }),
          });
        } catch {
          // Retain local state if offline
        }
      })();
    }
  };

  const handleAdminCreateStore = (payload: {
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
  }) => {
    const cleanedDomain = payload.customDomain ? normalizeDomain(payload.customDomain) : '';
    const activeApproved = products.filter(
      (p) => p.active && p.approvalStatus !== 'pending' && p.approvalStatus !== 'rejected'
    );
    const localId = `res-${Date.now()}`;
    const newAccount: ResellerAccount = {
      id: localId,
      ownerName: payload.ownerName,
      email: payload.email.trim().toLowerCase(),
      boutiqueName: payload.boutiqueName,
      slug: payload.slug,
      status: 'active',
      managedByAdmin: payload.managedByAdmin,
      joinedAt: new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: '2-digit',
        year: 'numeric',
      }),
      bankDetails: payload.bankDetails,
      payoutAccount: formatBankSummary(payload.bankDetails),
      customDomain: cleanedDomain,
      customDomainStatus: cleanedDomain ? 'pending_dns' : 'none',
      storeTagline: payload.storeTagline || undefined,
      whatsappNumber: payload.whatsappNumber || undefined,
      listings: payload.includeFlagshipCatalog
        ? activeApproved.map((p) => ({productId: p.id, retailPrice: p.price}))
        : [],
    };
    setResellers((prev) => [newAccount, ...prev]);
    setActiveResellerId(localId);
    showToast(
      `Store "${newAccount.boutiqueName}" created & live at ${settings.primaryDomain}/${newAccount.slug}`
    );

    if (canAccessAdmin && user?.id) {
      void (async () => {
        try {
          const token = await getAccessToken();
          if (!token) return;
          const res = await fetch('/api/auth/admin/resellers', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              ownerName: newAccount.ownerName,
              email: newAccount.email,
              boutiqueName: newAccount.boutiqueName,
              slug: newAccount.slug,
              managedByAdmin: Boolean(newAccount.managedByAdmin),
              customDomain: cleanedDomain,
              storeTagline: payload.storeTagline || '',
              whatsappNumber: payload.whatsappNumber || '',
              bankDetails: newAccount.bankDetails,
            }),
          });
          if (!res.ok) return;
          const result = (await res.json()) as {
            ok?: boolean;
            store?: Parameters<typeof mapServerStoreToResellerAccount>[0];
          };
          if (result.ok && result.store) {
            const serverStore = result.store;
            setResellers((prev) =>
              prev.map((r) =>
                r.id === localId ? mapServerStoreToResellerAccount(serverStore, r) : r
              )
            );
            setActiveResellerId((curr) => (curr === localId ? serverStore.id : curr));
          }
        } catch {
          // Retain local store on transient error
        }
      })();
    }
  };

  const handleToggleResellerManagedByAdmin = (resellerId: string) => {
    const target = resellers.find((r) => r.id === resellerId);
    setResellers((prev) =>
      prev.map((r) =>
        r.id === resellerId ? {...r, managedByAdmin: !r.managedByAdmin} : r
      )
    );
    if (target) {
      syncAdminResellerPatch(resellerId, {managedByAdmin: !target.managedByAdmin}, target);
    }
    showToast('Updated store management mode');
  };

  const handleUpdateBankDetails = (resellerId: string, bankDetails: BankDetails) => {
    const target = resellers.find((r) => r.id === resellerId);
    const summary = formatBankSummary(bankDetails);
    setResellers((prev) =>
      prev.map((r) =>
        r.id === resellerId ? {...r, bankDetails, payoutAccount: summary} : r
      )
    );
    syncAdminResellerPatch(resellerId, {bankDetails}, target);
    showToast('Bank account details updated for Monday transfers');
  };

  const handleUpdateStoreName = (resellerId: string, boutiqueName: string, slug: string) => {
    const target = resellers.find((r) => r.id === resellerId);
    setResellers((prev) =>
      prev.map((r) => (r.id === resellerId ? {...r, boutiqueName, slug} : r))
    );
    syncAdminResellerPatch(resellerId, {boutiqueName, slug}, target);
    showToast(`Store link updated to ${settings.primaryDomain}/${slug}`);
  };

  const handleUpdateStoreProfile = (
    resellerId: string,
    storeTagline: string,
    whatsappNumber: string
  ) => {
    const target = resellers.find((r) => r.id === resellerId);
    setResellers((prev) =>
      prev.map((r) =>
        r.id === resellerId ? {...r, storeTagline, whatsappNumber} : r
      )
    );
    syncAdminResellerPatch(resellerId, {storeTagline, whatsappNumber}, target);
    showToast('Store tagline and WhatsApp support number saved');
  };

  const handleUpdateResellerDomain = (resellerId: string, rawDomain: string) => {
    const target = resellers.find((r) => r.id === resellerId);
    const cleaned = normalizeDomain(rawDomain);
    setResellers((prev) =>
      prev.map((r) =>
        r.id === resellerId
          ? {
              ...r,
              customDomain: cleaned,
              customDomainStatus: cleaned ? 'pending_dns' : 'none',
            }
          : r
      )
    );
    syncAdminResellerPatch(
      resellerId,
      {
        customDomain: cleaned,
        customDomainStatus: cleaned ? 'pending_dns' : 'none',
      },
      target
    );
    showToast(
      cleaned
        ? `Custom domain ${cleaned} saved — add the CNAME record and verify DNS`
        : 'Custom domain removed — using your free Luxuraa store link'
    );
  };

  const handleVerifyResellerDomain = (resellerId: string) => {
    const target = resellers.find((r) => r.id === resellerId);
    setResellers((prev) =>
      prev.map((r) =>
        r.id === resellerId && r.customDomain
          ? {...r, customDomainStatus: 'verified'}
          : r
      )
    );
    if (target?.customDomain) {
      syncAdminResellerPatch(resellerId, {customDomainStatus: 'verified'}, target);
    }
    showToast('Custom domain DNS verified and active');
  };

  const handleToggleResellerListing = (
    resellerId: string,
    productId: string,
    retailPrice: number
  ) => {
    const piece = products.find((p) => p.id === productId);
    const cleanPrice = roundCurrency(retailPrice);
    if (piece && cleanPrice < piece.resellerBasePrice) {
      showToast(
        `Selling price cannot be below Luxuraa Price (${formatCurrency(piece.resellerBasePrice)})`
      );
      return;
    }
    setResellers((prev) =>
      prev.map((r) => {
        if (r.id !== resellerId) return r;
        const exists = r.listings.some((l) => l.productId === productId);
        if (exists) {
          return {...r, listings: r.listings.filter((l) => l.productId !== productId)};
        }
        return {...r, listings: [...r.listings, {productId, retailPrice: cleanPrice}]};
      })
    );
  };

  const handleUpdateResellerListingPrice = (
    resellerId: string,
    productId: string,
    retailPrice: number
  ) => {
    const piece = products.find((p) => p.id === productId);
    const cleanPrice = roundCurrency(retailPrice);
    if (piece && cleanPrice < piece.resellerBasePrice) {
      showToast(
        `Selling price cannot be below Luxuraa Price (${formatCurrency(piece.resellerBasePrice)})`
      );
      return;
    }
    setResellers((prev) =>
      prev.map((r) => {
        if (r.id !== resellerId) return r;
        const exists = r.listings.some((l) => l.productId === productId);
        if (!exists) {
          return {...r, listings: [...r.listings, {productId, retailPrice: cleanPrice}]};
        }
        return {
          ...r,
          listings: r.listings.map((l) =>
            l.productId === productId ? {...l, retailPrice: cleanPrice} : l
          ),
        };
      })
    );
  };

  const handleRequestWithdrawal = (reseller: ResellerAccount, amount: number) => {
    if (!hasCompleteBankDetails(reseller.bankDetails)) {
      showToast('Please add complete bank account details before requesting a payout.');
      return;
    }
    const newReq: WithdrawalRequest = {
      id: `wd-${Date.now()}`,
      reference: `WD-${Math.floor(4700 + Math.random() * 5000)}`,
      resellerId: reseller.id,
      boutiqueName: reseller.boutiqueName,
      ownerName: reseller.ownerName,
      bankDetails: reseller.bankDetails,
      payoutAccount: formatBankSummary(reseller.bankDetails),
      amount: Math.round(amount * 100) / 100,
      requestedAt: new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: '2-digit',
        year: 'numeric',
      }),
      status: 'requested',
    };
    setWithdrawals((prev) => [newReq, ...prev]);
    showToast(`Withdrawal ${newReq.reference} queued for ${settings.weeklyPayoutDay}`);
  };

  const notifyAllResellersForProduct = (product: JewelryPiece, announceToast = true) => {
    const notif = buildNewProductNotification(product, resellers);
    setNotifications((prev) => [notif, ...prev].slice(0, 40));
    void dispatchResellerProductNotification(notif);
    if (announceToast) {
      showToast(
        `Sent alert for ${product.name} to ${notif.notifiedResellerCount} reseller${notif.notifiedResellerCount === 1 ? '' : 's'}`
      );
    }
    return notif;
  };

  const handleMarkNotificationRead = (notificationId: string, resellerId: string) => {
    setNotifications((prev) =>
      prev.map((n) =>
        n.id === notificationId && !n.readByResellerIds.includes(resellerId)
          ? {...n, readByResellerIds: [...n.readByResellerIds, resellerId]}
          : n
      )
    );
  };

  const handleMarkAllNotificationsRead = (resellerId: string) => {
    setNotifications((prev) =>
      prev.map((n) =>
        n.readByResellerIds.includes(resellerId)
          ? n
          : {...n, readByResellerIds: [...n.readByResellerIds, resellerId]}
      )
    );
  };

  // Owner Admin handlers
  const handleAddWholesaleProduct = (product: JewelryPiece) => {
    setProducts((prev) => [product, ...prev]);
    const notif = notifyAllResellersForProduct(product, false);
    setSelectedCategory('All');
    setSelectedSubcategory('All');
    setSearchQuery('');
    setSortBy('featured');
    if (activeBoutiqueSlug) {
      updateBoutiqueUrl(null);
    }
    showToast(
      `Published ${product.name} (${formatCurrency(product.resellerBasePrice)} all-in) & notified ${notif.notifiedResellerCount} reseller${notif.notifiedResellerCount === 1 ? '' : 's'}`
    );
  };

  const handleUpdateProduct = (updated: JewelryPiece) => {
    setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setActivePiece((prev) => (prev?.id === updated.id ? updated : prev));
    showToast(`Updated ${updated.name}`);
  };

  const handleDeleteProduct = (productId: string) => {
    const target = products.find((p) => p.id === productId);
    setProducts((prev) => prev.filter((p) => p.id !== productId));
    setResellers((prev) =>
      prev.map((r) => ({
        ...r,
        listings: r.listings.filter((l) => l.productId !== productId),
      }))
    );
    setCartItems((prev) => prev.filter((item) => item.piece.id !== productId));
    setSavedIds((prev) => prev.filter((id) => id !== productId));
    setActivePiece((prev) => (prev?.id === productId ? null : prev));
    showToast(target ? `Deleted ${target.name}` : 'Product deleted from catalogue');
  };

  const handleUpdateProductPricing = (
    productId: string,
    pricing: {
      allInclusivePrice?: number;
      rawWholesaleCost: number;
      deliveryCharge?: number;
      markupPercent?: number;
      usesCustomDelivery?: boolean;
      usesCustomMarkup?: boolean;
    }
  ) => {
    const hasDirectPrice =
      pricing.allInclusivePrice !== undefined &&
      Number.isFinite(pricing.allInclusivePrice) &&
      pricing.allInclusivePrice > 0;

    if (hasDirectPrice) {
      const cleanAllIn = roundCurrency(pricing.allInclusivePrice!);
      const cleanCost = roundCurrency(Math.max(0, pricing.rawWholesaleCost || 0));
      const netProfit = roundCurrency(cleanAllIn - cleanCost);
      const effectiveMarkup =
        cleanCost > 0 ? roundCurrency((Math.max(0, netProfit) / cleanCost) * 100) : 0;

      setProducts((prev) =>
        prev.map((p) =>
          p.id === productId
            ? {
                ...p,
                price:
                  p.price === p.resellerBasePrice || p.price < cleanAllIn
                    ? cleanAllIn
                    : p.price,
                resellerBasePrice: cleanAllIn,
                supplier: {
                  ...p.supplier,
                  rawWholesaleCost: cleanCost,
                  allInclusivePrice: cleanAllIn,
                  deliveryCharge: 0,
                  markupPercent: effectiveMarkup,
                  landedCost: cleanCost,
                  luxuraaProfit: netProfit,
                  adminCommission: netProfit,
                  packingCharge: 0,
                  usesCustomDelivery: true,
                  usesCustomMarkup: true,
                },
              }
            : p
        )
      );
      showToast(`Updated Luxuraa Price (All-Inclusive): ${formatCurrency(cleanAllIn)}`);
      return;
    }

    const calc = calculateLuxuraaPricing({
      supplierCost: pricing.rawWholesaleCost,
      deliveryCost: pricing.deliveryCharge ?? settings.defaultDeliveryCost,
      markupPercent: pricing.markupPercent ?? settings.defaultMarkupPercent,
    });
    const usesCustomDelivery =
      pricing.usesCustomDelivery ??
      Math.abs(calc.deliveryCost - settings.defaultDeliveryCost) > 0.001;
    const usesCustomMarkup =
      pricing.usesCustomMarkup ??
      Math.abs(calc.markupPercent - settings.defaultMarkupPercent) > 0.001;

    setProducts((prev) =>
      prev.map((p) =>
        p.id === productId
          ? {
              ...p,
              resellerBasePrice: calc.resellerPurchasePrice,
              supplier: {
                ...p.supplier,
                allInclusivePrice: calc.resellerPurchasePrice,
                rawWholesaleCost: calc.supplierCost,
                deliveryCharge: calc.deliveryCost,
                markupPercent: calc.markupPercent,
                landedCost: calc.landedCost,
                luxuraaProfit: calc.luxuraaProfit,
                adminCommission: calc.luxuraaProfit,
                packingCharge: 0,
                usesCustomDelivery,
                usesCustomMarkup,
              },
            }
          : p
      )
    );
    showToast(`Updated Luxuraa Price: ${formatCurrency(calc.resellerPurchasePrice)}`);
  };

  const handleRecalculateProductsPricing = (
    productIds: string[],
    overrideCustom: boolean
  ) => {
    if (productIds.length === 0) return;
    const selectedSet = new Set(productIds);
    setProducts((prev) =>
      prev.map((p) => {
        if (!selectedSet.has(p.id)) return p;
        const delivery =
          overrideCustom || !p.supplier.usesCustomDelivery
            ? settings.defaultDeliveryCost
            : p.supplier.deliveryCharge;
        const markup =
          overrideCustom || !p.supplier.usesCustomMarkup
            ? settings.defaultMarkupPercent
            : (p.supplier.markupPercent ?? settings.defaultMarkupPercent);

        const calc = calculateLuxuraaPricing({
          supplierCost: p.supplier.rawWholesaleCost,
          deliveryCost: delivery,
          markupPercent: markup,
        });

        return {
          ...p,
          resellerBasePrice: calc.resellerPurchasePrice,
          supplier: {
            ...p.supplier,
            rawWholesaleCost: calc.supplierCost,
            deliveryCharge: calc.deliveryCost,
            markupPercent: calc.markupPercent,
            landedCost: calc.landedCost,
            luxuraaProfit: calc.luxuraaProfit,
            adminCommission: calc.luxuraaProfit,
            packingCharge: 0,
            usesCustomDelivery: overrideCustom ? false : p.supplier.usesCustomDelivery,
            usesCustomMarkup: overrideCustom ? false : p.supplier.usesCustomMarkup,
          },
        };
      })
    );
    showToast(
      `Recalculated official pricing for ${productIds.length} product${productIds.length === 1 ? '' : 's'}.`
    );
  };

  const handleAdjustStock = (productId: string, delta: number) => {
    setProducts((prev) =>
      prev.map((p) =>
        p.id === productId ? {...p, stockCount: Math.max(0, p.stockCount + delta)} : p
      )
    );
  };

  const handleToggleProductActive = (productId: string) => {
    setProducts((prev) =>
      prev.map((p) => (p.id === productId ? {...p, active: !p.active} : p))
    );
  };

  const handleUpdateShipment = (
    orderId: string,
    status: FulfillmentStatus,
    courierName?: string,
    trackingNumber?: string
  ) => {
    const today = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    });
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              fulfillmentStatus: status,
              courierName: courierName ?? o.courierName,
              trackingNumber: trackingNumber ?? o.trackingNumber,
              updatedAt: today,
            }
          : o
      )
    );
    const toastLabels: Record<FulfillmentStatus, string> = {
      new: 'Order queued',
      accepted: 'Order accepted — ready to pack in blush box',
      packed: 'Order marked Packed — ready for dispatch',
      dispatched: 'Order shipped — tracking shared with reseller',
      delivered: 'Order Delivered — reseller commission unlocked for Monday payout',
    };
    showToast(toastLabels[status]);
  };

  const handleSettleWithdrawal = (withdrawalId: string, settlementRef: string) => {
    const target = withdrawals.find((w) => w.id === withdrawalId);
    const reseller = target ? resellers.find((r) => r.id === target.resellerId) : undefined;
    const effectiveBank =
      target && hasCompleteBankDetails(target.bankDetails)
        ? target.bankDetails
        : reseller?.bankDetails;
    if (!hasCompleteBankDetails(effectiveBank)) {
      showToast('Add complete bank account details for this store before marking payout as paid.');
      return;
    }
    const today = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    });
    setWithdrawals((prev) =>
      prev.map((w) =>
        w.id === withdrawalId
          ? {
              ...w,
              bankDetails: effectiveBank!,
              payoutAccount: formatBankSummary(effectiveBank!),
              status: 'paid',
              settledAt: today,
              settlementRef: settlementRef || `MON-UTR-${Date.now().toString().slice(-4)}`,
            }
          : w
      )
    );
    showToast('Commission transfer marked Paid to seller bank');
  };

  const handleApproveReseller = (resellerId: string) => {
    const target = resellers.find((r) => r.id === resellerId);
    setResellers((prev) =>
      prev.map((r) => (r.id === resellerId ? {...r, status: 'active'} : r))
    );
    syncAdminResellerPatch(resellerId, {status: 'active'}, target);
    showToast('Seller sign-up accepted — store link & product catalog unlocked');
  };

  const handleRejectReseller = (resellerId: string) => {
    const target = resellers.find((r) => r.id === resellerId);
    setResellers((prev) =>
      prev.map((r) => (r.id === resellerId ? {...r, status: 'rejected'} : r))
    );
    syncAdminResellerPatch(resellerId, {status: 'rejected'}, target);
    showToast('Seller sign-up declined');
  };

  const handleToggleResellerStatus = (resellerId: string) => {
    const target = resellers.find((r) => r.id === resellerId);
    const nextStatus = target?.status === 'active' ? 'paused' : 'active';
    setResellers((prev) =>
      prev.map((r) =>
        r.id === resellerId
          ? {...r, status: r.status === 'active' ? 'paused' : 'active'}
          : r
      )
    );
    syncAdminResellerPatch(resellerId, {status: nextStatus}, target);
  };

  const handleSubmitDamageClaim = (payload: {
    order: PlatformOrder;
    reason: string;
    notes: string;
    proofImageDataUrl?: string;
  }): DamageClaim => {
    const today = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    });
    const created: DamageClaim = {
      id: `clm-${Date.now()}`,
      claimNumber: `CLM-${Math.floor(310 + Math.random() * 680)}`,
      orderId: payload.order.id,
      orderNumber: payload.order.orderNumber,
      customerName: payload.order.customerName,
      phone: payload.order.phone,
      resellerBoutiqueName: payload.order.resellerBoutiqueName,
      submittedAt: today,
      reason: payload.reason,
      notes: payload.notes,
      proofImageDataUrl: payload.proofImageDataUrl,
      status: 'open',
    };
    setDamageClaims((prev) => [created, ...prev]);
    showToast(`Damage Claim ${created.claimNumber} submitted to ${BRAND_NAME} Admin`);
    return created;
  };

  const handleResolveDamageClaim = (
    claimId: string,
    status: Exclude<DamageClaimStatus, 'open'>,
    adminNote: string
  ) => {
    const today = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    });
    setDamageClaims((prev) =>
      prev.map((c) =>
        c.id === claimId ? {...c, status, adminNote, resolvedAt: today} : c
      )
    );
    showToast(
      status === 'approved_replacement'
        ? 'Free replacement approved for damaged item'
        : 'Damage claim marked declined'
    );
  };

  // Manufacturer & Wholesaler (Supplier) handlers
  const handleRegisterSupplier = (payload: {
    businessName: string;
    businessType: SupplierBusinessType;
    contactName: string;
    email: string;
    phone: string;
    city: string;
    gstNumber: string;
    bankDetails: BankDetails;
  }) => {
    const created: SupplierAccount = {
      id: `sup-${Date.now()}`,
      businessName: payload.businessName,
      businessType: payload.businessType,
      contactName: payload.contactName,
      email: payload.email,
      phone: payload.phone,
      city: payload.city,
      gstNumber: payload.gstNumber,
      status: 'pending_verification',
      joinedAt: new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: '2-digit',
        year: 'numeric',
      }),
      bankDetails: payload.bankDetails,
    };
    setSuppliers((prev) => [created, ...prev]);
    setActiveSupplierId(created.id);
    showToast(
      `${created.businessName} application submitted! Awaiting ${BRAND_NAME} Admin verification.`
    );
  };

  const handleApproveSupplier = (supplierId: string) => {
    setSuppliers((prev) =>
      prev.map((s) => (s.id === supplierId ? {...s, status: 'active'} : s))
    );
    showToast('Business verified — manufacturer/wholesaler can now list products');
  };

  const handleRejectSupplier = (supplierId: string) => {
    setSuppliers((prev) =>
      prev.map((s) => (s.id === supplierId ? {...s, status: 'rejected'} : s))
    );
    showToast('Business application declined');
  };

  const handleSubmitSupplierProduct = (supplier: SupplierAccount, product: JewelryPiece) => {
    setProducts((prev) => [product, ...prev]);
    showToast(
      `Submitted ${product.name} (${supplier.businessName}) — awaiting Admin commission & approval`
    );
  };

  const handleUpdateSupplierBank = (supplierId: string, bankDetails: BankDetails) => {
    setSuppliers((prev) =>
      prev.map((s) => (s.id === supplierId ? {...s, bankDetails} : s))
    );
    showToast('Supplier bank details updated');
  };

  const handleSettleSupplierPayout = (
    supplier: SupplierAccount,
    amount: number,
    settlementRef: string
  ) => {
    const today = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    });
    const record: SupplierSettlement = {
      id: `sset-${Date.now()}`,
      reference: `SUP-${Math.floor(410 + Math.random() * 580)}`,
      supplierId: supplier.id,
      businessName: supplier.businessName,
      amount: Math.round(amount * 100) / 100,
      settledAt: today,
      settlementRef: settlementRef || `NEFT-${Date.now().toString().slice(-4)}`,
    };
    setSupplierSettlements((prev) => [record, ...prev]);
    showToast(
      `Wholesale payout of ${formatCurrency(record.amount)} recorded for ${supplier.businessName}`
    );
  };

  const handleApproveSupplierProduct = (
    productId: string,
    pricing: {
      allInclusivePrice?: number;
      deliveryCharge?: number;
      markupPercent?: number;
      suggestedRetail: number;
      usesCustomDelivery?: boolean;
      usesCustomMarkup?: boolean;
    }
  ) => {
    let approvedPiece: JewelryPiece | null = null;
    const stockAvailabilityLabel =
      settings.freeShippingThreshold > 0
        ? `In Stock · Free Delivery ${formatCurrency(settings.freeShippingThreshold)}+`
        : 'In Stock';

    setProducts((prev) =>
      prev.map((p) => {
        if (p.id !== productId) return p;
        if (
          pricing.allInclusivePrice !== undefined &&
          Number.isFinite(pricing.allInclusivePrice) &&
          pricing.allInclusivePrice > 0
        ) {
          const allIn = roundCurrency(pricing.allInclusivePrice);
          const rawCost = roundCurrency(Math.max(0, p.supplier.rawWholesaleCost));
          const netProfit = roundCurrency(allIn - rawCost);
          const effectiveMarkup =
            rawCost > 0 ? roundCurrency((Math.max(0, netProfit) / rawCost) * 100) : 0;

          approvedPiece = {
            ...p,
            active: true,
            approvalStatus: 'approved',
            availability: stockAvailabilityLabel,
            resellerBasePrice: allIn,
            price: roundCurrency(pricing.suggestedRetail > 0 ? pricing.suggestedRetail : allIn),
            supplier: {
              ...p.supplier,
              allInclusivePrice: allIn,
              rawWholesaleCost: rawCost,
              deliveryCharge: 0,
              markupPercent: effectiveMarkup,
              landedCost: rawCost,
              luxuraaProfit: netProfit,
              adminCommission: netProfit,
              packingCharge: 0,
              usesCustomDelivery: true,
              usesCustomMarkup: true,
            },
          };
          return approvedPiece;
        }

        const calc = calculateLuxuraaPricing({
          supplierCost: p.supplier.rawWholesaleCost,
          deliveryCost: pricing.deliveryCharge ?? settings.defaultDeliveryCost,
          markupPercent: pricing.markupPercent ?? settings.defaultMarkupPercent,
        });
        const usesCustomDelivery =
          pricing.usesCustomDelivery ??
          Math.abs(calc.deliveryCost - settings.defaultDeliveryCost) > 0.001;
        const usesCustomMarkup =
          pricing.usesCustomMarkup ??
          Math.abs(calc.markupPercent - settings.defaultMarkupPercent) > 0.001;

        approvedPiece = {
          ...p,
          active: true,
          approvalStatus: 'approved',
          availability: stockAvailabilityLabel,
          resellerBasePrice: calc.resellerPurchasePrice,
          price: roundCurrency(
            pricing.suggestedRetail > 0 ? pricing.suggestedRetail : calc.resellerPurchasePrice
          ),
          supplier: {
            ...p.supplier,
            allInclusivePrice: calc.resellerPurchasePrice,
            rawWholesaleCost: calc.supplierCost,
            deliveryCharge: calc.deliveryCost,
            markupPercent: calc.markupPercent,
            landedCost: calc.landedCost,
            luxuraaProfit: calc.luxuraaProfit,
            adminCommission: calc.luxuraaProfit,
            packingCharge: 0,
            usesCustomDelivery,
            usesCustomMarkup,
          },
        };
        return approvedPiece;
      })
    );

    if (approvedPiece) {
      const notif = notifyAllResellersForProduct(approvedPiece, false);
      showToast(
        `Approved & notified ${notif.notifiedResellerCount} reseller${notif.notifiedResellerCount === 1 ? '' : 's'}`
      );
    } else {
      showToast('Product approved with All-Inclusive Luxuraa Price and published to resellers');
    }
  };

  const handleRejectSupplierProduct = (productId: string) => {
    setProducts((prev) =>
      prev.map((p) =>
        p.id === productId ? {...p, active: false, approvalStatus: 'rejected'} : p
      )
    );
    showToast('Supplier product listing declined');
  };

  const handleToggleSupplierStatus = (supplierId: string) => {
    setSuppliers((prev) =>
      prev.map((s) =>
        s.id === supplierId
          ? {...s, status: s.status === 'active' ? 'paused' : 'active'}
          : s
      )
    );
  };

  const handleResetDemoData = () => {
    setProducts(INITIAL_CATALOG_PIECES);
    setResellers(INITIAL_RESELLERS);
    setSuppliers(INITIAL_SUPPLIERS);
    setOrders(INITIAL_ORDERS);
    setWithdrawals(INITIAL_WITHDRAWALS);
    setSupplierSettlements(INITIAL_SUPPLIER_SETTLEMENTS);
    setDamageClaims(INITIAL_DAMAGE_CLAIMS);
    setNotifications([]);
    setSettings(DEFAULT_PLATFORM_SETTINGS);
    setTaxonomy(DEFAULT_CATALOG_TAXONOMY);
    setActiveResellerId(INITIAL_RESELLERS[0]?.id ?? 'res-catu');
    setActiveSupplierId('');
    updateBoutiqueUrl(null);
    showToast('Workspace cleared — ready for your live jewellery catalogue');
  };

  const handleSelectFooterCategory = (category: JewelryCategory) => {
    setActiveView('storefront');
    setSelectedCategory(category);
    setSelectedSubcategory('All');
    setSelectedTag('All');
    setSearchQuery('');
    window.setTimeout(() => handleNavigateSection('collection'), 30);
  };

  const activeResellerUnreadCount = useMemo(() => {
    return notifications.filter(
      (n) =>
        (n.notifiedResellerIds.length === 0 ||
          n.notifiedResellerIds.includes(activeResellerId)) &&
        !n.readByResellerIds.includes(activeResellerId)
    ).length;
  }, [notifications, activeResellerId]);

  const portalFallback = (
    <main className="flex-1 max-w-3xl mx-auto w-full px-6 py-24 text-center">
      <div className="p-10 bg-[#FFFBF9] border border-[#E4C8BC]">
        <p className="font-display text-2xl text-[#522B14]">Loading {BRAND_NAME} Portal...</p>
      </div>
    </main>
  );

  return (
    <div id="top" className="min-h-screen bg-[#FDF5F2] text-[#522B14] flex flex-col">
      <Header
        activeView={activeView}
        cartCount={totalBagCount}
        onOpenCart={() => setIsCartOpen(true)}
        onSelectView={handleSelectView}
        onOpenMainStorefront={handleOpenMainStorefront}
        onNavigateSection={handleNavigateSection}
        onOpenAuth={openAuthModal}
        isSignedIn={Boolean(user)}
        authLabel={headerAuthLabel}
        resellerUnreadCount={activeResellerUnreadCount}
        canAccessAdmin={canAccessAdmin}
      />

      {/* Mobile non-sticky view switcher */}
      <div className="md:hidden bg-[#F6E2DA] border-b border-[#E4C8BC] px-3 py-2 flex items-center justify-between gap-1.5 text-xs overflow-x-auto">
        {(
          [
            {id: 'storefront', label: 'Store'},
            {id: 'reseller', label: 'Resellers'},
            {id: 'supplier', label: 'Suppliers'},
            ...(canAccessAdmin ? ([{id: 'admin', label: 'Admin'}] as const) : []),
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() =>
              tab.id === 'storefront'
                ? handleOpenMainStorefront()
                : handleSelectView(tab.id)
            }
            className={`flex-1 py-2 px-2 text-center border whitespace-nowrap ${
              activeView === tab.id
                ? 'bg-[#FFFBF9] border-[#B6824B] text-[#522B14] font-medium'
                : 'border-transparent text-[#78523B]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Slim Reseller Store Attribution Bar */}
      {activeView === 'storefront' && activeBoutique && (
        <div className="bg-[#5A3118] text-[#FFFBF9] px-6 py-2.5 text-xs">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              {activeBoutique.emblemUrl && (
                <img
                  src={activeBoutique.emblemUrl}
                  alt={`${activeBoutique.boutiqueName} emblem`}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover border border-[#D4A67C] bg-[#FFFBF9]"
                />
              )}
              <span>
                Shopping <strong>{activeBoutique.boutiqueName}</strong>
              </span>
              {activeBoutique.storeTagline && (
                <>
                  <span aria-hidden="true" className="text-[#D9B59F]">·</span>
                  <span className="text-[#F5DCD2]">{activeBoutique.storeTagline}</span>
                </>
              )}
              {activeBoutique.whatsappNumber && (
                <>
                  <span aria-hidden="true" className="text-[#D9B59F]">·</span>
                  <span className="tabular-nums text-[#F5DCD2]">
                    WhatsApp: {activeBoutique.whatsappNumber}
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => updateBoutiqueUrl(null)}
              className="underline text-[#F5DCD2] hover:text-white whitespace-nowrap cursor-pointer"
            >
              Return to {BRAND_NAME} Flagship
            </button>
          </div>
        </div>
      )}

      {activeView === 'reseller' ? (
        <Suspense fallback={portalFallback}>
          <ProtectedPortalGate
            portal="reseller"
            onOpenAuth={openAuthModal}
            onReturnStorefront={() => setActiveView('storefront')}
          >
            <ResellerPortal
              products={products}
              resellers={resellers}
              activeResellerId={activeResellerId}
              orders={orders}
              withdrawals={withdrawals}
              settings={settings}
              signedInUser={
                user
                  ? {
                      id: user.id,
                      email: user.email,
                      fullName: profile?.full_name ?? null,
                    }
                  : undefined
              }
              isAdminView={canAccessAdmin}
              onOpenAuth={openAuthModal}
              onSelectReseller={setActiveResellerId}
              onRegisterReseller={handleRegisterReseller}
              onUpdateBankDetails={handleUpdateBankDetails}
              onUpdateStoreName={handleUpdateStoreName}
              onUpdateStoreProfile={handleUpdateStoreProfile}
              onUpdateCustomDomain={handleUpdateResellerDomain}
              onVerifyCustomDomain={handleVerifyResellerDomain}
              onToggleListing={handleToggleResellerListing}
              onUpdateListingPrice={handleUpdateResellerListingPrice}
              onPreviewBoutique={(slug) => {
                updateBoutiqueUrl(slug);
                setActiveView('storefront');
                window.scrollTo({top: 0, behavior: 'smooth'});
              }}
              onRequestWithdrawal={handleRequestWithdrawal}
              notifications={notifications}
              onMarkNotificationRead={handleMarkNotificationRead}
              onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
              onPlaceManualOrder={handlePlaceManualResellerOrder}
            />
          </ProtectedPortalGate>
        </Suspense>
      ) : activeView === 'supplier' ? (
        <Suspense fallback={portalFallback}>
          <ProtectedPortalGate
            portal="supplier"
            onOpenAuth={openAuthModal}
            onReturnStorefront={() => setActiveView('storefront')}
          >
            <SupplierPortal
              suppliers={suppliers}
              activeSupplierId={activeSupplierId}
              products={products}
              orders={orders}
              settings={settings}
              onSelectSupplier={setActiveSupplierId}
              onRegisterSupplier={handleRegisterSupplier}
              onSubmitSupplierProduct={handleSubmitSupplierProduct}
              onAdjustStock={handleAdjustStock}
              onUpdateSupplierBank={handleUpdateSupplierBank}
            />
          </ProtectedPortalGate>
        </Suspense>
      ) : activeView === 'admin' && canAccessAdmin ? (
        <Suspense fallback={portalFallback}>
          <ProtectedPortalGate
            portal="admin"
            onOpenAuth={openAuthModal}
            onReturnStorefront={() => setActiveView('storefront')}
          >
            <AdminPortal
              products={products}
              resellers={resellers}
              suppliers={suppliers}
              orders={orders}
              withdrawals={withdrawals}
              supplierSettlements={supplierSettlements}
              damageClaims={damageClaims}
              settings={settings}
              onAddWholesaleProduct={handleAddWholesaleProduct}
              onUpdateProduct={handleUpdateProduct}
              onDeleteProduct={handleDeleteProduct}
              onApproveSupplierProduct={handleApproveSupplierProduct}
              onRejectSupplierProduct={handleRejectSupplierProduct}
              onApproveSupplier={handleApproveSupplier}
              onRejectSupplier={handleRejectSupplier}
              onToggleSupplierStatus={handleToggleSupplierStatus}
              onSettleSupplierPayout={handleSettleSupplierPayout}
              onUpdateProductPricing={handleUpdateProductPricing}
              onRecalculateProductsPricing={handleRecalculateProductsPricing}
              onAdjustStock={handleAdjustStock}
              onToggleProductActive={handleToggleProductActive}
              onUpdateShipment={handleUpdateShipment}
              onResolveDamageClaim={handleResolveDamageClaim}
              onSettleWithdrawal={handleSettleWithdrawal}
              onApproveReseller={handleApproveReseller}
              onRejectReseller={handleRejectReseller}
              onToggleResellerStatus={handleToggleResellerStatus}
              onVerifyResellerDomain={handleVerifyResellerDomain}
              onAdminCreateStore={handleAdminCreateStore}
              onToggleResellerManagedByAdmin={handleToggleResellerManagedByAdmin}
              onUpdateResellerBankDetails={handleUpdateBankDetails}
              onUpdateResellerStoreName={handleUpdateStoreName}
              onUpdateResellerStoreProfile={handleUpdateStoreProfile}
              onToggleResellerListing={handleToggleResellerListing}
              onUpdateResellerListingPrice={handleUpdateResellerListingPrice}
              onRequestWithdrawal={handleRequestWithdrawal}
              onPreviewBoutique={(slug) => {
                updateBoutiqueUrl(slug);
                setActiveView('storefront');
                window.scrollTo({top: 0, behavior: 'smooth'});
              }}
              onViewCollection={() => {
                handleOpenMainStorefront();
                handleNavigateSection('collection');
              }}
              onNotifyResellers={(productId) => {
                const target = products.find((p) => p.id === productId);
                if (target) notifyAllResellersForProduct(target, true);
              }}
              onSaveSettings={(nextSettings) => {
                window.localStorage.setItem('luxuraa_shipping_699_v1', 'applied');
                setSettings(nextSettings);
              }}
              taxonomy={taxonomy}
              onUpdateTaxonomy={setTaxonomy}
              onResetDemoData={handleResetDemoData}
              onRefreshResellers={() => refreshAdminResellers({quiet: false})}
            />
          </ProtectedPortalGate>
        </Suspense>
      ) : (
        <main className="flex-1">
          {/* SECTION 1: EDITORIAL SPLIT HERO */}
          <section
            aria-label={`${BRAND_NAME} Campaign`}
            className="bg-gradient-to-br from-[#FBE8E0] via-[#F7DED4] to-[#F3D3C6] border-b border-[#E4C4B7]"
          >
            <div className="max-w-7xl mx-auto px-6 lg:px-10 py-14 lg:py-20">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-stretch">
                <div className="lg:col-span-6 flex flex-col justify-center">
                  <p className="font-display italic text-xl text-[#8C5A2B]">
                    {activeBoutique
                      ? `${activeBoutique.boutiqueName} · Official ${BRAND_NAME} Store`
                      : BRAND_TAGLINE}
                  </p>
                  <h1 className="mt-4 font-display text-[clamp(2.5rem,4.4vw,4rem)] font-medium leading-[1.06] text-[#522B14] text-balance">
                    Sculpted lustre, crafted by hand for enduring style
                  </h1>
                  <p className="mt-5 text-[15px] sm:text-base text-[#6E4934] leading-relaxed max-w-lg">
                    Curated artificial jewellery with anti-tarnish finish and 57-facet AAA cubic
                    zirconia. Prepaid checkout in a blush velvet gift box —{' '}
                    {settings.freeShippingThreshold > 0
                      ? `free Pan-India delivery on orders ${formatCurrency(settings.freeShippingThreshold)}+`
                      : 'Pan-India insured delivery'}
                    .
                  </p>

                  <div className="mt-8 flex flex-wrap items-center gap-6">
                    <button
                      type="button"
                      onClick={() => handleNavigateSection('collection')}
                      className="inline-flex items-center gap-3 min-h-[48px] px-7 py-3 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B6824B] focus-visible:outline-offset-2"
                    >
                      <span>
                        {activeBoutique ? 'Shop This Store' : 'Explore the Collection'}
                      </span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>

                    {heroSpotlightPiece ? (
                      <button
                        type="button"
                        onClick={() => setActivePiece(heroSpotlightPiece)}
                        className="inline-flex items-center gap-2 py-2 text-sm font-medium text-[#522B14] border-b border-[#8C5A2B]/60 hover:border-[#522B14] hover:text-[#8C5A2B] transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>Inspect {heroSpotlightPiece.name}</span>
                        <span className="tabular-nums text-[#78523B]">
                          {formatCurrency(heroSpotlightPiece.price)}
                        </span>
                      </button>
                    ) : canAccessAdmin ? (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveView('admin');
                          window.scrollTo({top: 0, behavior: 'smooth'});
                        }}
                        className="inline-flex items-center gap-2 py-2 text-sm font-medium text-[#522B14] border-b border-[#8C5A2B]/60 hover:border-[#522B14] hover:text-[#8C5A2B] transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>List Products in Owner Admin</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="lg:col-span-6 flex justify-center lg:justify-end">
                  <div className="relative aspect-square w-full max-w-[520px] border border-[#DFBCAE] bg-[#FFFBF9] p-3">
                    <div className="relative w-full h-full overflow-hidden">
                      <ResilientImage
                        src={HERO_IMAGE}
                        alt={`${BRAND_NAME} Jewellery — ${BRAND_TAGLINE}`}
                        title={BRAND_NAME}
                        loading="eager"
                        className="w-full h-full object-cover object-center"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="border-t border-[#E4C4B7] bg-[#FDF5F2]/80">
              <div className="max-w-7xl mx-auto px-6 lg:px-10 py-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-2 text-xs text-[#78523B]">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>Prepaid Only (No COD)</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {settings.freeShippingThreshold > 0
                      ? `Free Delivery on Orders ${formatCurrency(settings.freeShippingThreshold)}+`
                      : 'Free Pan-India Delivery'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Returns Only for Damaged Items</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsTrackModalOpen(true)}
                  className="text-[#8C5A2B] font-medium underline underline-offset-4 hover:text-[#522B14] transition-colors whitespace-nowrap cursor-pointer"
                >
                  Track Order / Report Damaged Item
                </button>
              </div>
            </div>
          </section>

          {/* SECTION 2: THE CURATED COLLECTION */}
          <section
            id="collection"
            aria-labelledby="collection-heading"
            className="max-w-7xl mx-auto px-6 lg:px-10 py-20 lg:py-24 scroll-mt-16"
          >
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 border-b border-[#E4C8BC]">
              <div>
                <p className="font-display italic text-base text-[#8C5A2B]">
                  {activeBoutique ? activeBoutique.boutiqueName : 'Curated Acquisitions'}
                </p>
                <h2
                  id="collection-heading"
                  className="mt-2 font-display text-3xl sm:text-4xl font-medium text-[#522B14] text-balance"
                >
                  {activeBoutique ? 'Selected Store Collection' : 'The Signature Collection'}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setIsVaultOpen(true)}
                className="inline-flex items-center gap-2.5 self-start md:self-auto min-h-[42px] px-4 py-2 text-sm text-[#522B14] bg-[#FFFBF9] border border-[#E0C2B5] hover:border-[#8C5A2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Heart
                  className={`w-4 h-4 ${
                    savedIds.length > 0 ? 'fill-[#B6824B] text-[#B6824B]' : 'text-[#8C5A2B]'
                  }`}
                  aria-hidden="true"
                />
                <span className="tabular-nums">Saved Pieces ({savedIds.length})</span>
              </button>
            </div>

            {/* Filter & Search Bar */}
            <div className="py-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#EFE0D8]">
              <div
                role="tablist"
                aria-label="Filter jewellery by category"
                className="flex items-center gap-6 overflow-x-auto pb-1 lg:pb-0"
              >
                {storefrontCategories.map((category) => {
                  const isActive = selectedCategory === category;
                  return (
                    <button
                      key={category}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => {
                        setSelectedCategory(category);
                        setSelectedSubcategory('All');
                      }}
                      className={`pb-1.5 text-sm border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'border-[#8C5A2B] text-[#522B14] font-medium'
                          : 'border-transparent text-[#78523B] hover:text-[#522B14]'
                      }`}
                    >
                      {category}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <div className="relative flex-1 sm:flex-initial">
                  <Search
                    className="w-4 h-4 text-[#9E7B67] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search pieces or tags..."
                    aria-label="Search collection"
                    className="w-full sm:w-56 min-h-[40px] pl-9 pr-8 py-1.5 text-sm bg-[#FFFBF9] border border-[#E0C2B5] text-[#522B14] placeholder:text-[#A48372] focus:outline-none focus:border-[#8C5A2B] transition-colors"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9E7B67] hover:text-[#522B14] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 text-xs text-[#78523B]">
                  <label htmlFor="sort-select" className="whitespace-nowrap">
                    Sort:
                  </label>
                  <select
                    id="sort-select"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    className="min-h-[40px] px-3 py-1.5 text-xs bg-[#FFFBF9] border border-[#E0C2B5] text-[#522B14] focus:outline-none focus:border-[#8C5A2B] cursor-pointer"
                  >
                    <option value="featured">Featured Order</option>
                    <option value="price-asc">Price: Low to High</option>
                    <option value="price-desc">Price: High to Low</option>
                  </select>
                </div>
              </div>
            </div>

            {availableSubcategories.length > 0 && (
              <div className="py-3 flex flex-wrap items-center gap-2 border-b border-[#EFE0D8] text-xs">
                <span className="text-[#78523B] mr-1">Sub-Category:</span>
                {(['All', ...availableSubcategories] as string[]).map((sub) => {
                  const active = selectedSubcategory === sub;
                  return (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => setSelectedSubcategory(sub)}
                      className={`px-3 py-1 border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#5A3118] text-[#FFFBF9] border-[#5A3118]'
                          : 'bg-[#FFFBF9] text-[#6E4934] border-[#E0C2B5] hover:border-[#8C5A2B]'
                      }`}
                    >
                      {sub}
                    </button>
                  );
                })}
              </div>
            )}

            {availableTags.length > 0 && (
              <div className="py-3 flex flex-wrap items-center gap-2 border-b border-[#EFE0D8] text-xs">
                <span className="text-[#78523B] mr-1">Occasion &amp; Style:</span>
                {(['All', ...availableTags] as string[]).map((tag) => {
                  const active = selectedTag === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setSelectedTag(tag)}
                      className={`px-3 py-1 border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#5A3118] text-[#FFFBF9] border-[#5A3118]'
                          : 'bg-[#FFFBF9] text-[#6E4934] border-[#E0C2B5] hover:border-[#8C5A2B]'
                      }`}
                    >
                      {tag === 'All' ? 'All Styles' : tag}
                    </button>
                  );
                })}
              </div>
            )}

            {filteredPieces.length === 0 ? (
              <div className="py-20 text-center space-y-4">
                <p className="font-display text-2xl text-[#522B14]">
                  {activeBoutique && storefrontPieces.length === 0
                    ? `${activeBoutique.boutiqueName} has not added pieces yet.`
                    : storefrontPieces.length === 0
                      ? 'Your jewellery catalogue is ready for live listings.'
                      : 'No pieces match your current selection.'}
                </p>
                <p className="text-sm text-[#78523B]">
                  {activeBoutique && storefrontPieces.length === 0
                    ? 'Open the Reseller Portal to add pieces to this store page.'
                    : storefrontPieces.length === 0
                      ? canAccessAdmin
                        ? 'Open Owner Admin to list your first piece with categories, sub-categories, variants, attributes, and tags.'
                        : 'New curated artificial jewellery pieces are arriving shortly.'
                      : 'Reset your search or explore another jewellery category.'}
                </p>
                {storefrontPieces.length === 0 && !activeBoutique && canAccessAdmin ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('admin');
                      window.scrollTo({top: 0, behavior: 'smooth'});
                    }}
                    className="min-h-[42px] px-6 py-2 text-sm bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
                  >
                    Open Owner Admin
                  </button>
                ) : storefrontPieces.length === 0 && !activeBoutique ? null : activeBoutique && storefrontPieces.length === 0 ? (
                  <button
                    type="button"
                    onClick={handleOpenMainStorefront}
                    className="min-h-[42px] px-6 py-2 text-sm bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
                  >
                    Browse Full {BRAND_NAME} Collection
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory('All');
                      setSelectedSubcategory('All');
                      setSelectedTag('All');
                      setSearchQuery('');
                    }}
                    className="min-h-[42px] px-6 py-2 text-sm border border-[#8C5A2B] text-[#522B14] hover:bg-[#5A3118] hover:text-[#FFFBF9] hover:border-[#5A3118] transition-colors cursor-pointer"
                  >
                    View Full Collection
                  </button>
                )}
              </div>
            ) : (
              <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
                {filteredPieces.map((piece) => {
                  const isSaved = savedIds.includes(piece.id);
                  return (
                    <article
                      key={piece.id}
                      className="group flex flex-col bg-[#FFFBF9] border border-[#E8CEC2] hover:border-[#B6824B] transition-colors duration-300 shadow-[0_8px_24px_-16px_rgba(90,49,24,0.22)]"
                    >
                      <div className="relative aspect-square w-full overflow-hidden bg-[#F6E2DA] border-b border-[#EFE0D8]">
                        <button
                          type="button"
                          onClick={() => setActivePiece(piece)}
                          aria-label={`Inspect ${piece.name}`}
                          className="block w-full h-full text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B6824B]"
                        >
                          <ResilientImage
                            src={piece.image}
                            alt={piece.imageAlt}
                            title={piece.name}
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500 ease-out"
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleSave(piece.id)}
                          aria-label={
                            isSaved
                              ? `Remove ${piece.name} from Private Vault`
                              : `Save ${piece.name} to Private Vault`
                          }
                          className="absolute top-3.5 right-3.5 w-10 h-10 inline-flex items-center justify-center bg-[#FFFBF9]/92 border border-[#E4C8BC] text-[#522B14] hover:border-[#8C5A2B] transition-colors cursor-pointer shadow-sm"
                        >
                          <Heart
                            className={`w-4 h-4 ${
                              isSaved ? 'fill-[#B6824B] text-[#B6824B]' : 'text-[#78523B]'
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      </div>

                      <div className="flex-1 p-6 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between gap-2 text-xs text-[#8C5A2B]">
                            <span>
                              {piece.category}
                              {piece.subcategoryName ? ` · ${piece.subcategoryName}` : ''}
                            </span>
                            {piece.editionNote && (
                              <span className="font-medium text-[#7A4B22]">
                                {piece.editionNote}
                              </span>
                            )}
                          </div>

                          <h3 className="mt-2 font-display text-[23px] font-medium leading-snug text-[#522B14]">
                            <button
                              type="button"
                              onClick={() => setActivePiece(piece)}
                              className="text-left hover:text-[#8C5A2B] transition-colors cursor-pointer"
                            >
                              {piece.name}
                            </button>
                          </h3>

                          <p className="mt-1.5 text-sm text-[#78523B] line-clamp-2 leading-relaxed">
                            {piece.subtitle}
                          </p>
                        </div>

                        <div className="mt-6 pt-4 border-t border-[#EFE0D8] flex items-center justify-between gap-4">
                          <span className="text-[15px] font-medium text-[#522B14] tabular-nums">
                            {formatCurrency(piece.price)}
                          </span>

                          <div className="flex items-center gap-5">
                            <button
                              type="button"
                              onClick={() => setActivePiece(piece)}
                              className="text-xs text-[#78523B] hover:text-[#522B14] transition-colors whitespace-nowrap cursor-pointer"
                            >
                              Details
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickAdd(piece)}
                              className="text-xs font-medium text-[#8C5A2B] border-b border-[#B6824B]/70 hover:border-[#522B14] hover:text-[#522B14] pb-0.5 transition-colors whitespace-nowrap cursor-pointer"
                            >
                              Add to Bag
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* SECTION 3: RESELLER INVITATION & FOOTER */}
          <section
            id="salon"
            aria-labelledby="salon-heading"
            className="border-t border-[#E4C8BC] bg-[#F6E2DA] scroll-mt-16"
          >
            <div className="max-w-7xl mx-auto px-6 lg:px-10 py-20 lg:py-24">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-10 pb-16 border-b border-[#DFC0B3]">
                <div className="flex flex-col sm:flex-row sm:items-center gap-6 max-w-2xl">
                  <img
                    src={BRAND_LOGO}
                    alt={`${BRAND_NAME} royal crest`}
                    className="w-24 h-24 sm:w-28 sm:h-28 rounded-full object-cover border border-[#D4A67C] shrink-0 shadow-sm"
                  />
                  <div>
                    <p className="font-display italic text-base text-[#8C5A2B]">
                      Free to Join · Your Own Store Name · {settings.weeklyPayoutDay} Bank Payouts
                    </p>
                    <h2
                      id="salon-heading"
                      className="mt-1.5 font-display text-3xl sm:text-4xl font-medium text-[#522B14] text-balance"
                    >
                      Open Your Own {BRAND_NAME} Reseller Store
                    </h2>
                    <p className="mt-2.5 text-sm text-[#6E4934] leading-relaxed">
                      Register in 60 seconds, choose your store name, add the pieces you want with
                      your commission, and share your link. {BRAND_NAME} collects prepaid payment,
                      accepts, packs & ships every order, and transfers your commission to your
                      bank {settings.weeklyPayoutDay.toLowerCase()}.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('reseller');
                      window.scrollTo({top: 0, behavior: 'smooth'});
                    }}
                    className="min-h-[46px] px-7 py-3 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Open Reseller Store
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('supplier');
                      window.scrollTo({top: 0, behavior: 'smooth'});
                    }}
                    className="min-h-[46px] px-6 py-3 text-sm font-medium border border-[#DFC1B4] bg-[#FFFBF9] text-[#522B14] hover:border-[#8C5A2B] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Register Manufacturer / Wholesaler
                  </button>
                </div>
              </div>

              <footer className="pt-14 grid grid-cols-1 md:grid-cols-12 gap-10 text-sm">
                <div className="md:col-span-5 space-y-3">
                  <span className="font-display text-2xl font-semibold tracking-[0.03em] text-[#522B14]">
                    {BRAND_NAME}
                  </span>
                  <p className="font-display italic text-sm text-[#8C5A2B]">{BRAND_TAGLINE}</p>
                  <p className="text-xs text-[#6E4934] leading-relaxed max-w-sm">
                    Prepaid checkout only (No COD). All sales are final — returns or replacements
                    are approved only for items damaged in transit within{' '}
                    {settings.damagedReturnWindowHours} hours of delivery.
                  </p>
                </div>

                <div className="md:col-span-3 space-y-3">
                  <h3 className="text-xs font-medium text-[#522B14]">Collections</h3>
                  <ul className="space-y-2 text-xs text-[#6E4934]">
                    {Object.keys(taxonomy.categories)
                      .slice(0, 5)
                      .map((cat) => (
                        <li key={cat}>
                          <button
                            type="button"
                            onClick={() => handleSelectFooterCategory(cat)}
                            className="hover:text-[#522B14] transition-colors cursor-pointer"
                          >
                            {cat}
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>

                <div className="md:col-span-4 space-y-3">
                  <h3 className="text-xs font-medium text-[#522B14]">Platform & Policies</h3>
                  <ul className="space-y-2 text-xs text-[#6E4934]">
                    <li>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveView('reseller');
                          window.scrollTo({top: 0, behavior: 'smooth'});
                        }}
                        className="hover:text-[#522B14] transition-colors cursor-pointer"
                      >
                        Reseller Dashboard & {settings.weeklyPayoutDay} Payouts
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveView('supplier');
                          window.scrollTo({top: 0, behavior: 'smooth'});
                        }}
                        className="hover:text-[#522B14] transition-colors cursor-pointer"
                      >
                        Manufacturer & Wholesaler Partner Portal
                      </button>
                    </li>
                    {canAccessAdmin && (
                      <li>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveView('admin');
                            window.scrollTo({top: 0, behavior: 'smooth'});
                          }}
                          className="hover:text-[#522B14] transition-colors cursor-pointer"
                        >
                          Owner Admin — Approvals, Packing & Payouts
                        </button>
                      </li>
                    )}
                    <li>
                      <button
                        type="button"
                        onClick={() => setIsTrackModalOpen(true)}
                        className="hover:text-[#522B14] transition-colors cursor-pointer"
                      >
                        Track Order & 48h Damage Claim
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        onClick={() => setSalonModalMode('care')}
                        className="hover:text-[#522B14] transition-colors cursor-pointer"
                      >
                        Jewellery Care & Damage Policy
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        onClick={() => setIsVaultOpen(true)}
                        className="hover:text-[#522B14] transition-colors cursor-pointer"
                      >
                        Open Private Vault ({savedIds.length})
                      </button>
                    </li>
                  </ul>
                </div>

                <div className="md:col-span-12 pt-8 border-t border-[#DFC0B3] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-[#78523B]">
                  <span>© 2026 {BRAND_NAME}. All rights reserved.</span>
                  <span>
                    Prepaid Only (No COD) · Damaged-Only Returns · {settings.weeklyPayoutDay} Bank
                    Payouts
                  </span>
                </div>
              </footer>
            </div>
          </section>
        </main>
      )}

      {/* Non-blocking Feedback Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-40 max-w-sm bg-[#FFFBF9] border border-[#B6824B] px-5 py-3.5 shadow-xl flex items-center justify-between gap-5"
        >
          <span className="text-xs text-[#522B14]">{toastMessage}</span>
          {activeView === 'storefront' && (
            <button
              type="button"
              onClick={() => {
                setToastMessage(null);
                setIsCartOpen(true);
              }}
              className="text-xs font-medium text-[#8C5A2B] hover:text-[#522B14] whitespace-nowrap cursor-pointer"
            >
              View Bag
            </button>
          )}
        </div>
      )}

      {/* Interactive Modals & Drawers (Lazy-loaded on demand for fast initial load) */}
      <Suspense fallback={null}>
        {activePiece && (
          <ProductDetailModal
            piece={activePiece}
            isSaved={savedIds.includes(activePiece.id)}
            settings={settings}
            relatedPieces={relatedPiecesForModal}
            onClose={() => setActivePiece(null)}
            onSelectPiece={(nextPiece) => setActivePiece(nextPiece)}
            onAddToCart={handleAddToCart}
            onToggleSave={handleToggleSave}
          />
        )}

        {isCartOpen && (
          <CartDrawer
            isOpen={isCartOpen}
            items={cartItems}
            settings={settings}
            activeBoutique={activeBoutique}
            onClose={() => setIsCartOpen(false)}
            onUpdateQuantity={handleUpdateQuantity}
            onRemoveItem={handleRemoveCartItem}
            onCompleteOrder={handleCompleteCartOrder}
          />
        )}

        {isVaultOpen && (
          <VaultDrawer
            isOpen={isVaultOpen}
            pieces={savedPieces}
            onClose={() => setIsVaultOpen(false)}
            onRemoveSaved={handleToggleSave}
            onInspectPiece={(piece) => setActivePiece(piece)}
            onQuickAdd={handleQuickAdd}
          />
        )}

        {salonModalMode && (
          <SalonModal mode={salonModalMode} onClose={() => setSalonModalMode(null)} />
        )}

        {isTrackModalOpen && (
          <TrackAndClaimModal
            isOpen={isTrackModalOpen}
            orders={orders}
            damageClaims={damageClaims}
            settings={settings}
            onClose={() => setIsTrackModalOpen(false)}
            onSubmitDamageClaim={handleSubmitDamageClaim}
          />
        )}

        {isAuthModalOpen && (
          <AuthModal
            isOpen={isAuthModalOpen}
            initialMode={authModalMode}
            onClose={() => setIsAuthModalOpen(false)}
            onNavigatePortal={(portal) => {
              if (portal === 'admin' && !canAccessAdmin) return;
              setActiveView(portal);
              window.scrollTo({top: 0, behavior: 'smooth'});
            }}
            onPartnerSuccess={(track, details) => {
              const targetEmail = (details?.email || user?.email || '').trim().toLowerCase();
              if (targetEmail === SUPER_ADMIN_EMAIL) {
                setActiveView('admin');
                window.scrollTo({top: 0, behavior: 'smooth'});
                return;
              }

              if (track === 'supplier') {
                setActiveView('supplier');
                window.scrollTo({top: 0, behavior: 'smooth'});
                return;
              }

              if (track === 'reseller') {
                if (details?.boutiqueName && targetEmail) {
                  const hasStore = resellers.some(
                    (r) =>
                      (user?.id && r.userId === user.id) ||
                      r.email.trim().toLowerCase() === targetEmail
                  );
                  if (!hasStore) {
                    const baseSlug =
                      details.boutiqueName
                        .toLowerCase()
                        .trim()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/^-+|-+$/g, '') || 'boutique';
                    handleRegisterReseller({
                      ownerName: details.fullName?.trim() || targetEmail.split('@')[0],
                      email: targetEmail,
                      boutiqueName: details.boutiqueName.trim(),
                      slug: baseSlug,
                      bankDetails: {
                        accountHolderName: details.fullName?.trim() || targetEmail.split('@')[0],
                        bankName: '',
                        accountNumber: '',
                        routingOrIfsc: '',
                      },
                    });
                  }
                }
                setActiveView('reseller');
                window.scrollTo({top: 0, behavior: 'smooth'});
              }
            }}
          />
        )}
      </Suspense>

      <PWAInstallBanner />
      <OfflineIndicator />
    </div>
  );
}
