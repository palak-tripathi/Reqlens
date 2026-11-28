import { and, asc, eq } from 'drizzle-orm';
import { getDb } from '../../src/db/index.ts';
import { extractedItems, projects, transcripts } from '../../src/db/schema.ts';

export type ItemType =
  | 'requirement'
  | 'conflict'
  | 'gap'
  | 'user_story'
  | 'open_question'
  | 'stakeholder';
export type ReviewStatus = 'pending' | 'approved' | 'rejected' | 'unverified';

export interface ExtractedItemRecord {
  id: string;
  transcriptId: string;
  projectId: string;
  userId: string;
  itemType: ItemType;
  displayCode: string;
  itemData: Record<string, unknown>;
  sourceLines: number[];
  reviewStatus: ReviewStatus;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

type DrizzleItemRow = typeof extractedItems.$inferSelect;

function mapItem(row: DrizzleItemRow): ExtractedItemRecord {
  return {
    id: row.id,
    transcriptId: row.transcriptId,
    projectId: row.projectId,
    userId: row.userId,
    itemType: row.itemType as ItemType,
    displayCode: row.displayCode,
    itemData: (row.itemData ?? {}) as Record<string, unknown>,
    sourceLines: Array.isArray(row.sourceLines) ? (row.sourceLines as number[]) : [],
    reviewStatus: row.reviewStatus as ReviewStatus,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listItemsForTranscript(
  transcriptId: string,
  userId: string,
): Promise<ExtractedItemRecord[]> {
  const db = getDb();
  try {
    const rows = await db
      .select()
      .from(extractedItems)
      .where(and(eq(extractedItems.transcriptId, transcriptId), eq(extractedItems.userId, userId)))
      .orderBy(asc(extractedItems.sortOrder), asc(extractedItems.createdAt));

    return rows.map(mapItem);
  } catch (error) {
    console.error('Database query failed (listItemsForTranscript):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findItemByIdForUser(
  itemId: string,
  userId: string,
): Promise<ExtractedItemRecord | null> {
  const db = getDb();
  try {
    const rows = await db
      .select()
      .from(extractedItems)
      .where(and(eq(extractedItems.id, itemId), eq(extractedItems.userId, userId)))
      .limit(1);

    return rows[0] ? mapItem(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed (findItemByIdForUser):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export interface NewExtractedItemInput {
  itemType: ItemType;
  displayCode: string;
  itemData: Record<string, unknown>;
  sourceLines: number[];
  reviewStatus: ReviewStatus;
  sortOrder: number;
}

export async function replaceTranscriptItemsTransactionally(
  transcriptId: string,
  projectId: string,
  userId: string,
  items: NewExtractedItemInput[],
): Promise<ExtractedItemRecord[]> {
  const db = getDb();
  const now = new Date();

  try {
    await db.transaction(async (tx) => {
      await tx
        .delete(extractedItems)
        .where(and(eq(extractedItems.transcriptId, transcriptId), eq(extractedItems.userId, userId)));

      if (items.length > 0) {
        await tx.insert(extractedItems).values(
          items.map((item) => ({
            transcriptId,
            projectId,
            userId,
            itemType: item.itemType,
            displayCode: item.displayCode,
            itemData: item.itemData,
            sourceLines: item.sourceLines,
            reviewStatus: item.reviewStatus,
            sortOrder: item.sortOrder,
            createdAt: now,
            updatedAt: now,
          })),
        );
      }

      await tx
        .update(transcripts)
        .set({
          processingStatus: 'completed',
          errorMessage: null,
          updatedAt: now,
        })
        .where(and(eq(transcripts.id, transcriptId), eq(transcripts.userId, userId)));

      await tx
        .update(projects)
        .set({ updatedAt: now })
        .where(and(eq(projects.id, projectId), eq(projects.userId, userId)));
    });

    return await listItemsForTranscript(transcriptId, userId);
  } catch (error) {
    console.error('Database transaction failed (replaceTranscriptItemsTransactionally):', error);
    throw new Error('Database transaction failed. Please try again later.', { cause: error });
  }
}

export async function updateItemForUser(
  itemId: string,
  userId: string,
  patch: {
    itemData?: Record<string, unknown>;
    sourceLines?: number[];
    reviewStatus?: ReviewStatus;
  },
): Promise<ExtractedItemRecord | null> {
  const existing = await findItemByIdForUser(itemId, userId);
  if (!existing) return null;

  const db = getDb();
  const now = new Date();
  const nextData = patch.itemData !== undefined ? patch.itemData : existing.itemData;
  const nextSourceLines =
    patch.sourceLines !== undefined ? patch.sourceLines : existing.sourceLines;
  const nextStatus =
    patch.reviewStatus !== undefined ? patch.reviewStatus : existing.reviewStatus;

  try {
    const updated = await db
      .update(extractedItems)
      .set({
        itemData: nextData,
        sourceLines: nextSourceLines,
        reviewStatus: nextStatus,
        updatedAt: now,
      })
      .where(and(eq(extractedItems.id, itemId), eq(extractedItems.userId, userId)))
      .returning();

    return updated[0] ? mapItem(updated[0]) : null;
  } catch (error) {
    console.error('Database query failed (updateItemForUser):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}
