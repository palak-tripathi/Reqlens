import express, { type NextFunction, type Request, type Response } from 'express';
import { ZodError } from 'zod';
import {
  classifyFirebaseVerificationError,
  redactAuthSensitiveData,
} from '../src/lib/firebase-admin.ts';
import { config } from './config.ts';
import {
  AppError,
  FirebaseValidationError,
  errorHandler,
  logAuthRouteError,
} from './middleware/errorHandler.ts';
import { agentRouter } from './routes/agentRoutes.ts';
import { apiKeyRouter } from './routes/apiKeyRoutes.ts';
import { authRouter } from './routes/authRoutes.ts';
import { dashboardRouter } from './routes/dashboardRoutes.ts';
import { healthRouter } from './routes/healthRoutes.ts';
import { itemRouter } from './routes/itemRoutes.ts';
import { projectRouter } from './routes/projectRoutes.ts';
import { publicRouter } from './routes/publicRoutes.ts';
import { transcriptRouter } from './routes/transcriptRoutes.ts';
import { webhookRouter } from './routes/webhookRoutes.ts';

export function createApp() {
  const app = express();
  const shouldTrustProxy =
    process.env.TRUST_PROXY === 'true' || config.isProduction || process.env.VERCEL === '1';
  app.set('trust proxy', shouldTrustProxy ? 1 : false);
  app.disable('x-powered-by');

  // Security headers compatible with iframe previews, Google popups & microphone audio transcription
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    const proto = req.headers['x-forwarded-proto'];
    if (req.secure || (typeof proto === 'string' && proto.split(',')[0].trim() === 'https')) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Explicit CORS configuration (no wildcard origins with credentials)
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const extraOrigins = (process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim().replace(/^['"]|['"]$/g, '').replace(/\/+$/, ''))
      .filter(Boolean);
    const allowedOrigins = new Set<string>([
      config.appUrl,
      `http://localhost:${config.port}`,
      `http://127.0.0.1:${config.port}`,
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      ...extraOrigins,
    ]);

    let isOriginAllowed = false;
    if (origin) {
      if (allowedOrigins.has(origin)) {
        isOriginAllowed = true;
      } else {
        try {
          const parsedOrigin = new URL(origin);
          if (
            parsedOrigin.protocol === 'https:' &&
            (parsedOrigin.hostname.endsWith('.run.app') ||
              parsedOrigin.hostname.endsWith('.vercel.app')) &&
            parsedOrigin.hostname === req.hostname
          ) {
            isOriginAllowed = true;
          }
        } catch {
          isOriginAllowed = false;
        }
      }
    }

    if (origin && isOriginAllowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, X-API-Key',
      );
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Larger JSON cap strictly for audio transcription and grounded agent docs; tight 256kb cap everywhere else
  app.use('/api/transcripts/transcribe-audio', express.json({ limit: '15mb' }));
  app.use('/api/agent/ask', express.json({ limit: '1mb' }));
  app.use(express.json({ limit: '256kb' }));

  // Dedicated diagnostic logger for critical session/Firebase validation endpoints
  app.use(['/api/auth/firebase-session', '/api/auth/me'], (req, res, next) => {
    const startMs = Date.now();
    res.on('finish', () => {
      if (res.statusCode >= 500) {
        logAuthRouteError(req, 'Auth Endpoint Failure', {
          statusCode: res.statusCode,
          durationMs: Date.now() - startMs,
        });
      }
    });
    next();
  });

  // API routes
  app.use('/api/health', healthRouter);
  app.use('/api/public', publicRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/agent', agentRouter);
  app.use('/api/keys', apiKeyRouter);
  app.use('/api/webhooks', webhookRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/projects', projectRouter);
  app.use('/api/transcripts', transcriptRouter);
  app.use('/api/items', itemRouter);

  // Explicit 404 for unknown API endpoints
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'API endpoint not found.',
      },
    });
  });

  // Explicit Firebase & critical auth error interceptor before global errorHandler
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    const routePath = req.originalUrl || req.url || '';
    const isAuthSessionPath =
      routePath.startsWith('/api/auth/firebase-session') || routePath.startsWith('/api/auth/me');

    if (isAuthSessionPath && !(err instanceof AppError) && !(err instanceof ZodError)) {
      const maybeFirebaseCode =
        typeof (err as { code?: unknown })?.code === 'string'
          ? (err as { code: string }).code
          : '';
      const maybeMsg = err instanceof Error ? err.message : String(err || '');

      if (
        maybeFirebaseCode.startsWith('auth/') ||
        maybeFirebaseCode.startsWith('app/') ||
        maybeFirebaseCode === 'FIREBASE_NOT_CONFIGURED' ||
        maybeMsg.toLowerCase().includes('firebase')
      ) {
        const classified = classifyFirebaseVerificationError(err);
        errorHandler(new FirebaseValidationError(classified), req, res, next);
        return;
      }

      logAuthRouteError(req, 'Auth Route Exception', {
        errorName: err instanceof Error ? err.name : typeof err,
        reason: redactAuthSensitiveData(maybeMsg),
      });
    }

    errorHandler(err, req, res, next);
  });

  return app;
}
