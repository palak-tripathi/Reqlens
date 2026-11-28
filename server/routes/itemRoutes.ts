import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.ts';
import { requireAuth } from '../middleware/auth.ts';
import { ValidationError } from '../middleware/errorHandler.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { getAuthorizedItem, patchAuthorizedItem } from '../services/itemService.ts';

export const itemRouter = Router();

const apiRateLimiter = createRateLimiter({
  name: 'items_api',
  windowMs: config.rateLimit.windowMs,
  maxRequests: config.rateLimit.apiMax,
  keyBy: 'user_or_ip',
});

const uuidSchema = z.string().uuid('Invalid item identifier.');

function parseUuid(raw: string): string {
  const result = uuidSchema.safeParse(raw);
  if (!result.success) {
    throw new ValidationError('Invalid item identifier.');
  }
  return result.data;
}

itemRouter.use(requireAuth, apiRateLimiter);

itemRouter.get('/:id', async (req, res, next) => {
  try {
    const itemId = parseUuid(req.params.id);
    const item = await getAuthorizedItem(itemId, req.authUser!.id);
    res.json({ item });
  } catch (err) {
    next(err);
  }
});

itemRouter.patch('/:id', async (req, res, next) => {
  try {
    const itemId = parseUuid(req.params.id);
    const item = await patchAuthorizedItem(itemId, req.authUser!.id, req.body);
    res.json({ item });
  } catch (err) {
    next(err);
  }
});
