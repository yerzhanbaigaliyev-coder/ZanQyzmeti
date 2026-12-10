import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';

function decodeXml(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export function parseFreedomPayXml(xml) {
  const result = {};
  for (const match of String(xml || '').matchAll(/<(pg_[a-zA-Z0-9_]+)>([\s\S]*?)<\/\1>/g)) {
    result[match[1]] = decodeXml(match[2].trim());
  }
  return result;
}

export function freedomPaySignature(scriptName, params, secret = config.freedomPaySecretKey) {
  const values = Object.keys(params)
    .filter((key) => key !== 'pg_sig')
    .sort()
    .map((key) => String(params[key] ?? ''));
  const data = [scriptName, ...values, secret].join(';');
  return createHash('md5').update(data, 'utf8').digest('hex');
}

export function verifyFreedomPaySignature(scriptName, params) {
  const received = String(params.pg_sig || '').toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(received)) return false;
  const expected = freedomPaySignature(scriptName, params);
  return timingSafeEqual(Buffer.from(received, 'utf8'), Buffer.from(expected, 'utf8'));
}

export function freedomPayEnabled() {
  return Boolean(config.freedomPayMerchantId && config.freedomPaySecretKey);
}

export async function createFreedomPayCheckout({ orderId, amount, description }) {
  if (!freedomPayEnabled()) {
    throw Object.assign(new Error('Интернет-эквайринг не активирован: на сервере отсутствуют реквизиты подключённого торгового аккаунта.'), { statusCode: 503 });
  }

  const params = {
    pg_merchant_id: config.freedomPayMerchantId,
    pg_order_id: String(orderId),
    pg_amount: Number(amount).toFixed(2),
    pg_currency: 'KZT',
    pg_description: String(description).slice(0, 250),
    pg_salt: randomBytes(12).toString('hex'),
    pg_result_url: config.publicBaseUrl + '/api/payments/freedompay/result',
    pg_success_url: config.publicBaseUrl + '/api/payments/freedompay/return?status=success',
    pg_failure_url: config.publicBaseUrl + '/api/payments/freedompay/return?status=failure',
    pg_language: 'ru'
  };
  if (config.freedomPayTestMode) params.pg_testing_mode = '1';
  params.pg_sig = freedomPaySignature('init_payment.php', params);

  const form = new FormData();
  for (const [key, value] of Object.entries(params)) form.append(key, String(value));
  const response = await fetch('https://api.freedompay.kz/init_payment.php', {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(30000)
  });
  const xml = await response.text();
  if (!response.ok) {
    throw Object.assign(new Error('Freedom Pay временно недоступен.'), { statusCode: 502 });
  }

  const result = parseFreedomPayXml(xml);
  if (result.pg_status !== 'ok') {
    throw Object.assign(new Error(result.pg_error_description || 'Провайдер отклонил создание платежа.'), { statusCode: 502 });
  }
  if (!result.pg_sig || !verifyFreedomPaySignature('init_payment.php', result)) {
    throw Object.assign(new Error('Не удалось подтвердить подпись ответа платёжного провайдера.'), { statusCode: 502 });
  }
  let redirect;
  try { redirect = new URL(result.pg_redirect_url || ''); } catch { redirect = null; }
  if (!redirect || redirect.protocol !== 'https:' ||
      redirect.hostname !== 'api.freedompay.kz' || redirect.pathname !== '/pay.html') {
    throw Object.assign(new Error('Провайдер вернул некорректную ссылку оплаты.'), { statusCode: 502 });
  }
  return { checkoutUrl: redirect.toString(), providerPaymentId: result.pg_payment_id || null, providerResult: result };
}

export async function getFreedomPayPaymentStatus(orderId) {
  if (!freedomPayEnabled()) return null;
  const params = {
    pg_merchant_id: config.freedomPayMerchantId,
    pg_order_id: String(orderId),
    pg_salt: randomBytes(12).toString('hex')
  };
  params.pg_sig = freedomPaySignature('get_status3.php', params);

  const form = new FormData();
  for (const [key, value] of Object.entries(params)) form.append(key, String(value));
  const response = await fetch('https://api.freedompay.kz/get_status3.php', {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(20000)
  });
  const xml = await response.text();
  if (!response.ok) throw new Error('Freedom Pay status service returned HTTP ' + response.status);
  const result = parseFreedomPayXml(xml);
  if (result.pg_status !== 'ok') return null;
  if (!result.pg_sig || !verifyFreedomPaySignature('get_status3.php', result)) {
    throw new Error('Freedom Pay status response signature did not match.');
  }
  // Return only non-sensitive payment fields. Never persist masked PAN, auth codes or card tokens.
  return {
    orderId: String(result.pg_order_id || orderId),
    paymentId: result.pg_payment_id || null,
    paymentStatus: result.pg_payment_status || '',
    captured: result.pg_captured === '1',
    amount: result.pg_amount === undefined ? null : Number(result.pg_amount),
    currency: String(result.pg_currency || '').toUpperCase(),
    clearingAmount: result.pg_clearing_amount === undefined ? null : Number(result.pg_clearing_amount),
    refundAmount: result.pg_refund_amount === undefined ? 0 : Number(result.pg_refund_amount),
    revokedAmount: result.pg_revoked_amount === undefined ? 0 : Number(result.pg_revoked_amount),
    testingMode: result.pg_testing_mode === '1'
  };
}

export function createProviderOrderId() {
  return String(Date.now()).slice(-9) + String(randomInt(100000, 999999));
}

export function paymentResultXml(status = 'ok') {
  return `<?xml version="1.0" encoding="utf-8"?><response><pg_status>${status}</pg_status></response>`;
}
