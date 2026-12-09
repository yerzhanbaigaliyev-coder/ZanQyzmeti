import crypto from 'node:crypto';

const baseUrl = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const bucket = process.env.DOCUMENTS_BUCKET || 'profile-documents';

export function documentsConfigured() {
  return Boolean(baseUrl && serviceKey);
}

export async function saveProfileDocument({ ownerType, ownerId, name, mimeType, base64 }) {
  if (!documentsConfigured()) {
    throw Object.assign(new Error('Хранилище документов не настроено. Добавьте SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY в настройки сервера.'), { statusCode: 503 });
  }
  const allowed = {
    'application/pdf': 'pdf',
    'image/jpeg': 'jpg',
    'image/png': 'png'
  };
  const ext = allowed[mimeType];
  if (!ext) throw Object.assign(new Error('Допускаются только PDF, JPG и PNG.'), { statusCode: 400 });
  const buffer = Buffer.from(base64.replace(/^data:[^;]+;base64,/, ''), 'base64');
  if (!buffer.length || buffer.length > 6 * 1024 * 1024) {
    throw Object.assign(new Error('Размер каждого документа не должен превышать 6 МБ.'), { statusCode: 400 });
  }
  const path = ownerType.toLowerCase() + '/' + ownerId + '/' + crypto.randomUUID() + '.' + ext;
  const response = await fetch(baseUrl + '/storage/v1/object/' + bucket + '/' + path.split('/').map(encodeURIComponent).join('/'), {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: 'Bearer ' + serviceKey,
      'Content-Type': mimeType,
      'x-upsert': 'false'
    },
    body: buffer
  });
  if (!response.ok) {
    const message = await response.text();
    throw Object.assign(new Error('Не удалось сохранить документ в защищённом хранилище: ' + message.slice(0,300)), { statusCode: 502 });
  }
  return { storagePath: path, name: name.slice(0,180), mimeType, sizeBytes: buffer.length };
}

export async function createDocumentSignedUrl(storagePath, expiresIn = 300) {
  if (!documentsConfigured()) throw Object.assign(new Error('Хранилище документов не настроено.'), { statusCode: 503 });
  const response = await fetch(baseUrl + '/storage/v1/object/sign/' + bucket + '/' + storagePath.split('/').map(encodeURIComponent).join('/'), {
    method: 'POST',
    headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn })
  });
  if (!response.ok) throw Object.assign(new Error('Не удалось открыть документ.'), { statusCode: 502 });
  const data = await response.json();
  const signed = data.signedURL || data.signedUrl;
  if (!signed) throw Object.assign(new Error('Хранилище не вернуло ссылку на документ.'), { statusCode: 502 });
  return signed.startsWith('http') ? signed : baseUrl + '/storage/v1' + signed;
}


export async function deleteStoredDocument(storagePath) {
  if (!documentsConfigured()) throw Object.assign(new Error('Хранилище документов не настроено.'), { statusCode: 503 });
  const response = await fetch(baseUrl + '/storage/v1/object/' + bucket, {
    method: 'DELETE',
    headers: {
      apikey: serviceKey,
      Authorization: 'Bearer ' + serviceKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ prefixes: [storagePath] })
  });
  if (!response.ok) {
    const message = await response.text();
    throw Object.assign(new Error('Не удалось удалить файл из хранилища: ' + message.slice(0, 240)), { statusCode: 502 });
  }
}
