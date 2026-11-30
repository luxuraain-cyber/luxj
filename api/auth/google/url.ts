import {getGoogleOAuthUrlResult} from '../../../server/lib/authService.ts';
import {
  getQueryParam,
  getRequestOrigin,
  sendJson,
  type VercelRequest,
  type VercelResponse,
} from '../../../server/lib/vercelAdapter.ts';

export default function handler(req: VercelRequest, res: VercelResponse): void {
  if (req.method !== 'GET') {
    sendJson(res, 405, {error: 'Method not allowed.'});
    return;
  }

  const track = getQueryParam(req, 'track');
  const result = getGoogleOAuthUrlResult(track, getRequestOrigin(req));
  sendJson(res, result.status, result.body);
}
