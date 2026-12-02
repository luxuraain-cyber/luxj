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
  boutiqueName: z.string().trim().min(2).max(100),
  slug: z.string().trim().min(2).max(60).optional(),
  customDomain: z.string().trim().max(120).optional(),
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
    .slice(0, 42);
  return cleaned.length >= 2 ? cleaned : `store-${Math.floor(1000 + Math.random() * 8999)}`;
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
    userId: string;
    email: string;
    ownerName: string;
    boutiqueName: string;
    slug?: string;
    customDomain?: string;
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
  const cleanDomain = sanitizeCustomDomain(params.customDomain);

  // Check if profile already exists for this user_id, or unclaimed matching owner_email
  const {data: existingByUser} = await admin
    .from('reseller_profiles')
    .select('id, user_id, approval_status, managed_by_admin, created_at')
    .eq('user_id', params.userId)
    .maybeSingle();

  let profileRow = existingByUser;
  if (!profileRow && cleanEmail) {
    const {data: unclaimedByEmail} = await admin
      .from('reseller_profiles')
      .select('id, user_id, approval_status, managed_by_admin, created_at')
      .eq('owner_email', cleanEmail)
      .is('user_id', null)
      .maybeSingle();
    if (unclaimedByEmail) {
      const {data: linked} = await admin
        .from('reseller_profiles')
        .update({user_id: params.userId})
        .eq('id', unclaimedByEmail.id)
        .select('id, user_id, approval_status, managed_by_admin, created_at')
        .single();
      profileRow = linked ?? unclaimedByEmail;
    }
  }

  if (!profileRow) {
    const {data: insertedProfile, error: profileErr} = await admin
      .from('reseller_profiles')
      .insert({
        user_id: params.userId,
        owner_name: params.ownerName.trim(),
        owner_email: cleanEmail,
        approval_status: 'pending_approval',
        managed_by_admin: false,
        bank_account_holder: holder,
        bank_name: bankName,
        bank_account_number: accountNumber,
        bank_account_last4: last4,
        bank_ifsc: ifsc,
      })
      .select('id, user_id, approval_status, managed_by_admin, created_at')
      .single();

    if (profileErr || !insertedProfile) {
      throw new Error(profileErr?.message || 'Unable to create reseller profile.');
    }
    profileRow = insertedProfile;
  } else {
    await admin
      .from('reseller_profiles')
      .update({
        owner_name: params.ownerName.trim(),
        owner_email: cleanEmail,
        ...(bankName || accountNumber || ifsc
          ? {
              bank_account_holder: holder,
              bank_name: bankName,
              bank_account_number: accountNumber,
              bank_account_last4: last4,
              bank_ifsc: ifsc,
            }
          : {}),
      })
      .eq('id', profileRow.id);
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
      candidateSlug = `${baseSlug.slice(0, 36)}-${Math.floor(100 + Math.random() * 899)}`;
    }

    const {data: insertedStore, error: storeErr} = await admin
      .from('reseller_stores')
      .insert({
        reseller_id: profileRow.id,
        store_name: params.boutiqueName.trim(),
        slug: candidateSlug,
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
    const {data: updatedStore} = await admin
      .from('reseller_stores')
      .update({
        store_name: params.boutiqueName.trim(),
        ...(cleanDomain
          ? {
              custom_domain: cleanDomain,
              custom_domain_status: 'pending_dns',
            }
          : {}),
      })
      .eq('id', storeRow.id)
      .select('id, store_name, slug, custom_domain, custom_domain_status, tagline, whatsapp_number, is_live')
      .single();
    if (updatedStore) {
      storeRow = updatedStore;
    }
  }

  return {
    id: profileRow.id,
    userId: params.userId,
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

  let {data: rp} = await admin
    .from('reseller_profiles')
    .select(
      'id, user_id, owner_name, owner_email, approval_status, managed_by_admin, bank_account_holder, bank_name, bank_account_number, bank_ifsc, created_at'
    )
    .eq('user_id', authUser.id)
    .maybeSingle();

  if (!rp && cleanEmail) {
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

    const store = await createOrLinkResellerStoreForUser(admin, {
      userId: authUser.id,
      email: cleanEmail,
      ownerName: parsed.data.ownerName,
      boutiqueName: parsed.data.boutiqueName,
      slug: parsed.data.slug,
      customDomain: parsed.data.customDomain,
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
    return {
      status: 500,
      body: {
        error: err instanceof Error ? err.message : 'Unable to save your reseller store right now.',
      },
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
