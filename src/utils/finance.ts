import type {BankDetails, PlatformOrder, WithdrawalRequest} from '../types';

export const DEFAULT_DELIVERY_COST = 60;
export const DEFAULT_MARKUP_PERCENT = 26.1;

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface LuxuraaPricingInput {
  supplierCost: number;
  deliveryCost?: number;
  markupPercent?: number;
}

export interface LuxuraaPricingBreakdown {
  supplierCost: number;
  deliveryCost: number;
  landedCost: number;
  markupPercent: number;
  luxuraaProfit: number;
  resellerPurchasePrice: number;
}

export function calculateLuxuraaPricing(input: LuxuraaPricingInput): LuxuraaPricingBreakdown {
  const rawSupplier = Number(input.supplierCost);
  const rawDelivery =
    input.deliveryCost === undefined || input.deliveryCost === null
      ? DEFAULT_DELIVERY_COST
      : Number(input.deliveryCost);
  const rawMarkup =
    input.markupPercent === undefined || input.markupPercent === null
      ? DEFAULT_MARKUP_PERCENT
      : Number(input.markupPercent);

  const supplierCost = roundCurrency(Math.max(0, Number.isFinite(rawSupplier) ? rawSupplier : 0));
  const deliveryCost = roundCurrency(Math.max(0, Number.isFinite(rawDelivery) ? rawDelivery : 0));
  const markupPercent = roundCurrency(Math.max(0, Number.isFinite(rawMarkup) ? rawMarkup : 0));

  const landedCost = roundCurrency(supplierCost + deliveryCost);
  const luxuraaProfit = roundCurrency((landedCost * markupPercent) / 100);
  const resellerPurchasePrice = roundCurrency(landedCost + luxuraaProfit);

  return {
    supplierCost,
    deliveryCost,
    landedCost,
    markupPercent,
    luxuraaProfit,
    resellerPurchasePrice,
  };
}

export interface ResellerStoreMetrics {
  sellingPrice: number;
  officialPurchasePrice: number;
  resellerEarnings: number;
  marginPercent: number;
}

export function calculateResellerStoreMetrics(
  sellingPrice: number,
  officialPurchasePrice: number
): ResellerStoreMetrics {
  const cleanSelling = roundCurrency(Math.max(0, Number.isFinite(sellingPrice) ? sellingPrice : 0));
  const cleanPurchase = roundCurrency(
    Math.max(0, Number.isFinite(officialPurchasePrice) ? officialPurchasePrice : 0)
  );
  const resellerEarnings = roundCurrency(cleanSelling - cleanPurchase);
  const marginPercent =
    cleanSelling > 0 ? roundCurrency((resellerEarnings / cleanSelling) * 100) : 0;

  return {
    sellingPrice: cleanSelling,
    officialPurchasePrice: cleanPurchase,
    resellerEarnings,
    marginPercent,
  };
}

export interface ResellerCalculatorScenario {
  sellingPrice: number;
  resellerEarnings: number;
  marginPercent: number;
}

export function buildResellerCalculatorScenarios(
  officialPurchasePrice: number
): ResellerCalculatorScenario[] {
  const base = roundCurrency(
    Math.max(0, Number.isFinite(officialPurchasePrice) ? officialPurchasePrice : 0)
  );

  // Use clean retail tiers starting with canonical benchmarks when base <= 650
  const candidatePrices =
    base <= 650
      ? [699, 799, 899, 999, 1199]
      : Array.from(
          new Set([
            Math.ceil((base + 120) / 100) * 100 - 1,
            Math.ceil((base + 220) / 100) * 100 - 1,
            Math.ceil((base + 320) / 100) * 100 - 1,
            Math.ceil((base + 520) / 100) * 100 - 1,
            Math.ceil((base + 820) / 100) * 100 - 1,
          ])
        ).filter((p) => p > base);

  return candidatePrices.map((price) => {
    const metrics = calculateResellerStoreMetrics(price, base);
    return {
      sellingPrice: metrics.sellingPrice,
      resellerEarnings: metrics.resellerEarnings,
      marginPercent: metrics.marginPercent,
    };
  });
}

export interface UnitSellerMargin {
  sellingPrice: number;
  basePrice: number;
  sellerProfit: number;
  marginPercent: number;
}

export function calculateUnitSellerMargin(
  sellingPrice: number,
  basePrice: number
): UnitSellerMargin {
  const metrics = calculateResellerStoreMetrics(sellingPrice, basePrice);
  return {
    sellingPrice: metrics.sellingPrice,
    basePrice: metrics.officialPurchasePrice,
    sellerProfit: metrics.resellerEarnings,
    marginPercent: metrics.marginPercent,
  };
}

export interface SellerBalanceSummary {
  totalEarnedAllOrders: number;
  pendingDeliveryEarnings: number;
  unlockedDeliveredEarnings: number;
  requestedWithdrawals: number;
  totalPaidOut: number;
  availableToWithdraw: number;
}

export function computeSellerBalances(
  resellerId: string,
  orders: PlatformOrder[],
  withdrawals: WithdrawalRequest[]
): SellerBalanceSummary {
  const sellerOrders = orders.filter((o) => o.resellerId === resellerId);
  const sellerWithdrawals = withdrawals.filter((w) => w.resellerId === resellerId);

  const totalEarnedAllOrders = sellerOrders.reduce((sum, o) => sum + o.sellerEarnings, 0);
  const unlockedDeliveredEarnings = sellerOrders
    .filter((o) => o.fulfillmentStatus === 'delivered')
    .reduce((sum, o) => sum + o.sellerEarnings, 0);
  const pendingDeliveryEarnings = totalEarnedAllOrders - unlockedDeliveredEarnings;

  const totalPaidOut = sellerWithdrawals
    .filter((w) => w.status === 'paid')
    .reduce((sum, w) => sum + w.amount, 0);

  const requestedWithdrawals = sellerWithdrawals
    .filter((w) => w.status === 'requested')
    .reduce((sum, w) => sum + w.amount, 0);

  const availableToWithdraw = Math.max(
    0,
    roundCurrency(unlockedDeliveredEarnings - totalPaidOut - requestedWithdrawals)
  );

  return {
    totalEarnedAllOrders: roundCurrency(totalEarnedAllOrders),
    pendingDeliveryEarnings: roundCurrency(pendingDeliveryEarnings),
    unlockedDeliveredEarnings: roundCurrency(unlockedDeliveredEarnings),
    requestedWithdrawals: roundCurrency(requestedWithdrawals),
    totalPaidOut: roundCurrency(totalPaidOut),
    availableToWithdraw,
  };
}

export function hasCompleteBankDetails(bank?: BankDetails | null): boolean {
  if (!bank) return false;
  return Boolean(
    bank.accountHolderName.trim() &&
      bank.bankName.trim() &&
      bank.accountNumber.trim() &&
      bank.routingOrIfsc.trim()
  );
}

export function formatBankSummary(bank?: BankDetails | null): string {
  if (!bank || !bank.bankName.trim() || !bank.accountNumber.trim()) {
    return 'Bank account pending (Add later)';
  }
  const digits = bank.accountNumber.replace(/\s+/g, '');
  const tail = digits.slice(-4) || digits;
  const holder = bank.accountHolderName.trim();
  return holder ? `${bank.bankName.trim()} •••• ${tail} (${holder})` : `${bank.bankName.trim()} •••• ${tail}`;
}

export function formatCurrency(amount: number): string {
  const clean = roundCurrency(amount);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: clean % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(clean);
}

export function slugifyBoutique(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}
