import 'dotenv/config';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { config } from '../src/config.js';

const fullName = process.env.ADMIN_FULL_NAME?.trim();
const phone = process.env.ADMIN_PHONE?.trim();
const password = process.env.ADMIN_PASSWORD || '';
if (!fullName || !phone || password.length < 16) {
  throw new Error('Set ADMIN_FULL_NAME, ADMIN_PHONE and ADMIN_PASSWORD (at least 16 characters).');
}

const { Pool } = pg;
const pool = new Pool({ connectionString: config.databaseUrl, max: 1 });
try {
  const hash = await bcrypt.hash(password, 12);
  const result = await pool.query(
    `INSERT INTO users(full_name, phone, password_hash, role)
     VALUES($1,$2,$3,'ADMIN')
     ON CONFLICT(phone) DO NOTHING
     RETURNING id, phone, role`,
    [fullName, phone, hash]
  );
  if (!result.rows[0]) {
    throw new Error('This phone number already exists. Use another phone number for initial administrator creation.');
  }
  console.log('Administrator account created:', result.rows[0].phone);
} finally {
  await pool.end();
}
