import pg from 'pg';
import { config } from './config.js';

const { Pool } = pg;
export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: Number(process.env.DB_POOL_MAX || 5),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  application_name: 'zanqyzmeti-api'
});
pool.on('error', (error) => console.error('PostgreSQL pool error:', error.message));

export async function audit(actorId, action, entityType, entityId = null, metadata = {}) {
  await pool.query(
    'INSERT INTO audit_logs(actor_id, action, entity_type, entity_id, metadata) VALUES($1,$2,$3,$4,$5)',
    [actorId || null, action, entityType, entityId ? String(entityId) : null, JSON.stringify(metadata)]
  );
}

export async function inTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
