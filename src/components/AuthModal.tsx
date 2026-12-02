import {useEffect, useRef, useState, type FormEvent} from 'react';
import {CheckCircle2, Eye, EyeOff, KeyRound, ShieldCheck, Store, User, X} from 'lucide-react';
import {BRAND_NAME} from '../data/catalog';
import {useAuth} from '../context/AuthContext';
import {SUPER_ADMIN_EMAIL, type AccountTrack} from '../lib/supabase';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'signin' | 'signup' | 'reset';
  onPartnerSuccess?: (
    track: AccountTrack,
    details?: {boutiqueName?: string; email?: string; fullName?: string}
  ) => void;
  onNavigatePortal?: (portal: 'reseller' | 'supplier' | 'admin') => void;
}

type ModalMode = 'signin' | 'signup' | 'reset' | 'update-password' | 'account';

const TRACK_OPTIONS: {value: AccountTrack; label: string; helper: string}[] = [
  {
    value: 'reseller',
    label: 'Reseller Store',
    helper: 'Open your own Luxuraa reseller storefront with weekly Monday payouts.',
  },
  {
    value: 'supplier',
    label: 'Wholesaler / Manufacturer',
    helper: 'Supply jewellery centrally through Luxuraa with admin-verified settlements.',
  },
];

export function AuthModal({
  isOpen,
  onClose,
  initialMode = 'signin',
  onPartnerSuccess,
  onNavigatePortal,
}: AuthModalProps) {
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
    signInWithGoogle,
    signOut,
    resendConfirmationEmail,
    requestPasswordReset,
    updatePassword,
    updateProfile,
    claimInitialAdmin,
    clearPasswordRecovery,
  } = useAuth();

  const [mode, setMode] = useState<ModalMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [boutiqueName, setBoutiqueName] = useState('');
  const [requestedTrack, setRequestedTrack] = useState<AccountTrack>('reseller');
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [showResendVerification, setShowResendVerification] = useState(false);
  const [showSwitchToSignIn, setShowSwitchToSignIn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{type: 'error' | 'success'; text: string} | null>(null);
  const wasOpenRef = useRef(false);
  const authFlowClosingRef = useRef(false);
  const scrollBodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      authFlowClosingRef.current = false;
      return;
    }

    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;

    if (justOpened) {
      setFeedback(null);
      setShowPassword(false);
      setShowChangePassword(false);
      setShowResendVerification(false);
      setShowSwitchToSignIn(false);
      setCurrentPassword('');
      setConfirmPassword('');
      authFlowClosingRef.current = false;
    }

    if (isPasswordRecovery) {
      setMode('update-password');
    } else if (user) {
      if (!authFlowClosingRef.current) {
        setMode('account');
      }
      setFullName(profile?.full_name ?? '');
      setPhone(profile?.phone ?? '');
    } else if (justOpened) {
      setMode(initialMode);
      setPassword('');
    }
  }, [initialMode, isOpen, isPasswordRecovery, profile, user]);

  useEffect(() => {
    if (feedback && scrollBodyRef.current) {
      scrollBodyRef.current.scrollTo({top: 0, behavior: 'smooth'});
    }
  }, [feedback]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        clearPasswordRecovery();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [clearPasswordRecovery, isOpen, onClose]);

  if (!isOpen) return null;

  const handleSignIn = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    setShowResendVerification(false);
    setShowSwitchToSignIn(false);
    authFlowClosingRef.current = true;
    const result = await signIn(email, password);
    setSubmitting(false);
    if (result.ok) {
      setPassword('');
      setFeedback({type: 'success', text: result.message});
      onPartnerSuccess?.(requestedTrack, {email: email.trim().toLowerCase()});
      window.setTimeout(() => onClose(), 500);
    } else {
      authFlowClosingRef.current = false;
      setShowResendVerification(Boolean(result.needsEmailConfirmation));
      setFeedback({type: 'error', text: result.message});
    }
  };

  const handleResendVerification = async () => {
    setSubmitting(true);
    const result = await resendConfirmationEmail(email);
    setSubmitting(false);
    setFeedback({
      type: result.ok ? 'success' : 'error',
      text: result.message,
    });
  };

  const handleGoogleAuth = async () => {
    setSubmitting(true);
    setFeedback(null);
    setShowResendVerification(false);
    setShowSwitchToSignIn(false);
    authFlowClosingRef.current = true;
    const result = await signInWithGoogle(requestedTrack);
    setSubmitting(false);
    setFeedback({
      type: result.ok ? 'success' : 'error',
      text: result.message,
    });
    if (result.ok) {
      onPartnerSuccess?.(requestedTrack);
      window.setTimeout(() => onClose(), 550);
    } else {
      authFlowClosingRef.current = false;
    }
  };

  const handleSignUp = async (event: FormEvent) => {
    event.preventDefault();
    setShowResendVerification(false);
    setShowSwitchToSignIn(false);

    if (!fullName.trim() || !email.trim()) {
      setFeedback({type: 'error', text: 'Please enter your full name and email address.'});
      return;
    }
    if (password.length < 8) {
      setFeedback({type: 'error', text: 'Password must be at least 8 characters long.'});
      return;
    }
    if (password !== confirmPassword) {
      setFeedback({type: 'error', text: 'Passwords do not match.'});
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    authFlowClosingRef.current = true;
    const result = await signUp({
      email,
      password,
      fullName,
      phone,
      requestedTrack,
      boutiqueName: requestedTrack === 'reseller' ? boutiqueName : undefined,
    });
    setSubmitting(false);
    setFeedback({
      type: result.ok ? 'success' : 'error',
      text: result.message,
    });

    if (result.ok && !result.requiresEmailConfirmation) {
      const savedBoutique = boutiqueName.trim();
      const savedEmail = email.trim().toLowerCase();
      const savedName = fullName.trim();
      setPassword('');
      setConfirmPassword('');
      setBoutiqueName('');
      onPartnerSuccess?.(requestedTrack, {
        boutiqueName: savedBoutique || undefined,
        email: savedEmail,
        fullName: savedName,
      });
      window.setTimeout(() => onClose(), 600);
    } else {
      authFlowClosingRef.current = false;
      const alreadyExists =
        Boolean(result.emailExists) ||
        result.message.toLowerCase().includes('already exists') ||
        result.message.toLowerCase().includes('already registered');
      setShowSwitchToSignIn(alreadyExists);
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
    const result = await updatePassword(password, currentPassword);
    setSubmitting(false);
    setFeedback({
      type: result.ok ? 'success' : 'error',
      text: result.message,
    });
    if (result.ok) {
      setCurrentPassword('');
      setPassword('');
      setConfirmPassword('');
      setShowChangePassword(false);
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
    setPassword('');
    setConfirmPassword('');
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
            <p className="font-display italic text-xs text-[#8C5A2B]">
              {BRAND_NAME} Partner & Admin Access
            </p>
            <h2
              id="luxuraa-auth-title"
              className="font-display text-2xl font-medium text-[#522B14] leading-tight"
            >
              {mode === 'account'
                ? 'Your Partner Profile'
                : mode === 'signup'
                  ? 'Partner & Admin Sign Up'
                  : mode === 'reset'
                    ? 'Reset Password'
                    : mode === 'update-password'
                      ? 'Set New Password'
                      : 'Partner & Admin Sign In'}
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

        {/* Fixed Mode Switcher Tabs for unauthenticated users */}
        {!user && mode !== 'update-password' && mode !== 'account' && (
          <div className="px-6 pt-4 pb-3 bg-[#FFFBF9] border-b border-[#EFE0D8]">
            <div className="grid grid-cols-2 border border-[#E4C8BC] text-xs">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setFeedback(null);
                  setShowSwitchToSignIn(false);
                  setShowPassword(false);
                }}
                className={`py-2.5 font-medium transition-colors cursor-pointer ${
                  mode === 'signin'
                    ? 'bg-[#5A3118] text-[#FFFBF9]'
                    : 'bg-[#FDF5F2] text-[#78523B] hover:text-[#522B14]'
                }`}
              >
                Partner Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setFeedback(null);
                  setShowSwitchToSignIn(false);
                  setShowPassword(false);
                }}
                className={`py-2.5 font-medium transition-colors cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-[#5A3118] text-[#FFFBF9]'
                    : 'bg-[#FDF5F2] text-[#78523B] hover:text-[#522B14]'
                }`}
              >
                Partner Sign Up
              </button>
            </div>
          </div>
        )}

        <div ref={scrollBodyRef} className="p-6 max-h-[74vh] overflow-y-auto">
          {feedback && (
            <div
              role="status"
              className={`mb-4 p-3.5 text-xs border leading-relaxed space-y-2.5 ${
                feedback.type === 'error'
                  ? 'bg-[#FFF3F0] border-[#D98E7C] text-[#7D2618]'
                  : 'bg-[#F5F9F3] border-[#A7C4A0] text-[#284B26]'
              }`}
            >
              <p>{feedback.text}</p>
              {showSwitchToSignIn && mode === 'signup' && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setFeedback(null);
                    setShowSwitchToSignIn(false);
                  }}
                  className="w-full min-h-[36px] px-3 py-1.5 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
                >
                  Switch to Partner Login with {email.trim()}
                </button>
              )}
            </div>
          )}

          {schemaNotice && (
            <div className="mb-4 p-3.5 text-xs bg-[#FDF5F2] border border-[#DFC1B4] text-[#6E4934]">
              {schemaNotice}
            </div>
          )}

          {!user && mode !== 'update-password' && mode !== 'account' && (
            <p className="mb-4 px-3.5 py-2.5 text-xs bg-[#FDF5F2] border border-[#E4C8BC] text-[#6E4934] leading-relaxed">
              Customers shop and buy directly on the storefront with no account required. Partner
              login is for Resellers and Wholesalers / Manufacturers.
            </p>
          )}

          {/* SIGN IN FORM */}
          {!user && mode === 'signin' && (
            <div className="space-y-4">
              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleAuth}
                className="w-full min-h-[44px] px-4 py-2.5 text-sm font-medium bg-white border border-[#DFC1B4] text-[#522B14] hover:border-[#8C5A2B] hover:bg-[#FDF5F2] disabled:opacity-60 transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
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
                <span>Continue with Google</span>
              </button>

              <div className="flex items-center gap-3 text-[11px] text-[#8C5A2B]">
                <span className="h-px flex-1 bg-[#E4C8BC]" aria-hidden="true" />
                <span>or sign in with email</span>
                <span className="h-px flex-1 bg-[#E4C8BC]" aria-hidden="true" />
              </div>

              <form onSubmit={handleSignIn} className="space-y-4">
              <div>
                <label
                  htmlFor="auth-signin-email"
                  className="block text-xs font-medium text-[#522B14] mb-1.5"
                >
                  Email Address
                </label>
                <input
                  id="auth-signin-email"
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
                <label
                  htmlFor="auth-signin-password"
                  className="block text-xs font-medium text-[#522B14] mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="auth-signin-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8C5A2B] hover:text-[#522B14] cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setFeedback(null);
                    setShowResendVerification(false);
                  }}
                  className="text-[#6E4934] hover:text-[#522B14] cursor-pointer"
                >
                  Reseller or Wholesaler? <span className="underline">Apply / Sign Up</span>
                </button>
                {isSupabaseConfigured && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setFeedback(null);
                      setShowResendVerification(false);
                    }}
                    className="text-[#8C5A2B] hover:text-[#522B14] underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              {showResendVerification && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleResendVerification}
                  className="w-full min-h-[40px] px-4 py-2 text-xs font-medium border border-[#B6824B] bg-[#FDF5F2] text-[#522B14] hover:bg-[#F6E6DF] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  Resend Verification Email
                </button>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] px-5 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {submitting ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
            </div>
          )}

          {/* SIGN UP FORM */}
          {!user && mode === 'signup' && (
            <div className="space-y-4">
              <fieldset className="space-y-2">
                <legend className="text-xs font-medium text-[#522B14] mb-1">
                  Partner Account Type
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
                      name="account-track-top"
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
                type="button"
                disabled={submitting}
                onClick={handleGoogleAuth}
                className="w-full min-h-[44px] px-4 py-2.5 text-sm font-medium bg-white border border-[#DFC1B4] text-[#522B14] hover:border-[#8C5A2B] hover:bg-[#FDF5F2] disabled:opacity-60 transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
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
                <span>
                  Sign Up with Google as{' '}
                  {requestedTrack === 'supplier' ? 'Wholesaler' : 'Reseller'}
                </span>
              </button>

              <div className="flex items-center gap-3 text-[11px] text-[#8C5A2B]">
                <span className="h-px flex-1 bg-[#E4C8BC]" aria-hidden="true" />
                <span>or sign up with email & password</span>
                <span className="h-px flex-1 bg-[#E4C8BC]" aria-hidden="true" />
              </div>

              <form onSubmit={handleSignUp} className="space-y-4">
              <div>
                <label
                  htmlFor="auth-signup-name"
                  className="block text-xs font-medium text-[#522B14] mb-1.5"
                >
                  Full Name
                </label>
                <input
                  id="auth-signup-name"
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
                <label
                  htmlFor="auth-signup-email"
                  className="block text-xs font-medium text-[#522B14] mb-1.5"
                >
                  Email Address
                </label>
                <input
                  id="auth-signup-email"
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
                <label
                  htmlFor="auth-signup-phone"
                  className="block text-xs font-medium text-[#522B14] mb-1.5"
                >
                  Phone / WhatsApp (India)
                </label>
                <input
                  id="auth-signup-phone"
                  type="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                />
              </div>
              {requestedTrack === 'reseller' &&
                email.trim().toLowerCase() !== SUPER_ADMIN_EMAIL && (
                  <div>
                    <label
                      htmlFor="auth-signup-boutique"
                      className="block text-xs font-medium text-[#522B14] mb-1.5"
                    >
                      Store / Boutique Name (Optional — or add later)
                    </label>
                    <input
                      id="auth-signup-boutique"
                      type="text"
                      value={boutiqueName}
                      onChange={(e) => setBoutiqueName(e.target.value)}
                      placeholder="e.g. Ananya Royal Jewels"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                  </div>
                )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="auth-signup-password"
                    className="block text-xs font-medium text-[#522B14] mb-1.5"
                  >
                    Password (min. 8)
                  </label>
                  <div className="relative">
                    <input
                      id="auth-signup-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min. 8 chars"
                      className="w-full pl-3 pr-9 py-2.5 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#8C5A2B] hover:text-[#522B14] cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="auth-signup-confirm"
                    className="block text-xs font-medium text-[#522B14] mb-1.5"
                  >
                    Confirm Password
                  </label>
                  <input
                    id="auth-signup-confirm"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    className="w-full px-3 py-2.5 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                  />
                </div>
              </div>

              {email.trim().toLowerCase() === SUPER_ADMIN_EMAIL && (
                <div className="p-3.5 bg-[#FDF5F2] border border-[#B6824B] text-xs text-[#522B14] space-y-1">
                  <p className="font-medium flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#8C5A2B] shrink-0" aria-hidden="true" />
                    Super Admin Email Detected
                  </p>
                  <p className="text-[#6E4934] leading-relaxed">
                    Create your password above, then activate Owner Admin access in your profile or
                    the Owner Admin tab.
                  </p>
                </div>
              )}

              {feedback && feedback.type === 'error' && (
                <div
                  role="alert"
                  className="p-3 text-xs bg-[#FFF3F0] border border-[#D98E7C] text-[#7D2618] space-y-2"
                >
                  <p>{feedback.text}</p>
                  {showSwitchToSignIn && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('signin');
                        setFeedback(null);
                        setShowSwitchToSignIn(false);
                      }}
                      className="w-full min-h-[36px] px-3 py-1.5 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
                    >
                      Switch to Partner Login with {email.trim()}
                    </button>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] px-5 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {submitting
                  ? 'Creating account...'
                  : email.trim().toLowerCase() === SUPER_ADMIN_EMAIL
                    ? 'Create Super Admin Login'
                    : 'Create Partner Account'}
              </button>
            </form>
            </div>
          )}

          {/* RESET PASSWORD REQUEST */}
          {!user && mode === 'reset' && (
            <form onSubmit={handleResetRequest} className="space-y-4">
              <p className="text-xs text-[#6E4934] leading-relaxed">
                Enter your registered email address and we will send a secure password recovery
                link.
              </p>
              <div>
                <label
                  htmlFor="auth-reset-email"
                  className="block text-xs font-medium text-[#522B14] mb-1.5"
                >
                  Email Address
                </label>
                <input
                  id="auth-reset-email"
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
              <div className="p-4 bg-[#FDF5F2] border border-[#E4C8BC] space-y-2">
                <div className="flex items-center gap-2.5">
                  <User className="w-4 h-4 text-[#8C5A2B]" aria-hidden="true" />
                  <span className="text-sm font-medium text-[#522B14] break-all">
                    {user.email}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6E4934]">
                  <span className="font-medium text-[#522B14]">
                    {roles.length > 0
                      ? roles.map((r) => r.replace('_', ' ')).join(' · ')
                      : user.email?.toLowerCase() === SUPER_ADMIN_EMAIL
                        ? 'Super Admin setup pending'
                        : 'Partner account'}
                  </span>
                  {resellerStatus !== 'none' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Reseller: {resellerStatus}</span>
                    </>
                  )}
                  {supplierStatus !== 'none' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Wholesaler: {supplierStatus}</span>
                    </>
                  )}
                </div>
                {onNavigatePortal && (
                  <div className="pt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onNavigatePortal('reseller');
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#B6824B] text-[#522B14] hover:bg-[#F8EAE3] transition-colors cursor-pointer"
                    >
                      <Store className="w-3.5 h-3.5 text-[#8C5A2B]" aria-hidden="true" />
                      <span>Open Reseller Portal</span>
                    </button>
                    {user.email?.toLowerCase() === SUPER_ADMIN_EMAIL && isAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          onNavigatePortal('admin');
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Open Owner Admin</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <form onSubmit={handleSaveProfile} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="auth-profile-name"
                    className="block text-xs font-medium text-[#522B14] mb-1"
                  >
                    Full Name
                  </label>
                  <input
                    id="auth-profile-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="auth-profile-phone"
                    className="block text-xs font-medium text-[#522B14] mb-1"
                  >
                    Phone / WhatsApp
                  </label>
                  <input
                    id="auth-profile-phone"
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

              {/* Change Password Accordion */}
              <div className="pt-3 border-t border-[#EFE0D8]">
                <button
                  type="button"
                  onClick={() => {
                    setShowChangePassword((prev) => !prev);
                    setFeedback(null);
                  }}
                  className="text-xs font-medium text-[#8C5A2B] hover:text-[#522B14] underline cursor-pointer"
                >
                  {showChangePassword ? 'Cancel password change' : 'Change password'}
                </button>

                {showChangePassword && (
                  <form onSubmit={handleUpdatePassword} className="mt-3 space-y-3">
                    {!isSupabaseConfigured && (
                      <div>
                        <label
                          htmlFor="auth-current-pw"
                          className="block text-xs font-medium text-[#522B14] mb-1"
                        >
                          Current Password
                        </label>
                        <input
                          id="auth-current-pw"
                          type="password"
                          required
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                        />
                      </div>
                    )}
                    <div>
                      <label
                        htmlFor="auth-new-pw"
                        className="block text-xs font-medium text-[#522B14] mb-1"
                      >
                        New Password (min. 8 characters)
                      </label>
                      <input
                        id="auth-new-pw"
                        type="password"
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="auth-confirm-new-pw"
                        className="block text-xs font-medium text-[#522B14] mb-1"
                      >
                        Confirm New Password
                      </label>
                      <input
                        id="auth-confirm-new-pw"
                        type="password"
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full min-h-[40px] px-4 py-2 text-xs font-medium border border-[#8C5A2B] text-[#522B14] hover:bg-[#FDF5F2] cursor-pointer"
                    >
                      {submitting ? 'Updating...' : 'Update Password'}
                    </button>
                  </form>
                )}
              </div>

              {!isAdmin && user.email?.toLowerCase() === SUPER_ADMIN_EMAIL && (
                <div className="pt-4 border-t border-[#EFE0D8] space-y-2">
                  <p className="text-xs text-[#522B14] font-medium flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#8C5A2B]" aria-hidden="true" />
                    Activate Super Admin Access
                  </p>
                  <p className="text-[11px] text-[#78523B] leading-relaxed">
                    Your email matches the designated Super Admin ({SUPER_ADMIN_EMAIL}). Activate
                    one-time Owner Admin control below.
                  </p>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleClaimAdmin}
                    className="w-full min-h-[38px] px-4 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    Activate Super Admin
                  </button>
                </div>
              )}

              {isAdmin && (
                <div className="pt-3 border-t border-[#EFE0D8] flex items-center gap-2 text-xs text-[#284B26]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Verified Luxuraa Super Admin</span>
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
        </div>
      </div>
    </div>
  );
}
