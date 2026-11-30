import {
  authenticateBearerHeader,
  bootstrapAdminResult,
  exchangeGoogleCodeResult,
  getAuthMeResult,
  getGoogleOAuthStatusResult,
  getGoogleOAuthUrlResult,
  handleGoogleOAuthCallbackHtml,
  localLoginResult,
  localSignUpResult,
  logoutResult,
  registerIntentResult,
  updatePasswordResult,
  updateProfileResult,
} from '../server/lib/authService.ts';
import {
  calculateAdminPricingPreviewResult,
  calculateOrCreateOrderResult,
  calculateResellerProfitResult,
  getAdminOrdersFinancialResult,
  getAdminPricingSettingsResult,
  getPublicStorefrontCatalogResult,
  listAdminPricingProductsResult,
  listResellerCatalogProductsResult,
  recalculateAdminProductsPricingResult,
  updateAdminPricingSettingsResult,
  upsertAdminPricingProductResult,
  upsertResellerListingResult,
} from '../server/lib/pricingService.ts';
import {isServerSupabaseConfigured} from '../server/lib/supabaseAdmin.ts';
import {
  getAuthorizationHeader,
  getQueryParam,
  getRequestOrigin,
  readJsonBody,
  sendHtml,
  sendJson,
  type VercelRequest,
  type VercelResponse,
} from '../server/lib/vercelAdapter.ts';

function resolveNormalizedRoute(req: VercelRequest): string {
  const rewritten = getQueryParam(req, '__route');
  if (rewritten) {
    const cleaned = rewritten.replace(/^\/+|\/+$/g, '').replace(/^api\//, '');
    return cleaned;
  }

  const rawUrl = req.url || '/';
  try {
    const pathname = new URL(rawUrl, 'http://localhost').pathname;
    return pathname.replace(/^\/+|\/+$/g, '').replace(/^api\//, '');
  } catch {
    return rawUrl.split('?')[0].replace(/^\/+|\/+$/g, '').replace(/^api\//, '');
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const route = resolveNormalizedRoute(req);
  const method = (req.method || 'GET').toUpperCase();

  try {
    if (route === 'health') {
      if (method !== 'GET') {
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
      return;
    }

    if (route === 'auth/callback') {
      if (method !== 'GET') {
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
      return;
    }

    if (route === 'auth/google/status') {
      if (method !== 'GET') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const result = getGoogleOAuthStatusResult();
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'auth/google/url') {
      if (method !== 'GET') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const track = getQueryParam(req, 'track');
      const result = getGoogleOAuthUrlResult(track, getRequestOrigin(req));
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'auth/google/exchange') {
      if (method !== 'POST') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const body = await readJsonBody(req);
      const result = exchangeGoogleCodeResult(body);
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'auth/signup') {
      if (method !== 'POST') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const body = await readJsonBody(req);
      const result = await localSignUpResult(body);
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'auth/login') {
      if (method !== 'POST') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const body = await readJsonBody(req);
      const result = await localLoginResult(body);
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'auth/me') {
      if (method !== 'GET') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const auth = await authenticateBearerHeader(getAuthorizationHeader(req));
      if (!auth.ok) {
        sendJson(res, auth.status, {error: auth.error});
        return;
      }
      const result = await getAuthMeResult(auth.user);
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'auth/logout') {
      if (method !== 'POST') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const auth = await authenticateBearerHeader(getAuthorizationHeader(req));
      if (!auth.ok) {
        sendJson(res, auth.status, {error: auth.error});
        return;
      }
      const result = logoutResult(auth.user);
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'auth/profile') {
      if (method !== 'PUT') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const auth = await authenticateBearerHeader(getAuthorizationHeader(req));
      if (!auth.ok) {
        sendJson(res, auth.status, {error: auth.error});
        return;
      }
      const body = await readJsonBody(req);
      const result = await updateProfileResult(auth.user, body);
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'auth/password') {
      if (method !== 'POST') {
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
      return;
    }

    if (route === 'auth/bootstrap-admin') {
      if (method !== 'POST') {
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
      return;
    }

    if (route === 'auth/register-intent') {
      if (method !== 'POST') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const auth = await authenticateBearerHeader(getAuthorizationHeader(req));
      if (!auth.ok) {
        sendJson(res, auth.status, {error: auth.error});
        return;
      }
      const body = await readJsonBody(req);
      const result = await registerIntentResult(auth.user, body);
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'pricing/settings') {
      const auth = await authenticateBearerHeader(getAuthorizationHeader(req));
      if (!auth.ok) {
        sendJson(res, auth.status, {error: auth.error});
        return;
      }
      if (method === 'GET') {
        const result = await getAdminPricingSettingsResult(auth.user);
        sendJson(res, result.status, result.body);
        return;
      }
      if (method === 'PUT') {
        const body = await readJsonBody(req);
        const result = await updateAdminPricingSettingsResult(auth.user, body);
        sendJson(res, result.status, result.body);
        return;
      }
      sendJson(res, 405, {error: 'Method not allowed.'});
      return;
    }

    if (route === 'pricing/calculate') {
      if (method !== 'POST') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const auth = await authenticateBearerHeader(getAuthorizationHeader(req));
      if (!auth.ok) {
        sendJson(res, auth.status, {error: auth.error});
        return;
      }
      const body = await readJsonBody(req);
      const result = await calculateAdminPricingPreviewResult(auth.user, body);
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'pricing/recalculate') {
      if (method !== 'POST') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const auth = await authenticateBearerHeader(getAuthorizationHeader(req));
      if (!auth.ok) {
        sendJson(res, auth.status, {error: auth.error});
        return;
      }
      const body = await readJsonBody(req);
      const result = await recalculateAdminProductsPricingResult(auth.user, body);
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'pricing/products') {
      const auth = await authenticateBearerHeader(getAuthorizationHeader(req));
      if (!auth.ok) {
        sendJson(res, auth.status, {error: auth.error});
        return;
      }
      if (method === 'GET') {
        const result = await listAdminPricingProductsResult(auth.user);
        sendJson(res, result.status, result.body);
        return;
      }
      if (method === 'POST') {
        const body = await readJsonBody(req);
        const result = await upsertAdminPricingProductResult(auth.user, body);
        sendJson(res, result.status, result.body);
        return;
      }
      sendJson(res, 405, {error: 'Method not allowed.'});
      return;
    }

    if (route.startsWith('pricing/products/')) {
      if (method !== 'PUT') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const auth = await authenticateBearerHeader(getAuthorizationHeader(req));
      if (!auth.ok) {
        sendJson(res, auth.status, {error: auth.error});
        return;
      }
      const productId = route.slice('pricing/products/'.length);
      const body = await readJsonBody(req);
      const result = await upsertAdminPricingProductResult(auth.user, body, productId);
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'pricing/orders') {
      if (method !== 'GET') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const auth = await authenticateBearerHeader(getAuthorizationHeader(req));
      if (!auth.ok) {
        sendJson(res, auth.status, {error: auth.error});
        return;
      }
      const result = await getAdminOrdersFinancialResult(auth.user);
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'reseller/products') {
      if (method !== 'GET') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const auth = await authenticateBearerHeader(getAuthorizationHeader(req));
      if (!auth.ok) {
        sendJson(res, auth.status, {error: auth.error});
        return;
      }
      const result = await listResellerCatalogProductsResult(
        auth.user,
        getQueryParam(req, 'storeId')
      );
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'reseller/calculator') {
      if (method !== 'POST') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const auth = await authenticateBearerHeader(getAuthorizationHeader(req));
      if (!auth.ok) {
        sendJson(res, auth.status, {error: auth.error});
        return;
      }
      const body = await readJsonBody(req);
      const result = await calculateResellerProfitResult(auth.user, body);
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'reseller/listings') {
      if (method !== 'PUT') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const auth = await authenticateBearerHeader(getAuthorizationHeader(req));
      if (!auth.ok) {
        sendJson(res, auth.status, {error: auth.error});
        return;
      }
      const body = await readJsonBody(req);
      const result = await upsertResellerListingResult(auth.user, body);
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'storefront/catalog') {
      if (method !== 'GET') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const result = await getPublicStorefrontCatalogResult(getQueryParam(req, 'boutiqueSlug'));
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'checkout/calculate') {
      if (method !== 'POST') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const body = await readJsonBody(req);
      const result = await calculateOrCreateOrderResult(body, false);
      sendJson(res, result.status, result.body);
      return;
    }

    if (route === 'orders') {
      if (method !== 'POST') {
        sendJson(res, 405, {error: 'Method not allowed.'});
        return;
      }
      const body = await readJsonBody(req);
      const result = await calculateOrCreateOrderResult(body, true);
      sendJson(res, result.status, result.body);
      return;
    }

    sendJson(res, 404, {error: 'API route not found.'});
  } catch (err) {
    console.error('Vercel API router error:', err);
    sendJson(res, 500, {error: 'Internal server error.'});
  }
}
