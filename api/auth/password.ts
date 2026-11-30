import {authenticateBearerHeader, updatePasswordResult} from '../../server/lib/authService.ts';
import {
  getAuthorizationHeader,
  readJsonBody,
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

  const body = await readJsonBody(req);
  const result = await updatePasswordResult(auth.user, body);
  sendJson(res, result.status, result.body);
}
