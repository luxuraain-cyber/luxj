import {useState, type ReactNode} from 'react';
import {Lock, ShieldAlert, ShieldCheck} from 'lucide-react';
import {BRAND_NAME} from '../data/catalog';
import {useAuth} from '../context/AuthContext';
import {SUPER_ADMIN_EMAIL} from '../lib/supabase';

interface ProtectedPortalGateProps {
  portal: 'reseller' | 'supplier' | 'admin';
  onOpenAuth: (mode?: 'signin' | 'signup') => void;
  onReturnStorefront: () => void;
  children: ReactNode;
}

const ADMIN_PORTAL_COPY = {
  title: 'Luxuraa Owner Admin Control Center',
  description:
    'Restricted exclusively to the verified Luxuraa owner account for partner approvals, central pricing, packing, fulfilment, and payouts.',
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
    isAdmin,
    isFulfilmentStaff,
    signInWithGoogle,
    claimInitialAdmin,
  } = useAuth();

  const [activatingAdmin, setActivatingAdmin] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);

  // Reseller and Supplier portals are open to everyone — onboarding & status are handled inside each portal
  if (portal === 'reseller' || portal === 'supplier') {
    return <>{children}</>;
  }

  if (loading) {
    return (
      <main className="flex-1 max-w-2xl mx-auto w-full px-6 py-24 text-center">
        <div className="p-10 bg-[#FFFBF9] border border-[#E4C8BC]">
          <p className="font-display text-2xl text-[#522B14]">Verifying your {BRAND_NAME} session</p>
          <p className="mt-2 text-sm text-[#78523B]">Checking Owner Admin access...</p>
        </div>
      </main>
    );
  }

  const copy = ADMIN_PORTAL_COPY;

  // Unauthenticated gate for Owner Admin
  if (!user) {
    const handleGateGoogle = async () => {
      setGoogleBusy(true);
      setGoogleError(null);
      const res = await signInWithGoogle('reseller');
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
              {BRAND_NAME} Owner Access
            </p>
            <h1 className="mt-1 font-display text-3xl font-medium text-[#522B14]">{copy.title}</h1>
            <p className="mt-2.5 text-sm text-[#6E4934] leading-relaxed">{copy.description}</p>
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

  // Admin portal authorization — strictly locked to luxuraain@gmail.com
  const isBootstrapEmail = (user.email ?? '').trim().toLowerCase() === SUPER_ADMIN_EMAIL;
  if (isBootstrapEmail && (isAdmin || isFulfilmentStaff)) {
    return <>{children}</>;
  }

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
              : `Your signed-in account (${user.email}) is not authorized for Owner Admin access.`}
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
