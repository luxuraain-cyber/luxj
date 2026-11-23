import type {NextFunction, Request, Response} from 'express';
import {authenticateBearerHeader, type AuthenticatedUser} from '../lib/authService.ts';

export type {AuthenticatedUser};

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const result = await authenticateBearerHeader(req.headers.authorization);
  if (!result.ok) {
    res.status(result.status).json({error: result.error});
    return;
  }
  req.authUser = result.user;
  next();
}
