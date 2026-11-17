import postgres from 'postgres';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { config } from './config.js';

export const sql = postgres(config.databaseUrl, {
  max: 10,
  // Return BIGINT/NUMERIC sums as JS numbers (counts stay far below 2^53).
  types: {
    bigint: { to: 20, from: [20, 1700], serialize: (x: number) => x.toString(), parse: (x: string) => Number(x) },
  },
  onnotice: () => {},
});

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

/**
 * Runs SQL files in migrations/ in name order, once each.
 * Statements inside a file are separated by a line containing only `--;;`
 * and run one by one (TimescaleDB continuous aggregates can't run in a transaction).
 */
export async function migrate() {
  await sql`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
  const done = new Set((await sql`SELECT name FROM schema_migrations`).map((r) => r.name as string));
  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    if (done.has(file)) continue;
    const text = await readFile(path.join(migrationsDir, file), 'utf8');
    const statements = text.split(/^--;;\s*$/m).map((s) => s.trim()).filter(Boolean);
    for (const stmt of statements) await sql.unsafe(stmt);
    await sql`INSERT INTO schema_migrations (name) VALUES (${file})`;
    console.log(`[db] applied migration ${file}`);
  }
}
