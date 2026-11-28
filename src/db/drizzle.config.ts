import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const connectionUrl =
  process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim() || '';

const dbCredentials = (() => {
  if (connectionUrl) {
    return { url: connectionUrl };
  }

  const sqlHost = process.env.SQL_HOST;
  const sqlDbName = process.env.SQL_DB_NAME;
  const user = process.env.SQL_ADMIN_USER || process.env.SQL_USER;
  const password = process.env.SQL_ADMIN_PASSWORD || process.env.SQL_PASSWORD;

  if (!sqlHost) {
    throw new Error('Set DATABASE_URL or SQL_HOST in environment variables.');
  }
  if (!sqlDbName) {
    throw new Error('Set DATABASE_URL or SQL_DB_NAME in environment variables.');
  }
  if (!user) {
    throw new Error('Set DATABASE_URL or SQL_ADMIN_USER in environment variables.');
  }
  if (!password) {
    throw new Error('Set DATABASE_URL or SQL_ADMIN_PASSWORD in environment variables.');
  }

  const useSsl =
    process.env.SQL_SSL === 'true' ||
    (sqlHost !== 'localhost' && sqlHost !== '127.0.0.1' && process.env.SQL_SSL !== 'false');

  return {
    host: sqlHost,
    port: process.env.SQL_PORT ? Number.parseInt(process.env.SQL_PORT, 10) : 5432,
    user,
    password,
    database: sqlDbName,
    ssl: useSsl ? { rejectUnauthorized: false } : false,
  };
})();

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials,
  verbose: true,
});
