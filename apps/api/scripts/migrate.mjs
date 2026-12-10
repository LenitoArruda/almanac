import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}

const migrationsDir = path.join(__dirname, '..', 'migrations');
const files = (await readdir(migrationsDir))
  .filter((file) => file.endsWith('.sql'))
  .sort();

const pool = new pg.Pool({ connectionString });

try {
  // Migrations are idempotent (IF NOT EXISTS), so they can be re-applied safely.
  for (const file of files) {
    await pool.query(await readFile(path.join(migrationsDir, file), 'utf8'));
    console.log(`Migration ${file} applied`);
  }
} finally {
  await pool.end();
}
