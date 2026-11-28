import fs from 'node:fs';
import path from 'node:path';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth, type DecodedIdToken } from 'firebase-admin/auth';

function readLocalAppletProjectId(): string {
  const optionalConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(optionalConfigPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(optionalConfigPath, 'utf8')) as {
        projectId?: string;
      };
      if (parsed.projectId) return parsed.projectId.trim();
    } catch {
      // ignore malformed optional local config
    }
  }
  return '';
}

function resolveFirebaseProjectIds(): { primaryProjectId: string; appletProjectId: string } {
  const fromEnv = (
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
    ''
  ).replace(/^['"]|['"]$/g, '');
  const appletProjectId = readLocalAppletProjectId();
  return {
    primaryProjectId: fromEnv || appletProjectId,
    appletProjectId,
  };
}

const { primaryProjectId: projectId, appletProjectId } = resolveFirebaseProjectIds();

let adminAuthInstance: Auth | null = null;
let appletAdminAuthInstance: Auth | null = null;
let adminInitError: string | null = null;

if (projectId) {
  try {
    const defaultApp =
      getApps().find((app) => app.name === '[DEFAULT]') ?? initializeApp({ projectId });
    adminAuthInstance = getAuth(defaultApp);
  } catch (err) {
    adminInitError = err instanceof Error ? err.message : 'Firebase Admin initialization failed.';
    console.error('[ReqLens Firebase Admin Init Error]', adminInitError);
  }
}

if (appletProjectId && appletProjectId !== projectId) {
  try {
    const previewApp =
      getApps().find((app) => app.name === 'applet-preview') ??
      initializeApp({ projectId: appletProjectId }, 'applet-preview');
    appletAdminAuthInstance = getAuth(previewApp);
  } catch (err) {
    console.warn(
      '[ReqLens Firebase Preview Init Warning]',
      err instanceof Error ? err.message : 'Secondary Firebase app init failed.',
    );
  }
}

export const adminAuth = adminAuthInstance;

export function getConfiguredFirebaseProjectId(): string {
  return projectId;
}

export function isFirebaseAdminConfigured(): boolean {
  return Boolean(adminAuthInstance || appletAdminAuthInstance);
}

export type FirebaseTokenVerifier = (idToken: string) => Promise<DecodedIdToken>;

let testVerifierOverride: FirebaseTokenVerifier | null = null;

export function setFirebaseVerifierForTesting(fn: FirebaseTokenVerifier | null): void {
  testVerifierOverride = fn;
}

export function redactAuthSensitiveData(raw: string): string {
  return raw
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '[REDACTED_JWT]')
    .replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED_API_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .slice(0, 320);
}

export type FirebaseValidationErrorCode =
  | 'FIREBASE_NOT_CONFIGURED'
  | 'FIREBASE_PROJECT_MISMATCH'
  | 'FIREBASE_TOKEN_EXPIRED'
  | 'FIREBASE_TOKEN_REVOKED'
  | 'FIREBASE_VERIFICATION_UNAVAILABLE'
  | 'FIREBASE_INVALID_TOKEN';

export interface FirebaseErrorClassification {
  statusCode: 401 | 503;
  code: FirebaseValidationErrorCode;
  firebaseCode: string;
  safeReason: string;
  clientMessage: string;
  configuredProjectId: string;
}

export function classifyFirebaseVerificationError(err: unknown): FirebaseErrorClassification {
  const rawCode =
    typeof (err as { code?: unknown })?.code === 'string'
      ? (err as { code: string }).code
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err || 'Unknown Firebase error');
  const safeReason = redactAuthSensitiveData(rawMessage);
  const lowerMsg = rawMessage.toLowerCase();

  if (
    rawCode === 'FIREBASE_NOT_CONFIGURED' ||
    !adminAuthInstance && !testVerifierOverride ||
    lowerMsg.includes('firebase admin is not configured')
  ) {
    return {
      statusCode: 503,
      code: 'FIREBASE_NOT_CONFIGURED',
      firebaseCode: rawCode || 'app/not-configured',
      safeReason: adminInitError ? `${safeReason} (${redactAuthSensitiveData(adminInitError)})` : safeReason,
      clientMessage:
        'Google Sign-In verification is not configured on the server. Ensure FIREBASE_PROJECT_ID matches your Firebase web app.',
      configuredProjectId: projectId || 'unset',
    };
  }

  if (
    rawCode === 'auth/id-token-expired' ||
    lowerMsg.includes('expired') ||
    lowerMsg.includes('"exp"')
  ) {
    return {
      statusCode: 401,
      code: 'FIREBASE_TOKEN_EXPIRED',
      firebaseCode: rawCode || 'auth/id-token-expired',
      safeReason,
      clientMessage: 'Your Google sign-in session expired. Please sign in again.',
      configuredProjectId: projectId || 'unset',
    };
  }

  if (rawCode === 'auth/id-token-revoked' || lowerMsg.includes('revoked')) {
    return {
      statusCode: 401,
      code: 'FIREBASE_TOKEN_REVOKED',
      firebaseCode: rawCode || 'auth/id-token-revoked',
      safeReason,
      clientMessage: 'Your Google sign-in token was revoked. Please sign in again.',
      configuredProjectId: projectId || 'unset',
    };
  }

  if (
    lowerMsg.includes('aud') ||
    lowerMsg.includes('project') ||
    lowerMsg.includes('iss') ||
    rawCode === 'auth/project-not-found'
  ) {
    return {
      statusCode: 401,
      code: 'FIREBASE_PROJECT_MISMATCH',
      firebaseCode: rawCode || 'auth/project-mismatch',
      safeReason,
      clientMessage:
        'Firebase project mismatch between frontend and server. Ensure FIREBASE_PROJECT_ID matches VITE_FIREBASE_PROJECT_ID.',
      configuredProjectId: projectId || 'unset',
    };
  }

  if (
    rawCode === 'auth/internal-error' ||
    lowerMsg.includes('enotfound') ||
    lowerMsg.includes('etimedout') ||
    lowerMsg.includes('eai_again') ||
    lowerMsg.includes('econnrefused') ||
    lowerMsg.includes('fetch') ||
    lowerMsg.includes('certificate')
  ) {
    return {
      statusCode: 503,
      code: 'FIREBASE_VERIFICATION_UNAVAILABLE',
      firebaseCode: rawCode || 'auth/network-error',
      safeReason,
      clientMessage:
        'Google Sign-In verification is temporarily unavailable. Please retry in a moment.',
      configuredProjectId: projectId || 'unset',
    };
  }

  return {
    statusCode: 401,
    code: 'FIREBASE_INVALID_TOKEN',
    firebaseCode: rawCode || 'auth/invalid-id-token',
    safeReason,
    clientMessage: 'Invalid or expired Google sign-in token.',
    configuredProjectId: projectId || 'unset',
  };
}

function decodeUnverifiedJwtAud(idToken: string): string {
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return '';
    const padded =
      parts[1].replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (parts[1].length % 4)) % 4);
    const payload = JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as {
      aud?: unknown;
    };
    return typeof payload.aud === 'string' ? payload.aud : '';
  } catch {
    return '';
  }
}

export async function verifyFirebaseIdToken(idToken: string): Promise<DecodedIdToken> {
  if (testVerifierOverride) {
    return testVerifierOverride(idToken);
  }
  if (!adminAuthInstance && !appletAdminAuthInstance) {
    const err = new Error(
      adminInitError ||
        'Firebase Admin is not configured. Set FIREBASE_PROJECT_ID to enable Google Sign-In.',
    ) as Error & { code?: string };
    err.code = 'FIREBASE_NOT_CONFIGURED';
    throw err;
  }

  const tokenAud = decodeUnverifiedJwtAud(idToken);
  if (tokenAud && tokenAud === appletProjectId && appletAdminAuthInstance) {
    return appletAdminAuthInstance.verifyIdToken(idToken);
  }
  if (adminAuthInstance) {
    return adminAuthInstance.verifyIdToken(idToken);
  }
  return appletAdminAuthInstance!.verifyIdToken(idToken);
}
