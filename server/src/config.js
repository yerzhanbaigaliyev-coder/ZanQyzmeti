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
  corsOrigins: (process.env.CORS_ORIGIN || '*').split(',').map((value) => value.trim()).filter(Boolean)
};

if (!config.databaseUrl) throw new Error('DATABASE_URL is required.');
