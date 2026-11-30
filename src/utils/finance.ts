import type {BankDetails, PlatformOrder, WithdrawalRequest} from '../types';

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
  const sellerProfit = Math.round((sellingPrice - basePrice) * 100) / 100;
  const marginPercent =
    sellingPrice > 0 ? Math.round((sellerProfit / sellingPrice) * 100) : 0;

  return {
    sellingPrice,
    basePrice,
    sellerProfit,
    marginPercent,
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
    Math.round((unlockedDeliveredEarnings - totalPaidOut - requestedWithdrawals) * 100) / 100
  );

  return {
    totalEarnedAllOrders: Math.round(totalEarnedAllOrders * 100) / 100,
    pendingDeliveryEarnings: Math.round(pendingDeliveryEarnings * 100) / 100,
    unlockedDeliveredEarnings: Math.round(unlockedDeliveredEarnings * 100) / 100,
    requestedWithdrawals: Math.round(requestedWithdrawals * 100) / 100,
    totalPaidOut: Math.round(totalPaidOut * 100) / 100,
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
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function slugifyBoutique(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}
