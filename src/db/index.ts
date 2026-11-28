import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function resolveSslOption(connectionString?: string, host?: string): boolean | { rejectUnauthorized: boolean } {
  const explicitSsl = process.env.SQL_SSL?.trim().toLowerCase();
  if (explicitSsl === 'true' || explicitSsl === '1') {
    return { rejectUnauthorized: false };
  }
  if (explicitSsl === 'false' || explicitSsl === '0') {
    return false;
  }

  if (connectionString) {
    if (connectionString.includes('sslmode=disable')) return false;
    if (
      connectionString.includes('sslmode=require') ||
      connectionString.includes('ssl=true') ||
      process.env.NODE_ENV === 'production' ||
      process.env.VERCEL === '1'
    ) {
      return { rejectUnauthorized: false };
    }
  }

  const normalizedHost = (host || '').trim().toLowerCase();
  const isLocalHost =
    !normalizedHost || normalizedHost === 'localhost' || normalizedHost === '127.0.0.1';
  if (!isLocalHost && (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1')) {
    return { rejectUnauthorized: false };
  }

  return false;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const rawConnectionString =
      process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim() || '';
    const connectionString = rawConnectionString.replace(/^['"]|['"]$/g, '') || undefined;
    const isServerless = Boolean(process.env.VERCEL);
    const ssl = resolveSslOption(connectionString, process.env.SQL_HOST);

    global._postgresPool = connectionString
      ? new Pool({
          connectionString,
          ssl,
          max: isServerless ? 3 : 10,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 15000,
          keepAlive: true,
        })
      : new Pool({
          host: process.env.SQL_HOST,
          port: process.env.SQL_PORT ? Number.parseInt(process.env.SQL_PORT, 10) : 5432,
          user: process.env.SQL_USER,
          password: process.env.SQL_PASSWORD,
          database: process.env.SQL_DB_NAME,
          ssl,
          max: isServerless ? 3 : 10,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 15000,
          keepAlive: true,
        });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });

export type ReqLensDatabase = typeof db;

let testDbOverride: ReqLensDatabase | null = null;

export function setDbForTesting(mockDb: ReqLensDatabase | null): void {
  testDbOverride = mockDb;
}

export function getDb(): ReqLensDatabase {
  return testDbOverride ?? db;
}
