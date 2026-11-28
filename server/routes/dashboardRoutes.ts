import { Router } from 'express';
import { config } from '../config.ts';
import { requireAuth } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { getDashboardSummaryForUser } from '../repositories/dashboardRepository.ts';

export const dashboardRouter = Router();

const dashboardLimiter = createRateLimiter({
  name: 'dashboard_api',
  windowMs: config.rateLimit.windowMs,
  maxRequests: config.rateLimit.apiMax,
  keyBy: 'user_or_ip',
});

dashboardRouter.use(requireAuth, dashboardLimiter);

dashboardRouter.get('/', async (req, res, next) => {
  try {
    const summary = await getDashboardSummaryForUser(req.authUser!.id);
    res.json(summary);
  } catch (err) {
    next(err);
  }
});
