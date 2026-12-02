import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type {Session, SupabaseClient, User} from '@supabase/supabase-js';
import {
  configureRuntimeSupabase,
  SUPER_ADMIN_EMAIL,
  supabase,
  type AccountTrack,
  type ApprovalState,
  type DatabaseRole,
  type UserProfileRecord,
} from '../lib/supabase';

export interface AuthUserIdentity {
  id: string;
  email?: string;
  created_at?: string;
}

interface SignUpInput {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  requestedTrack: AccountTrack;
  boutiqueName?: string;
}

interface ActionResult {
  ok: boolean;
  message: string;
  requiresEmailConfirmation?: boolean;
  needsEmailConfirmation?: boolean;
  emailExists?: boolean;
}

interface ServerAccountPayload {
  id: string;
  email: string;
  roles: DatabaseRole[];
  resellerStatus: ApprovalState;
  supplierStatus: ApprovalState;
  profile: UserProfileRecord | null;
}

interface AuthContextValue {
  user: User | AuthUserIdentity | null;
  session: Session | null;
  profile: UserProfileRecord | null;
  roles: DatabaseRole[];
  resellerStatus: ApprovalState;
  supplierStatus: ApprovalState;
  loading: boolean;
  isSupabaseConfigured: boolean;
  googleOAuthConfigured: boolean;
  isPasswordRecovery: boolean;
  schemaNotice: string | null;
  isAdmin: boolean;
  isFulfilmentStaff: boolean;
  isReseller: boolean;
  isSupplier: boolean;
  signIn: (email: string, password: string) => Promise<ActionResult>;
  signUp: (input: SignUpInput) => Promise<ActionResult>;
  signInWithGoogle: (requestedTrack?: AccountTrack) => Promise<ActionResult>;
  signOut: () => Promise<void>;
  resendConfirmationEmail: (email: string) => Promise<ActionResult>;
  requestPasswordReset: (email: string) => Promise<ActionResult>;
  updatePassword: (newPassword: string, currentPassword?: string) => Promise<ActionResult>;
  updateProfile: (input: {fullName: string; phone: string}) => Promise<ActionResult>;
  claimInitialAdmin: () => Promise<ActionResult>;
  getAccessToken: () => Promise<string | null>;
  refreshAccount: () => Promise<void>;
  clearPasswordRecovery: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function normalizeApprovalState(value: unknown): ApprovalState {
  if (value === 'pending' || value === 'pending_approval' || value === 'pending_verification') {
    return 'pending';
  }
  if (value === 'approved' || value === 'active') {
    return 'approved';
  }
  if (value === 'paused' || value === 'rejected') {
    return value;
  }
  return 'none';
}

function filterValidRoles(rawRoles: unknown): DatabaseRole[] {
  if (!Array.isArray(rawRoles)) return [];
  return rawRoles.filter(
    (r): r is DatabaseRole =>
      r === 'customer' ||
      r === 'reseller' ||
      r === 'supplier' ||
      r === 'admin' ||
      r === 'fulfilment_staff'
  );
}

export function AuthProvider({children}: {children: ReactNode}) {
  const [supabaseClient, setSupabaseClient] = useState<SupabaseClient | null>(() => supabase);
  const supabaseConfigured = Boolean(supabaseClient);
  const [session, setSession] = useState<Session | null>(null);
  const [serverToken, setServerToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | AuthUserIdentity | null>(null);
  const [profile, setProfile] = useState<UserProfileRecord | null>(null);
  const [roles, setRoles] = useState<DatabaseRole[]>([]);
  const [resellerStatus, setResellerStatus] = useState<ApprovalState>('none');
  const [supplierStatus, setSupplierStatus] = useState<ApprovalState>('none');
  const [loading, setLoading] = useState<boolean>(true);
  const [googleOAuthConfigured, setGoogleOAuthConfigured] = useState<boolean>(() =>
    Boolean(supabase)
  );
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(false);
  const [schemaNotice, setSchemaNotice] = useState<string | null>(null);

  useEffect(() => {
    if (supabaseClient) {
      setGoogleOAuthConfigured(true);
      return;
    }
    let active = true;
    fetch('/api/auth/google/status')
      .then((res) => res.json())
      .then(
        (data: {
          configured?: boolean;
          supabaseUrl?: string | null;
          supabaseAnonKey?: string | null;
        }) => {
          if (!active) return;
          const runtimeClient = configureRuntimeSupabase(
            data?.supabaseUrl,
            data?.supabaseAnonKey
          );
          if (runtimeClient) {
            setSupabaseClient(runtimeClient);
            setGoogleOAuthConfigured(true);
            return;
          }
          setGoogleOAuthConfigured(Boolean(data?.configured));
          setLoading(false);
        }
      )
      .catch(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [supabaseClient]);

  const resetAccountData = useCallback(() => {
    setServerToken(null);
    setUser(null);
    setSession(null);
    setProfile(null);
    setRoles([]);
    setResellerStatus('none');
    setSupplierStatus('none');
    setSchemaNotice(null);
  }, []);

  const applyServerAccount = useCallback((account: ServerAccountPayload) => {
    setUser({
      id: account.id,
      email: account.email,
      created_at: account.profile?.created_at,
    });
    setProfile(account.profile);
    setRoles(filterValidRoles(account.roles));
    setResellerStatus(normalizeApprovalState(account.resellerStatus));
    setSupplierStatus(normalizeApprovalState(account.supplierStatus));
    setSchemaNotice(null);
  }, []);

  const loadAccountData = useCallback(
    async (activeUser: User | null) => {
      if (!supabaseClient || !activeUser) {
        resetAccountData();
        return;
      }

      try {
        const [profileRes, rolesRes, resellerRes, supplierRes] = await Promise.all([
          supabaseClient
            .from('profiles')
            .select('id, email, full_name, phone, avatar_url, is_active, created_at, updated_at')
            .eq('id', activeUser.id)
            .maybeSingle(),
          supabaseClient.from('user_roles').select('role').eq('user_id', activeUser.id),
          supabaseClient
            .from('reseller_profiles')
            .select('approval_status')
            .eq('user_id', activeUser.id)
            .maybeSingle(),
          supabaseClient
            .from('supplier_profiles')
            .select('verification_status')
            .eq('user_id', activeUser.id)
            .maybeSingle(),
        ]);

        const anyMissingRelation = [profileRes, rolesRes, resellerRes, supplierRes].some(
          (res) =>
            res.error &&
            (res.error.code === '42P01' ||
              res.error.message.toLowerCase().includes('does not exist') ||
              res.error.message.toLowerCase().includes('could not find the table'))
        );

        if (anyMissingRelation) {
          setSchemaNotice(
            'Signed in via Supabase Auth, but Luxuraa database migrations have not been applied yet.'
          );
          setProfile({
            id: activeUser.id,
            email: activeUser.email ?? '',
            full_name:
              typeof activeUser.user_metadata?.full_name === 'string'
                ? activeUser.user_metadata.full_name
                : null,
            phone:
              typeof activeUser.user_metadata?.phone === 'string'
                ? activeUser.user_metadata.phone
                : null,
            avatar_url: null,
            is_active: true,
            created_at: activeUser.created_at,
            updated_at: activeUser.created_at,
          });
          setRoles(['customer']);
          setResellerStatus('none');
          setSupplierStatus('none');
          return;
        }

        setSchemaNotice(null);

        if (profileRes.data) {
          setProfile(profileRes.data as UserProfileRecord);
        } else {
          setProfile({
            id: activeUser.id,
            email: activeUser.email ?? '',
            full_name:
              typeof activeUser.user_metadata?.full_name === 'string'
                ? activeUser.user_metadata.full_name
                : null,
            phone:
              typeof activeUser.user_metadata?.phone === 'string'
                ? activeUser.user_metadata.phone
                : null,
            avatar_url: null,
            is_active: true,
            created_at: activeUser.created_at,
            updated_at: activeUser.created_at,
          });
        }

        const fetchedRoles = Array.isArray(rolesRes.data)
          ? filterValidRoles(rolesRes.data.map((row: {role: string}) => row.role))
          : ([] as DatabaseRole[]);

        setRoles(fetchedRoles);
        setResellerStatus(normalizeApprovalState(resellerRes.data?.approval_status));
        setSupplierStatus(normalizeApprovalState(supplierRes.data?.verification_status));
      } catch {
        setSchemaNotice(
          'Unable to verify profile details right now. Please try refreshing your session.'
        );
      }
    },
    [resetAccountData, supabaseClient]
  );

  useEffect(() => {
    if (!supabaseClient) {
      return;
    }

    let isMounted = true;
    setLoading(true);

    supabaseClient.auth
      .getSession()
      .then(async ({data}) => {
        if (!isMounted) return;
        const currentSession = data.session ?? null;
        setSession(currentSession);
        setUser(currentSession?.user ?? null);
        if (currentSession?.user) {
          await loadAccountData(currentSession.user);
        }
        if (
          window.location.pathname.replace(/\/+$/, '') === '/auth/supabase-callback' &&
          !window.opener
        ) {
          window.history.replaceState({}, document.title, '/');
        }
        if (isMounted) setLoading(false);
      })
      .catch(() => {
        if (isMounted) setLoading(false);
      });

    const {data: listener} = supabaseClient.auth.onAuthStateChange((event, nextSession) => {
      if (!isMounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }
      setSession(nextSession ?? null);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        let pendingTrack: string | null = null;
        try {
          pendingTrack = sessionStorage.getItem('luxuraa_pending_oauth_track');
          if (pendingTrack) {
            sessionStorage.removeItem('luxuraa_pending_oauth_track');
          }
        } catch {
          pendingTrack = null;
        }
        if (
          pendingTrack &&
          nextSession.access_token &&
          nextSession.user.email &&
          nextSession.user.email.trim().toLowerCase() !== SUPER_ADMIN_EMAIL
        ) {
          const safeTrack: AccountTrack = pendingTrack === 'supplier' ? 'supplier' : 'reseller';
          void fetch('/api/auth/register-intent', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${nextSession.access_token}`,
            },
            body: JSON.stringify({requestedTrack: safeTrack}),
          }).catch(() => undefined);
        }
        void loadAccountData(nextSession.user);
      } else {
        resetAccountData();
      }
    });

    return () => {
      isMounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadAccountData, resetAccountData, supabaseClient]);

  const refreshAccount = useCallback(async () => {
    if (supabaseClient) {
      const {data} = await supabaseClient.auth.getUser();
      setUser(data.user ?? null);
      if (data.user) {
        await loadAccountData(data.user);
      }
      return;
    }

    if (!serverToken) return;
    try {
      const response = await fetch('/api/auth/me', {
        headers: {Authorization: `Bearer ${serverToken}`},
      });
      if (!response.ok) return;
      const payload = (await response.json()) as ServerAccountPayload;
      applyServerAccount(payload);
    } catch {
      // Ignore transient network errors during manual refresh
    }
  }, [applyServerAccount, loadAccountData, serverToken, supabaseClient]);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    if (supabaseClient) {
      const {data} = await supabaseClient.auth.getSession();
      const currentSession = data.session;
      if (!currentSession) {
        return session?.access_token ?? null;
      }
      const expiresAtMs = (currentSession.expires_at ?? 0) * 1000;
      if (expiresAtMs > 0 && expiresAtMs - Date.now() < 60_000) {
        const refreshed = await supabaseClient.auth.refreshSession();
        if (refreshed.data.session?.access_token) {
          return refreshed.data.session.access_token;
        }
      }
      return currentSession.access_token;
    }
    return serverToken;
  }, [serverToken, session?.access_token, supabaseClient]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<ActionResult> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !password) {
        return {ok: false, message: 'Please enter both your email address and password.'};
      }

      if (!supabaseClient) {
        try {
          const response = await fetch('/api/auth/login', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({email: cleanEmail, password}),
          });
          const payload = (await response.json().catch(() => ({}))) as {
            ok?: boolean;
            token?: string;
            account?: ServerAccountPayload;
            message?: string;
            error?: string;
          };
          if (!response.ok || !payload.token || !payload.account) {
            return {
              ok: false,
              message: payload.error || 'Invalid email address or password.',
            };
          }
          setServerToken(payload.token);
          applyServerAccount(payload.account);
          return {ok: true, message: payload.message || 'Signed in to Luxuraa.'};
        } catch {
          return {ok: false, message: 'Unable to reach the Luxuraa authentication server.'};
        }
      }

      const {data: signInData, error} = await supabaseClient.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error) {
        const lower = error.message.toLowerCase();
        if (lower.includes('email not confirmed')) {
          return {
            ok: false,
            needsEmailConfirmation: true,
            message:
              'Your email address has not been confirmed yet. Click "Resend Verification Email" below or continue with Google.',
          };
        }
        return {ok: false, message: error.message};
      }

      if (signInData.session) {
        setSession(signInData.session);
      }
      if (signInData.user) {
        setUser(signInData.user);
        await loadAccountData(signInData.user);
      }

      return {ok: true, message: 'Signed in to Luxuraa.'};
    },
    [applyServerAccount, loadAccountData, supabaseClient]
  );

  const signUp = useCallback(
    async ({
      email,
      password,
      fullName,
      phone,
      requestedTrack,
      boutiqueName,
    }: SignUpInput): Promise<ActionResult> => {
      const cleanEmail = email.trim().toLowerCase();
      const cleanName = fullName.trim();
      const cleanPhone = (phone ?? '').trim();
      const cleanBoutique = (boutiqueName ?? '').trim();

      if (!cleanEmail || !cleanName) {
        return {ok: false, message: 'Please provide your full name and email address.'};
      }
      if (password.length < 8) {
        return {ok: false, message: 'Password must be at least 8 characters long.'};
      }

      // Strictly whitelist partner self-registration tracks; admin role can never be requested from UI.
      const safeTrack: AccountTrack = requestedTrack === 'supplier' ? 'supplier' : 'reseller';
      const isBootstrapEmail = cleanEmail === SUPER_ADMIN_EMAIL;

      if (!supabaseClient || !isBootstrapEmail) {
        try {
          const response = await fetch('/api/auth/signup', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              email: cleanEmail,
              password,
              fullName: cleanName,
              phone: cleanPhone || undefined,
              requestedTrack: safeTrack,
              boutiqueName: cleanBoutique || undefined,
            }),
          });
          const payload = (await response.json().catch(() => ({}))) as {
            ok?: boolean;
            code?: string;
            useSupabasePasswordLogin?: boolean;
            useClientSignUp?: boolean;
            token?: string;
            account?: ServerAccountPayload;
            message?: string;
            error?: string;
          };

          if (supabaseClient && response.ok && payload.useSupabasePasswordLogin) {
            const {data: loginData, error: loginErr} = await supabaseClient.auth.signInWithPassword({
              email: cleanEmail,
              password,
            });
            if (loginErr) {
              return {
                ok: false,
                message:
                  loginErr.message ||
                  'Account created, please sign in with your email and password.',
              };
            }
            if (loginData.session) {
              setSession(loginData.session);
            }
            if (loginData.user) {
              setUser(loginData.user);
              await loadAccountData(loginData.user);
            }
            return {
              ok: true,
              requiresEmailConfirmation: false,
              message:
                safeTrack === 'reseller'
                  ? 'Reseller account created and signed in!'
                  : 'Wholesaler account created and signed in!',
            };
          }

          if (!payload.useClientSignUp) {
            if (!response.ok || !payload.token || !payload.account) {
              return {
                ok: false,
                emailExists: response.status === 409 || payload.code === 'email_exists',
                message: payload.error || 'Could not create your account.',
              };
            }
            setServerToken(payload.token);
            applyServerAccount(payload.account);
            return {
              ok: true,
              requiresEmailConfirmation: false,
              message:
                payload.message ||
                (isBootstrapEmail
                  ? 'Account created for Super Admin email. Click "Activate Super Admin" to unlock Owner Admin access.'
                  : 'Partner account created! You can now open and set up your store.'),
            };
          }
        } catch {
          if (!supabaseClient) {
            return {ok: false, message: 'Unable to reach the Luxuraa registration server.'};
          }
          // Fall through to Supabase client signup if backend request failed unexpectedly
        }
      }

      if (!supabaseClient) {
        return {ok: false, message: 'Unable to reach the Luxuraa registration server.'};
      }

      const {data, error} = await supabaseClient.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          emailRedirectTo: window.location.origin,
          data: {
            full_name: cleanName,
            phone: cleanPhone || null,
            requested_track: safeTrack,
          },
        },
      });

      if (error) {
        return {ok: false, message: error.message};
      }

      // If immediate session exists for a partner track, inform backend safely.
      if (data.session?.access_token && !isBootstrapEmail) {
        try {
          await fetch('/api/auth/register-intent', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${data.session.access_token}`,
            },
            body: JSON.stringify({
              requestedTrack: safeTrack,
              fullName: cleanName,
              phone: cleanPhone || undefined,
            }),
          });
        } catch {
          // Non-fatal; database trigger still ensures baseline profile exists.
        }
        await loadAccountData(data.user ?? null);
      }

      const requiresEmailConfirmation = !data.session;
      return {
        ok: true,
        requiresEmailConfirmation,
        message: requiresEmailConfirmation
          ? 'Account created. Please check your email inbox to confirm your address before signing in.'
          : isBootstrapEmail
            ? 'Account created for Super Admin email. Activate Owner Admin access from your Account or Owner Admin tab.'
            : 'Partner account created and signed in!',
      };
    },
    [applyServerAccount, loadAccountData, supabaseClient]
  );

  const resendConfirmationEmail = useCallback(
    async (email: string): Promise<ActionResult> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail) {
        return {ok: false, message: 'Enter your email address first.'};
      }
      if (!supabaseClient) {
        return {ok: false, message: 'Email confirmation is not required for your account.'};
      }
      const {error} = await supabaseClient.auth.resend({
        type: 'signup',
        email: cleanEmail,
        options: {emailRedirectTo: window.location.origin},
      });
      if (error) {
        return {ok: false, message: error.message};
      }
      return {
        ok: true,
        message: 'Verification email sent! Please check your inbox and spam folder.',
      };
    },
    [supabaseClient]
  );

  const signOut = useCallback(async () => {
    if (supabaseClient) {
      await supabaseClient.auth.signOut();
    } else if (serverToken) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: {Authorization: `Bearer ${serverToken}`},
        });
      } catch {
        // Clear client session state even if network request fails
      }
    }
    setIsPasswordRecovery(false);
    resetAccountData();
  }, [resetAccountData, serverToken, supabaseClient]);

  const requestPasswordReset = useCallback(
    async (email: string): Promise<ActionResult> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail) {
        return {ok: false, message: 'Enter your registered email address.'};
      }

      if (!supabaseClient) {
        return {
          ok: false,
          message:
            'Email password recovery links activate once Supabase email SMTP is configured. Sign in with your password or create a new account.',
        };
      }

      const {error} = await supabaseClient.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: window.location.origin,
      });

      if (error) {
        return {ok: false, message: error.message};
      }

      return {
        ok: true,
        message: 'Password reset link sent. Please check your email inbox.',
      };
    },
    [supabaseClient]
  );

  const updatePassword = useCallback(
    async (newPassword: string, currentPassword?: string): Promise<ActionResult> => {
      if (newPassword.length < 8) {
        return {ok: false, message: 'New password must be at least 8 characters long.'};
      }

      if (!supabaseClient) {
        if (!serverToken) {
          return {ok: false, message: 'Please sign in first to update your password.'};
        }
        try {
          const response = await fetch('/api/auth/password', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${serverToken}`,
            },
            body: JSON.stringify({
              currentPassword: currentPassword || '',
              newPassword,
            }),
          });
          const payload = (await response.json().catch(() => ({}))) as {
            message?: string;
            error?: string;
          };
          if (!response.ok) {
            return {ok: false, message: payload.error || 'Could not update password.'};
          }
          return {ok: true, message: payload.message || 'Your password has been updated.'};
        } catch {
          return {ok: false, message: 'Unable to reach the Luxuraa server.'};
        }
      }

      const {error} = await supabaseClient.auth.updateUser({password: newPassword});
      if (error) {
        return {ok: false, message: error.message};
      }

      setIsPasswordRecovery(false);
      return {ok: true, message: 'Your password has been updated.'};
    },
    [serverToken, supabaseClient]
  );

  const updateProfile = useCallback(
    async ({fullName, phone}: {fullName: string; phone: string}): Promise<ActionResult> => {
      if (!user) {
        return {ok: false, message: 'Please sign in first to update your profile.'};
      }

      const cleanName = fullName.trim();
      const cleanPhone = phone.trim();
      if (!cleanName) {
        return {ok: false, message: 'Full name cannot be empty.'};
      }

      if (!supabaseClient) {
        if (!serverToken) {
          return {ok: false, message: 'Session expired. Please sign in again.'};
        }
        try {
          const response = await fetch('/api/auth/profile', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${serverToken}`,
            },
            body: JSON.stringify({fullName: cleanName, phone: cleanPhone}),
          });
          const payload = (await response.json().catch(() => ({}))) as {
            account?: ServerAccountPayload;
            message?: string;
            error?: string;
          };
          if (!response.ok || !payload.account) {
            return {ok: false, message: payload.error || 'Could not save profile.'};
          }
          applyServerAccount(payload.account);
          return {ok: true, message: payload.message || 'Profile saved.'};
        } catch {
          return {ok: false, message: 'Unable to reach the Luxuraa server.'};
        }
      }

      const {error: dbError} = await supabaseClient
        .from('profiles')
        .update({
          full_name: cleanName,
          phone: cleanPhone || null,
        })
        .eq('id', user.id);

      if (dbError) {
        return {ok: false, message: dbError.message};
      }

      await supabaseClient.auth.updateUser({
        data: {full_name: cleanName, phone: cleanPhone || null},
      });

      await loadAccountData(user as User);
      return {ok: true, message: 'Profile saved.'};
    },
    [applyServerAccount, loadAccountData, serverToken, supabaseClient, user]
  );

  const claimInitialAdmin = useCallback(async (): Promise<ActionResult> => {
    const token = supabaseClient ? session?.access_token : serverToken;
    if (!token) {
      return {ok: false, message: 'Sign in with your owner email first.'};
    }

    try {
      const response = await fetch('/api/auth/bootstrap-admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const payload = (await response.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };

      if (!response.ok) {
        return {
          ok: false,
          message:
            payload.error ||
            payload.message ||
            'Admin verification was declined by the server.',
        };
      }

      await refreshAccount();
      return {
        ok: true,
        message: payload.message || 'Owner Admin access activated.',
      };
    } catch {
      return {
        ok: false,
        message: 'Could not reach the Luxuraa backend to verify admin bootstrap.',
      };
    }
  }, [refreshAccount, serverToken, session, supabaseClient]);

  const signInWithGoogle = useCallback(
    async (requestedTrack: AccountTrack = 'reseller'): Promise<ActionResult> => {
      const safeTrack: AccountTrack = requestedTrack === 'supplier' ? 'supplier' : 'reseller';
      const activeSupabase = supabaseClient;

      if (activeSupabase) {
        const isInIframe = (() => {
          try {
            return window.self !== window.top;
          } catch {
            return true;
          }
        })();

        const popup = window.open(
          'about:blank',
          'luxuraa_google_oauth',
          'width=520,height=660,resizable=yes,scrollbars=yes'
        );

        if (!popup) {
          if (!isInIframe) {
            try {
              sessionStorage.setItem('luxuraa_pending_oauth_track', safeTrack);
            } catch {
              // Ignore storage restrictions
            }
            const {error: redirectError} = await activeSupabase.auth.signInWithOAuth({
              provider: 'google',
              options: {
                redirectTo: window.location.origin,
                queryParams: {prompt: 'select_account'},
              },
            });
            if (redirectError) {
              return {ok: false, message: redirectError.message};
            }
            return {ok: true, message: 'Redirecting to Google Sign-In...'};
          }
          return {
            ok: false,
            message: 'Popup was blocked by your browser. Please allow popups or sign up with email below.',
          };
        }

        const {data, error} = await activeSupabase.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: `${window.location.origin}/auth/supabase-callback`,
            skipBrowserRedirect: true,
            queryParams: {prompt: 'select_account'},
          },
        });

        if (error || !data?.url) {
          popup.close();
          return {
            ok: false,
            message:
              error?.message ||
              'Google OAuth is not enabled in your Supabase Auth provider settings yet.',
          };
        }

        popup.location.replace(data.url);

        return new Promise<ActionResult>((resolve) => {
          let settled = false;
          const finish = (res: ActionResult) => {
            if (settled) return;
            settled = true;
            window.removeEventListener('message', onMessage);
            window.clearInterval(pollTimer);
            resolve(res);
          };

          const pollTimer = window.setInterval(() => {
            try {
              if (popup.closed) {
                finish({ok: false, message: 'Google sign-in window was closed before completing.'});
              }
            } catch {
              // Ignore cross-origin checks while navigating
            }
          }, 400);

          const onMessage = async (event: MessageEvent) => {
            const validOrigin =
              event.origin === window.location.origin ||
              event.origin === 'https://www.luxuraa.in' ||
              event.origin === 'https://luxuraa.in';
            if (!validOrigin) return;
            if (event.data?.type !== 'LUXURAA_SUPABASE_OAUTH_RESULT') return;

            try {
              const searchParams = new URLSearchParams(String(event.data.search || ''));
              const hashParams = new URLSearchParams(
                String(event.data.hash || '').replace(/^#/, '')
              );
              const oauthErr =
                searchParams.get('error_description') ||
                searchParams.get('error') ||
                hashParams.get('error_description') ||
                hashParams.get('error');

              if (oauthErr) {
                finish({ok: false, message: oauthErr});
                return;
              }

              const authCode = searchParams.get('code');
              const accessToken = hashParams.get('access_token');
              const refreshToken = hashParams.get('refresh_token');

              let activeToken: string | undefined;
              let activeUser: User | null = null;

              if (authCode) {
                const exchanged = await activeSupabase.auth.exchangeCodeForSession(authCode);
                if (exchanged.error) {
                  finish({ok: false, message: exchanged.error.message});
                  return;
                }
                activeToken = exchanged.data.session?.access_token;
                activeUser = exchanged.data.user ?? null;
              } else if (accessToken && refreshToken) {
                const setRes = await activeSupabase.auth.setSession({
                  access_token: accessToken,
                  refresh_token: refreshToken,
                });
                if (setRes.error) {
                  finish({ok: false, message: setRes.error.message});
                  return;
                }
                activeToken = setRes.data.session?.access_token;
                activeUser = setRes.data.user ?? null;
              } else {
                finish({ok: false, message: 'Google authentication did not return a session.'});
                return;
              }

              if (
                activeToken &&
                activeUser?.email &&
                activeUser.email.trim().toLowerCase() !== SUPER_ADMIN_EMAIL
              ) {
                try {
                  await fetch('/api/auth/register-intent', {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${activeToken}`,
                    },
                    body: JSON.stringify({requestedTrack: safeTrack}),
                  });
                } catch {
                  // Non-fatal
                }
              }

              if (activeUser) {
                await loadAccountData(activeUser);
              }
              finish({ok: true, message: 'Signed in with Google.'});
            } catch {
              finish({ok: false, message: 'Failed to complete Google sign-in session.'});
            }
          };

          window.addEventListener('message', onMessage);
        });
      }

      if (!googleOAuthConfigured) {
        return {
          ok: false,
          message:
            'Google Sign-In needs GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in AI Studio Secrets (or Supabase Google Auth). You can use Partner Email Login / Sign Up right below right now.',
        };
      }

      const popup = window.open(
        'about:blank',
        'luxuraa_google_oauth',
        'width=520,height=660,resizable=yes,scrollbars=yes'
      );
      if (!popup) {
        return {
          ok: false,
          message: 'Popup was blocked by your browser. Please allow popups for Google sign-in.',
        };
      }

      try {
        const urlRes = await fetch(`/api/auth/google/url?track=${encodeURIComponent(safeTrack)}`);
        const urlPayload = (await urlRes.json().catch(() => ({}))) as {
          url?: string;
          error?: string;
        };

        if (!urlRes.ok || !urlPayload.url) {
          popup.close();
          return {
            ok: false,
            message: urlPayload.error || 'Google OAuth is not available right now.',
          };
        }

        popup.location.replace(urlPayload.url);

        return await new Promise<ActionResult>((resolve) => {
          let settled = false;
          const finish = (res: ActionResult) => {
            if (settled) return;
            settled = true;
            window.removeEventListener('message', onMessage);
            window.clearInterval(pollTimer);
            resolve(res);
          };

          const pollTimer = window.setInterval(() => {
            if (popup.closed) {
              finish({ok: false, message: 'Google sign-in window was closed before completing.'});
            }
          }, 400);

          const onMessage = async (event: MessageEvent) => {
            const origin = event.origin;
            const validOrigin =
              origin === window.location.origin ||
              origin === 'https://www.luxuraa.in' ||
              origin === 'https://luxuraa.in' ||
              origin.endsWith('.run.app') ||
              origin.includes('localhost');
            if (!validOrigin) return;

            if (event.data?.type === 'LUXURAA_GOOGLE_AUTH_ERROR') {
              finish({
                ok: false,
                message: String(event.data.error || 'Google sign-in failed.'),
              });
              return;
            }

            if (event.data?.type !== 'LUXURAA_GOOGLE_AUTH_CODE' || !event.data.code) {
              return;
            }

            try {
              const exRes = await fetch('/api/auth/google/exchange', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({code: String(event.data.code)}),
              });
              const exPayload = (await exRes.json().catch(() => ({}))) as {
                ok?: boolean;
                token?: string;
                account?: ServerAccountPayload;
                message?: string;
                error?: string;
              };
              if (!exRes.ok || !exPayload.token || !exPayload.account) {
                finish({
                  ok: false,
                  message: exPayload.error || 'Unable to verify Google login session.',
                });
                return;
              }
              setServerToken(exPayload.token);
              applyServerAccount(exPayload.account);
              finish({ok: true, message: exPayload.message || 'Signed in with Google.'});
            } catch {
              finish({ok: false, message: 'Unable to reach Luxuraa server after Google sign-in.'});
            }
          };

          window.addEventListener('message', onMessage);
        });
      } catch {
        popup.close();
        return {ok: false, message: 'Unable to reach the Luxuraa Google sign-in endpoint.'};
      }
    },
    [applyServerAccount, googleOAuthConfigured, loadAccountData, supabaseClient]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      session,
      profile,
      roles,
      resellerStatus,
      supplierStatus,
      loading,
      isSupabaseConfigured: supabaseConfigured,
      googleOAuthConfigured,
      isPasswordRecovery,
      schemaNotice,
      isAdmin: roles.includes('admin'),
      isFulfilmentStaff: roles.includes('fulfilment_staff'),
      isReseller: roles.includes('reseller'),
      isSupplier: roles.includes('supplier'),
      signIn,
      signUp,
      signInWithGoogle,
      signOut,
      resendConfirmationEmail,
      requestPasswordReset,
      updatePassword,
      updateProfile,
      claimInitialAdmin,
      getAccessToken,
      refreshAccount,
      clearPasswordRecovery: () => setIsPasswordRecovery(false),
    }),
    [
      claimInitialAdmin,
      getAccessToken,
      googleOAuthConfigured,
      isPasswordRecovery,
      loading,
      profile,
      refreshAccount,
      requestPasswordReset,
      resendConfirmationEmail,
      resellerStatus,
      roles,
      schemaNotice,
      session,
      signIn,
      signInWithGoogle,
      signOut,
      signUp,
      supabaseConfigured,
      supplierStatus,
      updatePassword,
      updateProfile,
      user,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
