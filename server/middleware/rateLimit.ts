import type { NextFunction, Request, Response } from 'express';
import { RateLimitError } from './errorHandler.ts';

interface RateLimitBucket {
  timestamps: number[];
}

const stores = new Map<string, Map<string, RateLimitBucket>>();

export interface RateLimiterOptions {
  name: string;
  windowMs: number;
  maxRequests: number;
  keyBy: 'user_or_ip' | 'ip';
}

function getClientIp(req: Request): string {
  // Rely on Express's trust-proxy-resolved req.ip so raw X-Forwarded-For headers cannot be spoofed
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function pruneExpiredBuckets(store: Map<string, RateLimitBucket>, cutoff: number): void {
  for (const [k, b] of store.entries()) {
    const recent = b.timestamps.filter((ts) => ts > cutoff);
    if (recent.length === 0) {
      store.delete(k);
    } else {
      b.timestamps = recent;
    }
  }
}

export function createRateLimiter(options: RateLimiterOptions) {
  if (!stores.has(options.name)) {
    stores.set(options.name, new Map<string, RateLimitBucket>());
  }
  const store = stores.get(options.name)!;

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    const now = Date.now();
    const cutoff = now - options.windowMs;
    if (store.size > 1000) {
      pruneExpiredBuckets(store, cutoff);
    }

    const key =
      options.keyBy === 'user_or_ip' && req.authUser?.id
        ? `user:${req.authUser.id}`
        : `ip:${getClientIp(req)}`;

    let bucket = store.get(key);
    if (!bucket) {
      bucket = { timestamps: [] };
      store.set(key, bucket);
    }

    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    if (bucket.timestamps.length >= options.maxRequests) {
      const oldest = bucket.timestamps[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', '0');
      next(
        new RateLimitError(
          `Rate limit exceeded. Please retry in ${retryAfterSeconds} seconds.`,
          retryAfterSeconds,
        ),
      );
      return;
    }

    bucket.timestamps.push(now);
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - bucket.timestamps.length)));
    next();
  };
}

export function resetRateLimitsForTesting(): void {
  for (const store of stores.values()) {
    store.clear();
  }
}
