import type {ReactNode} from 'react';
import {Clock, Lock, ShieldAlert} from 'lucide-react';
import {BRAND_NAME} from '../data/catalog';
import {useAuth} from '../context/AuthContext';

interface ProtectedPortalGateProps {
  portal: 'reseller' | 'supplier' | 'admin';
  onOpenAuth: () => void;
  onReturnStorefront: () => void;
  children: ReactNode;
}

const PORTAL_COPY = {
  reseller: {
    title: 'Reseller Storefront Portal',
    description:
      'Sign in with an approved Luxuraa reseller account to manage your store, retail markups, orders, and weekly Monday payouts.',
  },
  supplier: {
    title: 'Manufacturer & Wholesaler Portal',
    description:
      'Sign in with a verified Luxuraa supplier account to submit wholesale jewellery listings and track settlements.',
  },
  admin: {
    title: 'Luxuraa Owner Admin Control Center',
    description:
      'Restricted to verified Luxuraa administrators for partner approvals, central pricing, fulfilment, and payouts.',
  },
};

export function ProtectedPortalGate({
  portal,
  onOpenAuth,
  onReturnStorefront,
  children,
}: ProtectedPortalGateProps) {
  const {
    user,
    loading,
    isSupabaseConfigured,
    isAdmin,
    isFulfilmentStaff,
    isReseller,
    isSupplier,
    resellerStatus,
    supplierStatus,
  } = useAuth();

  // Keep existing localStorage preview 100% functional until Supabase env vars are configured.
  if (!isSupabaseConfigured) {
    return <>{children}</>;
  }

  if (loading) {
    return (
      <main className="flex-1 max-w-2xl mx-auto w-full px-6 py-24 text-center">
        <div className="p-10 bg-[#FFFBF9] border border-[#E4C8BC]">
          <p className="font-display text-2xl text-[#522B14]">Verifying your {BRAND_NAME} session</p>
          <p className="mt-2 text-sm text-[#78523B]">Checking account role and approval status...</p>
        </div>
      </main>
    );
  }

  const copy = PORTAL_COPY[portal];

  // Unauthenticated gate
  if (!user) {
    return (
      <main className="flex-1 max-w-2xl mx-auto w-full px-6 py-20">
        <div className="p-8 sm:p-10 bg-[#FFFBF9] border border-[#E4C8BC] space-y-5">
          <div className="w-11 h-11 bg-[#FDF5F2] border border-[#D4A67C] flex items-center justify-center text-[#8C5A2B]">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <p className="font-display italic text-sm text-[#8C5A2B]">{BRAND_NAME} Protected Access</p>
            <h1 className="mt-1 font-display text-3xl font-medium text-[#522B14]">{copy.title}</h1>
            <p className="mt-2.5 text-sm text-[#6E4934] leading-relaxed">{copy.description}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[44px] px-6 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
            >
              Sign In / Register
            </button>
            <button
              type="button"
              onClick={onReturnStorefront}
              className="min-h-[44px] px-5 py-2.5 text-sm font-medium border border-[#DFC1B4] text-[#522B14] hover:border-[#8C5A2B] transition-colors cursor-pointer"
            >
              Back to Storefront
            </button>
          </div>
        </div>
      </main>
    );
  }

  // Admin portal authorization
  if (portal === 'admin') {
    if (isAdmin || isFulfilmentStaff) {
      return <>{children}</>;
    }
    return (
      <main className="flex-1 max-w-2xl mx-auto w-full px-6 py-20">
        <div className="p-8 sm:p-10 bg-[#FFFBF9] border border-[#E4C8BC] space-y-5">
          <div className="w-11 h-11 bg-[#FDF5F2] border border-[#D4A67C] flex items-center justify-center text-[#8C5A2B]">
            <ShieldAlert className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <p className="font-display italic text-sm text-[#8C5A2B]">Administrator Role Required</p>
            <h1 className="mt-1 font-display text-3xl font-medium text-[#522B14]">
              Owner Admin Access Restricted
            </h1>
            <p className="mt-2.5 text-sm text-[#6E4934] leading-relaxed">
              Your signed-in account ({user.email}) does not currently hold the{' '}
              <strong className="font-medium text-[#522B14]">admin</strong> role. If you are the
              designated {BRAND_NAME} owner setting up the platform for the first time, open your
              Account dialog to run server-verified initial admin setup.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[44px] px-6 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
            >
              Open Account Settings
            </button>
            <button
              type="button"
              onClick={onReturnStorefront}
              className="min-h-[44px] px-5 py-2.5 text-sm font-medium border border-[#DFC1B4] text-[#522B14] hover:border-[#8C5A2B] transition-colors cursor-pointer"
            >
              Return to Storefront
            </button>
          </div>
        </div>
      </main>
    );
  }

  // Reseller portal authorization
  if (portal === 'reseller') {
    if (isAdmin || (isReseller && resellerStatus === 'approved')) {
      return <>{children}</>;
    }
    const isPending = resellerStatus === 'pending';
    return (
      <main className="flex-1 max-w-2xl mx-auto w-full px-6 py-20">
        <div className="p-8 sm:p-10 bg-[#FFFBF9] border border-[#E4C8BC] space-y-5">
          <div className="w-11 h-11 bg-[#FDF5F2] border border-[#D4A67C] flex items-center justify-center text-[#8C5A2B]">
            <Clock className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <p className="font-display italic text-sm text-[#8C5A2B]">
              {isPending ? 'Pending Owner Approval' : 'Reseller Approval Required'}
            </p>
            <h1 className="mt-1 font-display text-3xl font-medium text-[#522B14]">
              {isPending
                ? 'Your Reseller Store Application Is Under Review'
                : 'Reseller Access Not Yet Approved'}
            </h1>
            <p className="mt-2.5 text-sm text-[#6E4934] leading-relaxed">
              {isPending
                ? `Thank you for registering with ${BRAND_NAME}. Your reseller storefront dashboard will unlock as soon as the Luxuraa admin approves your account.`
                : resellerStatus === 'paused' || resellerStatus === 'rejected'
                  ? `Your reseller store status is currently "${resellerStatus}". Please contact Luxuraa Admin for review.`
                  : `Your account (${user.email}) is signed in as a customer. Register as a reseller or await Luxuraa Admin approval to unlock your storefront dashboard.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[44px] px-6 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
            >
              View Account Status
            </button>
            <button
              type="button"
              onClick={onReturnStorefront}
              className="min-h-[44px] px-5 py-2.5 text-sm font-medium border border-[#DFC1B4] text-[#522B14] hover:border-[#8C5A2B] transition-colors cursor-pointer"
            >
              Browse Storefront
            </button>
          </div>
        </div>
      </main>
    );
  }

  // Supplier portal authorization
  if (isAdmin || (isSupplier && supplierStatus === 'approved')) {
    return <>{children}</>;
  }

  const isSupplierPending = supplierStatus === 'pending';
  return (
    <main className="flex-1 max-w-2xl mx-auto w-full px-6 py-20">
      <div className="p-8 sm:p-10 bg-[#FFFBF9] border border-[#E4C8BC] space-y-5">
        <div className="w-11 h-11 bg-[#FDF5F2] border border-[#D4A67C] flex items-center justify-center text-[#8C5A2B]">
          <Clock className="w-5 h-5" aria-hidden="true" />
        </div>
        <div>
          <p className="font-display italic text-sm text-[#8C5A2B]">
            {isSupplierPending ? 'Verification Pending' : 'Supplier Verification Required'}
          </p>
          <h1 className="mt-1 font-display text-3xl font-medium text-[#522B14]">
            {isSupplierPending
              ? 'Your Manufacturer / Wholesaler Profile Is Under Review'
              : 'Supplier Portal Access Not Yet Approved'}
          </h1>
          <p className="mt-2.5 text-sm text-[#6E4934] leading-relaxed">
            {isSupplierPending
              ? `Your business details are being verified by the ${BRAND_NAME} onboarding team. Once verified, you will be able to submit jewellery products and view settlements here.`
              : supplierStatus === 'paused' || supplierStatus === 'rejected'
                ? `Your supplier verification status is currently "${supplierStatus}". Please contact Luxuraa Admin for assistance.`
                : `Your account (${user.email}) does not have an approved supplier profile yet.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={onOpenAuth}
            className="min-h-[44px] px-6 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
          >
            View Account Status
          </button>
          <button
            type="button"
            onClick={onReturnStorefront}
            className="min-h-[44px] px-5 py-2.5 text-sm font-medium border border-[#DFC1B4] text-[#522B14] hover:border-[#8C5A2B] transition-colors cursor-pointer"
          >
            Browse Storefront
          </button>
        </div>
      </div>
    </main>
  );
}
