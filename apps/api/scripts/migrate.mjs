import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}

const sql = await readFile(
  path.join(__dirname, '..', 'migrations', '001_create_agents.sql'),
  'utf8',
);

const pool = new pg.Pool({ connectionString });

try {
  await pool.query(sql);
  console.log('Migration 001_create_agents.sql applied');
} finally {
  await pool.end();
}
