import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// bigint (int8) columns hold minor-unit amounts well inside Number.MAX_SAFE_INTEGER.
pg.types.setTypeParser(20, (v) => Number(v));

export type Queryable = Pick<pg.PoolClient, 'query'>;
export type Db = pg.Pool;

export function createPool(databaseUrl: string): Db {
  // Always speak UTF-8 to the server, whatever the operating system's code page is.
  return new pg.Pool({ connectionString: databaseUrl, max: 10, client_encoding: 'UTF8' });
}

export async function tx<T>(db: Db, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

export async function one<T = any>(q: Queryable, sql: string, params: unknown[] = []): Promise<T | null> {
  const r = await q.query(sql, params);
  return (r.rows[0] as T) ?? null;
}
export async function many<T = any>(q: Queryable, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await q.query(sql, params)).rows as T[];
}

/**
 * KH GoPay stores Khmer (including the riel sign ៛) and Chinese text. That only works when both the
 * database and the connection use UTF-8. On Windows a PostgreSQL created with default settings uses
 * the system code page (e.g. WIN1252), so this is checked explicitly instead of failing later.
 */
export async function assertUtf8(db: Queryable): Promise<{ server: string; client: string }> {
  const server = (await one<{ server_encoding: string }>(db, 'SHOW server_encoding'))!.server_encoding;
  const client = (await one<{ client_encoding: string }>(db, 'SHOW client_encoding'))!.client_encoding;
  const ok = (e: string) => /^utf-?8$/i.test(e);
  if (!ok(server)) {
    throw new Error(`This database uses the "${server}" encoding, but KH GoPay requires UTF8 (Khmer and Chinese text cannot be stored otherwise). Create the database with:  CREATE DATABASE <name> ENCODING 'UTF8' TEMPLATE template0;  — or simply run "npm run demo", which creates a correct one.`);
  }
  if (!ok(client)) throw new Error(`The database connection uses the "${client}" client encoding; UTF8 is required.`);
  return { server, client };
}

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../migrations');

export async function migrate(db: Db, environment: string): Promise<string[]> {
  await assertUtf8(db);
  await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await many<{ name: string }>(db, 'SELECT name FROM schema_migrations')).map((r) => r.name));
  const applied: string[] = [];
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(file)) continue;
    await tx(db, async (c) => {
      await c.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
      await c.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
    });
    applied.push(file);
  }
  await assertEnvironment(db, environment, true);
  return applied;
}

/**
 * Each database belongs to exactly one environment. The first migration stamps it; afterwards the
 * API refuses to start against a database stamped for a different environment.
 */
export async function assertEnvironment(db: Db, environment: string, stampIfMissing = false): Promise<void> {
  await assertUtf8(db);
  const row = await one<{ value: string }>(db, "SELECT value FROM meta WHERE key = 'environment'");
  if (!row) {
    if (!stampIfMissing) throw new Error('Database has no environment stamp. Run migrations first.');
    await db.query("INSERT INTO meta (key, value) VALUES ('environment', $1)", [environment]);
    return;
  }
  if (row.value !== environment) {
    throw new Error(`Database is stamped for "${row.value}" but APP_ENV is "${environment}". Environments must never share data.`);
  }
}
