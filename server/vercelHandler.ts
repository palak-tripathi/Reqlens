import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './app.ts';

let cachedApp: ReturnType<typeof createApp> | null = null;

function getApp() {
  if (!cachedApp) {
    cachedApp = createApp();
  }
  return cachedApp;
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const rawUrl = req.url || '/';
    const parsed = new URL(rawUrl, 'http://localhost');
    const rewrittenPath = parsed.searchParams.get('__path');

    if (rewrittenPath !== null) {
      parsed.searchParams.delete('__path');
      const cleanPath = rewrittenPath.replace(/^\/+/, '');
      const qs = parsed.searchParams.toString();
      req.url = `/api/${cleanPath}${qs ? `?${qs}` : ''}`;
    } else if (
      parsed.pathname === '/' ||
      parsed.pathname === '/api' ||
      parsed.pathname === '/api/' ||
      parsed.pathname === '/api/index'
    ) {
      const qs = parsed.searchParams.toString();
      req.url = `/api/health${qs ? `?${qs}` : ''}`;
    } else if (!parsed.pathname.startsWith('/api/')) {
      const qs = parsed.searchParams.toString();
      req.url = `/api${parsed.pathname.startsWith('/') ? '' : '/'}${parsed.pathname}${qs ? `?${qs}` : ''}`;
    }

    const app = getApp();
    return app(req, res);
  } catch (err) {
    console.error('[ReqLens Vercel Handler Error]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: {
            code: 'SERVER_INIT_ERROR',
            message: err instanceof Error ? err.message : 'Serverless initialization failed.',
          },
        }),
      );
    }
  }
}
