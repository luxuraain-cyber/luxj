import {Router, type Request, type Response} from 'express';
import {
  adminCreateResellerResult,
  adminUpdateResellerResult,
  bootstrapAdminResult,
  exchangeGoogleCodeResult,
  getAuthMeResult,
  getGoogleOAuthStatusResult,
  getGoogleOAuthUrlResult,
  getMyResellerStoreResult,
  listAdminResellersResult,
  localLoginResult,
  localSignUpResult,
  logoutResult,
  registerIntentResult,
  submitPublicResellerApplicationResult,
  updatePasswordResult,
  updateProfileResult,
  upsertMyResellerStoreResult,
} from '../lib/authService.ts';
import {requireAuth, type AuthRequest} from '../middleware/auth.ts';

export const authRouter = Router();

function handleRouteError(res: Response, err: unknown, fallback: string) {
  const message = err instanceof Error && err.message ? err.message : fallback;
  res.status(500).json({error: message});
}

/**
 * POST /api/auth/signup
 * Creates a new user account with scrypt password hashing or Supabase Admin provisioning.
 */
authRouter.post('/signup', async (req: Request, res: Response) => {
  try {
    const result = await localSignUpResult(req.body);
    res.status(result.status).json(result.body);
  } catch (err) {
    handleRouteError(res, err, 'Unable to create partner account right now.');
  }
});

/**
 * POST /api/auth/login
 * Verifies user credentials against scrypt hashes and returns an HMAC-signed Bearer token.
 */
authRouter.post('/login', async (req: Request, res: Response) => {
  try {
    const result = await localLoginResult(req.body);
    res.status(result.status).json(result.body);
  } catch (err) {
    handleRouteError(res, err, 'Unable to sign in right now.');
  }
});

/**
 * GET /api/auth/google/status
 * Reports whether Google OAuth or Supabase Auth is configured on the server.
 */
authRouter.get('/google/status', (_req: Request, res: Response) => {
  const result = getGoogleOAuthStatusResult();
  res.status(result.status).json(result.body);
});

function resolveRequestOrigin(req: Request): string | undefined {
  const host = req.get('x-forwarded-host') || req.get('host');
  if (!host) return undefined;
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  return `${proto}://${host.split(',')[0].trim()}`;
}

/**
 * GET /api/auth/google/url
 * Returns Google's authorization URL with a signed state token for popup OAuth.
 */
authRouter.get('/google/url', (req: Request, res: Response) => {
  const result = getGoogleOAuthUrlResult(req.query.track, resolveRequestOrigin(req));
  res.status(result.status).json(result.body);
});

/**
 * POST /api/auth/google/exchange
 * Exchanges a single-use server OAuth code for a signed Bearer token.
 */
authRouter.post('/google/exchange', (req: Request, res: Response) => {
  const result = exchangeGoogleCodeResult(req.body);
  res.status(result.status).json(result.body);
});

/**
 * POST /api/auth/logout
 * Revokes the active session token.
 */
authRouter.post('/logout', requireAuth, (req: AuthRequest, res: Response) => {
  const result = logoutResult(req.authUser!);
  res.status(result.status).json(result.body);
});

/**
 * GET /api/auth/me
 * Returns the authenticated user's verified profile, roles, and partner approval states.
 */
authRouter.get('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const result = await getAuthMeResult(req.authUser!);
    res.status(result.status).json(result.body);
  } catch (err) {
    handleRouteError(res, err, 'Unable to load account profile.');
  }
});

/**
 * PUT /api/auth/profile
 * Updates authenticated user's full name and phone number.
 */
authRouter.put('/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const result = await updateProfileResult(req.authUser!, req.body);
    res.status(result.status).json(result.body);
  } catch (err) {
    handleRouteError(res, err, 'Unable to update profile.');
  }
});

/**
 * POST /api/auth/password
 * Updates authenticated user's password after verifying their current password.
 */
authRouter.post('/password', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const result = await updatePasswordResult(req.authUser!, req.body);
    res.status(result.status).json(result.body);
  } catch (err) {
    handleRouteError(res, err, 'Unable to update password.');
  }
});

/**
 * POST /api/auth/register-intent
 * Updates basic profile details for a newly signed-up user.
 * Never grants admin, fulfilment_staff, or approved partner roles.
 */
authRouter.post('/register-intent', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const result = await registerIntentResult(req.authUser!, req.body);
    res.status(result.status).json(result.body);
  } catch (err) {
    handleRouteError(res, err, 'Unable to record partner registration intent.');
  }
});

/**
 * GET /api/auth/reseller-store
 * Returns the authenticated user's reseller profile & store record (if any).
 */
authRouter.get('/reseller-store', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const result = await getMyResellerStoreResult(req.authUser!);
    res.status(result.status).json(result.body);
  } catch (err) {
    handleRouteError(res, err, 'Unable to load reseller store.');
  }
});

/**
 * POST /api/auth/reseller-store
 * Creates or updates the authenticated user's reseller store (always pending_approval until Admin activates).
 */
authRouter.post('/reseller-store', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const result = await upsertMyResellerStoreResult(req.authUser!, req.body);
    res.status(result.status).json(result.body);
  } catch (err) {
    handleRouteError(res, err, 'Unable to save reseller store.');
  }
});

/**
 * POST /api/auth/reseller-application
 * Submits a new pending reseller storefront application from the public Resellers portal.
 */
authRouter.post('/reseller-application', async (req: Request, res: Response) => {
  try {
    const clientIp =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0]
        : req.ip) || 'unknown';
    const result = await submitPublicResellerApplicationResult(req.body, clientIp);
    res.status(result.status).json(result.body);
  } catch (err) {
    handleRouteError(res, err, 'Unable to submit reseller application.');
  }
});

/**
 * GET /api/auth/admin/resellers
 * Owner Admin endpoint returning all reseller applications and stores across the platform.
 */
authRouter.get('/admin/resellers', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const result = await listAdminResellersResult(req.authUser!);
    res.status(result.status).json(result.body);
  } catch (err) {
    handleRouteError(res, err, 'Unable to load reseller stores.');
  }
});

/**
 * POST /api/auth/admin/resellers
 * Owner Admin endpoint creating and activating a new reseller store.
 */
authRouter.post('/admin/resellers', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const result = await adminCreateResellerResult(req.authUser!, req.body);
    res.status(result.status).json(result.body);
  } catch (err) {
    handleRouteError(res, err, 'Unable to create reseller store.');
  }
});

/**
 * PATCH /api/auth/admin/resellers/:id
 * Owner Admin endpoint updating reseller approval status, store details, bank info, or domain status.
 */
authRouter.patch('/admin/resellers/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const result = await adminUpdateResellerResult(req.authUser!, req.params.id, req.body);
    res.status(result.status).json(result.body);
  } catch (err) {
    handleRouteError(res, err, 'Unable to update reseller store.');
  }
});

/**
 * POST /api/auth/bootstrap-admin
 * Secure one-time Owner Admin bootstrap.
 */
authRouter.post('/bootstrap-admin', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const result = await bootstrapAdminResult(req.authUser!);
    res.status(result.status).json(result.body);
  } catch (err) {
    handleRouteError(res, err, 'Unable to verify admin activation.');
  }
});
