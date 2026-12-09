import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from '../src/config.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: config.databaseUrl, max: 1 });
const directory = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'sql');

try {
  const files = (await fs.readdir(directory)).filter((file) => file.endsWith('.sql')).sort();
  for (const file of files) {
    await pool.query(await fs.readFile(path.join(directory, file), 'utf8'));
    console.log('Applied SQL migration:', file);
  }
} finally {
  await pool.end();
}
