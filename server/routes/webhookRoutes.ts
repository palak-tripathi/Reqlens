import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.ts';
import { requireAuth } from '../middleware/auth.ts';
import {
  ExternalServiceError,
  NotFoundError,
  ValidationError,
} from '../middleware/errorHandler.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import { listItemsForTranscript } from '../repositories/itemRepository.ts';
import { findProjectByIdForUser } from '../repositories/projectRepository.ts';
import { findTranscriptByIdForUser } from '../repositories/transcriptRepository.ts';
import {
  countWebhooksForUser,
  createWebhookForUser,
  deleteWebhookForUser,
  findWebhookByIdForUser,
  listWebhooksForUser,
  markWebhookTriggered,
} from '../repositories/webhookRepository.ts';
import { createWebhookSchema, dispatchWebhookSchema } from '../schemas/apiSchemas.ts';
import {
  assertSafeWebhookTarget,
  decryptWebhookSecret,
  encryptWebhookSecret,
  signWebhookPayload,
  validateWebhookUrlSyntax,
} from '../utils/webhookSecurity.ts';

export const webhookRouter = Router();

const webhookLimiter = createRateLimiter({
  name: 'webhooks_api',
  windowMs: config.rateLimit.windowMs,
  maxRequests: config.rateLimit.apiMax,
  keyBy: 'user_or_ip',
});

const uuidSchema = z.string().uuid('Invalid webhook identifier.');

webhookRouter.use(requireAuth, webhookLimiter);

webhookRouter.get('/', async (req, res, next) => {
  try {
    const webhooks = await listWebhooksForUser(req.authUser!.id);
    res.json({ webhooks });
  } catch (err) {
    next(err);
  }
});

webhookRouter.post('/', async (req, res, next) => {
  try {
    const body = createWebhookSchema.parse(req.body);
    const existingCount = await countWebhooksForUser(req.authUser!.id);
    if (existingCount >= 10) {
      throw new ValidationError('Maximum limit of 10 custom webhook endpoints reached.');
    }

    const parsedUrl = validateWebhookUrlSyntax(body.targetUrl);
    const secret = body.secret.trim();
    const encryptedSecret = secret ? encryptWebhookSecret(secret) : null;
    const secretHint = secret
      ? secret.length > 6
        ? `${secret.slice(0, 3)}***${secret.slice(-2)}`
        : 'Configured'
      : null;

    const webhook = await createWebhookForUser({
      userId: req.authUser!.id,
      name: body.name,
      targetUrl: parsedUrl.toString(),
      headerName: body.headerName,
      encryptedSecret,
      secretHint,
    });

    res.status(201).json({ webhook });
  } catch (err) {
    next(err);
  }
});

webhookRouter.delete('/:id', async (req, res, next) => {
  try {
    const parsed = uuidSchema.safeParse(req.params.id);
    if (!parsed.success) {
      throw new ValidationError('Invalid webhook identifier.');
    }
    const deleted = await deleteWebhookForUser(parsed.data, req.authUser!.id);
    if (!deleted) {
      throw new NotFoundError('Webhook endpoint not found.');
    }
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

webhookRouter.post('/:id/dispatch', async (req, res, next) => {
  try {
    const parsedId = uuidSchema.safeParse(req.params.id);
    if (!parsedId.success) {
      throw new ValidationError('Invalid webhook identifier.');
    }
    const body = dispatchWebhookSchema.parse(req.body);

    const webhook = await findWebhookByIdForUser(parsedId.data, req.authUser!.id);
    if (!webhook) {
      throw new NotFoundError('Webhook endpoint not found.');
    }

    const transcript = await findTranscriptByIdForUser(body.transcriptId, req.authUser!.id);
    if (!transcript) {
      throw new NotFoundError('Transcript not found.');
    }

    const project = await findProjectByIdForUser(transcript.projectId, req.authUser!.id);
    if (!project) {
      throw new NotFoundError('Parent project not found.');
    }

    const items = await listItemsForTranscript(transcript.id, req.authUser!.id);

    // SSRF guard: verify DNS & protocol right before outbound dispatch
    const safeUrl = await assertSafeWebhookTarget(webhook.targetUrl);

    const payload = {
      event: 'reqlens.requirements.exported',
      dispatchedAt: new Date().toISOString(),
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
      items,
    };

    const payloadJson = JSON.stringify(payload);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'User-Agent': 'ReqLens-Webhook/1.0',
    };

    if (webhook.encryptedSecret) {
      const secret = decryptWebhookSecret(webhook.encryptedSecret);
      if (secret) {
        headers[webhook.headerName || 'X-ReqLens-Token'] = secret;
        headers['X-ReqLens-Signature'] = signWebhookPayload(payloadJson, secret);
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let upstreamRes: globalThis.Response;
    try {
      upstreamRes = await fetch(safeUrl.toString(), {
        method: 'POST',
        headers,
        body: payloadJson,
        redirect: 'manual',
        signal: controller.signal,
      });
    } catch {
      throw new ExternalServiceError(
        'Could not reach your custom webhook endpoint within 10 seconds.',
        502,
        'WEBHOOK_DELIVERY_FAILED',
      );
    } finally {
      clearTimeout(timer);
    }

    await markWebhookTriggered(webhook.id, req.authUser!.id);

    res.json({
      delivered: upstreamRes.ok,
      upstreamStatus: upstreamRes.status,
      itemCount: items.length,
    });
  } catch (err) {
    next(err);
  }
});
