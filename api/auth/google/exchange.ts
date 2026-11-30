import {exchangeGoogleCodeResult} from '../../../server/lib/authService.ts';
import {
  readJsonBody,
  sendJson,
  type VercelRequest,
  type VercelResponse,
} from '../../../server/lib/vercelAdapter.ts';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, {error: 'Method not allowed.'});
    return;
  }

  const body = await readJsonBody(req);
  const result = exchangeGoogleCodeResult(body);
  sendJson(res, result.status, result.body);
}
