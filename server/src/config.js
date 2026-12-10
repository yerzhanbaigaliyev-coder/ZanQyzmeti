import 'dotenv/config';

const secret = process.env.JWT_SECRET || '';
if (secret.length < 32) {
  throw new Error('JWT_SECRET must contain at least 32 characters. Configure server/.env.');
}

export const config = {
  port: Number(process.env.PORT || 8080),
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: secret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  corsOrigins: (process.env.CORS_ORIGIN || '*').split(',').map((value) => value.trim()).filter(Boolean),
  openAiApiKey: process.env.OPENAI_API_KEY || '',
  openAiModel: process.env.OPENAI_MODEL || 'gpt-6.2-astra',
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || 'https://zanqyzmeti-api.onrender.com').replace(/\/$/, ''),
  freedomPayMerchantId: process.env.FREEDOMPAY_MERCHANT_ID || '',
  freedomPaySecretKey: process.env.FREEDOMPAY_SECRET_KEY || '',
  freedomPayTestMode: String(process.env.FREEDOMPAY_TEST_MODE || 'true').toLowerCase() !== 'false',
  firebaseServiceAccountJson: process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '',
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID || ''
};

if (!config.databaseUrl) throw new Error('DATABASE_URL is required.');
