import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.ts';
import { requireAuth } from '../middleware/auth.ts';
import { NotFoundError, ValidationError } from '../middleware/errorHandler.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import {
  createProjectForUser,
  deleteProjectForUser,
  findProjectByIdForUser,
  listProjectsForUser,
  updateProjectForUser,
} from '../repositories/projectRepository.ts';
import { listTranscriptsForProject } from '../repositories/transcriptRepository.ts';
import { createProjectSchema, updateProjectSchema } from '../schemas/apiSchemas.ts';

export const projectRouter = Router();

const apiRateLimiter = createRateLimiter({
  name: 'projects_api',
  windowMs: config.rateLimit.windowMs,
  maxRequests: config.rateLimit.apiMax,
  keyBy: 'user_or_ip',
});

const uuidSchema = z.string().uuid('Invalid project identifier.');

function parseUuid(raw: string): string {
  const result = uuidSchema.safeParse(raw);
  if (!result.success) {
    throw new ValidationError('Invalid project identifier.');
  }
  return result.data;
}

projectRouter.use(requireAuth, apiRateLimiter);

projectRouter.post('/', async (req, res, next) => {
  try {
    const body = createProjectSchema.parse(req.body);
    const project = await createProjectForUser(req.authUser!.id, body);
    res.status(201).json({ project });
  } catch (err) {
    next(err);
  }
});

projectRouter.get('/', async (req, res, next) => {
  try {
    const projects = await listProjectsForUser(req.authUser!.id);
    res.json({ projects });
  } catch (err) {
    next(err);
  }
});

projectRouter.get('/:id', async (req, res, next) => {
  try {
    const projectId = parseUuid(req.params.id);
    const project = await findProjectByIdForUser(projectId, req.authUser!.id);
    if (!project) {
      throw new NotFoundError('Project not found.');
    }
    res.json({ project });
  } catch (err) {
    next(err);
  }
});

projectRouter.patch('/:id', async (req, res, next) => {
  try {
    const projectId = parseUuid(req.params.id);
    const body = updateProjectSchema.parse(req.body);
    const project = await updateProjectForUser(projectId, req.authUser!.id, body);
    if (!project) {
      throw new NotFoundError('Project not found.');
    }
    res.json({ project });
  } catch (err) {
    next(err);
  }
});

projectRouter.delete('/:id', async (req, res, next) => {
  try {
    const projectId = parseUuid(req.params.id);
    const deleted = await deleteProjectForUser(projectId, req.authUser!.id);
    if (!deleted) {
      throw new NotFoundError('Project not found.');
    }
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

projectRouter.get('/:id/transcripts', async (req, res, next) => {
  try {
    const projectId = parseUuid(req.params.id);
    const project = await findProjectByIdForUser(projectId, req.authUser!.id);
    if (!project) {
      throw new NotFoundError('Project not found.');
    }
    const transcripts = await listTranscriptsForProject(projectId, req.authUser!.id);
    res.json({ project, transcripts });
  } catch (err) {
    next(err);
  }
});
