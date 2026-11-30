import {useState, type ReactNode} from 'react';
import {Clock, Lock, ShieldAlert, ShieldCheck} from 'lucide-react';
import {BRAND_NAME} from '../data/catalog';
import {useAuth} from '../context/AuthContext';
import {SUPER_ADMIN_EMAIL} from '../lib/supabase';

interface ProtectedPortalGateProps {
  portal: 'reseller' | 'supplier' | 'admin';
  onOpenAuth: (mode?: 'signin' | 'signup') => void;
  onReturnStorefront: () => void;
  children: ReactNode;
}

const PORTAL_COPY = {
  reseller: {
    title: 'Reseller Storefront Portal',
    description:
      'Sign in with a Luxuraa reseller account (or Super Admin) to manage your store, retail markups, orders, and weekly Monday payouts.',
  },
  supplier: {
    title: 'Manufacturer & Wholesaler Portal',
    description:
      'Sign in with a Luxuraa wholesaler / manufacturer account (or Super Admin) to submit jewellery pieces and track settlements.',
  },
  admin: {
    title: 'Luxuraa Super Admin Control Center',
    description: `Restricted exclusively to Super Admin (${SUPER_ADMIN_EMAIL}) for partner approvals, central pricing, packing, fulfilment, and payouts.`,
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
    signInWithGoogle,
    claimInitialAdmin,
  } = useAuth();

  const [activatingAdmin, setActivatingAdmin] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);

  if (loading) {
    return (
      <main className="flex-1 max-w-2xl mx-auto w-full px-6 py-24 text-center">
        <div className="p-10 bg-[#FFFBF9] border border-[#E4C8BC]">
          <p className="font-display text-2xl text-[#522B14]">Verifying your {BRAND_NAME} session</p>
          <p className="mt-2 text-sm text-[#78523B]">Checking partner role and approval status...</p>
        </div>
      </main>
    );
  }

  const copy = PORTAL_COPY[portal];

  // Unauthenticated gate — applies to both local server auth and Supabase auth
  if (!user) {
    const handleGateGoogle = async () => {
      setGoogleBusy(true);
      setGoogleError(null);
      const track = portal === 'supplier' ? 'supplier' : 'reseller';
      const res = await signInWithGoogle(track);
      setGoogleBusy(false);
      if (!res.ok) {
        setGoogleError(res.message);
      }
    };

    return (
      <main className="flex-1 max-w-2xl mx-auto w-full px-6 py-20">
        <div className="p-8 sm:p-10 bg-[#FFFBF9] border border-[#E4C8BC] space-y-5">
          <div className="w-11 h-11 bg-[#FDF5F2] border border-[#D4A67C] flex items-center justify-center text-[#8C5A2B]">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <p className="font-display italic text-sm text-[#8C5A2B]">
              {BRAND_NAME} Partner & Admin Access
            </p>
            <h1 className="mt-1 font-display text-3xl font-medium text-[#522B14]">{copy.title}</h1>
            <p className="mt-2.5 text-sm text-[#6E4934] leading-relaxed">{copy.description}</p>
            <p className="mt-2 text-xs text-[#78523B]">
              Customers never need an account — return to the storefront anytime to buy directly.
            </p>
          </div>
          {googleError && (
            <div
              role="status"
              className="p-3 text-xs bg-[#FFF3F0] border border-[#D98E7C] text-[#7D2618] leading-relaxed"
            >
              {googleError}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              disabled={googleBusy}
              onClick={handleGateGoogle}
              className="min-h-[44px] px-5 py-2.5 text-sm font-medium bg-white border border-[#B6824B] text-[#522B14] hover:bg-[#FDF5F2] disabled:opacity-60 transition-colors inline-flex items-center gap-2.5 cursor-pointer"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>{googleBusy ? 'Connecting Google...' : 'Continue with Google'}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('signin')}
              className="min-h-[44px] px-6 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('signup')}
              className="min-h-[44px] px-5 py-2.5 text-sm font-medium border border-[#B6824B] text-[#522B14] hover:bg-[#FDF5F2] transition-colors cursor-pointer"
            >
              {portal === 'admin' ? 'Create Super Admin Login' : 'Partner Sign Up'}
            </button>
            <button
              type="button"
              onClick={onReturnStorefront}
              className="min-h-[44px] px-5 py-2.5 text-sm font-medium border border-[#DFC1B4] text-[#6E4934] hover:border-[#8C5A2B] hover:text-[#522B14] transition-colors cursor-pointer"
            >
              Buy Direct on Storefront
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

    const isBootstrapEmail = (user.email ?? '').trim().toLowerCase() === SUPER_ADMIN_EMAIL;

    const handleActivateSuperAdmin = async () => {
      setActivatingAdmin(true);
      setAdminError(null);
      const res = await claimInitialAdmin();
      setActivatingAdmin(false);
      if (!res.ok) {
        setAdminError(res.message);
      }
    };

    return (
      <main className="flex-1 max-w-2xl mx-auto w-full px-6 py-20">
        <div className="p-8 sm:p-10 bg-[#FFFBF9] border border-[#E4C8BC] space-y-5">
          <div className="w-11 h-11 bg-[#FDF5F2] border border-[#D4A67C] flex items-center justify-center text-[#8C5A2B]">
            {isBootstrapEmail ? (
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            ) : (
              <ShieldAlert className="w-5 h-5" aria-hidden="true" />
            )}
          </div>
          <div>
            <p className="font-display italic text-sm text-[#8C5A2B]">
              {isBootstrapEmail ? 'Super Admin Activation Ready' : 'Super Admin Access Restricted'}
            </p>
            <h1 className="mt-1 font-display text-3xl font-medium text-[#522B14]">
              {isBootstrapEmail
                ? 'Activate Luxuraa Super Admin'
                : 'Owner Admin Access Restricted'}
            </h1>
            <p className="mt-2.5 text-sm text-[#6E4934] leading-relaxed">
              {isBootstrapEmail
                ? `You are signed in as ${SUPER_ADMIN_EMAIL}. Click below to complete one-time server verification and unlock Owner Admin access.`
                : `Your signed-in account (${user.email}) is not authorized for Owner Admin access. This portal is strictly reserved for ${SUPER_ADMIN_EMAIL}.`}
            </p>
          </div>

          {adminError && (
            <div
              role="status"
              className="p-3 text-xs bg-[#FFF3F0] border border-[#D98E7C] text-[#7D2618]"
            >
              {adminError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            {isBootstrapEmail ? (
              <button
                type="button"
                disabled={activatingAdmin}
                onClick={handleActivateSuperAdmin}
                className="min-h-[44px] px-6 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {activatingAdmin ? 'Activating Super Admin...' : 'Activate Super Admin'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth('signin')}
                className="min-h-[44px] px-6 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
              >
                Switch Account
              </button>
            )}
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
    const canAccessReseller =
      isAdmin ||
      (isReseller && resellerStatus === 'approved') ||
      (!isSupabaseConfigured &&
        (isReseller || resellerStatus === 'pending' || resellerStatus === 'approved'));

    if (canAccessReseller) {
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
              {isPending ? 'Pending Owner Approval' : 'Reseller Store Account Required'}
            </p>
            <h1 className="mt-1 font-display text-3xl font-medium text-[#522B14]">
              {isPending
                ? 'Your Reseller Store Application Is Under Review'
                : 'Reseller Portal Restricted'}
            </h1>
            <p className="mt-2.5 text-sm text-[#6E4934] leading-relaxed">
              {isPending
                ? `Thank you for registering with ${BRAND_NAME}. Your reseller storefront dashboard will unlock once Super Admin approves your account.`
                : resellerStatus === 'paused' || resellerStatus === 'rejected'
                  ? `Your reseller store status is currently "${resellerStatus}". Please contact Luxuraa Super Admin for review.`
                  : `Your signed-in account (${user.email}) is not registered as a Reseller Store. Sign in with a reseller account or sign up as a Reseller.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onOpenAuth('signin')}
              className="min-h-[44px] px-6 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
            >
              Account & Sign In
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

  // Supplier / Wholesaler portal authorization
  const canAccessSupplier =
    isAdmin ||
    (isSupplier && supplierStatus === 'approved') ||
    (!isSupabaseConfigured &&
      (isSupplier || supplierStatus === 'pending' || supplierStatus === 'approved'));

  if (canAccessSupplier) {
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
            {isSupplierPending ? 'Verification Pending' : 'Wholesaler / Manufacturer Account Required'}
          </p>
          <h1 className="mt-1 font-display text-3xl font-medium text-[#522B14]">
            {isSupplierPending
              ? 'Your Wholesaler Profile Is Under Review'
              : 'Wholesaler Portal Restricted'}
          </h1>
          <p className="mt-2.5 text-sm text-[#6E4934] leading-relaxed">
            {isSupplierPending
              ? `Your business details are being reviewed by ${BRAND_NAME} Super Admin. Once verified, you can manage jewellery listings and settlements here.`
              : supplierStatus === 'paused' || supplierStatus === 'rejected'
                ? `Your supplier verification status is currently "${supplierStatus}". Please contact Luxuraa Super Admin for assistance.`
                : `Your signed-in account (${user.email}) is not registered as a Wholesaler / Manufacturer. Sign in with a supplier account or apply as a Wholesaler.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onOpenAuth('signin')}
            className="min-h-[44px] px-6 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
          >
            Account & Sign In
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
