import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import {
  classifyFirebaseVerificationError,
  redactAuthSensitiveData,
  type FirebaseErrorClassification,
} from '../../src/lib/firebase-admin.ts';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 500, code = 'INTERNAL_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.name = this.constructor.name;
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 400, 'VALIDATION_ERROR');
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required.', code = 'UNAUTHORIZED') {
    super(message, 401, code);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You do not have permission to access this resource.') {
    super(message, 403, 'FORBIDDEN');
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Requested resource was not found.') {
    super(message, 404, 'NOT_FOUND');
  }
}

export class ConflictError extends AppError {
  constructor(message: string) {
    super(message, 409, 'CONFLICT');
  }
}

export class RateLimitError extends AppError {
  public readonly retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds: number) {
    super(message, 429, 'RATE_LIMIT_EXCEEDED');
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class ExternalServiceError extends AppError {
  constructor(message: string, statusCode = 502, code = 'AI_SERVICE_ERROR') {
    super(message, statusCode, code);
  }
}

export class DatabaseServiceError extends AppError {
  public readonly pgCode?: string;

  constructor(
    message = 'Database service is temporarily unavailable. Please retry.',
    pgCode?: string,
  ) {
    super(message, 503, 'DATABASE_UNAVAILABLE');
    this.pgCode = pgCode;
  }
}

export class FirebaseValidationError extends AppError {
  public readonly firebaseCode: string;
  public readonly safeReason: string;
  public readonly configuredProjectId: string;

  constructor(info: FirebaseErrorClassification) {
    super(info.clientMessage, info.statusCode, info.code);
    this.firebaseCode = info.firebaseCode;
    this.safeReason = info.safeReason;
    this.configuredProjectId = info.configuredProjectId;
  }
}

function getRouteContext(req: Request) {
  return {
    method: req.method,
    path: req.originalUrl || req.url,
    hasAuthHeader: Boolean(req.headers.authorization),
    hasSessionCookie: Boolean(req.headers.cookie?.includes('reqlens_session=')),
  };
}

function extractPgOrNetworkCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const record = err as { code?: unknown; cause?: { code?: unknown } };
  if (typeof record.code === 'string') return record.code;
  if (typeof record.cause?.code === 'string') return record.cause.code;
  return undefined;
}

function isDatabaseConnectivityCode(code: string | undefined): boolean {
  if (!code) return false;
  return new Set([
    'ECONNREFUSED',
    'ETIMEDOUT',
    'ENOTFOUND',
    'ECONNRESET',
    'EAI_AGAIN',
    '57P01',
    '57P03',
    '08001',
    '08006',
    '28P01',
    '3D000',
    '42P01',
  ]).has(code);
}

function isFirebaseSdkError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'string' && (code.startsWith('auth/') || code.startsWith('app/') || code === 'FIREBASE_NOT_CONFIGURED')) {
    return true;
  }
  return false;
}

export function logAuthRouteError(req: Request, tag: string, details: Record<string, unknown>): void {
  const payload = {
    ...getRouteContext(req),
    ...details,
  };
  console.warn(`[ReqLens ${tag}]`, JSON.stringify(payload));
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  const routePath = req.originalUrl || req.url || '';
  const isCriticalAuthEndpoint =
    routePath.startsWith('/api/auth/firebase-session') || routePath.startsWith('/api/auth/me');

  if (err instanceof ZodError) {
    const firstIssue = err.issues[0];
    const message = firstIssue?.message || 'Request validation failed.';
    if (isCriticalAuthEndpoint) {
      logAuthRouteError(req, 'Auth Validation Error', {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        issuePath: firstIssue?.path?.join('.') || 'body',
        reason: redactAuthSensitiveData(message),
      });
    }
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message,
      },
    });
    return;
  }

  if (err instanceof RateLimitError) {
    res.setHeader('Retry-After', String(err.retryAfterSeconds));
    res.status(429).json({
      error: {
        code: err.code,
        message: err.message,
        retryAfterSeconds: err.retryAfterSeconds,
      },
    });
    return;
  }

  if (err instanceof FirebaseValidationError) {
    logAuthRouteError(req, 'Firebase Session Error', {
      statusCode: err.statusCode,
      code: err.code,
      firebaseCode: err.firebaseCode,
      configuredProjectId: err.configuredProjectId,
      reason: err.safeReason,
    });
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
      },
    });
    return;
  }

  if (isFirebaseSdkError(err)) {
    const classified = classifyFirebaseVerificationError(err);
    logAuthRouteError(req, 'Firebase SDK Error', {
      statusCode: classified.statusCode,
      code: classified.code,
      firebaseCode: classified.firebaseCode,
      configuredProjectId: classified.configuredProjectId,
      reason: classified.safeReason,
    });
    res.status(classified.statusCode).json({
      error: {
        code: classified.code,
        message: classified.clientMessage,
      },
    });
    return;
  }

  if (err instanceof DatabaseServiceError) {
    logAuthRouteError(req, 'Database Service Error', {
      statusCode: err.statusCode,
      code: err.code,
      pgCode: err.pgCode || 'unknown',
      reason: redactAuthSensitiveData(err.message),
    });
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
      },
    });
    return;
  }

  if (err instanceof AppError) {
    const routeCtx = getRouteContext(req);
    const hasCredentials = routeCtx.hasAuthHeader || routeCtx.hasSessionCookie;
    const shouldLogAuthAppError =
      err.statusCode >= 500 ||
      routePath.startsWith('/api/auth/firebase-session') ||
      (isCriticalAuthEndpoint && hasCredentials);
    if (shouldLogAuthAppError) {
      logAuthRouteError(req, 'Auth/App Error', {
        statusCode: err.statusCode,
        code: err.code,
        reason: redactAuthSensitiveData(err.message),
      });
    }
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
      },
    });
    return;
  }

  const syntaxErr = err as { type?: string; status?: number };
  if (syntaxErr?.type === 'entity.parse.failed' || syntaxErr?.status === 400) {
    if (isCriticalAuthEndpoint) {
      logAuthRouteError(req, 'Auth Malformed JSON', {
        statusCode: 400,
        code: 'INVALID_JSON',
      });
    }
    res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body.',
      },
    });
    return;
  }

  if (syntaxErr?.type === 'entity.too.large' || syntaxErr?.status === 413) {
    res.status(413).json({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds the maximum allowed size.',
      },
    });
    return;
  }

  const pgCode = extractPgOrNetworkCode(err);
  if (pgCode === '23505') {
    res.status(409).json({
      error: {
        code: 'CONFLICT',
        message: 'A record with this identifier already exists.',
      },
    });
    return;
  }
  if (pgCode === '22P02') {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid identifier format.',
      },
    });
    return;
  }
  if (isDatabaseConnectivityCode(pgCode)) {
    const rawMsg = err instanceof Error ? err.message : 'Database connection failed';
    logAuthRouteError(req, 'Database Connectivity Error', {
      statusCode: 503,
      pgCode,
      reason: redactAuthSensitiveData(rawMsg),
    });
    res.status(503).json({
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'Database service is temporarily unavailable. Please retry.',
      },
    });
    return;
  }

  const fallbackMessage = err instanceof Error ? err.message : 'Unknown internal error';
  const causeMsg =
    err instanceof Error && err.cause instanceof Error ? err.cause.message : undefined;
  console.error(
    '[ReqLens Error]',
    JSON.stringify({
      ...getRouteContext(req),
      pgCode: pgCode || undefined,
      message: redactAuthSensitiveData(fallbackMessage),
      cause: causeMsg ? redactAuthSensitiveData(causeMsg) : undefined,
    }),
  );
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred. Please try again.',
    },
  });
}
