import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFreedomPayXml, freedomPaySignature, paymentResultXml } from '../src/freedomPay.js';

test('Freedom Pay parser reads nested pg_* response fields', () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
    <response>
      <pg_status>ok</pg_status>
      <pg_payment_id>12345</pg_payment_id>
      <pg_redirect_url>https://customer.freedompay.kz/pay.html?customer=abc&amp;return=1</pg_redirect_url>
      <pg_salt>salt-123</pg_salt>
      <pg_sig>0123456789abcdef0123456789abcdef</pg_sig>
    </response>`;
  const parsed = parseFreedomPayXml(xml);
  assert.equal(parsed.pg_status, 'ok');
  assert.equal(parsed.pg_payment_id, '12345');
  assert.equal(parsed.pg_redirect_url, 'https://customer.freedompay.kz/pay.html?customer=abc&return=1');
  assert.equal(parsed.pg_salt, 'salt-123');
  assert.equal(parsed.pg_sig, '0123456789abcdef0123456789abcdef');
});

test('Freedom Pay signature is deterministic and excludes pg_sig', () => {
  const params = {
    pg_order_id: '1001',
    pg_amount: '100.00',
    pg_salt: 'salt-123',
    pg_merchant_id: 'merchant-1',
    pg_sig: 'ignored'
  };
  const first = freedomPaySignature('init_payment', params, 'test-secret');
  const second = freedomPaySignature('init_payment', { ...params, pg_sig: 'another' }, 'test-secret');
  assert.match(first, /^[a-f0-9]{32}$/);
  assert.equal(first, second);
});

test('Freedom Pay result response is valid XML', () => {
  assert.match(paymentResultXml('ok'), /<pg_status>ok<\/pg_status>/);
  assert.match(paymentResultXml('rejected'), /<pg_status>rejected<\/pg_status>/);
});
