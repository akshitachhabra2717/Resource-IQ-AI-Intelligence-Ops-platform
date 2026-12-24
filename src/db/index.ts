import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzleNodePostgres, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { Pool } from 'pg';
import * as schema from './schema.ts';
import { SCHEMA_DDL } from './bootstrap.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _pglite: PGlite | undefined;
}

export type Database = NodePgDatabase<typeof schema>;

const sqlHost = (process.env['SQL_HOST'] ?? '').trim();
const sqlUrl = (process.env['DATABASE_URL'] ?? process.env['POSTGRES_URL'] ?? '').trim();
const sqlSsl = ['true', '1', 'require', 'prefer', 'verify'].includes(
  (process.env['SQL_SSL'] ?? '').trim().toLowerCase(),
);

/**
 * cloud-sql: a configured PostgreSQL server via SQL_HOST/SQL_USER/... (AI Studio / Cloud SQL).
 * embedded:  an in-process PostgreSQL-compatible PGlite instance so the app
 *            works without external database credentials.
 */
export const databaseMode: 'cloud-sql' | 'embedded' =
  sqlHost || sqlUrl ? 'cloud-sql' : 'embedded';

function createCloudSqlPool(): Pool {
  if (!global._postgresPool) {
    const ssl = sqlSsl ? { rejectUnauthorized: false } : undefined;
    global._postgresPool = new Pool(
      sqlUrl
        ? { connectionString: sqlUrl, ssl, max: 5, connectionTimeoutMillis: 15000 }
        : {
            host: process.env['SQL_HOST'],
            user: process.env['SQL_USER'],
            password: process.env['SQL_PASSWORD'],
            database: process.env['SQL_DB_NAME'],
            ssl,
            max: 5,
            connectionTimeoutMillis: 15000,
          },
    );

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected PostgreSQL pool error:', err);
    });
  }
  return global._postgresPool;
}

async function openEmbeddedDatabase(): Promise<PGlite> {
  if (global._pglite) {
    return global._pglite;
  }

  const dataDir =
    (process.env['PGLITE_DIR'] ?? '').trim() || path.resolve(process.cwd(), '.data', 'pglite');

  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const client = new PGlite(dataDir);
    await client.waitReady;
    global._pglite = client;
    console.log(`ResourceIQ embedded Postgres storage ready at ${dataDir}`);
    return client;
  } catch (error) {
    console.warn(
      `Embedded storage directory ${dataDir} is unavailable (${(error as Error).message}); using in-memory storage instead.`,
    );
    const client = new PGlite('memory://');
    await client.waitReady;
    global._pglite = client;
    return client;
  }
}

async function initDatabase(): Promise<Database> {
  if (databaseMode === 'cloud-sql') {
    const pool = createCloudSqlPool();
    // Self-bootstrap tables on hosted Postgres (Neon/Vercel Postgres/Cloud SQL).
    // SCHEMA_DDL is idempotent so this is safe across serverless cold starts.
    await pool.query(SCHEMA_DDL);
    return drizzleNodePostgres(pool, { schema });
  }

  const client = await openEmbeddedDatabase();
  await client.exec(SCHEMA_DDL);
  // PGlite and node-postgres share the same pg-core query builder surface.
  return drizzlePglite(client, { schema }) as unknown as Database;
}

export const db: Database = await initDatabase();
