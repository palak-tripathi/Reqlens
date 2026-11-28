import { and, count, desc, eq } from 'drizzle-orm';
import { getDb } from '../../src/db/index.ts';
import { webhooks } from '../../src/db/schema.ts';

export interface WebhookSummary {
  id: string;
  name: string;
  targetUrl: string;
  headerName: string;
  secretHint: string | null;
  lastTriggeredAt: string | null;
  createdAt: string;
}

export interface WebhookSecretRecord extends WebhookSummary {
  encryptedSecret: string | null;
}

type DrizzleWebhookRow = typeof webhooks.$inferSelect;

function mapWebhookSummary(row: DrizzleWebhookRow): WebhookSummary {
  return {
    id: row.id,
    name: row.name,
    targetUrl: row.targetUrl,
    headerName: row.headerName,
    secretHint: row.secretHint,
    lastTriggeredAt: row.lastTriggeredAt ? row.lastTriggeredAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listWebhooksForUser(userId: string): Promise<WebhookSummary[]> {
  const db = getDb();
  try {
    const rows = await db
      .select()
      .from(webhooks)
      .where(eq(webhooks.userId, userId))
      .orderBy(desc(webhooks.createdAt));

    return rows.map(mapWebhookSummary);
  } catch (error) {
    console.error('Database query failed (listWebhooksForUser):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function countWebhooksForUser(userId: string): Promise<number> {
  const db = getDb();
  try {
    const rows = await db
      .select({ cnt: count() })
      .from(webhooks)
      .where(eq(webhooks.userId, userId));
    return Number(rows[0]?.cnt ?? 0);
  } catch (error) {
    console.error('Database query failed (countWebhooksForUser):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createWebhookForUser(params: {
  userId: string;
  name: string;
  targetUrl: string;
  headerName: string;
  encryptedSecret: string | null;
  secretHint: string | null;
}): Promise<WebhookSummary> {
  const db = getDb();
  const now = new Date();
  try {
    const inserted = await db
      .insert(webhooks)
      .values({
        userId: params.userId,
        name: params.name,
        targetUrl: params.targetUrl,
        headerName: params.headerName,
        encryptedSecret: params.encryptedSecret,
        secretHint: params.secretHint,
        lastTriggeredAt: null,
        createdAt: now,
      })
      .returning();

    return mapWebhookSummary(inserted[0]);
  } catch (error) {
    console.error('Database query failed (createWebhookForUser):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}

export async function findWebhookByIdForUser(
  webhookId: string,
  userId: string,
): Promise<WebhookSecretRecord | null> {
  const db = getDb();
  try {
    const rows = await db
      .select()
      .from(webhooks)
      .where(and(eq(webhooks.id, webhookId), eq(webhooks.userId, userId)))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    return {
      ...mapWebhookSummary(row),
      encryptedSecret: row.encryptedSecret,
    };
  } catch (error) {
    console.error('Database query failed (findWebhookByIdForUser):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function markWebhookTriggered(webhookId: string, userId: string): Promise<void> {
  const db = getDb();
  try {
    await db
      .update(webhooks)
      .set({ lastTriggeredAt: new Date() })
      .where(and(eq(webhooks.id, webhookId), eq(webhooks.userId, userId)));
  } catch (error) {
    console.error('Database query failed (markWebhookTriggered):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}

export async function deleteWebhookForUser(webhookId: string, userId: string): Promise<boolean> {
  const db = getDb();
  try {
    const deleted = await db
      .delete(webhooks)
      .where(and(eq(webhooks.id, webhookId), eq(webhooks.userId, userId)))
      .returning({ id: webhooks.id });

    return deleted.length > 0;
  } catch (error) {
    console.error('Database query failed (deleteWebhookForUser):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}
