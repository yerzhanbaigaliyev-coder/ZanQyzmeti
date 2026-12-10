import app from './app.js';
import { config } from './config.js';
import { pool } from './db.js';
import bcrypt from 'bcryptjs';
import { startPushWorker } from './firebasePush.js';


async function ensureMembershipSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS chamber_memberships (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      chamber_id UUID NOT NULL REFERENCES chambers(id) ON DELETE CASCADE,
      consultant_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      initiated_by UUID NOT NULL REFERENCES users(id),
      status VARCHAR(20) NOT NULL DEFAULT 'REQUESTED'
        CHECK (status IN ('REQUESTED', 'INVITED', 'ACTIVE', 'REJECTED')),
      message TEXT,
      decision_note TEXT,
      decided_by UUID REFERENCES users(id),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(chamber_id, consultant_id)
    )
  `);
  await pool.query(`
    ALTER TABLE consultant_profiles
      ADD COLUMN IF NOT EXISTS membership_status VARCHAR(20) NOT NULL DEFAULT 'NONE'
      CHECK (membership_status IN ('NONE', 'REQUESTED', 'INVITED', 'ACTIVE', 'REJECTED'))
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS chamber_memberships_chamber_status_idx
    ON chamber_memberships(chamber_id, status, created_at DESC)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS chamber_memberships_consultant_idx
    ON chamber_memberships(consultant_id, created_at DESC)
  `);
}

async function ensureComplaintChatSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS complaint_messages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      complaint_id UUID NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
      sender_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_complaint_messages_complaint_created
    ON complaint_messages(complaint_id, created_at)
  `);
}

async function ensureServiceMessageReadSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS service_message_reads (
      message_id UUID NOT NULL REFERENCES service_messages(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY(message_id,user_id)
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_service_message_reads_user
    ON service_message_reads(user_id,read_at DESC)
  `);
}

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

await ensureMembershipSchema();
await ensureComplaintChatSchema();
await ensureServiceMessageReadSchema();
await bootstrapAdmin();
const pushWorker = startPushWorker();

const server = app.listen(config.port, '0.0.0.0', () => {
  console.log('ZanQyzmeti API listening on port', config.port);
  console.log('Administrator panel available at /admin');
});

async function shutdown(signal) {
  console.log(signal, 'received. Closing API...');
  if (pushWorker) clearInterval(pushWorker);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
