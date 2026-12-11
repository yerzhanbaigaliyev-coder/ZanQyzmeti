import { z } from 'zod';

const phone = z.string().trim().min(7).max(32).regex(/^[+0-9() -]+$/, 'Invalid phone number');
const money = z.number().finite().min(0).max(100000000000);

export const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(180),
  phone,
  password: z.string().min(10).max(100),
  role: z.enum(['CLIENT', 'CONSULTANT', 'ADVOCATE', 'CHAMBER']).default('CLIENT'),
  chamberId: z.string().uuid().optional(),
  advocateLicenseNumber: z.string().trim().min(2).max(120).optional(),
  advocateLicenseIssuedAt: z.string().date().optional(),
  chamberName: z.string().trim().min(3).max(220).optional(),
  chamberRegion: z.string().trim().min(2).max(160).optional(),
  chamberPhone: phone.optional(),
  chamberEmail: z.string().email().max(180).optional(),
  registryNumber: z.string().trim().max(100).optional(),
  chamberDocuments: z.array(z.object({
    name: z.string().trim().min(1).max(180),
    mimeType: z.enum(['application/pdf','image/jpeg','image/png']),
    base64: z.string().min(100).max(9000000)
  })).max(5).optional()
});
export const loginSchema = z.object({ phone, password: z.string().min(1).max(100) });

export const profileSchema = z.object({
  registrationNumber: z.string().trim().max(100).optional(),
  city: z.string().trim().max(120).optional(),
  region: z.string().trim().max(160).optional(),
  experienceYears: z.number().int().min(0).max(60).optional(),
  specialties: z.array(z.string().trim().min(2).max(80)).max(20).optional(),
  bio: z.string().trim().max(3000).optional(),
  officeAddress: z.string().trim().max(300).optional(),
  serviceIdNumber: z.string().trim().max(100).optional(),
  publicStatus: z.enum(['AVAILABLE', 'BUSY', 'UNAVAILABLE']).optional(),
  advocateLicenseNumber: z.string().trim().max(120).optional(),
  advocateLicenseIssuedAt: z.string().date().optional()
});

export const requestSchema = z.object({
  title: z.string().trim().min(5).max(220),
  description: z.string().trim().min(30).max(8000),
  category: z.string().trim().min(2).max(100),
  budgetMin: money.nullable().optional(),
  budgetMax: money.nullable().optional(),
  region: z.string().trim().max(160).nullable().optional(),
  serviceFormat: z.enum(['ONLINE', 'OFFLINE', 'ANY']).default('ANY')
}).refine((v) => v.budgetMin == null || v.budgetMax == null || v.budgetMax >= v.budgetMin, {
  message: 'budgetMax must not be less than budgetMin'
});

export const proposalSchema = z.object({
  price: money,
  message: z.string().trim().min(5).max(2000)
});

export const complaintSchema = z.object({
  respondentConsultantId: z.string().uuid(),
  requestId: z.string().uuid(),
  subject: z.string().trim().min(5).max(220),
  description: z.string().trim().min(30).max(8000)
});

export const chamberSchema = z.object({
  name: z.string().trim().min(3).max(220),
  region: z.string().trim().min(2).max(160),
  phone: z.string().trim().max(32).optional(),
  email: z.string().email().max(180).optional(),
  registryNumber: z.string().trim().max(100).optional()
});
