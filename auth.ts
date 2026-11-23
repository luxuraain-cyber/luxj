import {Router, type Response} from 'express';
import {z} from 'zod';
import {getSupabaseAdmin} from '../lib/supabaseAdmin.ts';
import {requireAuth, type AuthRequest} from '../middleware/auth.ts';

export const authRouter = Router();

const registerIntentSchema = z.object({
  requestedTrack: z.enum(['customer', 'reseller', 'supplier']),
  fullName: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().max(30).optional(),
});

/**
 * GET /api/auth/me
 * Returns the authenticated user's verified profile, roles, and partner approval states.
 */
authRouter.get('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  const authUser = req.authUser!;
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

  res.json({
    id: authUser.id,
    email: authUser.email,
    roles: authUser.roles,
    profile: profileRes.data ?? null,
    resellerStatus: resellerRes.data?.approval_status ?? 'none',
    supplierStatus: supplierRes.data?.verification_status ?? 'none',
  });
});

/**
 * POST /api/auth/register-intent
 * Updates basic profile details for a newly signed-up user.
 * Never grants admin, fulfilment_staff, or approved partner roles.
 */
authRouter.post('/register-intent', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = registerIntentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid registration details.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const authUser = req.authUser!;
  const admin = getSupabaseAdmin();
  const {requestedTrack, fullName, phone} = parsed.data;

  const {error: upsertError} = await admin.from('profiles').upsert(
    {
      id: authUser.id,
      email: authUser.email,
      full_name: fullName ?? null,
      phone: phone ?? null,
    },
    {onConflict: 'id'}
  );

  if (upsertError) {
    res.status(500).json({error: 'Unable to save user profile details.'});
    return;
  }

  await admin.from('audit_logs').insert({
    actor_user_id: authUser.id,
    actor_role: 'customer',
    action: 'account.register_intent',
    entity_type: 'profiles',
    entity_id: authUser.id,
    metadata: {requestedTrack},
  });

  res.json({
    ok: true,
    requestedTrack,
    message:
      requestedTrack === 'customer'
        ? 'Customer profile initialized.'
        : `Account registered for ${requestedTrack} onboarding. Admin approval is required before partner access activates.`,
  });
});

/**
 * POST /api/auth/bootstrap-admin
 * Secure one-time Owner Admin bootstrap:
 * 1. Requires valid Supabase JWT.
 * 2. Requires server env ADMIN_BOOTSTRAP_EMAIL to be set and match the verified email.
 * 3. Succeeds ONLY when zero 'admin' rows exist in public.user_roles.
 * 4. Writes an audit log record.
 */
authRouter.post('/bootstrap-admin', requireAuth, async (req: AuthRequest, res: Response) => {
  const bootstrapEmail = (process.env.ADMIN_BOOTSTRAP_EMAIL || '').trim().toLowerCase();
  if (!bootstrapEmail) {
    res.status(403).json({
      error: 'Initial admin bootstrap is disabled (ADMIN_BOOTSTRAP_EMAIL is not configured).',
    });
    return;
  }

  const authUser = req.authUser!;
  if (authUser.email.toLowerCase() !== bootstrapEmail) {
    res.status(403).json({
      error: 'This account is not authorized for initial Owner Admin setup.',
    });
    return;
  }

  const admin = getSupabaseAdmin();

  const {count, error: countError} = await admin
    .from('user_roles')
    .select('id', {count: 'exact', head: true})
    .eq('role', 'admin');

  if (countError) {
    res.status(500).json({error: 'Unable to verify existing administrator count.'});
    return;
  }

  if ((count ?? 0) > 0) {
    res.status(409).json({
      error: 'An Owner Admin account is already configured. One-time bootstrap is locked.',
    });
    return;
  }

  const {error: insertError} = await admin.from('user_roles').insert({
    user_id: authUser.id,
    role: 'admin',
    granted_by: authUser.id,
  });

  if (insertError) {
    res.status(500).json({error: 'Failed to assign initial Owner Admin role.'});
    return;
  }

  await admin.from('audit_logs').insert({
    actor_user_id: authUser.id,
    actor_role: 'admin',
    action: 'admin.bootstrap_claimed',
    entity_type: 'user_roles',
    entity_id: authUser.id,
    metadata: {email: authUser.email},
  });

  res.json({
    ok: true,
    message: 'Owner Admin access activated. One-time bootstrap is now permanently locked.',
  });
});
