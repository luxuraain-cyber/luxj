import 'dotenv/config';
import express, {type Request, type Response} from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {
  getPublicSupabaseClientConfig,
  handleGoogleOAuthCallbackHtml,
} from './server/lib/authService.ts';
import {isServerSupabaseConfigured} from './server/lib/supabaseAdmin.ts';
import {authRouter} from './server/routes/auth.ts';
import {pricingRouter} from './server/routes/pricing.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_PROD = process.env.NODE_ENV === 'production';

function resolveServerPort(): number {
  const portFlagIndex = process.argv.findIndex((arg) => arg === '--port' || arg === '-p');
  if (portFlagIndex !== -1 && process.argv[portFlagIndex + 1]) {
    const cliPort = Number(process.argv[portFlagIndex + 1]);
    if (Number.isInteger(cliPort) && cliPort > 0) {
      return cliPort;
    }
  }
  const inlinePortArg = process.argv.find((arg) => arg.startsWith('--port='));
  if (inlinePortArg) {
    const cliPort = Number(inlinePortArg.slice('--port='.length));
    if (Number.isInteger(cliPort) && cliPort > 0) {
      return cliPort;
    }
  }
  // In development (e.g. Cloud Run preview containers where nginx uses 8080 and sets PORT=8080),
  // always bind the dev server to port 3000 unless overridden via --port.
  if (!IS_PROD) {
    return 3000;
  }
  return Number(process.env.PORT) || 3000;
}

const PORT = resolveServerPort();

async function startServer() {
  const app = express();

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({limit: '1mb'}));

  // Public health check (never leaks secrets)
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'luxuraa-api',
      phase: 1,
      supabaseConfigured: isServerSupabaseConfigured(),
      timestamp: new Date().toISOString(),
    });
  });

  // Google OAuth popup callback (handles trailing slash too)
  app.get(['/auth/callback', '/auth/callback/'], async (req: Request, res: Response) => {
    const host = req.get('x-forwarded-host') || req.get('host');
    const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
    const requestOrigin = host ? `${proto}://${host.split(',')[0].trim()}` : undefined;
    const result = await handleGoogleOAuthCallbackHtml({
      code: req.query.code,
      state: req.query.state,
      error: req.query.error,
      requestOrigin,
    });
    res.status(result.status).type('html').send(result.html);
  });

  // Lightweight Supabase OAuth popup callback so popup never renders full SPA in iframe-only preview
  app.get(['/auth/supabase-callback', '/auth/supabase-callback/'], (_req: Request, res: Response) => {
    res.status(200).type('html').send(`<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Luxuraa Google Sign-In</title>
  </head>
  <body style="font-family:system-ui,sans-serif;background:#FDF5F2;color:#522B14;padding:32px;text-align:center;">
    <p>Completing Google sign-in with Luxuraa...</p>
    <script>
      (function () {
        if (!window.opener) return;
        var payload = {
          type: 'LUXURAA_SUPABASE_OAUTH_RESULT',
          search: window.location.search || '',
          hash: window.location.hash || '',
        };
        var targets = [window.location.origin];
        if (window.location.origin === 'https://www.luxuraa.in') {
          targets.push('https://luxuraa.in');
        } else if (window.location.origin === 'https://luxuraa.in') {
          targets.push('https://www.luxuraa.in');
        }
        for (var i = 0; i < targets.length; i++) {
          try {
            window.opener.postMessage(payload, targets[i]);
          } catch (e) {}
        }
        window.close();
      })();
    </script>
  </body>
</html>`);
  });

  // Privileged Phase 1 auth routes
  app.use('/api/auth', authRouter);

  // Automatic Luxuraa pricing, reseller profit calculator & checkout snapshot routes
  app.use('/api', pricingRouter);

  // Unknown API endpoints return JSON 404
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({error: 'API route not found.'});
  });

  if (!IS_PROD) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // HMR is disabled in the preview environment; provide a no-op connected transport so
    // neither WebSocket connection errors nor SendBeforeConnectError (e.g. from vite-plugin-pwa) occur.
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed?.code) {
          next();
          return;
        }
        const safeCode = transformed.code
          .replaceAll('await wsTransport.connect(handlers);', 'return;')
          .replace('await wsTransport.disconnect();', 'return;')
          .replace('wsTransport.send(data);', 'return;');
        res.status(200).type('application/javascript').send(safeCode);
      } catch {
        next();
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');

    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          index: false,
          setHeaders(res, filePath) {
            if (
              filePath.endsWith('sw.js') ||
              filePath.endsWith('registerSW.js') ||
              filePath.endsWith('manifest.webmanifest') ||
              filePath.endsWith('index.html')
            ) {
              res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            } else if (filePath.includes(`${path.sep}assets${path.sep}`) && !filePath.includes('aistudio')) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else if (/\.(webp|png|jpg|jpeg|ico|svg|woff2?)$/i.test(filePath)) {
              res.setHeader('Cache-Control', 'public, max-age=86400');
            }
          },
        })
      );
    }

    app.get('*', (_req: Request, res: Response) => {
      if (fs.existsSync(indexHtmlPath)) {
        const publicSupabase = getPublicSupabaseClientConfig();
        if (publicSupabase) {
          const rawHtml = fs.readFileSync(indexHtmlPath, 'utf8');
          const serialized = JSON.stringify({
            supabaseUrl: publicSupabase.url,
            supabaseAnonKey: publicSupabase.anonKey,
          }).replace(/</g, '\\u003c');
          const injectedHtml = rawHtml.replace(
            '</head>',
            `<script>window.__LUXURAA_PUBLIC_CONFIG__=${serialized};</script></head>`
          );
          res.type('html').send(injectedHtml);
          return;
        }
        res.sendFile(indexHtmlPath);
      } else {
        res.status(404).send('Production build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Luxuraa server listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start Luxuraa server:', err);
  process.exit(1);
});
