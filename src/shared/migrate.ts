/**
 * Minimal migration runner. Uses only DATABASE_URL so it can run without full app config.
 * Run: npm run build && npm run migrate
 */
import pg from 'pg';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('FATAL: DATABASE_URL is required');
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: databaseUrl });
// When running from dist/shared/migrate.js, migrations are at repo root
const sqlPath = join(__dirname, '..', '..', 'migrations', '001_initial_schema.sql');
const sql = readFileSync(sqlPath, 'utf-8');

async function main() {
  try {
    await pool.query(sql);
    console.log('Migration 001_initial_schema completed.');
  } catch (err) {
    console.error('Migration failed:', err);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

main();
