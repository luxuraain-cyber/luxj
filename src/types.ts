export type JewelryCategory =
  | 'All'
  | 'Necklaces'
  | 'Earrings'
  | 'Bracelets'
  | 'Rings'
  | (string & {});

export type FinishName =
  | 'Champagne Tone'
  | 'Rose Blush Tone'
  | 'Rhodium Tone'
  | 'Standard'
  | (string & {});

export type AppView = 'storefront' | 'reseller' | 'supplier' | 'admin';

export type FulfillmentStatus = 'new' | 'accepted' | 'packed' | 'dispatched' | 'delivered';

export type WithdrawalStatus = 'requested' | 'paid';

export type CustomDomainStatus = 'none' | 'pending_dns' | 'verified';

export type DamageClaimStatus = 'open' | 'approved_replacement' | 'rejected';

export type SupplierBusinessType = 'manufacturer' | 'wholesaler';

export type ProductApprovalStatus = 'approved' | 'pending' | 'rejected';

export type PaymentMethod = 'card' | 'upi_bank';

export interface FinishOption {
  name: FinishName;
  swatchHex: string;
  priceDelta: number;
}

export interface MaterialSpec {
  label: string;
  value: string;
}

export interface ProductVariantRow {
  id: string;
  sku: string;
  label: string;
  finish?: FinishName;
  size?: string;
  options: Record<string, string>;
  priceDelta: number;
  stockCount: number;
}

export interface AdminAttributeDef {
  id: string;
  name: string;
  options: string[];
}

export interface AdminVariantOptionDef {
  id: string;
  name: string;
  values: string[];
}

export interface CatalogTaxonomy {
  categories: Record<string, string[]>;
  variantOptions: AdminVariantOptionDef[];
  attributes: AdminAttributeDef[];
  tags: string[];
}

export interface SupplierInfo {
  supplierId?: string;
  businessType?: SupplierBusinessType;
  wholesalerName: string;
  wholesalerCity: string;
  wholesalerContact: string;
  rawWholesaleCost: number;
  /** Admin's explicit All-Inclusive Luxuraa Price (packing & delivery included) */
  allInclusivePrice?: number;
  /** Admin's net profit / Luxuraa Profit */
  adminCommission: number;
  /** Packing charge (0 when baked into all-inclusive price) */
  packingCharge: number;
  /** Delivery cost allocation (0 when baked into all-inclusive price) */
  deliveryCharge: number;
  /** Optional Luxuraa Markup % when calculated from cost */
  markupPercent?: number;
  /** Supplier Cost + Delivery Cost rounded to 2 decimal places */
  landedCost?: number;
  /** Net Luxuraa profit rounded to 2 decimal places */
  luxuraaProfit?: number;
  /** True when Admin explicitly overrode the global delivery default on this product */
  usesCustomDelivery?: boolean;
  /** True when Admin explicitly overrode the global markup % default on this product */
  usesCustomMarkup?: boolean;
  leadTimeDays: number;
}

export interface SupplierAccount {
  id: string;
  businessName: string;
  businessType: SupplierBusinessType;
  contactName: string;
  email: string;
  phone: string;
  city: string;
  gstNumber: string;
  status: 'pending_verification' | 'active' | 'paused' | 'rejected';
  joinedAt: string;
  bankDetails: BankDetails;
}

export interface JewelryPiece {
  id: string;
  sku: string;
  name: string;
  category: string;
  categoryId?: string;
  subcategoryId?: string;
  subcategoryName?: string;
  designNameId?: string;
  designName?: string;
  tags?: string[];
  attributes?: Record<string, string>;
  variants?: ProductVariantRow[];
  subtitle: string;
  /** Flagship retail price (also shown as optional suggested retail price for sellers) */
  price: number;
  /** Luxuraa All-Inclusive Price (packing & delivery included — reseller adds markup to sell) */
  resellerBasePrice: number;
  /** Stock units ready for centralized shipping by Luxuraa */
  stockCount: number;
  active: boolean;
  /** Pending when submitted by a Manufacturer/Wholesaler until Admin sets commission & approves */
  approvalStatus?: ProductApprovalStatus;
  submittedAt?: string;
  image: string;
  imageAlt: string;
  availability: string;
  editionNote?: string;
  description: string;
  finishes: FinishOption[];
  sizes: string[];
  sizeLabel: string;
  specs: MaterialSpec[];
  isHeroSpotlight?: boolean;
  /** Confidential wholesaler & Admin cost breakdown visible only inside Owner Admin */
  supplier: SupplierInfo;
}

export interface BoutiqueListing {
  productId: string;
  retailPrice: number;
}

export interface BankDetails {
  accountHolderName: string;
  bankName: string;
  accountNumber: string;
  routingOrIfsc: string;
}

export interface ResellerAccount {
  id: string;
  userId?: string;
  ownerName: string;
  email: string;
  boutiqueName: string;
  slug: string;
  status: 'pending_approval' | 'active' | 'paused' | 'rejected';
  managedByAdmin?: boolean;
  emblemUrl?: string;
  joinedAt: string;
  bankDetails: BankDetails;
  /** Formatted summary string for quick display */
  payoutAccount: string;
  /** Optional seller-owned domain (e.g., shop.ananyajewels.in) */
  customDomain: string;
  customDomainStatus: CustomDomainStatus;
  storeTagline?: string;
  whatsappNumber?: string;
  listings: BoutiqueListing[];
}

export interface DamageClaim {
  id: string;
  claimNumber: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  phone: string;
  resellerBoutiqueName: string | null;
  reason: string;
  notes: string;
  proofImageDataUrl?: string;
  submittedAt: string;
  status: DamageClaimStatus;
  adminNote?: string;
  resolvedAt?: string;
}

export interface WithdrawalRequest {
  id: string;
  reference: string;
  resellerId: string;
  boutiqueName: string;
  ownerName: string;
  bankDetails: BankDetails;
  payoutAccount: string;
  amount: number;
  requestedAt: string;
  status: WithdrawalStatus;
  settledAt?: string;
  settlementRef?: string;
}

export interface SupplierSettlement {
  id: string;
  reference: string;
  supplierId: string;
  businessName: string;
  amount: number;
  settledAt: string;
  settlementRef: string;
}

export interface PlatformSettings {
  primaryDomain: string;
  standardShippingFee: number;
  freeShippingThreshold: number;
  weeklyPayoutDay: string;
  damagedReturnWindowHours: number;
  defaultDeliveryCost: number;
  defaultMarkupPercent: number;
  heroImageUrl?: string;
  heroTitle?: string;
  heroSubtitle?: string;
}

export interface CartItem {
  key: string;
  piece: JewelryPiece;
  finish: FinishName;
  size: string;
  quantity: number;
  unitPrice: number;
  engravingNote?: string;
}

export interface OrderItemSnapshot {
  productId: string;
  sku: string;
  name: string;
  image: string;
  finish: FinishName;
  size: string;
  quantity: number;
  unitRetailPrice: number;
  unitResellerBasePrice: number;
  unitRawWholesaleCost: number;
  unitAdminCommission: number;
  unitPackingCharge: number;
  unitDeliveryCharge: number;
  unitDeliveryCost?: number;
  unitLandedCost?: number;
  unitMarkupPercent?: number;
  unitLuxuraaProfit?: number;
  supplierId?: string;
  supplierName?: string;
  engravingNote?: string;
}

export interface PlatformOrder {
  id: string;
  orderNumber: string;
  placedAt: string;
  source: 'flagship' | 'boutique' | 'manual_reseller';
  resellerId: string | null;
  resellerBoutiqueName: string | null;
  customerName: string;
  email: string;
  phone: string;
  address: string;
  postalCode: string;
  paymentMethod: PaymentMethod;
  giftWrap: boolean;
  items: OrderItemSnapshot[];
  /** Central prepaid billing split (money collected into Admin's account) */
  rawWholesaleTotal: number;
  adminCommissionTotal: number;
  packingTotal: number;
  deliveryTotal: number;
  resellerBaseTotal: number;
  retailSubtotal: number;
  ownerMarkupProfit: number;
  sellerEarnings: number;
  shippingFee: number;
  discountAmount?: number;
  discountLabel?: string;
  grandTotal: number;
  /** Centralized workflow: new -> accepted -> packed -> dispatched -> delivered */
  fulfillmentStatus: FulfillmentStatus;
  courierName: string;
  trackingNumber: string;
  updatedAt: string;
}

export interface ResellerNotification {
  id: string;
  type: 'new_product';
  productId: string;
  productName: string;
  sku: string;
  category: string;
  resellerBasePrice: number;
  suggestedRetail: number;
  image: string;
  createdAt: string;
  notifiedResellerCount: number;
  notifiedResellerIds: string[];
  readByResellerIds: string[];
}
