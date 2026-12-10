import admin from 'firebase-admin';
import { config } from './config.js';
import { pool } from './db.js';

let firebaseReady = false;
let firebaseUnavailableReason = '';

function initializeFirebase() {
  if (firebaseReady) return true;
  if (!config.firebaseServiceAccountJson) {
    firebaseUnavailableReason = 'FIREBASE_SERVICE_ACCOUNT_JSON is not configured';
    return false;
  }
  try {
    const serviceAccount = JSON.parse(config.firebaseServiceAccountJson);
    if (!admin.apps.length) {
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: config.firebaseProjectId || serviceAccount.project_id
      });
    }
    firebaseReady = true;
    return true;
  } catch (error) {
    firebaseUnavailableReason = error.message;
    console.error('Firebase initialization failed:', error.message);
    return false;
  }
}

export function isFirebaseConfigured() {
  return initializeFirebase();
}

export async function sendPushToUser(userId, title, body, data = {}) {
  if (!initializeFirebase()) return { sent: 0, skipped: true, reason: firebaseUnavailableReason };

  const tokensResult = await pool.query('SELECT token FROM push_tokens WHERE user_id=$1', [userId]);
  const tokens = tokensResult.rows.map((row) => row.token).filter(Boolean);
  if (!tokens.length) return { sent: 0, skipped: false };

  let sent = 0;
  for (let start = 0; start < tokens.length; start += 500) {
    const batch = tokens.slice(start, start + 500);
    const response = await admin.messaging().sendEachForMulticast({
      tokens: batch,
      notification: { title: String(title || 'Заң Қызметі').slice(0, 120), body: String(body || '').slice(0, 500) },
      data: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, String(value)])),
      android: {
        priority: 'high',
        notification: { channelId: 'zanqyzmeti_general', sound: 'default' }
      }
    });
    sent += response.successCount;
    const invalid = [];
    response.responses.forEach((item, index) => {
      const code = item.error?.code || '';
      if (code.includes('registration-token-not-registered') || code.includes('invalid-registration-token')) {
        invalid.push(batch[index]);
      }
    });
    if (invalid.length) {
      await pool.query('DELETE FROM push_tokens WHERE token = ANY($1::text[])', [invalid]);
    }
  }
  return { sent, skipped: false };
}

export async function processPushQueue() {
  if (!initializeFirebase()) return;
  const claimed = await pool.query(
    `UPDATE app_notifications
     SET push_attempts = push_attempts + 1
     WHERE id IN (
       SELECT id FROM app_notifications
       WHERE push_sent_at IS NULL AND push_attempts < 5
         AND EXISTS (SELECT 1 FROM push_tokens pt WHERE pt.user_id = app_notifications.user_id)
       ORDER BY created_at ASC
       LIMIT 40
       FOR UPDATE SKIP LOCKED
     )
     RETURNING id,user_id,title,body,entity_type,entity_id`
  );

  for (const item of claimed.rows) {
    try {
      const outcome = await sendPushToUser(item.user_id, item.title, item.body, {
        notificationId: item.id,
        entityType: item.entity_type || '',
        entityId: item.entity_id || ''
      });
      if (outcome.sent > 0) {
        await pool.query(
          'UPDATE app_notifications SET push_sent_at=NOW(),push_last_error=NULL WHERE id=$1',
          [item.id]
        );
      } else {
        await pool.query(
          "UPDATE app_notifications SET push_attempts=GREATEST(push_attempts-1,0),push_last_error='No active FCM device tokens' WHERE id=$1",
          [item.id]
        );
      }
    } catch (error) {
      await pool.query(
        'UPDATE app_notifications SET push_last_error=$2 WHERE id=$1',
        [item.id, String(error.message || error).slice(0, 1000)]
      );
    }
  }
}

export function startPushWorker() {
  if (!config.firebaseServiceAccountJson) {
    console.log('Firebase Push inactive: configure FIREBASE_SERVICE_ACCOUNT_JSON and FIREBASE_PROJECT_ID.');
    return null;
  }
  const timer = setInterval(() => {
    processPushQueue().catch((error) => console.error('Push queue error:', error.message));
  }, 5000);
  timer.unref();
  processPushQueue().catch((error) => console.error('Push queue error:', error.message));
  return timer;
}
