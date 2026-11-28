import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { config } from '../config.ts';
import { ValidationError } from '../middleware/errorHandler.ts';

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const octets = ip.split('.').map((n) => Number.parseInt(n, 10));
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata 169.254.169.254
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // unique local
    if (lower.startsWith('fe80')) return true; // link-local
    if (lower.startsWith('::ffff:')) {
      const v4Part = lower.slice(7);
      return isPrivateOrReservedIp(v4Part);
    }
    return false;
  }
  return true;
}

export function validateWebhookUrlSyntax(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ValidationError('Webhook URL must be a valid absolute URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new ValidationError('Webhook endpoints must use HTTPS (https://) for encrypted delivery.');
  }

  if (parsed.username || parsed.password) {
    throw new ValidationError('Webhook URLs cannot embed credentials in the URL.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new ValidationError('Private, local, or internal metadata hostnames are not permitted.');
  }

  if (net.isIP(host) && isPrivateOrReservedIp(host)) {
    throw new ValidationError('Private or reserved IP addresses are not permitted.');
  }

  return parsed;
}

export async function assertSafeWebhookTarget(rawUrl: string): Promise<URL> {
  const parsed = validateWebhookUrlSyntax(rawUrl);
  const host = parsed.hostname;

  if (!net.isIP(host)) {
    try {
      const resolved = await dns.lookup(host, { all: true });
      if (!resolved.length) {
        throw new ValidationError('Unable to resolve webhook hostname.');
      }
      for (const record of resolved) {
        if (isPrivateOrReservedIp(record.address)) {
          throw new ValidationError(
            'Webhook hostname resolves to a restricted internal network address.',
          );
        }
      }
    } catch (err) {
      if (err instanceof ValidationError) throw err;
      throw new ValidationError('Unable to verify DNS safety for the supplied webhook URL.');
    }
  }

  return parsed;
}

function getWebhookEncryptionKey(): Buffer {
  return crypto.createHash('sha256').update(`reqlens-webhook:${config.authSecret}`).digest();
}

export function encryptWebhookSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getWebhookEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${ciphertext.toString('hex')}`;
}

export function decryptWebhookSecret(stored: string): string | null {
  const parts = stored.split(':');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const ciphertext = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getWebhookEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function signWebhookPayload(payloadJson: string, secret: string): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(payloadJson).digest('hex')}`;
}
