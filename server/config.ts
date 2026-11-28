import crypto from 'node:crypto';

function cleanEnv(raw: string | undefined): string {
  return raw ? raw.trim().replace(/^['"]|['"]$/g, '') : '';
}

function normalizeAppUrl(raw: string | undefined): string {
  const cleaned = cleanEnv(raw).replace(/\/+$/, '');
  if (!cleaned) return 'http://localhost:3000';
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  return `https://${cleaned}`;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(cleanEnv(raw), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const isProduction = cleanEnv(process.env.NODE_ENV) === 'production';
const configuredAuthSecret = cleanEnv(process.env.AUTH_SECRET);
const usingEphemeralAuthSecret = !configuredAuthSecret || configuredAuthSecret.length < 32;

if (isProduction && usingEphemeralAuthSecret) {
  console.warn(
    '[ReqLens Config] AUTH_SECRET is missing or under 32 chars; using an ephemeral signing key. Configure AUTH_SECRET in Vercel for persistent sessions across serverless invocations.',
  );
}

const authSecret = !usingEphemeralAuthSecret
  ? configuredAuthSecret
  : crypto.randomBytes(32).toString('hex');

export const config = {
  port: parsePositiveInt(process.env.PORT, 3000),
  nodeEnv: cleanEnv(process.env.NODE_ENV) || 'development',
  isProduction,
  appUrl: normalizeAppUrl(process.env.APP_URL),
  authSecret,
  usingEphemeralAuthSecret,
  sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
  geminiApiKey: cleanEnv(process.env.GEMINI_API_KEY),
  geminiModel: cleanEnv(process.env.GEMINI_MODEL) || 'gemini-4-hydrogen',
  geminiTranscribeModel: cleanEnv(process.env.GEMINI_TRANSCRIBE_MODEL) || 'gemini-3.5-transcribe',
  llmTimeoutMs: parsePositiveInt(process.env.LLM_TIMEOUT_MS, 120000),
  maxTranscriptChars: parsePositiveInt(process.env.MAX_TRANSCRIPT_CHARS, 60000),
  maxTranscriptLines: parsePositiveInt(process.env.MAX_TRANSCRIPT_LINES, 1200),
  rateLimit: {
    windowMs: parsePositiveInt(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
    extractMax: parsePositiveInt(process.env.RATE_LIMIT_EXTRACT_MAX, 10),
    apiMax: parsePositiveInt(process.env.RATE_LIMIT_API_MAX, 120),
    authMax: parsePositiveInt(process.env.RATE_LIMIT_AUTH_MAX, 20),
  },
} as const;
