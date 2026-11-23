import {authenticateBearerHeader, bootstrapAdminResult} from '../../server/lib/authService.ts';
import {
  getAuthorizationHeader,
  sendJson,
  type VercelRequest,
  type VercelResponse,
} from '../../server/lib/vercelAdapter.ts';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, {error: 'Method not allowed.'});
    return;
  }

  const auth = await authenticateBearerHeader(getAuthorizationHeader(req));
  if (!auth.ok) {
    sendJson(res, auth.status, {error: auth.error});
    return;
  }

  const result = await bootstrapAdminResult(auth.user);
  sendJson(res, result.status, result.body);
}
