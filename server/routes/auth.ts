import {Router, type Response} from 'express';
import {
  bootstrapAdminResult,
  getAuthMeResult,
  registerIntentResult,
} from '../lib/authService.ts';
import {requireAuth, type AuthRequest} from '../middleware/auth.ts';

export const authRouter = Router();

/**
 * GET /api/auth/me
 * Returns the authenticated user's verified profile, roles, and partner approval states.
 */
authRouter.get('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await getAuthMeResult(req.authUser!);
  res.status(result.status).json(result.body);
});

/**
 * POST /api/auth/register-intent
 * Updates basic profile details for a newly signed-up user.
 * Never grants admin, fulfilment_staff, or approved partner roles.
 */
authRouter.post('/register-intent', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await registerIntentResult(req.authUser!, req.body);
  res.status(result.status).json(result.body);
});

/**
 * POST /api/auth/bootstrap-admin
 * Secure one-time Owner Admin bootstrap.
 */
authRouter.post('/bootstrap-admin', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await bootstrapAdminResult(req.authUser!);
  res.status(result.status).json(result.body);
});
