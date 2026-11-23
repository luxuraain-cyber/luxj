import {isServerSupabaseConfigured} from '../server/lib/supabaseAdmin.ts';
import {sendJson, type VercelRequest, type VercelResponse} from '../server/lib/vercelAdapter.ts';

export default function handler(req: VercelRequest, res: VercelResponse): void {
  if (req.method !== 'GET') {
    sendJson(res, 405, {error: 'Method not allowed.'});
    return;
  }

  sendJson(res, 200, {
    ok: true,
    service: 'luxuraa-api',
    phase: 1,
    supabaseConfigured: isServerSupabaseConfigured(),
    timestamp: new Date().toISOString(),
  });
}
