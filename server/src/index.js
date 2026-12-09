import app from './app.js';
import { config } from './config.js';
import { pool } from './db.js';
import bcrypt from 'bcryptjs';

async function bootstrapAdmin() {
  const fullName = process.env.ADMIN_FULL_NAME?.trim();
  const phone = process.env.ADMIN_PHONE?.trim();
  const password = process.env.ADMIN_PASSWORD || '';
  const supplied = [fullName, phone, password].filter(Boolean).length;

  if (supplied === 0) {
    console.log('Admin bootstrap skipped: no ADMIN_* variables configured.');
    return;
  }
  if (!fullName || !phone || password.length < 16) {
    throw new Error('Admin bootstrap requires ADMIN_FULL_NAME, ADMIN_PHONE and ADMIN_PASSWORD (minimum 16 characters).');
  }

  const existing = await pool.query('SELECT id, role FROM users WHERE phone = $1', [phone]);
  if (existing.rows[0]) {
    if (existing.rows[0].role !== 'ADMIN') {
      throw new Error('ADMIN_PHONE already belongs to a non-admin account. Choose a separate phone number.');
    }
    console.log('Admin bootstrap: administrator account already exists.');
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await pool.query(
    `INSERT INTO users(full_name, phone, password_hash, role)
     VALUES($1, $2, $3, 'ADMIN')`,
    [fullName, phone, passwordHash]
  );
  console.log('Admin bootstrap: administrator account created.');
}

await bootstrapAdmin();

const server = app.listen(config.port, '0.0.0.0', () => {
  console.log('ZanQyzmeti API listening on port', config.port);
  console.log('Administrator panel available at /admin');
});

async function shutdown(signal) {
  console.log(signal, 'received. Closing API...');
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
