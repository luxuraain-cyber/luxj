import {useEffect, useState, type FormEvent} from 'react';
import {CheckCircle2, KeyRound, Lock, ShieldCheck, User, X} from 'lucide-react';
import {BRAND_NAME} from '../data/catalog';
import {useAuth} from '../context/AuthContext';
import {SUPABASE_PROJECT_REF, type AccountTrack} from '../lib/supabase';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'signin' | 'signup' | 'reset';
}

type ModalMode = 'signin' | 'signup' | 'reset' | 'update-password' | 'account';

const TRACK_OPTIONS: {value: AccountTrack; label: string; helper: string}[] = [
  {
    value: 'customer',
    label: 'Customer',
    helper: 'Shop approved Luxuraa pieces and track orders.',
  },
  {
    value: 'reseller',
    label: 'Reseller Store',
    helper: 'Apply to open your own Luxuraa storefront (admin approval required).',
  },
  {
    value: 'supplier',
    label: 'Manufacturer / Wholesaler',
    helper: 'Apply to supply jewellery centrally through Luxuraa (admin verification required).',
  },
];

export function AuthModal({isOpen, onClose, initialMode = 'signin'}: AuthModalProps) {
  const {
    user,
    profile,
    roles,
    resellerStatus,
    supplierStatus,
    isSupabaseConfigured,
    isPasswordRecovery,
    schemaNotice,
    isAdmin,
    signIn,
    signUp,
    signOut,
    requestPasswordReset,
    updatePassword,
    updateProfile,
    claimInitialAdmin,
    clearPasswordRecovery,
  } = useAuth();

  const [mode, setMode] = useState<ModalMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [requestedTrack, setRequestedTrack] = useState<AccountTrack>('customer');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{type: 'error' | 'success'; text: string} | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFeedback(null);
    if (isPasswordRecovery) {
      setMode('update-password');
    } else if (user) {
      setMode('account');
      setFullName(profile?.full_name ?? '');
      setPhone(profile?.phone ?? '');
    } else {
      setMode(initialMode);
    }
  }, [initialMode, isOpen, isPasswordRecovery, profile, user]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSignIn = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    const result = await signIn(email, password);
    setSubmitting(false);
    if (result.ok) {
      setPassword('');
      setFeedback({type: 'success', text: result.message});
      window.setTimeout(() => onClose(), 500);
    } else {
      setFeedback({type: 'error', text: result.message});
    }
  };

  const handleSignUp = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    const result = await signUp({
      email,
      password,
      fullName,
      phone,
      requestedTrack,
    });
    setSubmitting(false);
    setFeedback({
      type: result.ok ? 'success' : 'error',
      text: result.message,
    });
    if (result.ok && !result.requiresEmailConfirmation) {
      setPassword('');
      window.setTimeout(() => onClose(), 800);
    }
  };

  const handleResetRequest = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    const result = await requestPasswordReset(email);
    setSubmitting(false);
    setFeedback({
      type: result.ok ? 'success' : 'error',
      text: result.message,
    });
  };

  const handleUpdatePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (password !== confirmPassword) {
      setFeedback({type: 'error', text: 'Passwords do not match.'});
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    const result = await updatePassword(password);
    setSubmitting(false);
    setFeedback({
      type: result.ok ? 'success' : 'error',
      text: result.message,
    });
    if (result.ok) {
      setPassword('');
      setConfirmPassword('');
      setMode('account');
    }
  };

  const handleSaveProfile = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    const result = await updateProfile({fullName, phone});
    setSubmitting(false);
    setFeedback({
      type: result.ok ? 'success' : 'error',
      text: result.message,
    });
  };

  const handleClaimAdmin = async () => {
    setSubmitting(true);
    setFeedback(null);
    const result = await claimInitialAdmin();
    setSubmitting(false);
    setFeedback({
      type: result.ok ? 'success' : 'error',
      text: result.message,
    });
  };

  const handleSignOut = async () => {
    setSubmitting(true);
    await signOut();
    setSubmitting(false);
    setMode('signin');
    setFeedback({type: 'success', text: 'Signed out safely.'});
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="luxuraa-auth-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#2F180B]/55 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          clearPasswordRecovery();
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md bg-[#FFFBF9] border border-[#E4C8BC] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 bg-[#FDF5F2] border-b border-[#E6C9BD] flex items-center justify-between gap-4">
          <div>
            <p className="font-display italic text-xs text-[#8C5A2B]">{BRAND_NAME} Account</p>
            <h2
              id="luxuraa-auth-title"
              className="font-display text-2xl font-medium text-[#522B14] leading-tight"
            >
              {!isSupabaseConfigured
                ? 'Connect Supabase Auth'
                : mode === 'account'
                  ? 'Your Luxuraa Profile'
                  : mode === 'signup'
                    ? 'Create Account'
                    : mode === 'reset'
                      ? 'Reset Password'
                      : mode === 'update-password'
                        ? 'Set New Password'
                        : 'Sign In'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              clearPasswordRecovery();
              onClose();
            }}
            aria-label="Close account dialog"
            className="w-9 h-9 inline-flex items-center justify-center border border-[#E4C8BC] text-[#522B14] hover:border-[#8C5A2B] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 max-h-[80vh] overflow-y-auto">
          {!isSupabaseConfigured ? (
            <div className="space-y-4 text-sm text-[#6E4934]">
              <div className="p-4 bg-[#FDF5F2] border border-[#E4C8BC] space-y-2">
                <p className="font-medium text-[#522B14] flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#8C5A2B]" aria-hidden="true" />
                  Supabase Credentials Needed
                </p>
                <p className="text-xs leading-relaxed">
                  Luxuraa authentication is wired to Supabase project{' '}
                  <code className="px-1.5 py-0.5 bg-[#F6E2DA] text-[#522B14] font-mono">
                    {SUPABASE_PROJECT_REF}
                  </code>
                  , but <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
                  <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> are not set in the
                  environment yet.
                </p>
              </div>
              <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed">
                <li>
                  Add <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
                  <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> in your environment
                  settings.
                </li>
                <li>
                  Configure your server-side Supabase admin credentials and initial owner email on
                  the backend.
                </li>
                <li>Run the Phase 1 SQL migrations in Supabase SQL Editor.</li>
              </ol>
              <p className="text-xs text-[#8C5A2B]">
                Until configured, the existing storefront and portals continue working in local
                preview mode.
              </p>
            </div>
          ) : (
            <>
              {feedback && (
                <div
                  role="status"
                  className={`mb-4 p-3.5 text-xs border leading-relaxed ${
                    feedback.type === 'error'
                      ? 'bg-[#FFF3F0] border-[#D98E7C] text-[#7D2618]'
                      : 'bg-[#F5F9F3] border-[#A7C4A0] text-[#284B26]'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              {schemaNotice && (
                <div className="mb-4 p-3.5 text-xs bg-[#FDF5F2] border border-[#DFC1B4] text-[#6E4934]">
                  {schemaNotice}
                </div>
              )}

              {/* Mode switcher for unauthenticated users */}
              {!user && mode !== 'update-password' && (
                <div className="grid grid-cols-2 border border-[#E4C8BC] mb-5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signin');
                      setFeedback(null);
                    }}
                    className={`py-2.5 font-medium transition-colors cursor-pointer ${
                      mode === 'signin'
                        ? 'bg-[#5A3118] text-[#FFFBF9]'
                        : 'bg-[#FDF5F2] text-[#78523B] hover:text-[#522B14]'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setFeedback(null);
                    }}
                    className={`py-2.5 font-medium transition-colors cursor-pointer ${
                      mode === 'signup'
                        ? 'bg-[#5A3118] text-[#FFFBF9]'
                        : 'bg-[#FDF5F2] text-[#78523B] hover:text-[#522B14]'
                    }`}
                  >
                    Create Account
                  </button>
                </div>
              )}

              {/* SIGN IN FORM */}
              {!user && mode === 'signin' && (
                <form onSubmit={handleSignIn} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#522B14] mb-1.5">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#522B14] mb-1.5">
                      Password
                    </label>
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('reset');
                        setFeedback(null);
                      }}
                      className="text-xs text-[#8C5A2B] hover:text-[#522B14] underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[44px] px-5 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {submitting ? 'Signing in...' : 'Sign In'}
                  </button>
                </form>
              )}

              {/* SIGN UP FORM */}
              {!user && mode === 'signup' && (
                <form onSubmit={handleSignUp} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#522B14] mb-1.5">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Ananya Sharma"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#522B14] mb-1.5">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#522B14] mb-1.5">
                      Phone / WhatsApp (India)
                    </label>
                    <input
                      type="tel"
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#522B14] mb-1.5">
                      Password (min. 8 characters)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create a strong password"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>

                  <fieldset className="space-y-2">
                    <legend className="text-xs font-medium text-[#522B14] mb-1">
                      Account Type
                    </legend>
                    {TRACK_OPTIONS.map((option) => (
                      <label
                        key={option.value}
                        className={`flex items-start gap-3 p-3 border cursor-pointer transition-colors ${
                          requestedTrack === option.value
                            ? 'bg-[#FDF5F2] border-[#B6824B]'
                            : 'bg-white border-[#E4C8BC] hover:border-[#C59B78]'
                        }`}
                      >
                        <input
                          type="radio"
                          name="account-track"
                          value={option.value}
                          checked={requestedTrack === option.value}
                          onChange={() => setRequestedTrack(option.value)}
                          className="mt-0.5 accent-[#5A3118]"
                        />
                        <span className="text-xs">
                          <span className="block font-medium text-[#522B14]">{option.label}</span>
                          <span className="block text-[#78523B] mt-0.5">{option.helper}</span>
                        </span>
                      </label>
                    ))}
                  </fieldset>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[44px] px-5 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {submitting ? 'Creating account...' : 'Create Account'}
                  </button>
                </form>
              )}

              {/* RESET PASSWORD REQUEST */}
              {!user && mode === 'reset' && (
                <form onSubmit={handleResetRequest} className="space-y-4">
                  <p className="text-xs text-[#6E4934] leading-relaxed">
                    Enter your registered email address and we will send a secure password recovery
                    link.
                  </p>
                  <div>
                    <label className="block text-xs font-medium text-[#522B14] mb-1.5">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[44px] px-5 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {submitting ? 'Sending link...' : 'Send Reset Link'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('signin')}
                    className="w-full text-xs text-[#8C5A2B] hover:text-[#522B14] underline cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                </form>
              )}

              {/* PASSWORD RECOVERY UPDATE */}
              {mode === 'update-password' && (
                <form onSubmit={handleUpdatePassword} className="space-y-4">
                  <p className="text-xs text-[#6E4934] leading-relaxed flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#8C5A2B] shrink-0" aria-hidden="true" />
                    Choose a new password for your {BRAND_NAME} account.
                  </p>
                  <div>
                    <label className="block text-xs font-medium text-[#522B14] mb-1.5">
                      New Password (min. 8 characters)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#522B14] mb-1.5">
                      Confirm New Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[44px] px-5 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {submitting ? 'Updating...' : 'Update Password'}
                  </button>
                </form>
              )}

              {/* AUTHENTICATED PROFILE MANAGEMENT */}
              {user && mode === 'account' && (
                <div className="space-y-5">
                  <div className="p-4 bg-[#FDF5F2] border border-[#E4C8BC] space-y-2.5">
                    <div className="flex items-center gap-2.5">
                      <User className="w-4 h-4 text-[#8C5A2B]" aria-hidden="true" />
                      <span className="text-sm font-medium text-[#522B14] break-all">
                        {user.email}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      {roles.map((role) => (
                        <span
                          key={role}
                          className="px-2.5 py-0.5 bg-[#FFFBF9] border border-[#D4A67C] text-[#522B14] uppercase tracking-wider font-medium"
                        >
                          {role.replace('_', ' ')}
                        </span>
                      ))}
                      {resellerStatus !== 'none' && (
                        <span className="px-2.5 py-0.5 bg-[#F6E2DA] border border-[#DFC0B3] text-[#6E4934]">
                          Reseller: {resellerStatus}
                        </span>
                      )}
                      {supplierStatus !== 'none' && (
                        <span className="px-2.5 py-0.5 bg-[#F6E2DA] border border-[#DFC0B3] text-[#6E4934]">
                          Supplier: {supplierStatus}
                        </span>
                      )}
                    </div>
                  </div>

                  <form onSubmit={handleSaveProfile} className="space-y-3.5">
                    <div>
                      <label className="block text-xs font-medium text-[#522B14] mb-1">
                        Full Name
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full px-3.5 py-2 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#522B14] mb-1">
                        Phone / WhatsApp
                      </label>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+91 98765 43210"
                        className="w-full px-3.5 py-2 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full min-h-[42px] px-4 py-2 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {submitting ? 'Saving...' : 'Save Profile'}
                    </button>
                  </form>

                  {!isAdmin && (
                    <div className="pt-4 border-t border-[#EFE0D8] space-y-2">
                      <p className="text-xs text-[#78523B] flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-[#8C5A2B]" aria-hidden="true" />
                        Initial Owner Admin Setup
                      </p>
                      <p className="text-[11px] text-[#78523B] leading-relaxed">
                        If this account matches the server-configured{' '}
                        <code className="font-mono">ADMIN_BOOTSTRAP_EMAIL</code> and no admin exists
                        yet, you can claim initial Owner Admin access.
                      </p>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={handleClaimAdmin}
                        className="w-full min-h-[38px] px-4 py-2 text-xs font-medium border border-[#B6824B] text-[#522B14] hover:bg-[#FDF5F2] transition-colors cursor-pointer"
                      >
                        Verify & Claim Owner Admin
                      </button>
                    </div>
                  )}

                  {isAdmin && (
                    <div className="pt-3 border-t border-[#EFE0D8] flex items-center gap-2 text-xs text-[#284B26]">
                      <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Verified Luxuraa Owner Admin</span>
                    </div>
                  )}

                  <div className="pt-4 border-t border-[#EFE0D8]">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleSignOut}
                      className="w-full min-h-[40px] px-4 py-2 text-xs font-medium border border-[#DFC1B4] text-[#6E4934] hover:border-[#8C5A2B] hover:text-[#522B14] transition-colors cursor-pointer"
                    >
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
