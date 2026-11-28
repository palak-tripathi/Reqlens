import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './server/app.ts';
import { config } from './server/config.ts';

export { createApp };

async function startServer() {
  const app = createApp();

  if (!config.isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        '/assets',
        express.static(path.join(distDir, 'assets'), {
          maxAge: '1y',
          immutable: true,
        }),
      );
      app.use(
        express.static(distDir, {
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('.html')) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        }),
      );
      app.get('*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.log(`ReqLens server listening on http://0.0.0.0:${config.port} (${config.nodeEnv})`);
    if (config.usingEphemeralAuthSecret && config.isProduction) {
      console.warn(
        '[ReqLens Warning] AUTH_SECRET is not set or under 32 chars in production; using an ephemeral key.',
      );
    }
  });
}

const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start ReqLens server:', err);
    process.exit(1);
  });
}
