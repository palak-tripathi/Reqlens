import { and, desc, eq, ne } from 'drizzle-orm';
import { getDb } from '../../src/db/index.ts';
import { extractedItems, projects, transcripts } from '../../src/db/schema.ts';

export type ProcessingStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface TranscriptRecord {
  id: string;
  projectId: string;
  userId: string;
  title: string;
  originalText: string;
  lineCount: number;
  processingStatus: ProcessingStatus;
  errorMessage: string | null;
  itemCount?: number;
  approvedCount?: number;
  createdAt: string;
  updatedAt: string;
}

function toStatus(raw: string): ProcessingStatus {
  if (raw === 'processing' || raw === 'completed' || raw === 'failed') return raw;
  return 'pending';
}

export async function listTranscriptsForProject(
  projectId: string,
  userId: string,
): Promise<TranscriptRecord[]> {
  const db = getDb();
  try {
    const txRows = await db
      .select()
      .from(transcripts)
      .where(and(eq(transcripts.projectId, projectId), eq(transcripts.userId, userId)))
      .orderBy(desc(transcripts.createdAt));

    if (txRows.length === 0) return [];

    const itemRows = await db
      .select({
        transcriptId: extractedItems.transcriptId,
        reviewStatus: extractedItems.reviewStatus,
      })
      .from(extractedItems)
      .where(and(eq(extractedItems.projectId, projectId), eq(extractedItems.userId, userId)));

    const totalMap = new Map<string, number>();
    const approvedMap = new Map<string, number>();
    for (const row of itemRows) {
      totalMap.set(row.transcriptId, (totalMap.get(row.transcriptId) ?? 0) + 1);
      if (row.reviewStatus === 'approved') {
        approvedMap.set(row.transcriptId, (approvedMap.get(row.transcriptId) ?? 0) + 1);
      }
    }

    return txRows.map((t) => ({
      id: t.id,
      projectId: t.projectId,
      userId: t.userId,
      title: t.title,
      originalText: t.originalText,
      lineCount: t.lineCount,
      processingStatus: toStatus(t.processingStatus),
      errorMessage: t.errorMessage,
      itemCount: totalMap.get(t.id) ?? 0,
      approvedCount: approvedMap.get(t.id) ?? 0,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database query failed (listTranscriptsForProject):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findTranscriptByIdForUser(
  transcriptId: string,
  userId: string,
): Promise<TranscriptRecord | null> {
  const db = getDb();
  try {
    const rows = await db
      .select()
      .from(transcripts)
      .where(and(eq(transcripts.id, transcriptId), eq(transcripts.userId, userId)))
      .limit(1);

    const t = rows[0];
    if (!t) return null;

    const itemRows = await db
      .select({ reviewStatus: extractedItems.reviewStatus })
      .from(extractedItems)
      .where(and(eq(extractedItems.transcriptId, transcriptId), eq(extractedItems.userId, userId)));

    return {
      id: t.id,
      projectId: t.projectId,
      userId: t.userId,
      title: t.title,
      originalText: t.originalText,
      lineCount: t.lineCount,
      processingStatus: toStatus(t.processingStatus),
      errorMessage: t.errorMessage,
      itemCount: itemRows.length,
      approvedCount: itemRows.filter((i) => i.reviewStatus === 'approved').length,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    };
  } catch (error) {
    console.error('Database query failed (findTranscriptByIdForUser):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createTranscriptForUser(input: {
  projectId: string;
  userId: string;
  title: string;
  originalText: string;
  lineCount: number;
}): Promise<TranscriptRecord> {
  const db = getDb();
  const now = new Date();
  try {
    const inserted = await db
      .insert(transcripts)
      .values({
        projectId: input.projectId,
        userId: input.userId,
        title: input.title.trim(),
        originalText: input.originalText,
        lineCount: input.lineCount,
        processingStatus: 'pending',
        errorMessage: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await db
      .update(projects)
      .set({ updatedAt: now })
      .where(and(eq(projects.id, input.projectId), eq(projects.userId, input.userId)));

    const t = inserted[0];
    return {
      id: t.id,
      projectId: t.projectId,
      userId: t.userId,
      title: t.title,
      originalText: t.originalText,
      lineCount: t.lineCount,
      processingStatus: toStatus(t.processingStatus),
      errorMessage: t.errorMessage,
      itemCount: 0,
      approvedCount: 0,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    };
  } catch (error) {
    console.error('Database query failed (createTranscriptForUser):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}

export async function acquireProcessingLock(
  transcriptId: string,
  userId: string,
): Promise<boolean> {
  const db = getDb();
  const now = new Date();
  try {
    const updated = await db
      .update(transcripts)
      .set({
        processingStatus: 'processing',
        errorMessage: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(transcripts.id, transcriptId),
          eq(transcripts.userId, userId),
          ne(transcripts.processingStatus, 'processing'),
        ),
      )
      .returning({ id: transcripts.id });

    return updated.length > 0;
  } catch (error) {
    console.error('Database query failed (acquireProcessingLock):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}

export async function setTranscriptStatus(
  transcriptId: string,
  userId: string,
  status: ProcessingStatus,
  errorMessage: string | null = null,
): Promise<void> {
  const db = getDb();
  const now = new Date();
  try {
    await db
      .update(transcripts)
      .set({
        processingStatus: status,
        errorMessage,
        updatedAt: now,
      })
      .where(and(eq(transcripts.id, transcriptId), eq(transcripts.userId, userId)));
  } catch (error) {
    console.error('Database query failed (setTranscriptStatus):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}
