import {handleGoogleOAuthCallbackHtml} from '../../server/lib/authService.ts';
import {
  getQueryParam,
  getRequestOrigin,
  sendHtml,
  type VercelRequest,
  type VercelResponse,
} from '../../server/lib/vercelAdapter.ts';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendHtml(res, 405, '<p>Method not allowed.</p>');
    return;
  }

  const result = await handleGoogleOAuthCallbackHtml({
    code: getQueryParam(req, 'code'),
    state: getQueryParam(req, 'state'),
    error: getQueryParam(req, 'error'),
    requestOrigin: getRequestOrigin(req),
  });
  sendHtml(res, result.status, result.html);
}
