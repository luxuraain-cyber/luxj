import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type {Session, User} from '@supabase/supabase-js';
import {
  isSupabaseConfigured,
  supabase,
  type AccountTrack,
  type ApprovalState,
  type DatabaseRole,
  type UserProfileRecord,
} from '../lib/supabase';

interface SignUpInput {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  requestedTrack: AccountTrack;
}

interface ActionResult {
  ok: boolean;
  message: string;
  requiresEmailConfirmation?: boolean;
}

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: UserProfileRecord | null;
  roles: DatabaseRole[];
  resellerStatus: ApprovalState;
  supplierStatus: ApprovalState;
  loading: boolean;
  isSupabaseConfigured: boolean;
  isPasswordRecovery: boolean;
  schemaNotice: string | null;
  isAdmin: boolean;
  isFulfilmentStaff: boolean;
  isReseller: boolean;
  isSupplier: boolean;
  signIn: (email: string, password: string) => Promise<ActionResult>;
  signUp: (input: SignUpInput) => Promise<ActionResult>;
  signOut: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<ActionResult>;
  updatePassword: (newPassword: string) => Promise<ActionResult>;
  updateProfile: (input: {fullName: string; phone: string}) => Promise<ActionResult>;
  claimInitialAdmin: () => Promise<ActionResult>;
  refreshAccount: () => Promise<void>;
  clearPasswordRecovery: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function normalizeApprovalState(value: unknown): ApprovalState {
  if (
    value === 'pending' ||
    value === 'approved' ||
    value === 'paused' ||
    value === 'rejected'
  ) {
    return value;
  }
  return 'none';
}

export function AuthProvider({children}: {children: ReactNode}) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfileRecord | null>(null);
  const [roles, setRoles] = useState<DatabaseRole[]>([]);
  const [resellerStatus, setResellerStatus] = useState<ApprovalState>('none');
  const [supplierStatus, setSupplierStatus] = useState<ApprovalState>('none');
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(false);
  const [schemaNotice, setSchemaNotice] = useState<string | null>(null);

  const resetAccountData = useCallback(() => {
    setProfile(null);
    setRoles([]);
    setResellerStatus('none');
    setSupplierStatus('none');
    setSchemaNotice(null);
  }, []);

  const loadAccountData = useCallback(
    async (activeUser: User | null) => {
      if (!supabase || !activeUser) {
        resetAccountData();
        return;
      }

      try {
        const [profileRes, rolesRes, resellerRes, supplierRes] = await Promise.all([
          supabase
            .from('profiles')
            .select('id, email, full_name, phone, avatar_url, is_active, created_at, updated_at')
            .eq('id', activeUser.id)
            .maybeSingle(),
          supabase.from('user_roles').select('role').eq('user_id', activeUser.id),
          supabase
            .from('reseller_profiles')
            .select('approval_status')
            .eq('user_id', activeUser.id)
            .maybeSingle(),
          supabase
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
          ? (rolesRes.data
              .map((row: {role: string}) => row.role)
              .filter(
                (r): r is DatabaseRole =>
                  r === 'customer' ||
                  r === 'reseller' ||
                  r === 'supplier' ||
                  r === 'admin' ||
                  r === 'fulfilment_staff'
              ))
          : [];

        setRoles(fetchedRoles.length > 0 ? fetchedRoles : ['customer']);
        setResellerStatus(normalizeApprovalState(resellerRes.data?.approval_status));
        setSupplierStatus(normalizeApprovalState(supplierRes.data?.verification_status));
      } catch {
        setSchemaNotice(
          'Unable to verify profile details right now. Please try refreshing your session.'
        );
      }
    },
    [resetAccountData]
  );

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let isMounted = true;

    supabase.auth
      .getSession()
      .then(async ({data}) => {
        if (!isMounted) return;
        const currentSession = data.session ?? null;
        setSession(currentSession);
        setUser(currentSession?.user ?? null);
        await loadAccountData(currentSession?.user ?? null);
        if (isMounted) setLoading(false);
      })
      .catch(() => {
        if (isMounted) setLoading(false);
      });

    const {data: listener} = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!isMounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }
      setSession(nextSession ?? null);
      setUser(nextSession?.user ?? null);
      void loadAccountData(nextSession?.user ?? null);
    });

    return () => {
      isMounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadAccountData]);

  const refreshAccount = useCallback(async () => {
    if (!supabase) return;
    const {data} = await supabase.auth.getUser();
    setUser(data.user ?? null);
    await loadAccountData(data.user ?? null);
  }, [loadAccountData]);

  const signIn = useCallback(async (email: string, password: string): Promise<ActionResult> => {
    if (!supabase) {
      return {
        ok: false,
        message: 'Supabase authentication is not configured in this environment yet.',
      };
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      return {ok: false, message: 'Please enter both your email address and password.'};
    }

    const {error} = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error) {
      return {ok: false, message: error.message};
    }

    return {ok: true, message: 'Signed in to Luxuraa.'};
  }, []);

  const signUp = useCallback(
    async ({
      email,
      password,
      fullName,
      phone,
      requestedTrack,
    }: SignUpInput): Promise<ActionResult> => {
      if (!supabase) {
        return {
          ok: false,
          message: 'Supabase authentication is not configured in this environment yet.',
        };
      }

      const cleanEmail = email.trim().toLowerCase();
      const cleanName = fullName.trim();
      const cleanPhone = (phone ?? '').trim();

      if (!cleanEmail || !cleanName) {
        return {ok: false, message: 'Please provide your full name and email address.'};
      }
      if (password.length < 8) {
        return {ok: false, message: 'Password must be at least 8 characters long.'};
      }

      // Strictly whitelist self-registration tracks; admin role can never be requested from UI.
      const safeTrack: AccountTrack =
        requestedTrack === 'reseller' || requestedTrack === 'supplier'
          ? requestedTrack
          : 'customer';

      const {data, error} = await supabase.auth.signUp({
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

      // If immediate session exists and user selected reseller/supplier, inform backend safely.
      if (data.session?.access_token && safeTrack !== 'customer') {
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
          // Non-fatal in Phase 1; database trigger still ensures baseline customer profile exists.
        }
        await loadAccountData(data.user ?? null);
      }

      const requiresEmailConfirmation = !data.session;
      return {
        ok: true,
        requiresEmailConfirmation,
        message: requiresEmailConfirmation
          ? 'Account created. Please check your email inbox to confirm your address before signing in.'
          : safeTrack === 'customer'
            ? 'Welcome to Luxuraa. Your account is active.'
            : 'Account created. Partner portal access unlocks once approved by Luxuraa Admin.',
      };
    },
    [loadAccountData]
  );

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setIsPasswordRecovery(false);
    resetAccountData();
  }, [resetAccountData]);

  const requestPasswordReset = useCallback(async (email: string): Promise<ActionResult> => {
    if (!supabase) {
      return {
        ok: false,
        message: 'Supabase authentication is not configured in this environment yet.',
      };
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      return {ok: false, message: 'Enter your registered email address.'};
    }

    const {error} = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: window.location.origin,
    });

    if (error) {
      return {ok: false, message: error.message};
    }

    return {
      ok: true,
      message: 'Password reset link sent. Please check your email inbox.',
    };
  }, []);

  const updatePassword = useCallback(async (newPassword: string): Promise<ActionResult> => {
    if (!supabase) {
      return {
        ok: false,
        message: 'Supabase authentication is not configured in this environment yet.',
      };
    }

    if (newPassword.length < 8) {
      return {ok: false, message: 'New password must be at least 8 characters long.'};
    }

    const {error} = await supabase.auth.updateUser({password: newPassword});
    if (error) {
      return {ok: false, message: error.message};
    }

    setIsPasswordRecovery(false);
    return {ok: true, message: 'Your password has been updated.'};
  }, []);

  const updateProfile = useCallback(
    async ({fullName, phone}: {fullName: string; phone: string}): Promise<ActionResult> => {
      if (!supabase || !user) {
        return {ok: false, message: 'Please sign in first to update your profile.'};
      }

      const cleanName = fullName.trim();
      const cleanPhone = phone.trim();
      if (!cleanName) {
        return {ok: false, message: 'Full name cannot be empty.'};
      }

      const {error: dbError} = await supabase
        .from('profiles')
        .update({
          full_name: cleanName,
          phone: cleanPhone || null,
        })
        .eq('id', user.id);

      if (dbError) {
        return {ok: false, message: dbError.message};
      }

      await supabase.auth.updateUser({
        data: {full_name: cleanName, phone: cleanPhone || null},
      });

      await loadAccountData(user);
      return {ok: true, message: 'Profile saved.'};
    },
    [loadAccountData, user]
  );

  const claimInitialAdmin = useCallback(async (): Promise<ActionResult> => {
    if (!supabase || !session?.access_token) {
      return {ok: false, message: 'Sign in with your owner email first.'};
    }

    try {
      const response = await fetch('/api/auth/bootstrap-admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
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

      await loadAccountData(user);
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
  }, [loadAccountData, session, user]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      session,
      profile,
      roles,
      resellerStatus,
      supplierStatus,
      loading,
      isSupabaseConfigured,
      isPasswordRecovery,
      schemaNotice,
      isAdmin: roles.includes('admin'),
      isFulfilmentStaff: roles.includes('fulfilment_staff'),
      isReseller: roles.includes('reseller'),
      isSupplier: roles.includes('supplier'),
      signIn,
      signUp,
      signOut,
      requestPasswordReset,
      updatePassword,
      updateProfile,
      claimInitialAdmin,
      refreshAccount,
      clearPasswordRecovery: () => setIsPasswordRecovery(false),
    }),
    [
      claimInitialAdmin,
      isPasswordRecovery,
      loading,
      profile,
      refreshAccount,
      requestPasswordReset,
      resellerStatus,
      roles,
      schemaNotice,
      session,
      signIn,
      signOut,
      signUp,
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
