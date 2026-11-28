import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.ts';
import { requireAuth } from '../middleware/auth.ts';
import { NotFoundError, ValidationError } from '../middleware/errorHandler.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import {
  countApiKeysForUser,
  createApiKeyForUser,
  deleteApiKeyForUser,
  listApiKeysForUser,
} from '../repositories/apiKeyRepository.ts';
import { createApiKeySchema } from '../schemas/apiSchemas.ts';
import { hashResetToken } from '../utils/security.ts';

export const apiKeyRouter = Router();

const keyLimiter = createRateLimiter({
  name: 'api_keys',
  windowMs: config.rateLimit.windowMs,
  maxRequests: config.rateLimit.apiMax,
  keyBy: 'user_or_ip',
});

const uuidSchema = z.string().uuid('Invalid API key identifier.');

apiKeyRouter.use(requireAuth, keyLimiter);

apiKeyRouter.get('/', async (req, res, next) => {
  try {
    const keys = await listApiKeysForUser(req.authUser!.id);
    res.json({ keys });
  } catch (err) {
    next(err);
  }
});

apiKeyRouter.post('/', async (req, res, next) => {
  try {
    const body = createApiKeySchema.parse(req.body);
    const existingCount = await countApiKeysForUser(req.authUser!.id);
    if (existingCount >= 10) {
      throw new ValidationError('Maximum limit of 10 active API keys reached per account.');
    }

    const rawSecret = `rql_live_${crypto.randomBytes(24).toString('hex')}`;
    const keyPrefix = `rql_live_••••${rawSecret.slice(-4)}`;
    const keyHash = hashResetToken(rawSecret);

    const apiKey = await createApiKeyForUser({
      userId: req.authUser!.id,
      name: body.name,
      keyPrefix,
      keyHash,
    });

    res.status(201).json({
      apiKey,
      secretKey: rawSecret,
    });
  } catch (err) {
    next(err);
  }
});

apiKeyRouter.delete('/:id', async (req, res, next) => {
  try {
    const parsed = uuidSchema.safeParse(req.params.id);
    if (!parsed.success) {
      throw new ValidationError('Invalid API key identifier.');
    }
    const deleted = await deleteApiKeyForUser(parsed.data, req.authUser!.id);
    if (!deleted) {
      throw new NotFoundError('API key not found.');
    }
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});
