import {z} from 'zod';
import {getSupabaseAdmin, isServerSupabaseConfigured} from './supabaseAdmin.ts';
import {
  authenticateLocalUser,
  claimLocalBootstrapAdmin,
  consumeOneTimeExchangeCode,
  createLocalUser,
  createOAuthStateToken,
  createOneTimeExchangeCode,
  getLocalUserById,
  revokeLocalToken,
  toPublicLocalUser,
  updateLocalUserPassword,
  updateLocalUserProfile,
  upsertGoogleLocalUser,
  verifyLocalBearerToken,
  verifyOAuthStateToken,
} from './localAuthStore.ts';

export interface AuthenticatedUser {
  id: string;
  email: string;
  roles: string[];
  tokenJti?: string;
}

export interface ServiceResult<T = Record<string, unknown>> {
  status: number;
  body: T;
}

const registerIntentSchema = z.object({
  requestedTrack: z.enum(['reseller', 'supplier']),
  fullName: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().max(30).optional(),
});

const signUpSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(30).optional(),
  requestedTrack: z.enum(['reseller', 'supplier']),
  boutiqueName: z.string().trim().max(100).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

const updateProfileSchema = z.object({
  fullName: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(30).optional(),
});

const updatePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

const googleExchangeSchema = z.object({
  code: z.string().trim().min(16).max(256),
});

const resellerStoreInputSchema = z.object({
  ownerName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254).optional(),
  boutiqueName: z.string().trim().min(2).max(100),
  slug: z.string().trim().min(2).max(60).optional(),
  createNew: z.boolean().optional(),
  customDomain: z.string().trim().max(120).optional(),
  storeTagline: z.string().trim().max(240).optional(),
  whatsappNumber: z.string().trim().max(40).optional(),
  bankDetails: z
    .object({
      accountHolderName: z.string().trim().max(120).default(''),
      bankName: z.string().trim().max(120).default(''),
      accountNumber: z.string().trim().max(60).default(''),
      routingOrIfsc: z.string().trim().max(40).default(''),
    })
    .optional(),
});

const publicResellerApplicationSchema = z.object({
  ownerName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  boutiqueName: z.string().trim().min(2).max(100),
  slug: z.string().trim().min(2).max(60).optional(),
  customDomain: z.string().trim().max(120).optional(),
  storeTagline: z.string().trim().max(240).optional(),
  whatsappNumber: z.string().trim().max(40).optional(),
  bankDetails: z
    .object({
      accountHolderName: z.string().trim().max(120).default(''),
      bankName: z.string().trim().max(120).default(''),
      accountNumber: z.string().trim().max(60).default(''),
      routingOrIfsc: z.string().trim().max(40).default(''),
    })
    .optional(),
});

const PUBLIC_APPLICATION_WINDOW_MS = 15 * 60 * 1000;
const PUBLIC_APPLICATION_MAX_PER_IP = 10;
const publicApplicationRateMap = new Map<string, number[]>();

function isPublicApplicationRateLimited(ipKey: string): boolean {
  const now = Date.now();
  const recent = (publicApplicationRateMap.get(ipKey) ?? []).filter(
    (ts) => now - ts < PUBLIC_APPLICATION_WINDOW_MS
  );
  if (recent.length >= PUBLIC_APPLICATION_MAX_PER_IP) {
    publicApplicationRateMap.set(ipKey, recent);
    return true;
  }
  recent.push(now);
  publicApplicationRateMap.set(ipKey, recent);
  return false;
}

const adminCreateResellerSchema = z.object({
  ownerName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  boutiqueName: z.string().trim().min(2).max(100),
  slug: z.string().trim().min(2).max(60).optional(),
  managedByAdmin: z.boolean().optional(),
  customDomain: z.string().trim().max(120).optional(),
  storeTagline: z.string().trim().max(240).optional(),
  whatsappNumber: z.string().trim().max(40).optional(),
  bankDetails: z
    .object({
      accountHolderName: z.string().trim().max(120).default(''),
      bankName: z.string().trim().max(120).default(''),
      accountNumber: z.string().trim().max(60).default(''),
      routingOrIfsc: z.string().trim().max(40).default(''),
    })
    .optional(),
});

const adminUpdateResellerSchema = z.object({
  status: z.enum(['pending_approval', 'active', 'paused', 'rejected']).optional(),
  managedByAdmin: z.boolean().optional(),
  boutiqueName: z.string().trim().min(2).max(100).optional(),
  slug: z.string().trim().min(2).max(60).optional(),
  storeTagline: z.string().trim().max(240).optional(),
  whatsappNumber: z.string().trim().max(40).optional(),
  customDomain: z.string().trim().max(120).optional(),
  customDomainStatus: z.enum(['none', 'pending_dns', 'verified']).optional(),
  bankDetails: z
    .object({
      accountHolderName: z.string().trim().max(120).default(''),
      bankName: z.string().trim().max(120).default(''),
      accountNumber: z.string().trim().max(60).default(''),
      routingOrIfsc: z.string().trim().max(40).default(''),
    })
    .optional(),
});

function sanitizeStoreSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42)
    .replace(/-+$/g, '');
  return cleaned.length >= 2 ? cleaned : `store-${Math.floor(1000 + Math.random() * 8999)}`;
}

function isMissingColumnError(err: {code?: string; message?: string} | null | undefined): boolean {
  if (!err) return false;
  if (err.code === '42703' || err.code === 'PGRST204') return true;
  const msg = (err.message || '').toLowerCase();
  return msg.includes('column') && (msg.includes('does not exist') || msg.includes('schema cache'));
}

function sanitizeCustomDomain(raw?: string): string {
  if (!raw) return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');
}

function resolveBootstrapEmail(): string {
  return (process.env.ADMIN_BOOTSTRAP_EMAIL || 'luxuraain@gmail.com').trim().toLowerCase();
}

function isAuthorizedAdmin(authUser: AuthenticatedUser): boolean {
  return (
    authUser.roles.includes('admin') ||
    authUser.email.trim().toLowerCase() === resolveBootstrapEmail()
  );
}

export function getPublicSupabaseClientConfig(): {url: string; anonKey: string} | null {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const anonKey = (process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
  if (!url || !anonKey) {
    return null;
  }
  return {url, anonKey};
}

function isTrustedOrigin(origin?: string): origin is string {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    return (
      (parsed.protocol === 'https:' &&
        (host === 'www.luxuraa.in' ||
          host === 'luxuraa.in' ||
          host.endsWith('.run.app') ||
          host.endsWith('.vercel.app'))) ||
      (parsed.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1'))
    );
  } catch {
    return false;
  }
}

function getGoogleOAuthCredentials(
  requestOrigin?: string
): {clientId: string; clientSecret: string; redirectUri: string} | null {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    return null;
  }
  const explicitRedirect = (process.env.GOOGLE_REDIRECT_URI || '').trim();
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const trustedReqOrigin = isTrustedOrigin(requestOrigin) ? requestOrigin.replace(/\/+$/, '') : '';
  const redirectUri =
    explicitRedirect ||
    (appUrl
      ? `${appUrl}/auth/callback`
      : trustedReqOrigin
        ? `${trustedReqOrigin}/auth/callback`
        : 'http://localhost:3000/auth/callback');
  return {clientId, clientSecret, redirectUri};
}

function renderPopupPostMessageHtml(payload: Record<string, unknown>, fallbackStatusText: string): string {
  const serialized = JSON.stringify(payload).replace(/</g, '\\u003c');
  const safeText = fallbackStatusText.replace(/[<>&"']/g, '');
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Luxuraa Authentication</title>
  </head>
  <body style="font-family:system-ui,sans-serif;background:#FDF5F2;color:#522B14;padding:32px;text-align:center;">
    <p>${safeText}</p>
    <script>
      (function () {
        var data = ${serialized};
        if (window.opener) {
          window.opener.postMessage(data, '*');
          window.close();
        }
      })();
    </script>
  </body>
</html>`;
}

export async function authenticateBearerHeader(
  authHeader?: string
): Promise<{ok: true; user: AuthenticatedUser} | {ok: false; status: number; error: string}> {
  const match = (authHeader || '').match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();

  if (!token) {
    return {ok: false, status: 401, error: 'Missing Authorization bearer token.'};
  }

  if (!isServerSupabaseConfigured()) {
    const verified = verifyLocalBearerToken(token);
    if (!verified.ok) {
      return {ok: false, status: 401, error: verified.error};
    }
    return {
      ok: true,
      user: {
        id: verified.user.id,
        email: verified.user.email,
        roles: [...verified.user.roles],
        tokenJti: verified.jti,
      },
    };
  }

  try {
    const admin = getSupabaseAdmin();
    const {data, error} = await admin.auth.getUser(token);

    if (error || !data.user) {
      return {ok: false, status: 401, error: 'Invalid or expired authentication token.'};
    }

    const {data: roleRows} = await admin
      .from('user_roles')
      .select('role')
      .eq('user_id', data.user.id);

    const roles = Array.isArray(roleRows)
      ? roleRows.map((row: {role: string}) => row.role).filter(Boolean)
      : [];

    return {
      ok: true,
      user: {
        id: data.user.id,
        email: (data.user.email || '').toLowerCase(),
        roles: roles.length > 0 ? roles : ['customer'],
      },
    };
  } catch {
    return {ok: false, status: 401, error: 'Unable to verify authentication session.'};
  }
}

export async function localSignUpResult(payload: unknown): Promise<ServiceResult> {
  const parsed = signUpSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: 'Please enter a valid name, email address, and password (min 8 characters).',
        details: parsed.error.flatten().fieldErrors,
      },
    };
  }

  const cleanEmail = parsed.data.email.trim().toLowerCase();
  const cleanName = parsed.data.fullName.trim();
  const cleanPhone = (parsed.data.phone ?? '').trim();
  const safeTrack = parsed.data.requestedTrack === 'supplier' ? 'supplier' : 'reseller';
  const isBootstrapEmail = cleanEmail === resolveBootstrapEmail();

  if (isServerSupabaseConfigured()) {
    // Owner Admin bootstrap email must verify ownership via Supabase email or Google OAuth.
    if (isBootstrapEmail) {
      return {
        status: 200,
        body: {
          ok: true,
          useClientSignUp: true,
        },
      };
    }

    try {
      const admin = getSupabaseAdmin();
      const {data: createdData, error: createError} = await admin.auth.admin.createUser({
        email: cleanEmail,
        password: parsed.data.password,
        email_confirm: true,
        user_metadata: {
          full_name: cleanName,
          phone: cleanPhone || null,
          requested_track: safeTrack,
        },
      });

      if (createError || !createdData.user) {
        const msg = (createError?.message || '').toLowerCase();
        if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
          return {
            status: 409,
            body: {
              code: 'email_exists',
              error:
                'An account with this email already exists. Click "Partner Login" or sign in with Google below.',
            },
          };
        }
        return {
          status: 400,
          body: {
            error: createError?.message || 'Unable to create your partner account right now.',
          },
        };
      }

      const userId = createdData.user.id;

      await admin.from('profiles').upsert(
        {
          id: userId,
          email: cleanEmail,
          full_name: cleanName,
          phone: cleanPhone,
          is_active: true,
        },
        {onConflict: 'id'}
      );

      await admin.from('user_roles').upsert(
        [
          {user_id: userId, role: 'customer'},
          {user_id: userId, role: safeTrack},
        ],
        {onConflict: 'user_id,role', ignoreDuplicates: true}
      );

      if (safeTrack === 'reseller') {
        await admin
          .from('reseller_profiles')
          .update({user_id: userId})
          .eq('owner_email', cleanEmail)
          .is('user_id', null);

        const requestedBoutique = (parsed.data.boutiqueName ?? '').trim();
        if (requestedBoutique.length >= 2) {
          try {
            await createOrLinkResellerStoreForUser(admin, {
              userId,
              email: cleanEmail,
              ownerName: cleanName,
              boutiqueName: requestedBoutique,
            });
          } catch {
            // Non-fatal: user is created & signed in and can finalize store inside ResellerPortal
          }
        }
      }

      return {
        status: 201,
        body: {
          ok: true,
          useSupabasePasswordLogin: true,
          message: 'Partner account created! Signing you in...',
        },
      };
    } catch (err) {
      return {
        status: 500,
        body: {
          error:
            err instanceof Error && err.message
              ? err.message
              : 'Unable to create your partner account right now.',
        },
      };
    }
  }

  const created = createLocalUser({
    email: cleanEmail,
    password: parsed.data.password,
    fullName: cleanName,
    phone: cleanPhone || undefined,
    requestedTrack: safeTrack,
    isBootstrapEmail,
  });

  if (!created.ok) {
    return {status: created.status, body: {error: created.error}};
  }

  return {
    status: 201,
    body: {
      ok: true,
      token: created.token,
      account: toPublicLocalUser(created.user),
      message: isBootstrapEmail
        ? 'Account created for Super Admin email. Click "Activate Super Admin" to unlock Owner Admin access.'
        : 'Partner account created. You can now open and set up your store.',
    },
  };
}

export async function localLoginResult(payload: unknown): Promise<ServiceResult> {
  if (isServerSupabaseConfigured()) {
    return {
      status: 400,
      body: {error: 'Use Supabase client sign-in when Supabase is configured.'},
    };
  }

  const parsed = loginSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      status: 400,
      body: {error: 'Please enter a valid email address and password.'},
    };
  }

  const auth = authenticateLocalUser(parsed.data.email, parsed.data.password);
  if (!auth.ok) {
    return {status: auth.status, body: {error: auth.error}};
  }

  return {
    status: 200,
    body: {
      ok: true,
      token: auth.token,
      account: toPublicLocalUser(auth.user),
      message: 'Signed in to Luxuraa.',
    },
  };
}

export function logoutResult(authUser: AuthenticatedUser): ServiceResult {
  if (!isServerSupabaseConfigured() && authUser.tokenJti) {
    revokeLocalToken(authUser.tokenJti);
  }
  return {status: 200, body: {ok: true, message: 'Signed out safely.'}};
}

export async function getAuthMeResult(authUser: AuthenticatedUser): Promise<ServiceResult> {
  if (!isServerSupabaseConfigured()) {
    const local = getLocalUserById(authUser.id);
    if (!local) {
      return {status: 404, body: {error: 'Account not found.'}};
    }
    return {status: 200, body: {...toPublicLocalUser(local)}};
  }

  const admin = getSupabaseAdmin();

  const [profileRes, resellerRes, supplierRes] = await Promise.all([
    admin
      .from('profiles')
      .select('id, email, full_name, phone, avatar_url, is_active, created_at, updated_at')
      .eq('id', authUser.id)
      .maybeSingle(),
    admin
      .from('reseller_profiles')
      .select('id, approval_status')
      .eq('user_id', authUser.id)
      .maybeSingle(),
    admin
      .from('supplier_profiles')
      .select('id, verification_status')
      .eq('user_id', authUser.id)
      .maybeSingle(),
  ]);

  return {
    status: 200,
    body: {
      id: authUser.id,
      email: authUser.email,
      roles: authUser.roles,
      profile: profileRes.data ?? null,
      resellerStatus: resellerRes.data?.approval_status ?? 'none',
      supplierStatus: supplierRes.data?.verification_status ?? 'none',
    },
  };
}

export async function updateProfileResult(
  authUser: AuthenticatedUser,
  payload: unknown
): Promise<ServiceResult> {
  const parsed = updateProfileSchema.safeParse(payload);
  if (!parsed.success) {
    return {status: 400, body: {error: 'Full name cannot be empty.'}};
  }

  if (!isServerSupabaseConfigured()) {
    const updated = updateLocalUserProfile(authUser.id, {
      fullName: parsed.data.fullName,
      phone: parsed.data.phone ?? '',
    });
    if (!updated) {
      return {status: 404, body: {error: 'Account not found.'}};
    }
    return {
      status: 200,
      body: {ok: true, account: toPublicLocalUser(updated), message: 'Profile saved.'},
    };
  }

  const admin = getSupabaseAdmin();
  const {error} = await admin
    .from('profiles')
    .update({
      full_name: parsed.data.fullName,
      phone: parsed.data.phone ?? '',
    })
    .eq('id', authUser.id);

  if (error) {
    return {status: 500, body: {error: 'Unable to update profile right now.'}};
  }
  return {status: 200, body: {ok: true, message: 'Profile saved.'}};
}

export async function updatePasswordResult(
  authUser: AuthenticatedUser,
  payload: unknown
): Promise<ServiceResult> {
  if (isServerSupabaseConfigured()) {
    return {
      status: 400,
      body: {error: 'Use Supabase password update when Supabase is configured.'},
    };
  }

  const parsed = updatePasswordSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      status: 400,
      body: {error: 'Enter your current password and a new password (min 8 characters).'},
    };
  }

  const result = updateLocalUserPassword(
    authUser.id,
    parsed.data.currentPassword,
    parsed.data.newPassword
  );
  if (!result.ok) {
    return {status: result.status, body: {error: result.error}};
  }

  return {status: 200, body: {ok: true, message: 'Your password has been updated.'}};
}

async function createOrLinkResellerStoreForUser(
  admin: ReturnType<typeof getSupabaseAdmin>,
  params: {
    userId: string | null;
    email: string;
    ownerName: string;
    boutiqueName: string;
    slug?: string;
    createNew?: boolean;
    customDomain?: string;
    storeTagline?: string;
    whatsappNumber?: string;
    bankDetails?: {
      accountHolderName: string;
      bankName: string;
      accountNumber: string;
      routingOrIfsc: string;
    };
  }
) {
  const cleanEmail = params.email.trim().toLowerCase();
  const holder = (params.bankDetails?.accountHolderName || params.ownerName).trim();
  const bankName = (params.bankDetails?.bankName || '').trim();
  const accountNumber = (params.bankDetails?.accountNumber || '').trim();
  const ifsc = (params.bankDetails?.routingOrIfsc || '').trim().toUpperCase();
  const last4 = accountNumber.length >= 4 ? accountNumber.slice(-4) : accountNumber;
  const hasDomainField = params.customDomain !== undefined;
  const cleanDomain = sanitizeCustomDomain(params.customDomain);

  const rpSelectFull = 'id, user_id, approval_status, managed_by_admin, created_at';
  const rpSelectBase = 'id, user_id, approval_status, created_at';

  // Check if profile already exists for this user_id, or unclaimed matching owner_email
  let supportsExtendedProfileCols = true;
  let profileRow: {
    id: string;
    user_id: string | null;
    approval_status: string;
    managed_by_admin?: boolean | null;
    created_at: string;
  } | null = null;

  if (params.userId && !params.createNew) {
    const byUserRes = await admin
      .from('reseller_profiles')
      .select(rpSelectFull)
      .eq('user_id', params.userId)
      .maybeSingle();

    if (byUserRes.error && isMissingColumnError(byUserRes.error)) {
      supportsExtendedProfileCols = false;
      const baseByUser = await admin
        .from('reseller_profiles')
        .select(rpSelectBase)
        .eq('user_id', params.userId)
        .maybeSingle();
      profileRow = baseByUser.data ?? null;
    } else {
      profileRow = byUserRes.data ?? null;
    }
  }

  if (!profileRow && cleanEmail && supportsExtendedProfileCols && !params.createNew) {
    const {data: unclaimedByEmail, error: unclaimedErr} = await admin
      .from('reseller_profiles')
      .select(rpSelectFull)
      .eq('owner_email', cleanEmail)
      .is('user_id', null)
      .maybeSingle();
    if (unclaimedErr && isMissingColumnError(unclaimedErr)) {
      supportsExtendedProfileCols = false;
    } else if (unclaimedByEmail) {
      if (params.userId) {
        const {data: linked} = await admin
          .from('reseller_profiles')
          .update({user_id: params.userId})
          .eq('id', unclaimedByEmail.id)
          .select(rpSelectFull)
          .single();
        profileRow = linked ?? unclaimedByEmail;
      } else {
        profileRow = unclaimedByEmail;
      }
    }
  }

  if (!profileRow) {
    const baseInsert = {
      user_id: params.userId,
      approval_status: 'pending_approval',
      bank_account_holder: holder,
      bank_name: bankName,
      bank_account_number: accountNumber,
      bank_account_last4: last4,
      bank_ifsc: ifsc,
    };

    if (supportsExtendedProfileCols) {
      const {data: insertedProfile, error: profileErr} = await admin
        .from('reseller_profiles')
        .insert({
          ...baseInsert,
          owner_name: params.ownerName.trim(),
          owner_email: cleanEmail,
          managed_by_admin: false,
        })
        .select(rpSelectFull)
        .single();

      if (profileErr && isMissingColumnError(profileErr)) {
        supportsExtendedProfileCols = false;
      } else if (profileErr || !insertedProfile) {
        throw new Error(profileErr?.message || 'Unable to create reseller profile.');
      } else {
        profileRow = insertedProfile;
      }
    }

    if (!profileRow && !supportsExtendedProfileCols) {
      const {data: insertedBase, error: baseErr} = await admin
        .from('reseller_profiles')
        .insert(baseInsert)
        .select(rpSelectBase)
        .single();
      if (baseErr || !insertedBase) {
        throw new Error(baseErr?.message || 'Unable to create reseller profile.');
      }
      profileRow = insertedBase;
    }
  } else {
    const updateFields: Record<string, unknown> = {
      ...(supportsExtendedProfileCols
        ? {
            owner_name: params.ownerName.trim(),
            owner_email: cleanEmail,
          }
        : {}),
      ...(bankName || accountNumber || ifsc
        ? {
            bank_account_holder: holder,
            bank_name: bankName,
            bank_account_number: accountNumber,
            bank_account_last4: last4,
            bank_ifsc: ifsc,
          }
        : {}),
    };
    if (Object.keys(updateFields).length > 0) {
      await admin.from('reseller_profiles').update(updateFields).eq('id', profileRow.id);
    }
  }

  if (!profileRow) {
    throw new Error('Unable to create reseller profile.');
  }

  const {data: existingStore} = await admin
    .from('reseller_stores')
    .select('id, store_name, slug, custom_domain, custom_domain_status, tagline, whatsapp_number, is_live')
    .eq('reseller_id', profileRow.id)
    .maybeSingle();

  let storeRow = existingStore;
  const baseSlug = sanitizeStoreSlug(params.slug || params.boutiqueName);

  if (!storeRow) {
    let candidateSlug = baseSlug;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const {data: slugCollision} = await admin
        .from('reseller_stores')
        .select('id')
        .eq('slug', candidateSlug)
        .maybeSingle();
      if (!slugCollision) break;
      const prefix = baseSlug.slice(0, 36).replace(/-+$/g, '') || 'store';
      candidateSlug = `${prefix}-${Math.floor(100 + Math.random() * 899)}`;
    }

    const {data: insertedStore, error: storeErr} = await admin
      .from('reseller_stores')
      .insert({
        reseller_id: profileRow.id,
        store_name: params.boutiqueName.trim(),
        slug: candidateSlug,
        tagline: params.storeTagline?.trim() || '',
        whatsapp_number: params.whatsappNumber?.trim() || '',
        custom_domain: cleanDomain || null,
        custom_domain_status: cleanDomain ? 'pending_dns' : 'none',
        is_live: false,
      })
      .select('id, store_name, slug, custom_domain, custom_domain_status, tagline, whatsapp_number, is_live')
      .single();

    if (storeErr || !insertedStore) {
      throw new Error(storeErr?.message || 'Unable to create reseller store.');
    }
    storeRow = insertedStore;
  } else {
    const storeUpdate: Record<string, unknown> = {
      store_name: params.boutiqueName.trim(),
    };
    if (params.slug) {
      const desiredSlug = sanitizeStoreSlug(params.slug);
      if (desiredSlug !== storeRow.slug) {
        const {data: slugTaken} = await admin
          .from('reseller_stores')
          .select('id')
          .eq('slug', desiredSlug)
          .neq('id', storeRow.id)
          .maybeSingle();
        if (!slugTaken) {
          storeUpdate.slug = desiredSlug;
        }
      }
    }
    if (params.storeTagline !== undefined) {
      storeUpdate.tagline = params.storeTagline.trim();
    }
    if (params.whatsappNumber !== undefined) {
      storeUpdate.whatsapp_number = params.whatsappNumber.trim();
    }
    if (hasDomainField) {
      storeUpdate.custom_domain = cleanDomain || null;
      storeUpdate.custom_domain_status = cleanDomain ? 'pending_dns' : 'none';
    }

    const {data: updatedStore} = await admin
      .from('reseller_stores')
      .update(storeUpdate)
      .eq('id', storeRow.id)
      .select('id, store_name, slug, custom_domain, custom_domain_status, tagline, whatsapp_number, is_live')
      .single();
    if (updatedStore) {
      storeRow = updatedStore;
    }
  }

  return {
    id: profileRow.id,
    userId: profileRow.user_id ?? undefined,
    ownerName: params.ownerName.trim(),
    email: cleanEmail,
    boutiqueName: storeRow.store_name,
    slug: storeRow.slug,
    status: profileRow.approval_status,
    managedByAdmin: Boolean(profileRow.managed_by_admin),
    joinedAt: profileRow.created_at,
    bankDetails: {
      accountHolderName: holder,
      bankName,
      accountNumber,
      routingOrIfsc: ifsc,
    },
    customDomain: storeRow.custom_domain ?? '',
    customDomainStatus: storeRow.custom_domain_status ?? 'none',
    storeTagline: storeRow.tagline ?? '',
    whatsappNumber: storeRow.whatsapp_number ?? '',
  };
}

export async function getMyResellerStoreResult(authUser: AuthenticatedUser): Promise<ServiceResult> {
  if (!isServerSupabaseConfigured()) {
    return {status: 200, body: {ok: true, store: null}};
  }

  const admin = getSupabaseAdmin();
  const cleanEmail = authUser.email.trim().toLowerCase();

  let rp: {
    id: string;
    user_id: string | null;
    owner_name?: string | null;
    owner_email?: string | null;
    approval_status: string;
    managed_by_admin?: boolean | null;
    bank_account_holder: string | null;
    bank_name: string | null;
    bank_account_number: string | null;
    bank_ifsc: string | null;
    created_at: string;
  } | null = null;

  const rpRes = await admin
    .from('reseller_profiles')
    .select(
      'id, user_id, owner_name, owner_email, approval_status, managed_by_admin, bank_account_holder, bank_name, bank_account_number, bank_ifsc, created_at'
    )
    .eq('user_id', authUser.id)
    .maybeSingle();

  if (rpRes.error && isMissingColumnError(rpRes.error)) {
    const baseRpRes = await admin
      .from('reseller_profiles')
      .select(
        'id, user_id, approval_status, bank_account_holder, bank_name, bank_account_number, bank_ifsc, created_at'
      )
      .eq('user_id', authUser.id)
      .maybeSingle();
    rp = baseRpRes.data ?? null;
  } else {
    rp = rpRes.data ?? null;
  }

  if (!rp && cleanEmail && !rpRes.error) {
    const {data: unclaimed} = await admin
      .from('reseller_profiles')
      .select(
        'id, user_id, owner_name, owner_email, approval_status, managed_by_admin, bank_account_holder, bank_name, bank_account_number, bank_ifsc, created_at'
      )
      .eq('owner_email', cleanEmail)
      .is('user_id', null)
      .maybeSingle();
    if (unclaimed) {
      await admin
        .from('reseller_profiles')
        .update({user_id: authUser.id})
        .eq('id', unclaimed.id);
      rp = {...unclaimed, user_id: authUser.id};
    }
  }

  if (!rp) {
    return {status: 200, body: {ok: true, store: null}};
  }

  const {data: rs} = await admin
    .from('reseller_stores')
    .select('id, store_name, slug, tagline, whatsapp_number, custom_domain, custom_domain_status, is_live')
    .eq('reseller_id', rp.id)
    .maybeSingle();

  if (!rs) {
    return {status: 200, body: {ok: true, store: null}};
  }

  const {data: listings} = await admin
    .from('reseller_listings')
    .select('product_id, retail_price')
    .eq('reseller_store_id', rs.id)
    .eq('is_active', true);

  return {
    status: 200,
    body: {
      ok: true,
      store: {
        id: rp.id,
        userId: authUser.id,
        ownerName: rp.owner_name || cleanEmail.split('@')[0],
        email: rp.owner_email || cleanEmail,
        boutiqueName: rs.store_name,
        slug: rs.slug,
        status: rp.approval_status,
        managedByAdmin: Boolean(rp.managed_by_admin),
        joinedAt: rp.created_at,
        bankDetails: {
          accountHolderName: rp.bank_account_holder || '',
          bankName: rp.bank_name || '',
          accountNumber: rp.bank_account_number || '',
          routingOrIfsc: rp.bank_ifsc || '',
        },
        customDomain: rs.custom_domain || '',
        customDomainStatus: rs.custom_domain_status || 'none',
        storeTagline: rs.tagline || '',
        whatsappNumber: rs.whatsapp_number || '',
        listings: Array.isArray(listings)
          ? listings.map((l: {product_id: string; retail_price: number}) => ({
              productId: l.product_id,
              retailPrice: Number(l.retail_price),
            }))
          : [],
      },
    },
  };
}

export async function upsertMyResellerStoreResult(
  authUser: AuthenticatedUser,
  payload: unknown
): Promise<ServiceResult> {
  const parsed = resellerStoreInputSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: 'Please enter a valid owner name and store name (at least 2 characters).',
        details: parsed.error.flatten().fieldErrors,
      },
    };
  }

  if (!isServerSupabaseConfigured()) {
    return {
      status: 200,
      body: {
        ok: true,
        persistedLocallyOnly: true,
      },
    };
  }

  try {
    const admin = getSupabaseAdmin();
    const cleanEmail = authUser.email.trim().toLowerCase();

    // Ensure baseline profile & reseller role exist so FKs never fail
    const {data: existingProfile} = await admin
      .from('profiles')
      .select('id, full_name, phone')
      .eq('id', authUser.id)
      .maybeSingle();

    await admin.from('profiles').upsert(
      {
        id: authUser.id,
        email: cleanEmail,
        full_name: existingProfile?.full_name || parsed.data.ownerName,
        phone: existingProfile?.phone || '',
        is_active: true,
      },
      {onConflict: 'id'}
    );

    await admin.from('user_roles').upsert(
      [
        {user_id: authUser.id, role: 'customer'},
        {user_id: authUser.id, role: 'reseller'},
      ],
      {onConflict: 'user_id,role', ignoreDuplicates: true}
    );

    const targetEmail = (parsed.data.email || cleanEmail).trim().toLowerCase();
    const {data: existingUserStore} = await admin
      .from('reseller_profiles')
      .select('id')
      .eq('user_id', authUser.id)
      .maybeSingle();

    const shouldCreateUnclaimedAdditional =
      Boolean(existingUserStore) &&
      (Boolean(parsed.data.createNew) || targetEmail !== cleanEmail);

    let store: Awaited<ReturnType<typeof createOrLinkResellerStoreForUser>>;
    if (shouldCreateUnclaimedAdditional) {
      try {
        store = await createOrLinkResellerStoreForUser(admin, {
          userId: null,
          email: targetEmail,
          ownerName: parsed.data.ownerName,
          boutiqueName: parsed.data.boutiqueName,
          slug: parsed.data.slug,
          createNew: true,
          customDomain: parsed.data.customDomain,
          storeTagline: parsed.data.storeTagline,
          whatsappNumber: parsed.data.whatsappNumber,
          bankDetails: parsed.data.bankDetails,
        });
      } catch {
        // Fallback if remote schema still enforces NOT NULL on reseller_profiles.user_id
        store = await createOrLinkResellerStoreForUser(admin, {
          userId: authUser.id,
          email: targetEmail,
          ownerName: parsed.data.ownerName,
          boutiqueName: parsed.data.boutiqueName,
          slug: parsed.data.slug,
          customDomain: parsed.data.customDomain,
          storeTagline: parsed.data.storeTagline,
          whatsappNumber: parsed.data.whatsappNumber,
          bankDetails: parsed.data.bankDetails,
        });
      }
    } else {
      store = await createOrLinkResellerStoreForUser(admin, {
        userId: authUser.id,
        email: targetEmail,
        ownerName: parsed.data.ownerName,
        boutiqueName: parsed.data.boutiqueName,
        slug: parsed.data.slug,
        customDomain: parsed.data.customDomain,
        storeTagline: parsed.data.storeTagline,
        whatsappNumber: parsed.data.whatsappNumber,
        bankDetails: parsed.data.bankDetails,
      });
    }

    return {
      status: 201,
      body: {
        ok: true,
        store: {...store, listings: []},
      },
    };
  } catch (err) {
    return {
      status: 500,
      body: {
        error: err instanceof Error ? err.message : 'Unable to save your reseller store right now.',
      },
    };
  }
}

export async function submitPublicResellerApplicationResult(
  payload: unknown,
  clientIp?: string
): Promise<ServiceResult> {
  if (isPublicApplicationRateLimited((clientIp || 'unknown').trim() || 'unknown')) {
    return {
      status: 429,
      body: {
        error: 'Too many store applications from this connection. Please wait a few minutes and try again.',
      },
    };
  }

  const parsed = publicResellerApplicationSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: 'Please enter a valid owner name, email address, and store name.',
        details: parsed.error.flatten().fieldErrors,
      },
    };
  }

  if (!isServerSupabaseConfigured()) {
    return {
      status: 200,
      body: {
        ok: true,
        persistedLocallyOnly: true,
      },
    };
  }

  try {
    const admin = getSupabaseAdmin();
    const cleanEmail = parsed.data.email.trim().toLowerCase();

    // Never allow unauthenticated calls to overwrite an existing claimed store for the same email
    const {data: existingByEmail, error: emailLookupErr} = await admin
      .from('reseller_profiles')
      .select('id, user_id')
      .eq('owner_email', cleanEmail)
      .limit(1)
      .maybeSingle();

    if (!emailLookupErr && existingByEmail) {
      return {
        status: 409,
        body: {
          code: 'store_exists',
          error:
            'A store application with this email already exists. Sign in with this email to view or manage it.',
        },
      };
    }

    const store = await createOrLinkResellerStoreForUser(admin, {
      userId: null,
      email: cleanEmail,
      ownerName: parsed.data.ownerName,
      boutiqueName: parsed.data.boutiqueName,
      slug: parsed.data.slug,
      createNew: true,
      customDomain: parsed.data.customDomain,
      storeTagline: parsed.data.storeTagline,
      whatsappNumber: parsed.data.whatsappNumber,
      bankDetails: parsed.data.bankDetails,
    });

    return {
      status: 201,
      body: {
        ok: true,
        store: {...store, listings: []},
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.toLowerCase().includes('not-null') || msg.toLowerCase().includes('user_id')) {
      return {
        status: 400,
        body: {
          error: 'Please sign in or create your partner account first to submit this store to Owner Admin.',
        },
      };
    }
    return {
      status: 500,
      body: {
        error: msg || 'Unable to submit your reseller application right now.',
      },
    };
  }
}

function formatAdminResellerRow(
  rp: {
    id: string;
    user_id: string | null;
    owner_name: string | null;
    owner_email: string | null;
    approval_status: string;
    managed_by_admin: boolean | null;
    bank_account_holder: string | null;
    bank_name: string | null;
    bank_account_number: string | null;
    bank_ifsc: string | null;
    created_at: string;
  },
  rs: {
    id: string;
    reseller_id: string;
    store_name: string;
    slug: string;
    tagline: string | null;
    whatsapp_number: string | null;
    custom_domain: string | null;
    custom_domain_status: string | null;
  } | null,
  listings: {productId: string; retailPrice: number}[]
) {
  const cleanEmail = (rp.owner_email || '').trim().toLowerCase();
  const fallbackName = (rp.owner_name || '').trim() || cleanEmail.split('@')[0] || 'Seller';
  const fallbackStoreName = rs?.store_name || `${fallbackName}'s Store`;
  const fallbackSlug = rs?.slug || sanitizeStoreSlug(fallbackStoreName);

  return {
    id: rp.id,
    userId: rp.user_id ?? undefined,
    ownerName: fallbackName,
    email: cleanEmail,
    boutiqueName: fallbackStoreName,
    slug: fallbackSlug,
    status: rp.approval_status,
    managedByAdmin: Boolean(rp.managed_by_admin),
    joinedAt: rp.created_at,
    bankDetails: {
      accountHolderName: rp.bank_account_holder || '',
      bankName: rp.bank_name || '',
      accountNumber: rp.bank_account_number || '',
      routingOrIfsc: rp.bank_ifsc || '',
    },
    customDomain: rs?.custom_domain || '',
    customDomainStatus: rs?.custom_domain_status || 'none',
    storeTagline: rs?.tagline || '',
    whatsappNumber: rs?.whatsapp_number || '',
    listings,
  };
}

export async function listAdminResellersResult(authUser: AuthenticatedUser): Promise<ServiceResult> {
  if (!isAuthorizedAdmin(authUser)) {
    return {status: 403, body: {error: 'Owner Admin access required.'}};
  }

  if (!isServerSupabaseConfigured()) {
    return {status: 200, body: {ok: true, resellers: []}};
  }

  const admin = getSupabaseAdmin();

  const [profilesResInitial, storesRes, listingsRes] = await Promise.all([
    admin
      .from('reseller_profiles')
      .select(
        'id, user_id, owner_name, owner_email, approval_status, managed_by_admin, bank_account_holder, bank_name, bank_account_number, bank_ifsc, created_at'
      )
      .order('created_at', {ascending: false}),
    admin
      .from('reseller_stores')
      .select(
        'id, reseller_id, store_name, slug, tagline, whatsapp_number, custom_domain, custom_domain_status, is_live'
      ),
    admin
      .from('reseller_listings')
      .select('reseller_store_id, product_id, retail_price')
      .eq('is_active', true),
  ]);

  let rpList: {
    id: string;
    user_id: string | null;
    owner_name?: string | null;
    owner_email?: string | null;
    approval_status: string;
    managed_by_admin?: boolean | null;
    bank_account_holder: string | null;
    bank_name: string | null;
    bank_account_number: string | null;
    bank_ifsc: string | null;
    created_at: string;
  }[] = [];

  if (profilesResInitial.error && isMissingColumnError(profilesResInitial.error)) {
    const baseProfilesRes = await admin
      .from('reseller_profiles')
      .select(
        'id, user_id, approval_status, bank_account_holder, bank_name, bank_account_number, bank_ifsc, created_at'
      )
      .order('created_at', {ascending: false});
    if (baseProfilesRes.error) {
      return {status: 500, body: {error: 'Unable to load reseller applications.'}};
    }
    rpList = baseProfilesRes.data ?? [];
  } else if (profilesResInitial.error) {
    return {status: 500, body: {error: 'Unable to load reseller applications.'}};
  } else {
    rpList = profilesResInitial.data ?? [];
  }

  const storeByResellerId = new Map<
    string,
    {
      id: string;
      reseller_id: string;
      store_name: string;
      slug: string;
      tagline: string | null;
      whatsapp_number: string | null;
      custom_domain: string | null;
      custom_domain_status: string | null;
    }
  >();
  for (const s of storesRes.data ?? []) {
    storeByResellerId.set(s.reseller_id, s);
  }

  const listingsByStoreId = new Map<string, {productId: string; retailPrice: number}[]>();
  for (const row of listingsRes.data ?? []) {
    const arr = listingsByStoreId.get(row.reseller_store_id) ?? [];
    arr.push({productId: row.product_id, retailPrice: Number(row.retail_price)});
    listingsByStoreId.set(row.reseller_store_id, arr);
  }

  // Also backfill missing owner_email from profiles table if any legacy row had blank owner_email
  const missingEmailUserIds = rpList
    .filter((rp) => !rp.owner_email && rp.user_id)
    .map((rp) => rp.user_id as string);
  const emailByUserId = new Map<string, {email: string; full_name: string}>();
  if (missingEmailUserIds.length > 0) {
    const {data: userProfiles} = await admin
      .from('profiles')
      .select('id, email, full_name')
      .in('id', missingEmailUserIds);
    for (const up of userProfiles ?? []) {
      emailByUserId.set(up.id, {email: up.email || '', full_name: up.full_name || ''});
    }
  }

  const resellers = rpList.map((rp) => {
    const fallbackProfile = rp.user_id ? emailByUserId.get(rp.user_id) : undefined;
    const enrichedRp = {
      ...rp,
      owner_email: rp.owner_email || fallbackProfile?.email || '',
      owner_name: rp.owner_name || fallbackProfile?.full_name || rp.bank_account_holder || '',
      managed_by_admin: rp.managed_by_admin ?? false,
    };
    const rs = storeByResellerId.get(rp.id) ?? null;
    const storeListings = rs ? listingsByStoreId.get(rs.id) ?? [] : [];
    return formatAdminResellerRow(enrichedRp, rs, storeListings);
  });

  return {status: 200, body: {ok: true, resellers}};
}

export async function adminCreateResellerResult(
  authUser: AuthenticatedUser,
  payload: unknown
): Promise<ServiceResult> {
  if (!isAuthorizedAdmin(authUser)) {
    return {status: 403, body: {error: 'Owner Admin access required.'}};
  }

  const parsed = adminCreateResellerSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: 'Please enter valid owner name, email, and store name.',
        details: parsed.error.flatten().fieldErrors,
      },
    };
  }

  if (!isServerSupabaseConfigured()) {
    return {status: 200, body: {ok: true, persistedLocallyOnly: true}};
  }

  try {
    const admin = getSupabaseAdmin();
    const cleanEmail = parsed.data.email.trim().toLowerCase();
    const cleanDomain = sanitizeCustomDomain(parsed.data.customDomain);
    const holder = (parsed.data.bankDetails?.accountHolderName || parsed.data.ownerName).trim();
    const bankName = (parsed.data.bankDetails?.bankName || '').trim();
    const accountNumber = (parsed.data.bankDetails?.accountNumber || '').trim();
    const ifsc = (parsed.data.bankDetails?.routingOrIfsc || '').trim().toUpperCase();
    const last4 = accountNumber.length >= 4 ? accountNumber.slice(-4) : accountNumber;

    const {data: existingUserProfile} = await admin
      .from('profiles')
      .select('id')
      .eq('email', cleanEmail)
      .maybeSingle();

    const linkedUserId = existingUserProfile?.id ?? null;

    if (linkedUserId) {
      await admin.from('user_roles').upsert(
        [
          {user_id: linkedUserId, role: 'customer'},
          {user_id: linkedUserId, role: 'reseller'},
        ],
        {onConflict: 'user_id,role', ignoreDuplicates: true}
      );
    }

    const {data: insertedProfile, error: rpErr} = await admin
      .from('reseller_profiles')
      .insert({
        user_id: linkedUserId,
        owner_name: parsed.data.ownerName.trim(),
        owner_email: cleanEmail,
        approval_status: 'active',
        approved_at: new Date().toISOString(),
        managed_by_admin: Boolean(parsed.data.managedByAdmin),
        bank_account_holder: holder,
        bank_name: bankName,
        bank_account_number: accountNumber,
        bank_account_last4: last4,
        bank_ifsc: ifsc,
      })
      .select(
        'id, user_id, owner_name, owner_email, approval_status, managed_by_admin, bank_account_holder, bank_name, bank_account_number, bank_ifsc, created_at'
      )
      .single();

    if (rpErr || !insertedProfile) {
      return {status: 400, body: {error: rpErr?.message || 'Unable to create reseller store.'}};
    }

    const baseSlug = sanitizeStoreSlug(parsed.data.slug || parsed.data.boutiqueName);
    let candidateSlug = baseSlug;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const {data: slugCollision} = await admin
        .from('reseller_stores')
        .select('id')
        .eq('slug', candidateSlug)
        .maybeSingle();
      if (!slugCollision) break;
      candidateSlug = `${baseSlug.slice(0, 36)}-${Math.floor(100 + Math.random() * 899)}`;
    }

    const {data: insertedStore, error: rsErr} = await admin
      .from('reseller_stores')
      .insert({
        reseller_id: insertedProfile.id,
        store_name: parsed.data.boutiqueName.trim(),
        slug: candidateSlug,
        tagline: parsed.data.storeTagline?.trim() || '',
        whatsapp_number: parsed.data.whatsappNumber?.trim() || '',
        custom_domain: cleanDomain || null,
        custom_domain_status: cleanDomain ? 'pending_dns' : 'none',
        is_live: true,
      })
      .select(
        'id, reseller_id, store_name, slug, tagline, whatsapp_number, custom_domain, custom_domain_status'
      )
      .single();

    if (rsErr || !insertedStore) {
      return {status: 400, body: {error: rsErr?.message || 'Unable to create store record.'}};
    }

    return {
      status: 201,
      body: {
        ok: true,
        store: formatAdminResellerRow(insertedProfile, insertedStore, []),
      },
    };
  } catch (err) {
    return {
      status: 500,
      body: {error: err instanceof Error ? err.message : 'Unable to create reseller store.'},
    };
  }
}

export async function adminUpdateResellerResult(
  authUser: AuthenticatedUser,
  rawId: string,
  payload: unknown
): Promise<ServiceResult> {
  if (!isAuthorizedAdmin(authUser)) {
    return {status: 403, body: {error: 'Owner Admin access required.'}};
  }

  const idCheck = z.string().uuid().safeParse(rawId);
  if (!idCheck.success) {
    return {status: 400, body: {error: 'Invalid reseller identifier.'}};
  }

  const parsed = adminUpdateResellerSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: 'Invalid reseller update details.',
        details: parsed.error.flatten().fieldErrors,
      },
    };
  }

  if (!isServerSupabaseConfigured()) {
    return {status: 200, body: {ok: true, persistedLocallyOnly: true}};
  }

  try {
    const admin = getSupabaseAdmin();
    const resellerId = idCheck.data;

    let supportsExtendedProfileCols = true;
    let existingRp: {
      id: string;
      user_id: string | null;
      owner_name?: string | null;
      owner_email?: string | null;
      approval_status: string;
      managed_by_admin?: boolean | null;
      bank_account_holder: string | null;
      bank_name: string | null;
      bank_account_number: string | null;
      bank_ifsc: string | null;
      created_at: string;
    } | null = null;

    const lookupFull = await admin
      .from('reseller_profiles')
      .select(
        'id, user_id, owner_name, owner_email, approval_status, managed_by_admin, bank_account_holder, bank_name, bank_account_number, bank_ifsc, created_at'
      )
      .eq('id', resellerId)
      .maybeSingle();

    if (lookupFull.error && isMissingColumnError(lookupFull.error)) {
      supportsExtendedProfileCols = false;
      const lookupBase = await admin
        .from('reseller_profiles')
        .select(
          'id, user_id, approval_status, bank_account_holder, bank_name, bank_account_number, bank_ifsc, created_at'
        )
        .eq('id', resellerId)
        .maybeSingle();
      if (lookupBase.error || !lookupBase.data) {
        return {status: 404, body: {error: 'Reseller store not found.'}};
      }
      existingRp = lookupBase.data;
    } else if (lookupFull.error || !lookupFull.data) {
      return {status: 404, body: {error: 'Reseller store not found.'}};
    } else {
      existingRp = lookupFull.data;
    }

    const rpUpdates: Record<string, unknown> = {};
    if (parsed.data.status !== undefined) {
      rpUpdates.approval_status = parsed.data.status;
      if (parsed.data.status === 'active') {
        rpUpdates.approved_at = new Date().toISOString();
      }
    }
    if (parsed.data.managedByAdmin !== undefined && supportsExtendedProfileCols) {
      rpUpdates.managed_by_admin = parsed.data.managedByAdmin;
    }
    if (parsed.data.bankDetails) {
      const acc = parsed.data.bankDetails.accountNumber.trim();
      rpUpdates.bank_account_holder = parsed.data.bankDetails.accountHolderName.trim();
      rpUpdates.bank_name = parsed.data.bankDetails.bankName.trim();
      rpUpdates.bank_account_number = acc;
      rpUpdates.bank_account_last4 = acc.length >= 4 ? acc.slice(-4) : acc;
      rpUpdates.bank_ifsc = parsed.data.bankDetails.routingOrIfsc.trim().toUpperCase();
    }

    let updatedRp = existingRp;
    if (Object.keys(rpUpdates).length > 0) {
      const selectCols = supportsExtendedProfileCols
        ? 'id, user_id, owner_name, owner_email, approval_status, managed_by_admin, bank_account_holder, bank_name, bank_account_number, bank_ifsc, created_at'
        : 'id, user_id, approval_status, bank_account_holder, bank_name, bank_account_number, bank_ifsc, created_at';
      const {data: rpNext, error: rpUpdateErr} = await admin
        .from('reseller_profiles')
        .update(rpUpdates)
        .eq('id', resellerId)
        .select(selectCols)
        .single();
      if (rpUpdateErr) {
        return {status: 400, body: {error: rpUpdateErr.message}};
      }
      if (rpNext) updatedRp = rpNext as unknown as typeof existingRp;
    }

    if (parsed.data.status === 'active' && updatedRp.user_id) {
      await admin.from('user_roles').upsert(
        [
          {user_id: updatedRp.user_id, role: 'customer'},
          {user_id: updatedRp.user_id, role: 'reseller'},
        ],
        {onConflict: 'user_id,role', ignoreDuplicates: true}
      );
    }

    const {data: existingRs} = await admin
      .from('reseller_stores')
      .select(
        'id, reseller_id, store_name, slug, tagline, whatsapp_number, custom_domain, custom_domain_status'
      )
      .eq('reseller_id', resellerId)
      .maybeSingle();

    let updatedRs = existingRs ?? null;
    if (updatedRs) {
      const rsUpdates: Record<string, unknown> = {};
      if (parsed.data.status !== undefined) {
        rsUpdates.is_live = parsed.data.status === 'active';
      }
      if (parsed.data.boutiqueName !== undefined) {
        rsUpdates.store_name = parsed.data.boutiqueName.trim();
      }
      if (parsed.data.slug !== undefined) {
        rsUpdates.slug = sanitizeStoreSlug(parsed.data.slug);
      }
      if (parsed.data.storeTagline !== undefined) {
        rsUpdates.tagline = parsed.data.storeTagline.trim();
      }
      if (parsed.data.whatsappNumber !== undefined) {
        rsUpdates.whatsapp_number = parsed.data.whatsappNumber.trim();
      }
      if (parsed.data.customDomain !== undefined) {
        const cleanDomain = sanitizeCustomDomain(parsed.data.customDomain);
        rsUpdates.custom_domain = cleanDomain || null;
        if (parsed.data.customDomainStatus === undefined) {
          rsUpdates.custom_domain_status = cleanDomain ? 'pending_dns' : 'none';
        }
      }
      if (parsed.data.customDomainStatus !== undefined) {
        rsUpdates.custom_domain_status = parsed.data.customDomainStatus;
      }

      if (Object.keys(rsUpdates).length > 0) {
        const {data: rsNext} = await admin
          .from('reseller_stores')
          .update(rsUpdates)
          .eq('id', updatedRs.id)
          .select(
            'id, reseller_id, store_name, slug, tagline, whatsapp_number, custom_domain, custom_domain_status'
          )
          .single();
        if (rsNext) updatedRs = rsNext;
      }
    }

    const listings = updatedRs
      ? ((
          await admin
            .from('reseller_listings')
            .select('product_id, retail_price')
            .eq('reseller_store_id', updatedRs.id)
            .eq('is_active', true)
        ).data ?? []).map((l: {product_id: string; retail_price: number}) => ({
          productId: l.product_id,
          retailPrice: Number(l.retail_price),
        }))
      : [];

    return {
      status: 200,
      body: {
        ok: true,
        store: formatAdminResellerRow(
          {
            ...updatedRp,
            owner_name: updatedRp.owner_name ?? updatedRp.bank_account_holder ?? null,
            owner_email: updatedRp.owner_email ?? null,
            managed_by_admin: updatedRp.managed_by_admin ?? false,
          },
          updatedRs,
          listings
        ),
      },
    };
  } catch (err) {
    return {
      status: 500,
      body: {error: err instanceof Error ? err.message : 'Unable to update reseller store.'},
    };
  }
}

export async function registerIntentResult(
  authUser: AuthenticatedUser,
  payload: unknown
): Promise<ServiceResult> {
  const parsed = registerIntentSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: 'Invalid registration details.',
        details: parsed.error.flatten().fieldErrors,
      },
    };
  }

  if (!isServerSupabaseConfigured()) {
    return {
      status: 200,
      body: {
        ok: true,
        requestedTrack: parsed.data.requestedTrack,
        message: 'Registration track recorded.',
      },
    };
  }

  const admin = getSupabaseAdmin();
  const {requestedTrack, fullName, phone} = parsed.data;
  const cleanEmail = authUser.email.trim().toLowerCase();

  const {data: existingProfile} = await admin
    .from('profiles')
    .select('id, full_name, phone')
    .eq('id', authUser.id)
    .maybeSingle();

  const {error: upsertError} = await admin.from('profiles').upsert(
    {
      id: authUser.id,
      email: cleanEmail,
      full_name: fullName || existingProfile?.full_name || '',
      phone: phone ?? existingProfile?.phone ?? '',
      is_active: true,
    },
    {onConflict: 'id'}
  );

  if (upsertError) {
    return {status: 500, body: {error: 'Unable to save user profile details.'}};
  }

  if (cleanEmail !== resolveBootstrapEmail()) {
    await admin.from('user_roles').upsert(
      [
        {user_id: authUser.id, role: 'customer'},
        {user_id: authUser.id, role: requestedTrack},
      ],
      {onConflict: 'user_id,role', ignoreDuplicates: true}
    );

    if (requestedTrack === 'reseller') {
      await admin
        .from('reseller_profiles')
        .update({user_id: authUser.id})
        .eq('owner_email', cleanEmail)
        .is('user_id', null);
    }
  }

  await admin.from('audit_logs').insert({
    actor_user_id: authUser.id,
    actor_role: 'customer',
    action: 'account.register_intent',
    entity_type: 'profiles',
    entity_id: authUser.id,
    metadata: {requestedTrack},
  });

  return {
    status: 200,
    body: {
      ok: true,
      requestedTrack,
      message: `Account registered for ${requestedTrack} onboarding.`,
    },
  };
}

export async function bootstrapAdminResult(authUser: AuthenticatedUser): Promise<ServiceResult> {
  const bootstrapEmail = resolveBootstrapEmail();

  if (!isServerSupabaseConfigured()) {
    const claimed = claimLocalBootstrapAdmin(authUser.id, bootstrapEmail);
    if (!claimed.ok) {
      return {status: claimed.status, body: {error: claimed.error}};
    }
    return {status: 200, body: {ok: true, message: claimed.message}};
  }

  if (authUser.email.toLowerCase() !== bootstrapEmail) {
    return {
      status: 403,
      body: {
        error: 'This account is not authorized for initial Owner Admin setup.',
      },
    };
  }

  const admin = getSupabaseAdmin();

  const {count, error: countError} = await admin
    .from('user_roles')
    .select('id', {count: 'exact', head: true})
    .eq('role', 'admin');

  if (countError) {
    return {
      status: 500,
      body: {error: 'Unable to verify existing administrator count.'},
    };
  }

  if ((count ?? 0) > 0) {
    return {
      status: 409,
      body: {
        error: 'An Owner Admin account is already configured. One-time bootstrap is locked.',
      },
    };
  }

  const {error: insertError} = await admin.from('user_roles').insert({
    user_id: authUser.id,
    role: 'admin',
    granted_by: authUser.id,
  });

  if (insertError) {
    return {
      status: 500,
      body: {error: 'Failed to assign initial Owner Admin role.'},
    };
  }

  await admin.from('audit_logs').insert({
    actor_user_id: authUser.id,
    actor_role: 'admin',
    action: 'admin.bootstrap_claimed',
    entity_type: 'user_roles',
    entity_id: authUser.id,
    metadata: {email: authUser.email},
  });

  return {
    status: 200,
    body: {
      ok: true,
      message: 'Owner Admin access activated. One-time bootstrap is now permanently locked.',
    },
  };
}

export function getGoogleOAuthStatusResult(): ServiceResult {
  const creds = getGoogleOAuthCredentials();
  const publicSupabase = getPublicSupabaseClientConfig();
  return {
    status: 200,
    body: {
      ok: true,
      configured: Boolean(creds),
      supabaseConfigured: isServerSupabaseConfigured(),
      supabaseUrl: publicSupabase?.url ?? null,
      supabaseAnonKey: publicSupabase?.anonKey ?? null,
    },
  };
}

export function getGoogleOAuthUrlResult(rawTrack: unknown, requestOrigin?: string): ServiceResult {
  const creds = getGoogleOAuthCredentials(requestOrigin);
  if (!creds) {
    return {
      status: 503,
      body: {
        configured: false,
        error:
          'Google OAuth is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in AI Studio Secrets, or enable Google Auth in Supabase.',
      },
    };
  }

  const track = rawTrack === 'supplier' ? 'supplier' : 'reseller';
  const state = createOAuthStateToken(track);
  const params = new URLSearchParams({
    client_id: creds.clientId,
    redirect_uri: creds.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account',
    state,
  });

  return {
    status: 200,
    body: {
      ok: true,
      configured: true,
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    },
  };
}

export async function handleGoogleOAuthCallbackHtml(query: {
  code?: unknown;
  state?: unknown;
  error?: unknown;
  requestOrigin?: string;
}): Promise<{status: number; html: string}> {
  if (typeof query.error === 'string' && query.error) {
    return {
      status: 400,
      html: renderPopupPostMessageHtml(
        {type: 'LUXURAA_GOOGLE_AUTH_ERROR', error: 'Google sign-in was cancelled or declined.'},
        'Google sign-in was cancelled. You may close this window.'
      ),
    };
  }

  const code = typeof query.code === 'string' ? query.code.trim() : '';
  const state = typeof query.state === 'string' ? query.state.trim() : '';
  if (!code || !state) {
    return {
      status: 400,
      html: renderPopupPostMessageHtml(
        {type: 'LUXURAA_GOOGLE_AUTH_ERROR', error: 'Missing Google authorization code or state.'},
        'Missing Google authorization parameters. You may close this window.'
      ),
    };
  }

  const stateCheck = verifyOAuthStateToken(state);
  if (!stateCheck.ok) {
    return {
      status: 400,
      html: renderPopupPostMessageHtml(
        {type: 'LUXURAA_GOOGLE_AUTH_ERROR', error: stateCheck.error},
        stateCheck.error
      ),
    };
  }

  const creds = getGoogleOAuthCredentials(query.requestOrigin);
  if (!creds) {
    return {
      status: 503,
      html: renderPopupPostMessageHtml(
        {type: 'LUXURAA_GOOGLE_AUTH_ERROR', error: 'Google OAuth is not configured on the server.'},
        'Google OAuth is not configured.'
      ),
    };
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({
        code,
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        redirect_uri: creds.redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenRes.ok) {
      return {
        status: 401,
        html: renderPopupPostMessageHtml(
          {type: 'LUXURAA_GOOGLE_AUTH_ERROR', error: 'Failed to verify Google login code.'},
          'Google sign-in verification failed. Please try again.'
        ),
      };
    }

    const tokenJson = (await tokenRes.json()) as {access_token?: string};
    if (!tokenJson.access_token) {
      return {
        status: 401,
        html: renderPopupPostMessageHtml(
          {type: 'LUXURAA_GOOGLE_AUTH_ERROR', error: 'Google did not issue an access token.'},
          'Google did not issue an access token.'
        ),
      };
    }

    const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: {Authorization: `Bearer ${tokenJson.access_token}`},
    });
    if (!profileRes.ok) {
      return {
        status: 401,
        html: renderPopupPostMessageHtml(
          {type: 'LUXURAA_GOOGLE_AUTH_ERROR', error: 'Unable to retrieve Google profile.'},
          'Unable to load your Google profile.'
        ),
      };
    }

    const profile = (await profileRes.json()) as {
      email?: string;
      email_verified?: boolean;
      name?: string;
    };

    if (!profile.email || profile.email_verified !== true) {
      return {
        status: 403,
        html: renderPopupPostMessageHtml(
          {
            type: 'LUXURAA_GOOGLE_AUTH_ERROR',
            error: 'Your Google account must have a verified email address.',
          },
          'Verified Google email required.'
        ),
      };
    }

    const cleanEmail = profile.email.trim().toLowerCase();
    const isBootstrapEmail = cleanEmail === resolveBootstrapEmail();
    const upserted = upsertGoogleLocalUser({
      email: cleanEmail,
      fullName: profile.name || cleanEmail.split('@')[0],
      requestedTrack: stateCheck.track,
      isBootstrapEmail,
    });

    if (!upserted.ok) {
      return {
        status: upserted.status,
        html: renderPopupPostMessageHtml(
          {type: 'LUXURAA_GOOGLE_AUTH_ERROR', error: upserted.error},
          upserted.error
        ),
      };
    }

    const exchangeCode = createOneTimeExchangeCode(upserted.user.id);
    return {
      status: 200,
      html: renderPopupPostMessageHtml(
        {type: 'LUXURAA_GOOGLE_AUTH_CODE', code: exchangeCode},
        'Google authentication complete. Returning to Luxuraa...'
      ),
    };
  } catch {
    return {
      status: 500,
      html: renderPopupPostMessageHtml(
        {type: 'LUXURAA_GOOGLE_AUTH_ERROR', error: 'Unexpected error communicating with Google.'},
        'Unexpected Google authentication error. Please try again.'
      ),
    };
  }
}

export function exchangeGoogleCodeResult(payload: unknown): ServiceResult {
  if (isServerSupabaseConfigured()) {
    return {
      status: 400,
      body: {error: 'Use Supabase Google OAuth when Supabase is configured.'},
    };
  }

  const parsed = googleExchangeSchema.safeParse(payload);
  if (!parsed.success) {
    return {status: 400, body: {error: 'Invalid Google sign-in code.'}};
  }

  const consumed = consumeOneTimeExchangeCode(parsed.data.code);
  if (!consumed.ok) {
    return {status: consumed.status, body: {error: consumed.error}};
  }

  const isBootstrapEmail = consumed.user.email.toLowerCase() === resolveBootstrapEmail();
  const hasAdmin = consumed.user.roles.includes('admin');

  return {
    status: 200,
    body: {
      ok: true,
      token: consumed.token,
      account: toPublicLocalUser(consumed.user),
      message:
        isBootstrapEmail && !hasAdmin
          ? 'Signed in with Super Admin Google account. Click "Activate Super Admin" to unlock Owner Admin access.'
          : 'Signed in with Google.',
    },
  };
}
