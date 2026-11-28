import { and, count, desc, eq } from 'drizzle-orm';
import { getDb } from '../../src/db/index.ts';
import { apiKeys } from '../../src/db/schema.ts';

export interface ApiKeySummary {
  id: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  createdAt: string;
}

type DrizzleApiKeyRow = typeof apiKeys.$inferSelect;

function mapApiKeyRow(row: DrizzleApiKeyRow): ApiKeySummary {
  return {
    id: row.id,
    name: row.name,
    keyPrefix: row.keyPrefix,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listApiKeysForUser(userId: string): Promise<ApiKeySummary[]> {
  const db = getDb();
  try {
    const rows = await db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.userId, userId))
      .orderBy(desc(apiKeys.createdAt));

    return rows.map(mapApiKeyRow);
  } catch (error) {
    console.error('Database query failed (listApiKeysForUser):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function countApiKeysForUser(userId: string): Promise<number> {
  const db = getDb();
  try {
    const rows = await db
      .select({ cnt: count() })
      .from(apiKeys)
      .where(eq(apiKeys.userId, userId));
    return Number(rows[0]?.cnt ?? 0);
  } catch (error) {
    console.error('Database query failed (countApiKeysForUser):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createApiKeyForUser(params: {
  userId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
}): Promise<ApiKeySummary> {
  const db = getDb();
  const now = new Date();
  try {
    const inserted = await db
      .insert(apiKeys)
      .values({
        userId: params.userId,
        name: params.name,
        keyPrefix: params.keyPrefix,
        keyHash: params.keyHash,
        lastUsedAt: null,
        createdAt: now,
      })
      .returning();

    return mapApiKeyRow(inserted[0]);
  } catch (error) {
    console.error('Database query failed (createApiKeyForUser):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}

export async function findUserIdByApiKeyHash(keyHash: string): Promise<string | null> {
  const db = getDb();
  try {
    const rows = await db
      .select({ id: apiKeys.id, userId: apiKeys.userId })
      .from(apiKeys)
      .where(eq(apiKeys.keyHash, keyHash))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    await db
      .update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, row.id));

    return row.userId;
  } catch (error) {
    console.error('Database query failed (findUserIdByApiKeyHash):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteApiKeyForUser(keyId: string, userId: string): Promise<boolean> {
  const db = getDb();
  try {
    const deleted = await db
      .delete(apiKeys)
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.userId, userId)))
      .returning({ id: apiKeys.id });

    return deleted.length > 0;
  } catch (error) {
    console.error('Database query failed (deleteApiKeyForUser):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}
