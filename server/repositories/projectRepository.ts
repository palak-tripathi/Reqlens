import { and, desc, eq, inArray } from 'drizzle-orm';
import { getDb } from '../../src/db/index.ts';
import { extractedItems, projects, transcripts } from '../../src/db/schema.ts';

export interface ProjectSummary {
  id: string;
  userId: string;
  name: string;
  description: string;
  transcriptCount: number;
  completedCount: number;
  pendingReviewCount: number;
  createdAt: string;
  updatedAt: string;
}

export async function listProjectsForUser(userId: string): Promise<ProjectSummary[]> {
  const db = getDb();
  try {
    const projectRows = await db
      .select()
      .from(projects)
      .where(eq(projects.userId, userId))
      .orderBy(desc(projects.updatedAt));

    if (projectRows.length === 0) return [];

    const txRows = await db
      .select({
        projectId: transcripts.projectId,
        processingStatus: transcripts.processingStatus,
      })
      .from(transcripts)
      .where(eq(transcripts.userId, userId));

    const itemRows = await db
      .select({
        projectId: extractedItems.projectId,
        reviewStatus: extractedItems.reviewStatus,
      })
      .from(extractedItems)
      .where(
        and(
          eq(extractedItems.userId, userId),
          inArray(extractedItems.reviewStatus, ['pending', 'unverified']),
        ),
      );

    const txCountMap = new Map<string, number>();
    const completedCountMap = new Map<string, number>();
    for (const tx of txRows) {
      txCountMap.set(tx.projectId, (txCountMap.get(tx.projectId) ?? 0) + 1);
      if (tx.processingStatus === 'completed') {
        completedCountMap.set(tx.projectId, (completedCountMap.get(tx.projectId) ?? 0) + 1);
      }
    }

    const pendingMap = new Map<string, number>();
    for (const item of itemRows) {
      pendingMap.set(item.projectId, (pendingMap.get(item.projectId) ?? 0) + 1);
    }

    return projectRows.map((p) => ({
      id: p.id,
      userId: p.userId,
      name: p.name,
      description: p.description,
      transcriptCount: txCountMap.get(p.id) ?? 0,
      completedCount: completedCountMap.get(p.id) ?? 0,
      pendingReviewCount: pendingMap.get(p.id) ?? 0,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database query failed (listProjectsForUser):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findProjectByIdForUser(
  projectId: string,
  userId: string,
): Promise<ProjectSummary | null> {
  const db = getDb();
  try {
    const projectRows = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
      .limit(1);

    const p = projectRows[0];
    if (!p) return null;

    const txRows = await db
      .select({ processingStatus: transcripts.processingStatus })
      .from(transcripts)
      .where(and(eq(transcripts.projectId, projectId), eq(transcripts.userId, userId)));

    const pendingRows = await db
      .select({ id: extractedItems.id })
      .from(extractedItems)
      .where(
        and(
          eq(extractedItems.projectId, projectId),
          eq(extractedItems.userId, userId),
          inArray(extractedItems.reviewStatus, ['pending', 'unverified']),
        ),
      );

    return {
      id: p.id,
      userId: p.userId,
      name: p.name,
      description: p.description,
      transcriptCount: txRows.length,
      completedCount: txRows.filter((t) => t.processingStatus === 'completed').length,
      pendingReviewCount: pendingRows.length,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  } catch (error) {
    console.error('Database query failed (findProjectByIdForUser):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createProjectForUser(
  userId: string,
  input: { name: string; description: string },
): Promise<ProjectSummary> {
  const db = getDb();
  const now = new Date();
  try {
    const inserted = await db
      .insert(projects)
      .values({
        userId,
        name: input.name.trim(),
        description: input.description.trim(),
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const p = inserted[0];
    return {
      id: p.id,
      userId: p.userId,
      name: p.name,
      description: p.description,
      transcriptCount: 0,
      completedCount: 0,
      pendingReviewCount: 0,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  } catch (error) {
    console.error('Database query failed (createProjectForUser):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}

export async function updateProjectForUser(
  projectId: string,
  userId: string,
  input: { name?: string; description?: string },
): Promise<ProjectSummary | null> {
  const existing = await findProjectByIdForUser(projectId, userId);
  if (!existing) return null;

  const db = getDb();
  const now = new Date();
  const nextName = input.name !== undefined ? input.name.trim() : existing.name;
  const nextDescription =
    input.description !== undefined ? input.description.trim() : existing.description;

  try {
    await db
      .update(projects)
      .set({
        name: nextName,
        description: nextDescription,
        updatedAt: now,
      })
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)));

    return await findProjectByIdForUser(projectId, userId);
  } catch (error) {
    console.error('Database query failed (updateProjectForUser):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}

export async function deleteProjectForUser(projectId: string, userId: string): Promise<boolean> {
  const db = getDb();
  try {
    const deleted = await db
      .delete(projects)
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
      .returning({ id: projects.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database query failed (deleteProjectForUser):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}
