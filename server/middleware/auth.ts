import type { NextFunction, Request, Response } from 'express';
import {
  classifyFirebaseVerificationError,
  verifyFirebaseIdToken,
} from '../../src/lib/firebase-admin.ts';
import { config } from '../config.ts';
import { findUserIdByApiKeyHash } from '../repositories/apiKeyRepository.ts';
import {
  findUserById,
  getOrCreateFirebaseUser,
} from '../repositories/userRepository.ts';
import { hashResetToken, verifySessionToken } from '../utils/security.ts';
import {
  FirebaseValidationError,
  ForbiddenError,
  UnauthorizedError,
  logAuthRouteError,
} from './errorHandler.ts';

export const SESSION_COOKIE_NAME = 'reqlens_session';

export interface AuthenticatedUser {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  authProvider: 'email' | 'google';
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
      authViaCookie?: boolean;
      authViaApiKey?: boolean;
      authViaFirebase?: boolean;
    }
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim() === 'https';
  }
  return false;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSeconds = Math.floor(config.sessionTtlMs / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
  ];

  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }

  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const apiKeyHeader = req.headers['x-api-key'];
    const authHeader = req.headers.authorization;
    let bearerToken: string | null = null;

    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      bearerToken = authHeader.slice(7).trim();
    }

    const candidateApiKey =
      typeof apiKeyHeader === 'string' && apiKeyHeader.trim().startsWith('rql_live_')
        ? apiKeyHeader.trim()
        : bearerToken && bearerToken.startsWith('rql_live_')
          ? bearerToken
          : null;

    // 1. Personal REST API Key Authentication (rql_live_...)
    if (candidateApiKey) {
      const keyHash = hashResetToken(candidateApiKey);
      const userId = await findUserIdByApiKeyHash(keyHash);
      if (!userId) {
        next(new UnauthorizedError('Invalid or revoked ReqLens API key.'));
        return;
      }
      const user = await findUserById(userId);
      if (!user) {
        next(new UnauthorizedError('API key owner account not found.'));
        return;
      }
      req.authUser = {
        id: user.id,
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        authProvider: user.authProvider,
      };
      req.authViaApiKey = true;
      next();
      return;
    }

    // 2. Bearer JWT (either internal session JWT or Firebase ID Token)
    if (bearerToken) {
      const sessionPayload = verifySessionToken(bearerToken);
      if (sessionPayload) {
        const user = await findUserById(sessionPayload.sub);
        if (!user) {
          next(new UnauthorizedError('Account not found or session revoked.'));
          return;
        }
        req.authUser = {
          id: user.id,
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          authProvider: user.authProvider,
        };
        next();
        return;
      }

      // Attempt Firebase ID Token verification
      try {
        const decoded = await verifyFirebaseIdToken(bearerToken);
        if (!decoded.uid || !decoded.email) {
          logAuthRouteError(req, 'Firebase Bearer Missing Identity', {
            statusCode: 401,
            code: 'UNAUTHORIZED',
            hasUid: Boolean(decoded.uid),
            hasEmail: Boolean(decoded.email),
          });
          next(new UnauthorizedError('Firebase token missing required email identity.'));
          return;
        }
        const user = await getOrCreateFirebaseUser({
          uid: decoded.uid,
          email: decoded.email,
          displayName: typeof decoded.name === 'string' ? decoded.name : undefined,
        });
        req.authUser = {
          id: user.id,
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          authProvider: user.authProvider,
        };
        req.authViaFirebase = true;
        next();
        return;
      } catch (firebaseErr) {
        const classified = classifyFirebaseVerificationError(firebaseErr);
        next(new FirebaseValidationError(classified));
        return;
      }
    }

    // 3. HttpOnly Session Cookie + CSRF Check
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    if (!cookieToken) {
      next(new UnauthorizedError('Authentication required. Please sign in.'));
      return;
    }

    const payload = verifySessionToken(cookieToken);
    if (!payload) {
      logAuthRouteError(req, 'Session Cookie Verification Failed', {
        statusCode: 401,
        code: 'UNAUTHORIZED',
        reason: 'cookie_invalid_or_expired',
      });
      next(new UnauthorizedError('Your session is invalid or has expired. Please sign in again.'));
      return;
    }

    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) {
      const requestedWith = req.headers['x-requested-with'];
      const origin = req.headers.origin;
      const host = req.headers.host;

      let appUrlHost = '';
      try {
        appUrlHost = new URL(config.appUrl).host;
      } catch {
        appUrlHost = '';
      }

      let originMatchesHost = false;
      if (typeof origin === 'string') {
        try {
          const parsedOrigin = new URL(origin);
          originMatchesHost =
            (typeof host === 'string' && parsedOrigin.host === host) ||
            (appUrlHost !== '' && parsedOrigin.host === appUrlHost) ||
            parsedOrigin.hostname === req.hostname;
        } catch {
          originMatchesHost = false;
        }
      }

      if (requestedWith !== 'ReqLens-Client' && !originMatchesHost) {
        next(new ForbiddenError('CSRF verification failed for cookie-authenticated mutation.'));
        return;
      }
    }

    const user = await findUserById(payload.sub);
    if (!user) {
      next(new UnauthorizedError('Account not found or session revoked.'));
      return;
    }

    req.authUser = {
      id: user.id,
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
      authProvider: user.authProvider,
    };
    req.authViaCookie = true;
    next();
  } catch (err) {
    next(err);
  }
}
