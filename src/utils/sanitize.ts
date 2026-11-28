/**
 * Client-side input sanitization & validation helpers.
 * All dynamic text is rendered safely via React JSX escaping, and these helpers
 * strip unsafe control characters, enforce strict HTTPS webhook constraints,
 * and guarantee masked API key presentation.
 */

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const MULTILINE_CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function sanitizePlainText(input: string, maxLength = 500): string {
  return input
    .replace(CONTROL_CHARS_RE, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function sanitizeMultilineText(input: string, maxLength = 2000): string {
  return input
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(MULTILINE_CONTROL_RE, '')
    .trim()
    .slice(0, maxLength);
}

export function sanitizeTranscriptText(input: string, maxLength = 60000): string {
  return input
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(MULTILINE_CONTROL_RE, '')
    .trim()
    .slice(0, maxLength);
}

export function sanitizeHeaderName(input: string): string {
  const cleaned = input.replace(/[^A-Za-z0-9-]/g, '').slice(0, 64);
  return cleaned || 'X-ReqLens-Token';
}

export function validateHttpsWebhookUrl(rawUrl: string): { valid: boolean; reason?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Webhook target URL is required.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Please enter a valid HTTPS URL (e.g., https://api.example.com/hook).' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Webhook endpoints must use encrypted HTTPS (https://).' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Webhook URLs cannot contain embedded credentials.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return {
      valid: false,
      reason: 'Private, loopback, or internal network endpoints are not allowed for webhooks.',
    };
  }

  return { valid: true };
}

export function maskApiKey(rawOrPrefix: string): string {
  const cleaned = rawOrPrefix.trim();
  if (!cleaned) return 'rql_live_••••';
  const lastFour = cleaned.slice(-4);
  return `rql_live_••••${lastFour}`;
}
