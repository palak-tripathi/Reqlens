import { Router } from 'express';
import { config } from '../config.ts';
import { requireAuth } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { askAgentRequestSchema } from '../schemas/apiSchemas.ts';
import { verifyAgentResponseProof } from '../services/agentGroundingService.ts';
import { askAgentWithLlm } from '../services/llmService.ts';

export const agentRouter = Router();

const agentRateLimiter = createRateLimiter({
  name: 'agent_ask',
  windowMs: config.rateLimit.windowMs,
  maxRequests: Math.max(config.rateLimit.extractMax * 3, 30),
  keyBy: 'user_or_ip',
});

agentRouter.use(requireAuth);

agentRouter.post('/ask', agentRateLimiter, async (req, res, next) => {
  try {
    const input = askAgentRequestSchema.parse(req.body);
    const { model, output } = await askAgentWithLlm(input);
    const verified = verifyAgentResponseProof(model, output, input.lines);
    res.json(verified);
  } catch (err) {
    next(err);
  }
});
