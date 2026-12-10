import test from 'node:test';
import assert from 'node:assert/strict';
import { registerSchema, requestSchema, complaintSchema } from '../src/validation.js';

test('public registration accepts client, consultant, advocate and chamber roles but never admin', () => {
  assert.equal(registerSchema.safeParse({
    fullName: 'Test Client', phone: '+77001234567', password: 'long-password-123', role: 'CLIENT'
  }).success, true);
  assert.equal(registerSchema.safeParse({
    fullName: 'Test Consultant', phone: '+77001234569', password: 'long-password-123', role: 'CONSULTANT'
  }).success, true);
  assert.equal(registerSchema.safeParse({
    fullName: 'Test Advocate', phone: '+77001234560', password: 'long-password-123',
    role: 'ADVOCATE', advocateLicenseNumber: 'ADV-TEST-2026'
  }).success, true);
  assert.equal(registerSchema.safeParse({
    fullName: 'Test Chamber', phone: '+77001234561', password: 'long-password-123',
    role: 'CHAMBER', chamberName: 'Test Chamber', chamberRegion: 'Astana'
  }).success, true);
  assert.equal(registerSchema.safeParse({
    fullName: 'Admin', phone: '+77001234568', password: 'long-password-123', role: 'ADMIN'
  }).success, false);
});

test('request schema rejects a maximum budget below the minimum', () => {
  const result = requestSchema.safeParse({
    title: 'Need help with a contract',
    description: 'Please review a service contract and explain the risks for my small business.',
    category: 'Business', budgetMin: 50000, budgetMax: 10000
  });
  assert.equal(result.success, false);
});

test('complaint schema requires a valid consultant id and meaningful description', () => {
  const result = complaintSchema.safeParse({
    respondentConsultantId: 'not-a-uuid',
    subject: 'Complaint',
    description: 'This is a short description for validation purposes.'
  });
  assert.equal(result.success, false);
});
