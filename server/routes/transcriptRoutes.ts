import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.ts';
import { requireAuth } from '../middleware/auth.ts';
import { NotFoundError, ValidationError } from '../middleware/errorHandler.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { listItemsForTranscript } from '../repositories/itemRepository.ts';
import { findProjectByIdForUser } from '../repositories/projectRepository.ts';
import {
  createTranscriptForUser,
  findTranscriptByIdForUser,
} from '../repositories/transcriptRepository.ts';
import { createTranscriptSchema, transcribeAudioSchema } from '../schemas/apiSchemas.ts';
import { generateTranscriptDocx } from '../services/exportService.ts';
import { runTranscriptExtraction } from '../services/extractionService.ts';
import {
  generateExecutiveSummaryWithLlm,
  transcribeAudioWithLlm,
} from '../services/llmService.ts';
import { sanitizeDownloadFilename } from '../utils/security.ts';
import {
  normalizeTranscriptText,
  splitTranscriptLines,
  validateTranscriptBounds,
} from '../utils/textProcessing.ts';

export const transcriptRouter = Router();

const apiRateLimiter = createRateLimiter({
  name: 'transcripts_api',
  windowMs: config.rateLimit.windowMs,
  maxRequests: config.rateLimit.apiMax,
  keyBy: 'user_or_ip',
});

const extractRateLimiter = createRateLimiter({
  name: 'transcripts_extract',
  windowMs: config.rateLimit.windowMs,
  maxRequests: config.rateLimit.extractMax,
  keyBy: 'user_or_ip',
});

const uuidSchema = z.string().uuid('Invalid transcript identifier.');

function parseUuid(raw: string): string {
  const result = uuidSchema.safeParse(raw);
  if (!result.success) {
    throw new ValidationError('Invalid transcript identifier.');
  }
  return result.data;
}

transcriptRouter.use(requireAuth);

transcriptRouter.post('/transcribe-audio', extractRateLimiter, async (req, res, next) => {
  try {
    const body = transcribeAudioSchema.parse(req.body);
    const cleanBase64 = body.audioBase64.replace(/^data:audio\/[a-z0-9.+-]+;base64,/i, '').trim();
    const transcriptText = await transcribeAudioWithLlm({
      audioBase64: cleanBase64,
      mimeType: body.mimeType,
    });
    res.json({
      transcriptText,
      model: config.geminiTranscribeModel,
    });
  } catch (err) {
    next(err);
  }
});

transcriptRouter.post('/', apiRateLimiter, async (req, res, next) => {
  try {
    const body = createTranscriptSchema.parse(req.body);
    const project = await findProjectByIdForUser(body.projectId, req.authUser!.id);
    if (!project) {
      throw new NotFoundError('Target project was not found.');
    }

    const normalized = normalizeTranscriptText(body.originalText);
    const bounds = validateTranscriptBounds(normalized);
    if (!bounds.valid) {
      throw new ValidationError(bounds.reason || 'Invalid transcript text.');
    }

    const transcript = await createTranscriptForUser({
      projectId: project.id,
      userId: req.authUser!.id,
      title: body.title,
      originalText: normalized,
      lineCount: bounds.lineCount,
    });

    res.status(201).json({ transcript });
  } catch (err) {
    next(err);
  }
});

transcriptRouter.get('/:id', apiRateLimiter, async (req, res, next) => {
  try {
    const transcriptId = parseUuid(req.params.id);
    const transcript = await findTranscriptByIdForUser(transcriptId, req.authUser!.id);
    if (!transcript) {
      throw new NotFoundError('Transcript not found.');
    }

    const [project, items] = await Promise.all([
      findProjectByIdForUser(transcript.projectId, req.authUser!.id),
      listItemsForTranscript(transcript.id, req.authUser!.id),
    ]);
    if (!project) {
      throw new NotFoundError('Parent project not found.');
    }

    const lines = splitTranscriptLines(transcript.originalText);

    res.json({
      transcript,
      project,
      items,
      lines,
    });
  } catch (err) {
    next(err);
  }
});

transcriptRouter.post('/:id/extract', extractRateLimiter, async (req, res, next) => {
  try {
    const transcriptId = parseUuid(req.params.id);
    const result = await runTranscriptExtraction(transcriptId, req.authUser!.id);
    const project = await findProjectByIdForUser(
      result.transcript.projectId,
      req.authUser!.id,
    );
    const lines = splitTranscriptLines(result.transcript.originalText);
    res.json({
      transcript: result.transcript,
      project: project ?? undefined,
      items: result.items,
      lines,
    });
  } catch (err) {
    next(err);
  }
});

transcriptRouter.get('/:id/export', apiRateLimiter, async (req, res, next) => {
  try {
    const transcriptId = parseUuid(req.params.id);
    const { buffer, filename } = await generateTranscriptDocx(
      transcriptId,
      req.authUser!.id,
    );

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

transcriptRouter.get('/:id/export-json', apiRateLimiter, async (req, res, next) => {
  try {
    const transcriptId = parseUuid(req.params.id);
    const transcript = await findTranscriptByIdForUser(transcriptId, req.authUser!.id);
    if (!transcript) {
      throw new NotFoundError('Transcript not found.');
    }

    const [project, items] = await Promise.all([
      findProjectByIdForUser(transcript.projectId, req.authUser!.id),
      listItemsForTranscript(transcript.id, req.authUser!.id),
    ]);
    if (!project) {
      throw new NotFoundError('Parent project not found.');
    }

    const lines = splitTranscriptLines(transcript.originalText);
    const safeBase = sanitizeDownloadFilename(`${project.name}_${transcript.title}`);

    const payload = {
      exportedAt: new Date().toISOString(),
      project: {
        id: project.id,
        name: project.name,
        description: project.description,
      },
      transcript: {
        id: transcript.id,
        title: transcript.title,
        lineCount: transcript.lineCount,
        processingStatus: transcript.processingStatus,
      },
      lines,
      items,
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeBase}_ReqLens.json"`);
    res.send(JSON.stringify(payload, null, 2));
  } catch (err) {
    next(err);
  }
});

transcriptRouter.post('/:id/summary', extractRateLimiter, async (req, res, next) => {
  try {
    const transcriptId = parseUuid(req.params.id);
    const transcript = await findTranscriptByIdForUser(transcriptId, req.authUser!.id);
    if (!transcript) {
      throw new NotFoundError('Transcript not found.');
    }

    const [project, items] = await Promise.all([
      findProjectByIdForUser(transcript.projectId, req.authUser!.id),
      listItemsForTranscript(transcript.id, req.authUser!.id),
    ]);
    if (!project) {
      throw new NotFoundError('Parent project not found.');
    }

    const lines = splitTranscriptLines(transcript.originalText);
    const itemSummaryLines = items.map((item) => {
      const refs = item.sourceLines.length > 0 ? item.sourceLines.map((n) => `L${n}`).join(',') : 'unverified';
      return `${item.displayCode} [${item.itemType} | ${item.reviewStatus} | ${refs}]: ${JSON.stringify(item.itemData)}`;
    });

    const summary = await generateExecutiveSummaryWithLlm({
      projectName: project.name,
      transcriptTitle: transcript.title,
      lines,
      itemSummaryLines,
    });

    res.json({
      model: config.geminiModel,
      summary,
    });
  } catch (err) {
    next(err);
  }
});
