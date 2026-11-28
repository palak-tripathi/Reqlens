import { Router } from 'express';
import { config } from '../config.ts';
import { ValidationError } from '../middleware/errorHandler.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { publicAnalyzePreviewSchema } from '../schemas/apiSchemas.ts';
import { extractRequirementsWithLlm } from '../services/llmService.ts';
import {
  normalizeTranscriptText,
  splitTranscriptLines,
  validateSourceLines,
} from '../utils/textProcessing.ts';

export const publicRouter = Router();

const publicPreviewLimiter = createRateLimiter({
  name: 'public_preview',
  windowMs: 10 * 60 * 1000,
  maxRequests: 10,
  keyBy: 'ip',
});

publicRouter.post('/analyze-preview', publicPreviewLimiter, async (req, res, next) => {
  try {
    const body = publicAnalyzePreviewSchema.parse(req.body);
    const normalized = normalizeTranscriptText(body.transcriptText);
    const lines = splitTranscriptLines(normalized);

    if (lines.length > 40) {
      throw new ValidationError(
        'Public sandbox transcripts are limited to 40 lines. Create an account for up to 1,200 lines.',
      );
    }

    const raw = await extractRequirementsWithLlm(lines);
    const total = lines.length;

    const extraction = {
      requirements: raw.requirements.map((reqItem) => {
        const verifiedLines = validateSourceLines(reqItem.sourceLines, total);
        return {
          ...reqItem,
          sourceLines: verifiedLines,
          verified: verifiedLines.length > 0,
        };
      }),
      conflicts: (raw.conflicts ?? []).map((conflictItem) => {
        const validALines = validateSourceLines(conflictItem.statementALines, total);
        const validBLines = validateSourceLines(conflictItem.statementBLines, total);
        const verifiedLines = validateSourceLines(
          [...validALines, ...validBLines, ...(conflictItem.sourceLines ?? [])],
          total,
        );
        return {
          ...conflictItem,
          statementALines: validALines,
          statementBLines: validBLines,
          sourceLines: verifiedLines,
          verified: validALines.length > 0 && validBLines.length > 0,
        };
      }),
      gaps: (raw.gaps ?? []).map((gapItem) => {
        const verifiedLines = validateSourceLines(gapItem.sourceLines ?? [], total);
        return {
          ...gapItem,
          sourceLines: verifiedLines,
          verified: verifiedLines.length > 0,
        };
      }),
      userStories: raw.userStories.map((storyItem) => {
        const verifiedLines = validateSourceLines(storyItem.sourceLines, total);
        return {
          ...storyItem,
          sourceLines: verifiedLines,
          verified: verifiedLines.length > 0,
        };
      }),
      openQuestions: raw.openQuestions.map((qItem) => {
        const verifiedLines = validateSourceLines(qItem.sourceLines, total);
        return {
          ...qItem,
          sourceLines: verifiedLines,
          verified: verifiedLines.length > 0,
        };
      }),
      stakeholders: raw.stakeholders.map((shItem) => {
        const verifiedLines = validateSourceLines(shItem.sourceLines, total);
        return {
          ...shItem,
          sourceLines: verifiedLines,
          verified: verifiedLines.length > 0,
        };
      }),
    };

    res.json({
      model: config.geminiModel,
      lineCount: total,
      lines,
      extraction,
    });
  } catch (err) {
    next(err);
  }
});
