import { Router } from 'express';
import { config } from '../config.ts';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  res.json({
    status: 'ok',
    aiConfigured: Boolean(config.geminiApiKey),
    model: config.geminiModel,
    transcribeModel: config.geminiTranscribeModel,
  });
});
