import crypto from 'crypto';
import {z} from 'zod';
import {
  buildResellerCalculatorScenarios,
  calculateLuxuraaPricing,
  calculateResellerStoreMetrics,
  DEFAULT_DELIVERY_COST,
  DEFAULT_MARKUP_PERCENT,
  roundCurrency,
} from '../../src/utils/finance.ts';
import type {AuthenticatedUser, ServiceResult} from './authService.ts';
import {getSupabaseAdmin, isServerSupabaseConfigured} from './supabaseAdmin.ts';

const PROTECTED_RESELLER_LISTING_KEYS = new Set([
  'resellerBasePrice',
  'reseller_base_price',
  'officialPurchasePrice',
  'official_purchase_price',
  'supplierCost',
  'supplier_cost',
  'rawWholesaleCost',
  'raw_wholesale_cost',
  'wholesaleCost',
  'wholesale_cost',
  'wholesale_purchase_cost',
  'deliveryCost',
  'delivery_cost',
  'deliveryCharge',
  'delivery_charge',
  'deliveryAllocation',
  'delivery_allocation',
  'landedCost',
  'landed_cost',
  'markupPercent',
  'markup_percent',
  'luxuraaProfit',
  'luxuraa_profit',
  'adminCommission',
  'admin_commission',
  'platformMargin',
  'platform_margin',
  'packingCharge',
  'packing_charge',
  'allInclusivePrice',
  'all_inclusive_price',
  'supplier',
  'supplierId',
  'supplier_id',
  'wholesalerName',
  'wholesalerCity',
  'wholesalerContact',
]);

const settingsSchema = z.object({
  defaultDeliveryCost: z.coerce.number().finite().min(0).max(50000).optional(),
  defaultMarkupPercent: z.coerce.number().finite().min(0).max(1000).optional(),
  standardShippingFee: z.coerce.number().finite().min(0).max(10000).optional(),
  freeShippingThreshold: z.coerce.number().finite().min(0).max(1000000).optional(),
});

const calculatePreviewSchema = z.object({
  supplierCost: z.coerce.number().finite().min(0).max(10000000),
  deliveryCost: z.coerce.number().finite().min(0).max(50000).optional(),
  markupPercent: z.coerce.number().finite().min(0).max(1000).optional(),
});

const adminProductSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  sku: z.string().trim().min(1).max(80).optional(),
  name: z.string().trim().min(1).max(180),
  category: z.string().trim().min(1).max(80).default('Necklaces'),
  subtitle: z.string().trim().max(260).default(''),
  description: z.string().trim().max(2000).default(''),
  image: z.string().trim().max(2000).default(''),
  stockCount: z.coerce.number().int().min(0).max(100000).default(15),
  allInclusivePrice: z.coerce.number().finite().positive().max(20000000).optional(),
  supplierCost: z.coerce.number().finite().min(0).max(10000000).default(0),
  deliveryCost: z.coerce.number().finite().min(0).max(50000).optional(),
  markupPercent: z.coerce.number().finite().min(0).max(1000).optional(),
  usesCustomDelivery: z.boolean().optional(),
  usesCustomMarkup: z.boolean().optional(),
  suggestedRetailPrice: z.coerce.number().finite().min(0).max(20000000).optional(),
  wholesalerName: z.string().trim().max(160).default('Luxuraa Atelier Supplier'),
  wholesalerCity: z.string().trim().max(120).default('Jaipur'),
  wholesalerContact: z.string().trim().max(160).default(''),
  active: z.boolean().optional().default(true),
});

const recalculateSchema = z.object({
  productIds: z.array(z.string().trim().min(1)).min(1),
  confirm: z.boolean(),
  overrideCustom: z.boolean().optional().default(false),
});

const resellerCalculatorSchema = z.object({
  productId: z.string().trim().min(1).optional(),
  officialPurchasePrice: z.coerce.number().finite().min(0).max(20000000).optional(),
  sellingPrice: z.coerce.number().finite().min(0).max(20000000),
});

const resellerListingUpdateSchema = z.object({
  productId: z.string().trim().min(1),
  sellingPrice: z.coerce.number().finite().positive().max(20000000),
  resellerStoreId: z.string().trim().min(1).optional(),
  resellerId: z.string().trim().min(1).optional(),
  boutiqueSlug: z.string().trim().min(1).optional(),
  isActive: z.boolean().optional().default(true),
});

const checkoutItemSchema = z.object({
  productId: z.string().trim().min(1),
  quantity: z.coerce.number().int().min(1).max(100),
  finish: z.string().trim().max(80).default('18K Champagne Gold'),
  size: z.string().trim().max(60).default('One Size'),
  engravingNote: z.string().trim().max(200).optional(),
});

const checkoutRequestSchema = z.object({
  boutiqueSlug: z.string().trim().max(120).optional().nullable(),
  items: z.array(checkoutItemSchema).min(1).max(50),
  customerName: z.string().trim().min(1).max(120).optional().default('Guest Customer'),
  email: z.string().trim().email().max(254).optional().default('customer@luxuraa.in'),
  phone: z.string().trim().min(5).max(30).optional().default('9999999999'),
  address: z.string().trim().min(1).max(400).optional().default('Luxuraa Prepaid Delivery Address'),
  postalCode: z.string().trim().min(3).max(20).optional().default('400001'),
  paymentMethod: z.enum(['card', 'upi_bank']).optional().default('upi_bank'),
  giftWrap: z.boolean().optional().default(true),
});

interface LocalPricingSettings {
  defaultDeliveryCost: number;
  defaultMarkupPercent: number;
  standardShippingFee: number;
  freeShippingThreshold: number;
}

interface LocalProductRecord {
  id: string;
  sku: string;
  name: string;
  category: string;
  subtitle: string;
  description: string;
  image: string;
  stockCount: number;
  active: boolean;
  approvalStatus: 'approved' | 'pending' | 'rejected';
  supplierCost: number;
  deliveryCost: number;
  markupPercent: number;
  landedCost: number;
  luxuraaProfit: number;
  resellerBasePrice: number;
  suggestedRetailPrice: number;
  usesCustomDelivery: boolean;
  usesCustomMarkup: boolean;
  wholesalerName: string;
  wholesalerCity: string;
  wholesalerContact: string;
  updatedAt: string;
}

interface LocalResellerStoreRecord {
  storeId: string;
  resellerId: string;
  ownerUserId?: string;
  ownerEmail: string;
  boutiqueName: string;
  slug: string;
  listings: Record<string, {sellingPrice: number; isActive: boolean; updatedAt: string}>;
}

interface LocalOrderRecord {
  id: string;
  orderNumber: string;
  createdAt: string;
  source: 'flagship' | 'boutique';
  resellerId: string | null;
  resellerBoutiqueName: string | null;
  customerName: string;
  retailSubtotal: number;
  shippingFee: number;
  grandTotal: number;
  resellerBaseTotal: number;
  resellerEarningsTotal: number;
  wholesaleCostTotal: number;
  deliveryAllocationTotal: number;
  luxuraaProfitTotal: number;
  items: Array<{
    productId: string;
    sku: string;
    name: string;
    quantity: number;
    finish: string;
    size: string;
    unitRetailPrice: number;
    unitResellerBasePrice: number;
    unitSupplierCost: number;
    unitDeliveryCost: number;
    unitLandedCost: number;
    unitMarkupPercent: number;
    unitLuxuraaProfit: number;
    unitResellerEarnings: number;
    lineRetailTotal: number;
  }>;
}

const localPricingState: {
  settings: LocalPricingSettings;
  products: Map<string, LocalProductRecord>;
  resellerStores: Map<string, LocalResellerStoreRecord>;
  orders: LocalOrderRecord[];
  orderSeq: number;
} = {
  settings: {
    defaultDeliveryCost: DEFAULT_DELIVERY_COST,
    defaultMarkupPercent: DEFAULT_MARKUP_PERCENT,
    standardShippingFee: 60,
    freeShippingThreshold: 699,
  },
  products: new Map(),
  resellerStores: new Map(),
  orders: [],
  orderSeq: 5001,
};

function ensureLocalStoreForUser(user: AuthenticatedUser): LocalResellerStoreRecord {
  for (const store of localPricingState.resellerStores.values()) {
    if (
      store.ownerUserId === user.id ||
      store.ownerEmail.toLowerCase() === user.email.toLowerCase()
    ) {
      return store;
    }
  }
  const storeId = `store-${user.id.slice(0, 8)}`;
  const slugBase = user.email
    .split('@')[0]
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const store: LocalResellerStoreRecord = {
    storeId,
    resellerId: `res-${user.id.slice(0, 8)}`,
    ownerUserId: user.id,
    ownerEmail: user.email,
    boutiqueName: `${slugBase || 'partner'} Boutique`,
    slug: slugBase || storeId,
    listings: {},
  };
  localPricingState.resellerStores.set(store.storeId, store);
  return store;
}

function isAdminUser(user: AuthenticatedUser): boolean {
  return user.roles.includes('admin');
}

function isResellerOrAdmin(user: AuthenticatedUser): boolean {
  return user.roles.includes('reseller') || user.roles.includes('admin');
}

function findProtectedKeysInPayload(rawBody: unknown): string[] {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return [];
  }
  return Object.keys(rawBody as Record<string, unknown>).filter((key) =>
    PROTECTED_RESELLER_LISTING_KEYS.has(key)
  );
}

function sanitizePublicProduct(product: LocalProductRecord, sellingPrice: number) {
  return {
    id: product.id,
    sku: product.sku,
    name: product.name,
    category: product.category,
    subtitle: product.subtitle,
    description: product.description,
    image: product.image,
    inStock: product.stockCount > 0,
    sellingPrice: roundCurrency(sellingPrice),
  };
}

function sanitizeResellerProduct(
  product: LocalProductRecord,
  existingListing?: {sellingPrice: number; isActive: boolean}
) {
  const sellingPrice = existingListing?.sellingPrice ?? null;
  const metrics =
    sellingPrice !== null
      ? calculateResellerStoreMetrics(sellingPrice, product.resellerBasePrice)
      : null;

  return {
    id: product.id,
    sku: product.sku,
    name: product.name,
    category: product.category,
    subtitle: product.subtitle,
    image: product.image,
    inStock: product.stockCount > 0,
    officialPurchasePrice: product.resellerBasePrice,
    resellerBasePrice: product.resellerBasePrice,
    suggestedRetailPrice: product.suggestedRetailPrice,
    sellingPrice,
    isListed: Boolean(existingListing?.isActive),
    resellerEarnings: metrics ? metrics.resellerEarnings : null,
    marginPercent: metrics ? metrics.marginPercent : null,
  };
}

function sanitizeCustomerReceipt(order: LocalOrderRecord) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    createdAt: order.createdAt,
    source: order.source,
    boutiqueName: order.resellerBoutiqueName,
    customerName: order.customerName,
    retailSubtotal: order.retailSubtotal,
    shippingFee: order.shippingFee,
    grandTotal: order.grandTotal,
    items: order.items.map((item) => ({
      productId: item.productId,
      sku: item.sku,
      name: item.name,
      quantity: item.quantity,
      finish: item.finish,
      size: item.size,
      unitPrice: item.unitRetailPrice,
      lineTotal: item.lineRetailTotal,
    })),
  };
}

async function getActivePlatformPricingDefaults(): Promise<LocalPricingSettings> {
  if (!isServerSupabaseConfigured()) {
    return {...localPricingState.settings};
  }
  const admin = getSupabaseAdmin();
  const {data, error} = await admin
    .from('platform_settings')
    .select(
      'default_delivery_cost, default_markup_percent, standard_shipping_fee, free_shipping_threshold'
    )
    .eq('id', 1)
    .maybeSingle();

  if (error || !data) {
    return {...localPricingState.settings};
  }

  return {
    defaultDeliveryCost: roundCurrency(
      Number(data.default_delivery_cost ?? DEFAULT_DELIVERY_COST)
    ),
    defaultMarkupPercent: roundCurrency(
      Number(data.default_markup_percent ?? DEFAULT_MARKUP_PERCENT)
    ),
    standardShippingFee: roundCurrency(Number(data.standard_shipping_fee ?? 60)),
    freeShippingThreshold: roundCurrency(Number(data.free_shipping_threshold ?? 699)),
  };
}

export async function getAdminPricingSettingsResult(
  user: AuthenticatedUser
): Promise<ServiceResult> {
  if (!isAdminUser(user)) {
    return {status: 403, body: {error: 'Forbidden: Admin access required.'}};
  }
  const settings = await getActivePlatformPricingDefaults();
  return {status: 200, body: {settings}};
}

export async function updateAdminPricingSettingsResult(
  user: AuthenticatedUser,
  rawBody: unknown
): Promise<ServiceResult> {
  if (!isAdminUser(user)) {
    return {status: 403, body: {error: 'Forbidden: Admin access required.'}};
  }
  const parsed = settingsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {status: 400, body: {error: 'Invalid pricing defaults payload.'}};
  }

  const current = await getActivePlatformPricingDefaults();
  const nextSettings: LocalPricingSettings = {
    defaultDeliveryCost: roundCurrency(
      parsed.data.defaultDeliveryCost ?? current.defaultDeliveryCost
    ),
    defaultMarkupPercent: roundCurrency(
      parsed.data.defaultMarkupPercent ?? current.defaultMarkupPercent
    ),
    standardShippingFee: roundCurrency(
      parsed.data.standardShippingFee ?? current.standardShippingFee
    ),
    freeShippingThreshold: roundCurrency(
      parsed.data.freeShippingThreshold ?? current.freeShippingThreshold
    ),
  };

  if (isServerSupabaseConfigured()) {
    const admin = getSupabaseAdmin();
    const {error} = await admin
      .from('platform_settings')
      .update({
        default_delivery_cost: nextSettings.defaultDeliveryCost,
        default_markup_percent: nextSettings.defaultMarkupPercent,
        standard_shipping_fee: nextSettings.standardShippingFee,
        free_shipping_threshold: nextSettings.freeShippingThreshold,
        updated_by: user.id,
      })
      .eq('id', 1);

    if (error) {
      return {status: 500, body: {error: error.message}};
    }
  } else {
    localPricingState.settings = nextSettings;
  }

  return {
    status: 200,
    body: {
      settings: nextSettings,
      existingProductsModified: false,
    },
  };
}

export async function calculateAdminPricingPreviewResult(
  user: AuthenticatedUser,
  rawBody: unknown
): Promise<ServiceResult> {
  if (!isAdminUser(user)) {
    return {status: 403, body: {error: 'Forbidden: Admin access required.'}};
  }
  const parsed = calculatePreviewSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {status: 400, body: {error: 'Invalid supplier cost, delivery cost, or markup percentage.'}};
  }

  const defaults = await getActivePlatformPricingDefaults();
  const breakdown = calculateLuxuraaPricing({
    supplierCost: parsed.data.supplierCost,
    deliveryCost: parsed.data.deliveryCost ?? defaults.defaultDeliveryCost,
    markupPercent: parsed.data.markupPercent ?? defaults.defaultMarkupPercent,
  });

  return {status: 200, body: {breakdown}};
}

export async function listAdminPricingProductsResult(
  user: AuthenticatedUser
): Promise<ServiceResult> {
  if (!isAdminUser(user)) {
    return {status: 403, body: {error: 'Forbidden: Admin access required.'}};
  }

  if (isServerSupabaseConfigured()) {
    const admin = getSupabaseAdmin();
    const {data, error} = await admin
      .from('products')
      .select(
        `id, sku, name, category, subtitle, description, is_active, approval_status,
         reseller_base_price, flagship_retail_price, updated_at,
         supplier_products(wholesale_purchase_cost, delivery_cost, markup_percent, landed_cost, luxuraa_profit, uses_custom_delivery, uses_custom_markup, supplier_profiles(business_name, city)),
         reseller_listings(retail_price, is_active, reseller_stores(id, store_name, slug))`
      )
      .order('created_at', {ascending: false});

    if (error) {
      return {status: 500, body: {error: error.message}};
    }
    return {status: 200, body: {products: data ?? []}};
  }

  const stores = Array.from(localPricingState.resellerStores.values());
  const products = Array.from(localPricingState.products.values()).map((p) => {
    const resellerListings = stores
      .map((s) => {
        const listing = s.listings[p.id];
        if (!listing || !listing.isActive) return null;
        const metrics = calculateResellerStoreMetrics(listing.sellingPrice, p.resellerBasePrice);
        return {
          storeId: s.storeId,
          boutiqueName: s.boutiqueName,
          slug: s.slug,
          sellingPrice: listing.sellingPrice,
          resellerEarnings: metrics.resellerEarnings,
          marginPercent: metrics.marginPercent,
        };
      })
      .filter(Boolean);

    return {
      ...p,
      resellerListings,
    };
  });

  return {status: 200, body: {products}};
}

export async function upsertAdminPricingProductResult(
  user: AuthenticatedUser,
  rawBody: unknown,
  explicitProductId?: string
): Promise<ServiceResult> {
  if (!isAdminUser(user)) {
    return {status: 403, body: {error: 'Forbidden: Admin access required.'}};
  }

  const parsed = adminProductSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {status: 400, body: {error: 'Invalid product pricing payload.'}};
  }

  const defaults = await getActivePlatformPricingDefaults();
  const hasDirectAllInclusive = parsed.data.allInclusivePrice !== undefined;

  if (!hasDirectAllInclusive && parsed.data.supplierCost <= 0) {
    return {
      status: 400,
      body: {error: 'Provide an All-Inclusive Luxuraa Price or a positive supplier cost.'},
    };
  }

  let pricing: ReturnType<typeof calculateLuxuraaPricing>;
  let usesCustomDelivery = false;
  let usesCustomMarkup = false;

  if (hasDirectAllInclusive) {
    const supplierCost = roundCurrency(Math.max(0, parsed.data.supplierCost));
    const deliveryCost = roundCurrency(Math.max(0, parsed.data.deliveryCost ?? 0));
    const landedCost = roundCurrency(supplierCost + deliveryCost);
    const resellerPurchasePrice = roundCurrency(parsed.data.allInclusivePrice!);
    const luxuraaProfit = roundCurrency(resellerPurchasePrice - landedCost);
    const markupPercent =
      landedCost > 0
        ? roundCurrency((Math.max(0, luxuraaProfit) / landedCost) * 100)
        : 0;
    pricing = {
      supplierCost,
      deliveryCost,
      landedCost,
      markupPercent,
      luxuraaProfit,
      resellerPurchasePrice,
    };
    usesCustomDelivery = true;
    usesCustomMarkup = true;
  } else {
    const effectiveDelivery =
      parsed.data.deliveryCost !== undefined
        ? parsed.data.deliveryCost
        : defaults.defaultDeliveryCost;
    const effectiveMarkup =
      parsed.data.markupPercent !== undefined
        ? parsed.data.markupPercent
        : defaults.defaultMarkupPercent;

    pricing = calculateLuxuraaPricing({
      supplierCost: parsed.data.supplierCost,
      deliveryCost: effectiveDelivery,
      markupPercent: effectiveMarkup,
    });

    usesCustomDelivery =
      parsed.data.usesCustomDelivery ??
      Math.abs(pricing.deliveryCost - defaults.defaultDeliveryCost) > 0.001;
    usesCustomMarkup =
      parsed.data.usesCustomMarkup ??
      Math.abs(pricing.markupPercent - defaults.defaultMarkupPercent) > 0.001;
  }

  const suggestedRetailPrice = roundCurrency(
    parsed.data.suggestedRetailPrice && parsed.data.suggestedRetailPrice > 0
      ? Math.max(pricing.resellerPurchasePrice, parsed.data.suggestedRetailPrice)
      : pricing.resellerPurchasePrice
  );

  const productId = explicitProductId || parsed.data.id || `prod-${crypto.randomUUID().slice(0, 8)}`;
  const sku = parsed.data.sku || `LX-${productId.slice(-6).toUpperCase()}`;

  if (isServerSupabaseConfigured()) {
    const admin = getSupabaseAdmin();
    const {data: existingSp} = await admin
      .from('supplier_products')
      .select('id, supplier_id')
      .eq('product_id', productId)
      .maybeSingle();

    const {error: prodErr} = await admin.from('products').upsert(
      {
        id: productId,
        sku,
        slug: `${sku.toLowerCase()}-${productId.slice(0, 4)}`,
        name: parsed.data.name,
        category: parsed.data.category,
        subtitle: parsed.data.subtitle,
        description: parsed.data.description,
        approval_status: 'approved',
        is_active: parsed.data.active,
        is_published: parsed.data.active,
        reseller_base_price: pricing.resellerPurchasePrice,
        flagship_retail_price: suggestedRetailPrice,
        min_retail_price: pricing.resellerPurchasePrice,
        approved_by: user.id,
        approved_at: new Date().toISOString(),
      },
      {onConflict: 'id'}
    );

    if (prodErr) {
      return {status: 500, body: {error: prodErr.message}};
    }

    if (existingSp) {
      const {error: spErr} = await admin
        .from('supplier_products')
        .update({
          all_inclusive_price: hasDirectAllInclusive ? pricing.resellerPurchasePrice : null,
          wholesale_purchase_cost: pricing.supplierCost,
          delivery_cost: pricing.deliveryCost,
          markup_percent: pricing.markupPercent,
          landed_cost: pricing.landedCost,
          luxuraa_profit: Math.max(0, pricing.luxuraaProfit),
          platform_margin: Math.max(0, pricing.luxuraaProfit),
          packing_charge: 0,
          delivery_allocation: pricing.deliveryCost,
          uses_custom_delivery: usesCustomDelivery,
          uses_custom_markup: usesCustomMarkup,
        })
        .eq('id', existingSp.id);
      if (spErr) {
        return {status: 500, body: {error: spErr.message}};
      }
    }

    return {
      status: explicitProductId ? 200 : 201,
      body: {
        product: {
          id: productId,
          sku,
          name: parsed.data.name,
          category: parsed.data.category,
          resellerBasePrice: pricing.resellerPurchasePrice,
          allInclusivePrice: pricing.resellerPurchasePrice,
          suggestedRetailPrice,
          pricing,
          usesCustomDelivery,
          usesCustomMarkup,
        },
      },
    };
  }

  const record: LocalProductRecord = {
    id: productId,
    sku,
    name: parsed.data.name,
    category: parsed.data.category,
    subtitle: parsed.data.subtitle,
    description: parsed.data.description,
    image: parsed.data.image,
    stockCount: parsed.data.stockCount,
    active: parsed.data.active,
    approvalStatus: 'approved',
    supplierCost: pricing.supplierCost,
    deliveryCost: pricing.deliveryCost,
    markupPercent: pricing.markupPercent,
    landedCost: pricing.landedCost,
    luxuraaProfit: pricing.luxuraaProfit,
    resellerBasePrice: pricing.resellerPurchasePrice,
    suggestedRetailPrice,
    usesCustomDelivery,
    usesCustomMarkup,
    wholesalerName: parsed.data.wholesalerName,
    wholesalerCity: parsed.data.wholesalerCity,
    wholesalerContact: parsed.data.wholesalerContact,
    updatedAt: new Date().toISOString(),
  };

  localPricingState.products.set(record.id, record);

  return {
    status: explicitProductId ? 200 : 201,
    body: {product: record},
  };
}

export async function recalculateAdminProductsPricingResult(
  user: AuthenticatedUser,
  rawBody: unknown
): Promise<ServiceResult> {
  if (!isAdminUser(user)) {
    return {status: 403, body: {error: 'Forbidden: Admin access required.'}};
  }

  const parsed = recalculateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {status: 400, body: {error: 'Select at least one product and provide valid confirmation.'}};
  }

  if (parsed.data.confirm !== true) {
    return {
      status: 400,
      body: {
        error: 'Explicit confirmation (confirm: true) is required before recalculating product prices.',
      },
    };
  }

  if (isServerSupabaseConfigured()) {
    const admin = getSupabaseAdmin();
    const {data, error} = await admin.rpc('recalculate_products_pricing_controlled', {
      p_product_ids: parsed.data.productIds,
      p_confirm: true,
      p_override_custom: parsed.data.overrideCustom,
    });
    if (error) {
      return {status: 400, body: {error: error.message}};
    }
    return {status: 200, body: {recalculated: data ?? []}};
  }

  const defaults = await getActivePlatformPricingDefaults();
  const updated: Array<{
    productId: string;
    previousResellerPurchasePrice: number;
    newResellerPurchasePrice: number;
    deliveryCost: number;
    markupPercent: number;
    landedCost: number;
    luxuraaProfit: number;
  }> = [];

  for (const pid of parsed.data.productIds) {
    const existing = localPricingState.products.get(pid);
    if (!existing) continue;

    const targetDelivery =
      parsed.data.overrideCustom || !existing.usesCustomDelivery
        ? defaults.defaultDeliveryCost
        : existing.deliveryCost;
    const targetMarkup =
      parsed.data.overrideCustom || !existing.usesCustomMarkup
        ? defaults.defaultMarkupPercent
        : existing.markupPercent;

    const nextPricing = calculateLuxuraaPricing({
      supplierCost: existing.supplierCost,
      deliveryCost: targetDelivery,
      markupPercent: targetMarkup,
    });

    const previousResellerPurchasePrice = existing.resellerBasePrice;
    existing.deliveryCost = nextPricing.deliveryCost;
    existing.markupPercent = nextPricing.markupPercent;
    existing.landedCost = nextPricing.landedCost;
    existing.luxuraaProfit = nextPricing.luxuraaProfit;
    existing.resellerBasePrice = nextPricing.resellerPurchasePrice;
    if (parsed.data.overrideCustom) {
      existing.usesCustomDelivery = false;
      existing.usesCustomMarkup = false;
    }
    existing.updatedAt = new Date().toISOString();

    updated.push({
      productId: existing.id,
      previousResellerPurchasePrice,
      newResellerPurchasePrice: existing.resellerBasePrice,
      deliveryCost: existing.deliveryCost,
      markupPercent: existing.markupPercent,
      landedCost: existing.landedCost,
      luxuraaProfit: existing.luxuraaProfit,
    });
  }

  return {status: 200, body: {recalculated: updated}};
}

export async function listResellerCatalogProductsResult(
  user: AuthenticatedUser,
  requestedStoreId?: string
): Promise<ServiceResult> {
  if (!isResellerOrAdmin(user)) {
    return {status: 403, body: {error: 'Forbidden: Active reseller or admin access required.'}};
  }

  if (isServerSupabaseConfigured()) {
    const admin = getSupabaseAdmin();
    const {data: catalogRows, error} = await admin
      .from('products')
      .select('id, sku, name, category, subtitle, reseller_base_price, flagship_retail_price')
      .eq('approval_status', 'approved')
      .eq('is_active', true)
      .eq('is_published', true);

    if (error) {
      return {status: 500, body: {error: error.message}};
    }

    let storeId = requestedStoreId;
    if (!storeId && !isAdminUser(user)) {
      const {data: profile} = await admin
        .from('reseller_profiles')
        .select('id')
        .eq('user_id', user.id)
        .maybeSingle();
      if (profile) {
        const {data: store} = await admin
          .from('reseller_stores')
          .select('id')
          .eq('reseller_id', profile.id)
          .maybeSingle();
        storeId = store?.id;
      }
    }

    const listingsMap = new Map<string, {sellingPrice: number; isActive: boolean}>();
    if (storeId) {
      const {data: listingRows} = await admin
        .from('reseller_listings')
        .select('product_id, retail_price, is_active')
        .eq('reseller_store_id', storeId);
      for (const row of listingRows ?? []) {
        listingsMap.set(row.product_id, {
          sellingPrice: roundCurrency(Number(row.retail_price)),
          isActive: Boolean(row.is_active),
        });
      }
    }

    const products = (catalogRows ?? []).map((row) => {
      const officialPurchasePrice = roundCurrency(Number(row.reseller_base_price));
      const existing = listingsMap.get(row.id);
      const sellingPrice = existing?.sellingPrice ?? null;
      const metrics =
        sellingPrice !== null
          ? calculateResellerStoreMetrics(sellingPrice, officialPurchasePrice)
          : null;
      return {
        id: row.id,
        sku: row.sku,
        name: row.name,
        category: row.category,
        subtitle: row.subtitle,
        officialPurchasePrice,
        resellerBasePrice: officialPurchasePrice,
        suggestedRetailPrice: roundCurrency(Number(row.flagship_retail_price)),
        sellingPrice,
        isListed: Boolean(existing?.isActive),
        resellerEarnings: metrics ? metrics.resellerEarnings : null,
        marginPercent: metrics ? metrics.marginPercent : null,
      };
    });

    return {status: 200, body: {products}};
  }

  const store = ensureLocalStoreForUser(user);
  const products = Array.from(localPricingState.products.values())
    .filter((p) => p.active && p.approvalStatus === 'approved')
    .map((p) => sanitizeResellerProduct(p, store.listings[p.id]));

  return {status: 200, body: {products, storeId: store.storeId}};
}

export async function calculateResellerProfitResult(
  user: AuthenticatedUser,
  rawBody: unknown
): Promise<ServiceResult> {
  if (!isResellerOrAdmin(user)) {
    return {status: 403, body: {error: 'Forbidden: Reseller or admin access required.'}};
  }

  const parsed = resellerCalculatorSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {status: 400, body: {error: 'Invalid reseller profit calculation inputs.'}};
  }

  let officialPurchasePrice = parsed.data.officialPurchasePrice;
  if (parsed.data.productId) {
    if (isServerSupabaseConfigured()) {
      const admin = getSupabaseAdmin();
      const {data} = await admin
        .from('products')
        .select('reseller_base_price')
        .eq('id', parsed.data.productId)
        .maybeSingle();
      if (!data) {
        return {status: 404, body: {error: 'Product not found.'}};
      }
      officialPurchasePrice = roundCurrency(Number(data.reseller_base_price));
    } else {
      const product = localPricingState.products.get(parsed.data.productId);
      if (!product) {
        return {status: 404, body: {error: 'Product not found.'}};
      }
      officialPurchasePrice = product.resellerBasePrice;
    }
  }

  if (officialPurchasePrice === undefined) {
    return {status: 400, body: {error: 'Provide productId or officialPurchasePrice.'}};
  }

  const metrics = calculateResellerStoreMetrics(parsed.data.sellingPrice, officialPurchasePrice);
  const scenarios = buildResellerCalculatorScenarios(officialPurchasePrice);

  return {
    status: 200,
    body: {
      metrics,
      scenarios,
    },
  };
}

export async function upsertResellerListingResult(
  user: AuthenticatedUser,
  rawBody: unknown
): Promise<ServiceResult> {
  if (!isResellerOrAdmin(user)) {
    return {status: 403, body: {error: 'Forbidden: Only approved resellers or admins may update store prices.'}};
  }

  const forbiddenKeys = findProtectedKeysInPayload(rawBody);
  if (forbiddenKeys.length > 0) {
    return {
      status: 403,
      body: {
        error: `Forbidden: resellers cannot set or modify official Luxuraa pricing or supplier fields (${forbiddenKeys.join(', ')}).`,
      },
    };
  }

  const parsed = resellerListingUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {status: 400, body: {error: 'Invalid reseller listing payload.'}};
  }

  const sellingPrice = roundCurrency(parsed.data.sellingPrice);

  if (isServerSupabaseConfigured()) {
    const admin = getSupabaseAdmin();
    const {data: product, error: prodErr} = await admin
      .from('products')
      .select('id, reseller_base_price, flagship_retail_price, approval_status, is_active, is_published')
      .eq('id', parsed.data.productId)
      .maybeSingle();

    if (prodErr || !product) {
      return {status: 404, body: {error: 'Product not found.'}};
    }

    if (product.approval_status !== 'approved' || !product.is_active || !product.is_published) {
      return {status: 400, body: {error: 'Only approved, published Luxuraa products can be listed.'}};
    }

    const officialPurchasePrice = roundCurrency(Number(product.reseller_base_price));
    if (sellingPrice < officialPurchasePrice) {
      return {
        status: 400,
        body: {
          error: `Selling price (₹${sellingPrice}) cannot be lower than Official Luxuraa Purchase Price (₹${officialPurchasePrice}).`,
        },
      };
    }

    let targetStoreId = parsed.data.resellerStoreId;
    if (targetStoreId) {
      const {data: storeRow} = await admin
        .from('reseller_stores')
        .select('id, reseller_id, reseller_profiles(user_id)')
        .eq('id', targetStoreId)
        .maybeSingle();

      if (!storeRow) {
        return {status: 404, body: {error: 'Reseller store not found.'}};
      }

      const ownerUserId = (storeRow as unknown as {reseller_profiles?: {user_id?: string | null}})
        .reseller_profiles?.user_id;

      if (!isAdminUser(user) && ownerUserId !== user.id) {
        return {
          status: 403,
          body: {error: 'Forbidden: you can only modify listings on your own reseller store.'},
        };
      }
    } else {
      const {data: profile} = await admin
        .from('reseller_profiles')
        .select('id')
        .eq('user_id', user.id)
        .maybeSingle();

      if (!profile) {
        return {status: 403, body: {error: 'Forbidden: no reseller store profile linked to your account.'}};
      }

      const {data: ownStore} = await admin
        .from('reseller_stores')
        .select('id')
        .eq('reseller_id', profile.id)
        .maybeSingle();

      if (!ownStore) {
        return {status: 404, body: {error: 'Reseller store not found.'}};
      }
      targetStoreId = ownStore.id;
    }

    const {error: upsertErr} = await admin.from('reseller_listings').upsert(
      {
        reseller_store_id: targetStoreId,
        product_id: parsed.data.productId,
        retail_price: sellingPrice,
        is_active: parsed.data.isActive,
      },
      {onConflict: 'reseller_store_id,product_id'}
    );

    if (upsertErr) {
      return {status: 400, body: {error: upsertErr.message}};
    }

    const metrics = calculateResellerStoreMetrics(sellingPrice, officialPurchasePrice);
    return {
      status: 200,
      body: {
        listing: {
          resellerStoreId: targetStoreId,
          productId: parsed.data.productId,
          sellingPrice,
          officialPurchasePrice,
          resellerEarnings: metrics.resellerEarnings,
          marginPercent: metrics.marginPercent,
          isActive: parsed.data.isActive,
        },
      },
    };
  }

  const product = localPricingState.products.get(parsed.data.productId);
  if (!product || !product.active || product.approvalStatus !== 'approved') {
    return {status: 404, body: {error: 'Approved Luxuraa product not found.'}};
  }

  if (sellingPrice < product.resellerBasePrice) {
    return {
      status: 400,
      body: {
        error: `Selling price (₹${sellingPrice}) cannot be lower than Official Luxuraa Purchase Price (₹${product.resellerBasePrice}).`,
      },
    };
  }

  let targetStore: LocalResellerStoreRecord | undefined;
  if (parsed.data.resellerStoreId) {
    targetStore = localPricingState.resellerStores.get(parsed.data.resellerStoreId);
    if (!targetStore) {
      if (isAdminUser(user)) {
        targetStore = {
          storeId: parsed.data.resellerStoreId,
          resellerId: parsed.data.resellerId || `res-${parsed.data.resellerStoreId}`,
          ownerEmail: user.email,
          boutiqueName: parsed.data.boutiqueSlug || 'Managed Boutique',
          slug: parsed.data.boutiqueSlug || parsed.data.resellerStoreId,
          listings: {},
        };
        localPricingState.resellerStores.set(targetStore.storeId, targetStore);
      } else {
        return {status: 404, body: {error: 'Reseller store not found.'}};
      }
    }
    if (
      !isAdminUser(user) &&
      targetStore.ownerUserId !== user.id &&
      targetStore.ownerEmail.toLowerCase() !== user.email.toLowerCase()
    ) {
      return {
        status: 403,
        body: {error: 'Forbidden: you can only modify listings on your own reseller store.'},
      };
    }
  } else if (parsed.data.resellerId) {
    const owned = ensureLocalStoreForUser(user);
    if (!isAdminUser(user) && parsed.data.resellerId !== owned.resellerId) {
      return {
        status: 403,
        body: {error: 'Forbidden: cross-reseller listing edits are prohibited.'},
      };
    }
    targetStore = owned;
  } else {
    targetStore = ensureLocalStoreForUser(user);
  }

  targetStore.listings[product.id] = {
    sellingPrice,
    isActive: parsed.data.isActive,
    updatedAt: new Date().toISOString(),
  };

  const metrics = calculateResellerStoreMetrics(sellingPrice, product.resellerBasePrice);
  return {
    status: 200,
    body: {
      listing: {
        resellerStoreId: targetStore.storeId,
        productId: product.id,
        sellingPrice,
        officialPurchasePrice: product.resellerBasePrice,
        resellerEarnings: metrics.resellerEarnings,
        marginPercent: metrics.marginPercent,
        isActive: parsed.data.isActive,
      },
    },
  };
}

export async function getPublicStorefrontCatalogResult(
  boutiqueSlug?: string
): Promise<ServiceResult> {
  const defaults = await getActivePlatformPricingDefaults();
  const shippingPolicy = {
    standardShippingFee: defaults.standardShippingFee,
    freeShippingThreshold: defaults.freeShippingThreshold,
  };

  if (isServerSupabaseConfigured()) {
    const admin = getSupabaseAdmin();
    const {data: catalogRows, error} = await admin
      .from('public_catalog_view')
      .select('id, sku, name, category, subtitle, description, flagship_retail_price, in_stock');

    if (error) {
      return {status: 500, body: {error: error.message}};
    }

    if (!boutiqueSlug) {
      return {
        status: 200,
        body: {
          shippingPolicy,
          products: (catalogRows ?? []).map((p) => ({
            id: p.id,
            sku: p.sku,
            name: p.name,
            category: p.category,
            subtitle: p.subtitle,
            description: p.description,
            inStock: p.in_stock,
            sellingPrice: roundCurrency(Number(p.flagship_retail_price)),
          })),
        },
      };
    }

    const {data: store} = await admin
      .from('reseller_stores')
      .select('id, store_name, slug')
      .eq('slug', boutiqueSlug)
      .eq('is_live', true)
      .maybeSingle();

    if (!store) {
      return {status: 404, body: {error: 'Storefront not found.'}};
    }

    const {data: listings} = await admin
      .from('reseller_listings')
      .select('product_id, retail_price')
      .eq('reseller_store_id', store.id)
      .eq('is_active', true);

    const priceByProduct = new Map<string, number>();
    for (const row of listings ?? []) {
      priceByProduct.set(row.product_id, roundCurrency(Number(row.retail_price)));
    }

    const storeProducts = (catalogRows ?? [])
      .filter((p) => priceByProduct.has(p.id))
      .map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.name,
        category: p.category,
        subtitle: p.subtitle,
        description: p.description,
        inStock: p.in_stock,
        sellingPrice: priceByProduct.get(p.id)!,
      }));

    return {
      status: 200,
      body: {
        shippingPolicy,
        boutique: {id: store.id, name: store.store_name, slug: store.slug},
        products: storeProducts,
      },
    };
  }

  const allActive = Array.from(localPricingState.products.values()).filter(
    (p) => p.active && p.approvalStatus === 'approved'
  );

  if (!boutiqueSlug) {
    return {
      status: 200,
      body: {
        shippingPolicy,
        products: allActive.map((p) => sanitizePublicProduct(p, p.suggestedRetailPrice)),
      },
    };
  }

  const store = Array.from(localPricingState.resellerStores.values()).find(
    (s) => s.slug === boutiqueSlug
  );
  if (!store) {
    return {status: 404, body: {error: 'Storefront not found.'}};
  }

  const products = allActive
    .filter((p) => store.listings[p.id]?.isActive)
    .map((p) => sanitizePublicProduct(p, store.listings[p.id].sellingPrice));

  return {
    status: 200,
    body: {
      shippingPolicy,
      boutique: {storeId: store.storeId, name: store.boutiqueName, slug: store.slug},
      products,
    },
  };
}

export async function calculateOrCreateOrderResult(
  rawBody: unknown,
  persistOrder: boolean
): Promise<ServiceResult> {
  const parsed = checkoutRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {status: 400, body: {error: 'Invalid checkout payload.'}};
  }

  const defaults = await getActivePlatformPricingDefaults();
  const boutiqueSlug = parsed.data.boutiqueSlug?.trim() || null;

  let activeStore: LocalResellerStoreRecord | null = null;
  if (boutiqueSlug && !isServerSupabaseConfigured()) {
    activeStore =
      Array.from(localPricingState.resellerStores.values()).find(
        (s) => s.slug === boutiqueSlug
      ) ?? null;
    if (!activeStore) {
      return {status: 404, body: {error: 'Selected boutique storefront does not exist.'}};
    }
  }

  const resolvedItems: LocalOrderRecord['items'] = [];

  for (const item of parsed.data.items) {
    if (isServerSupabaseConfigured()) {
      const admin = getSupabaseAdmin();
      const {data: prod} = await admin
        .from('products')
        .select(
          `id, sku, name, reseller_base_price, flagship_retail_price, approval_status, is_active, is_published,
           supplier_products(wholesale_purchase_cost, delivery_cost, markup_percent, landed_cost, luxuraa_profit)`
        )
        .eq('id', item.productId)
        .maybeSingle();

      if (!prod || prod.approval_status !== 'approved' || !prod.is_active || !prod.is_published) {
        return {status: 404, body: {error: `Product ${item.productId} is unavailable.`}};
      }

      const officialBase = roundCurrency(Number(prod.reseller_base_price));
      let unitRetailPrice = roundCurrency(Number(prod.flagship_retail_price));
      if (boutiqueSlug) {
        const {data: storeRow} = await admin
          .from('reseller_stores')
          .select('id, reseller_id, store_name')
          .eq('slug', boutiqueSlug)
          .eq('is_live', true)
          .maybeSingle();
        if (!storeRow) {
          return {status: 404, body: {error: 'Boutique store not found.'}};
        }
        const {data: listingRow} = await admin
          .from('reseller_listings')
          .select('retail_price, is_active')
          .eq('reseller_store_id', storeRow.id)
          .eq('product_id', prod.id)
          .eq('is_active', true)
          .maybeSingle();
        if (!listingRow) {
          return {status: 400, body: {error: `${prod.name} is not listed in ${storeRow.store_name}.`}};
        }
        unitRetailPrice = roundCurrency(Number(listingRow.retail_price));
      }

      const spRaw = Array.isArray(prod.supplier_products)
        ? prod.supplier_products[0]
        : prod.supplier_products;
      const unitSupplierCost = roundCurrency(Number(spRaw?.wholesale_purchase_cost ?? 0));
      const unitDeliveryCost = roundCurrency(Number(spRaw?.delivery_cost ?? defaults.defaultDeliveryCost));
      const unitLandedCost = roundCurrency(Number(spRaw?.landed_cost ?? unitSupplierCost + unitDeliveryCost));
      const unitMarkupPercent = roundCurrency(Number(spRaw?.markup_percent ?? defaults.defaultMarkupPercent));
      const unitLuxuraaProfit = roundCurrency(Number(spRaw?.luxuraa_profit ?? 0));
      const unitResellerEarnings = boutiqueSlug
        ? Math.max(0, roundCurrency(unitRetailPrice - officialBase))
        : 0;

      resolvedItems.push({
        productId: prod.id,
        sku: prod.sku,
        name: prod.name,
        quantity: item.quantity,
        finish: item.finish,
        size: item.size,
        unitRetailPrice,
        unitResellerBasePrice: officialBase,
        unitSupplierCost,
        unitDeliveryCost,
        unitLandedCost,
        unitMarkupPercent,
        unitLuxuraaProfit,
        unitResellerEarnings,
        lineRetailTotal: roundCurrency(unitRetailPrice * item.quantity),
      });
    } else {
      const product = localPricingState.products.get(item.productId);
      if (!product || !product.active || product.approvalStatus !== 'approved') {
        return {status: 404, body: {error: `Product ${item.productId} is unavailable.`}};
      }
      if (product.stockCount < item.quantity) {
        return {status: 400, body: {error: `Insufficient stock for ${product.name}.`}};
      }

      let unitRetailPrice = product.suggestedRetailPrice;
      if (activeStore) {
        const listing = activeStore.listings[product.id];
        if (!listing || !listing.isActive) {
          return {
            status: 400,
            body: {error: `${product.name} is not listed on ${activeStore.boutiqueName}.`},
          };
        }
        unitRetailPrice = listing.sellingPrice;
      }

      const unitResellerEarnings = activeStore
        ? Math.max(0, roundCurrency(unitRetailPrice - product.resellerBasePrice))
        : 0;

      resolvedItems.push({
        productId: product.id,
        sku: product.sku,
        name: product.name,
        quantity: item.quantity,
        finish: item.finish,
        size: item.size,
        unitRetailPrice,
        unitResellerBasePrice: product.resellerBasePrice,
        unitSupplierCost: product.supplierCost,
        unitDeliveryCost: product.deliveryCost,
        unitLandedCost: product.landedCost,
        unitMarkupPercent: product.markupPercent,
        unitLuxuraaProfit: product.luxuraaProfit,
        unitResellerEarnings,
        lineRetailTotal: roundCurrency(unitRetailPrice * item.quantity),
      });
    }
  }

  const retailSubtotal = roundCurrency(
    resolvedItems.reduce((sum, item) => sum + item.lineRetailTotal, 0)
  );
  // Delivery cost baked into Landed Cost is NEVER added twice at customer checkout.
  const shippingFee =
    defaults.standardShippingFee > 0 &&
    (defaults.freeShippingThreshold <= 0 || retailSubtotal < defaults.freeShippingThreshold)
      ? roundCurrency(defaults.standardShippingFee)
      : 0;
  const grandTotal = roundCurrency(retailSubtotal + shippingFee);

  const resellerBaseTotal = roundCurrency(
    resolvedItems.reduce((sum, item) => sum + item.unitResellerBasePrice * item.quantity, 0)
  );
  const resellerEarningsTotal = roundCurrency(
    resolvedItems.reduce((sum, item) => sum + item.unitResellerEarnings * item.quantity, 0)
  );
  const wholesaleCostTotal = roundCurrency(
    resolvedItems.reduce((sum, item) => sum + item.unitSupplierCost * item.quantity, 0)
  );
  const deliveryAllocationTotal = roundCurrency(
    resolvedItems.reduce((sum, item) => sum + item.unitDeliveryCost * item.quantity, 0)
  );
  const luxuraaProfitTotal = roundCurrency(
    resolvedItems.reduce((sum, item) => sum + item.unitLuxuraaProfit * item.quantity, 0)
  );

  const orderRecord: LocalOrderRecord = {
    id: `ord-${crypto.randomUUID().slice(0, 8)}`,
    orderNumber: `LX-${localPricingState.orderSeq++}`,
    createdAt: new Date().toISOString(),
    source: boutiqueSlug ? 'boutique' : 'flagship',
    resellerId: activeStore?.resellerId ?? null,
    resellerBoutiqueName: activeStore?.boutiqueName ?? null,
    customerName: parsed.data.customerName,
    retailSubtotal,
    shippingFee,
    grandTotal,
    resellerBaseTotal,
    resellerEarningsTotal,
    wholesaleCostTotal,
    deliveryAllocationTotal,
    luxuraaProfitTotal,
    items: resolvedItems,
  };

  if (persistOrder && !isServerSupabaseConfigured()) {
    for (const line of resolvedItems) {
      const prod = localPricingState.products.get(line.productId);
      if (prod) {
        prod.stockCount = Math.max(0, prod.stockCount - line.quantity);
      }
    }
    localPricingState.orders.unshift(orderRecord);
  }

  return {
    status: persistOrder ? 201 : 200,
    body: {
      receipt: sanitizeCustomerReceipt(orderRecord),
    },
  };
}

export async function getAdminOrdersFinancialResult(
  user: AuthenticatedUser
): Promise<ServiceResult> {
  if (!isAdminUser(user)) {
    return {status: 403, body: {error: 'Forbidden: Admin access required.'}};
  }
  return {status: 200, body: {orders: localPricingState.orders}};
}

export function resetLocalPricingStateForTests(): void {
  localPricingState.settings = {
    defaultDeliveryCost: DEFAULT_DELIVERY_COST,
    defaultMarkupPercent: DEFAULT_MARKUP_PERCENT,
    standardShippingFee: 60,
    freeShippingThreshold: 699,
  };
  localPricingState.products.clear();
  localPricingState.resellerStores.clear();
  localPricingState.orders = [];
  localPricingState.orderSeq = 5001;
}
