import {z} from 'zod';
import {getSupabaseAdmin, isServerSupabaseConfigured} from './supabaseAdmin.ts';

export interface AuthenticatedUser {
  id: string;
  email: string;
  roles: string[];
}

export interface ServiceResult<T = Record<string, unknown>> {
  status: number;
  body: T;
}

const registerIntentSchema = z.object({
  requestedTrack: z.enum(['customer', 'reseller', 'supplier']),
  fullName: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().max(30).optional(),
});

export async function authenticateBearerHeader(
  authHeader?: string
): Promise<{ok: true; user: AuthenticatedUser} | {ok: false; status: number; error: string}> {
  if (!isServerSupabaseConfigured()) {
    return {
      ok: false,
      status: 503,
      error: 'Server Supabase credentials are not configured yet.',
    };
  }

  const match = (authHeader || '').match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();

  if (!token) {
    return {ok: false, status: 401, error: 'Missing Authorization bearer token.'};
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

export async function getAuthMeResult(authUser: AuthenticatedUser): Promise<ServiceResult> {
  const admin = getSupabaseAdmin();

  const [profileRes, resellerRes, supplierRes] = await Promise.all([
    admin
      .from('profiles')
      .select('id, email, full_name, phone, avatar_url, created_at, updated_at')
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

  const admin = getSupabaseAdmin();
  const {requestedTrack, fullName, phone} = parsed.data;

  const {error: upsertError} = await admin.from('profiles').upsert(
    {
      id: authUser.id,
      email: authUser.email,
      full_name: fullName ?? '',
      phone: phone ?? '',
    },
    {onConflict: 'id'}
  );

  if (upsertError) {
    return {status: 500, body: {error: 'Unable to save user profile details.'}};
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
      message:
        requestedTrack === 'customer'
          ? 'Customer profile initialized.'
          : `Account registered for ${requestedTrack} onboarding. Admin approval is required before partner access activates.`,
    },
  };
}

export async function bootstrapAdminResult(authUser: AuthenticatedUser): Promise<ServiceResult> {
  const bootstrapEmail = (
    process.env.ADMIN_BOOTSTRAP_EMAIL || 'luxuraain@gmail.com'
  )
    .trim()
    .toLowerCase();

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
