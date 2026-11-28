import crypto from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { getDb } from '../../src/db/index.ts';
import { passwordResets, users } from '../../src/db/schema.ts';

export interface UserRecord {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  passwordHash: string | null;
  authProvider: 'email' | 'google';
  emailVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

type DrizzleUserRow = typeof users.$inferSelect;

function mapUser(row: DrizzleUserRow): UserRecord {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    displayName: row.displayName,
    passwordHash: row.passwordHash,
    authProvider: row.authProvider === 'google' ? 'google' : 'email',
    emailVerified: row.emailVerified,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getOrCreateFirebaseUser(input: {
  uid: string;
  email: string;
  displayName?: string;
}): Promise<UserRecord> {
  const db = getDb();
  const normalizedEmail = input.email.trim().toLowerCase();
  const fallbackName = normalizedEmail.split('@')[0] || 'ReqLens User';
  const safeName = (input.displayName || '').trim() || fallbackName;
  const now = new Date();

  try {
    // Check if an existing email user matches when migrating from email auth
    const byUid = await db.select().from(users).where(eq(users.uid, input.uid)).limit(1);
    if (byUid.length > 0) {
      const updated = await db
        .update(users)
        .set({
          email: normalizedEmail,
          updatedAt: now,
        })
        .where(eq(users.uid, input.uid))
        .returning();
      return mapUser(updated[0]);
    }

    const byEmail = await db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${normalizedEmail}`)
      .limit(1);

    if (byEmail.length > 0) {
      const updated = await db
        .update(users)
        .set({
          uid: input.uid,
          authProvider: 'google',
          emailVerified: true,
          updatedAt: now,
        })
        .where(eq(users.id, byEmail[0].id))
        .returning();
      return mapUser(updated[0]);
    }

    const inserted = await db
      .insert(users)
      .values({
        uid: input.uid,
        email: normalizedEmail,
        displayName: safeName,
        passwordHash: null,
        authProvider: 'google',
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          updatedAt: now,
        },
      })
      .returning();

    return mapUser(inserted[0]);
  } catch (error) {
    console.error('Database query failed (getOrCreateFirebaseUser):', error);
    throw new Error('Database operation failed. Please try again later.', { cause: error });
  }
}

export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  const db = getDb();
  const normalizedEmail = email.trim().toLowerCase();
  try {
    const rows = await db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${normalizedEmail}`)
      .limit(1);
    return rows[0] ? mapUser(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed (findUserByEmail):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findUserById(id: string): Promise<UserRecord | null> {
  const db = getDb();
  try {
    const rows = await db.select().from(users).where(eq(users.id, id)).limit(1);
    return rows[0] ? mapUser(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed (findUserById):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createUser(input: {
  email: string;
  displayName: string;
  passwordHash: string | null;
  authProvider?: 'email' | 'google';
  uid?: string;
}): Promise<UserRecord> {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date();
  const normalizedEmail = input.email.trim().toLowerCase();
  const uid = input.uid || `local:${id}`;

  try {
    const inserted = await db
      .insert(users)
      .values({
        id,
        uid,
        email: normalizedEmail,
        displayName: input.displayName.trim(),
        passwordHash: input.passwordHash,
        authProvider: input.authProvider ?? 'email',
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return mapUser(inserted[0]);
  } catch (error) {
    console.error('Database query failed (createUser):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}

export async function updateUserDisplayName(
  userId: string,
  displayName: string,
): Promise<UserRecord | null> {
  const db = getDb();
  const now = new Date();
  try {
    const updated = await db
      .update(users)
      .set({ displayName: displayName.trim(), updatedAt: now })
      .where(eq(users.id, userId))
      .returning();
    return updated[0] ? mapUser(updated[0]) : null;
  } catch (error) {
    console.error('Database query failed (updateUserDisplayName):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}

export async function updateUserPassword(userId: string, newPasswordHash: string): Promise<void> {
  const db = getDb();
  const now = new Date();
  try {
    await db
      .update(users)
      .set({ passwordHash: newPasswordHash, updatedAt: now })
      .where(eq(users.id, userId));
  } catch (error) {
    console.error('Database query failed (updateUserPassword):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}

export async function createPasswordResetToken(
  userId: string,
  tokenHash: string,
  expiresAtIso: string,
): Promise<void> {
  const db = getDb();
  const now = new Date();
  const expiresAt = new Date(expiresAtIso);
  try {
    await db
      .delete(passwordResets)
      .where(and(eq(passwordResets.userId, userId), isNull(passwordResets.usedAt)));
    await db.insert(passwordResets).values({
      userId,
      tokenHash,
      expiresAt,
      createdAt: now,
    });
  } catch (error) {
    console.error('Database query failed (createPasswordResetToken):', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}

export async function consumePasswordResetToken(
  tokenHash: string,
): Promise<{ userId: string } | null> {
  const db = getDb();
  const now = new Date();
  try {
    const rows = await db
      .select()
      .from(passwordResets)
      .where(eq(passwordResets.tokenHash, tokenHash))
      .limit(1);

    const row = rows[0];
    if (!row || row.usedAt || row.expiresAt.getTime() < now.getTime()) {
      return null;
    }

    await db
      .update(passwordResets)
      .set({ usedAt: now })
      .where(eq(passwordResets.id, row.id));

    return { userId: row.userId };
  } catch (error) {
    console.error('Database query failed (consumePasswordResetToken):', error);
    throw new Error('Database operation failed. Please try again later.', { cause: error });
  }
}
