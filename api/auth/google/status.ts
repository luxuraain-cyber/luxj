import {getGoogleOAuthStatusResult} from '../../../server/lib/authService.ts';
import {
  sendJson,
  type VercelRequest,
  type VercelResponse,
} from '../../../server/lib/vercelAdapter.ts';

export default function handler(req: VercelRequest, res: VercelResponse): void {
  if (req.method !== 'GET') {
    sendJson(res, 405, {error: 'Method not allowed.'});
    return;
  }

  const result = getGoogleOAuthStatusResult();
  sendJson(res, result.status, result.body);
}
