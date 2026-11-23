import type {NextFunction, Request, Response} from 'express';
import {getSupabaseAdmin, isServerSupabaseConfigured} from '../lib/supabaseAdmin.ts';

export interface AuthenticatedUser {
  id: string;
  email: string;
  roles: string[];
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!isServerSupabaseConfigured()) {
    res.status(503).json({
      error: 'Server Supabase credentials are not configured yet.',
    });
    return;
  }

  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();

  if (!token) {
    res.status(401).json({error: 'Missing Authorization bearer token.'});
    return;
  }

  try {
    const admin = getSupabaseAdmin();
    const {data, error} = await admin.auth.getUser(token);

    if (error || !data.user) {
      res.status(401).json({error: 'Invalid or expired authentication token.'});
      return;
    }

    const {data: roleRows} = await admin
      .from('user_roles')
      .select('role')
      .eq('user_id', data.user.id);

    const roles = Array.isArray(roleRows)
      ? roleRows.map((row: {role: string}) => row.role).filter(Boolean)
      : [];

    req.authUser = {
      id: data.user.id,
      email: (data.user.email || '').toLowerCase(),
      roles: roles.length > 0 ? roles : ['customer'],
    };

    next();
  } catch {
    res.status(401).json({error: 'Unable to verify authentication session.'});
  }
}
