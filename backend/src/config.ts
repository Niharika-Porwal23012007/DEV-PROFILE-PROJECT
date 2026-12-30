import dotenv from 'dotenv';
import crypto from 'crypto';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const nodeEnv = process.env.NODE_ENV || 'development';
const ephemeralJwtSecret = crypto.randomBytes(32).toString('hex');
const ephemeralEncKey = crypto.randomBytes(32).toString('hex');

if (!process.env.JWT_SECRET && nodeEnv === 'production') {
  console.warn('[Config] JWT_SECRET is not set; using an ephemeral secret that resets on restart.');
}
if (!process.env.TOKEN_ENCRYPTION_KEY && nodeEnv === 'production') {
  console.warn('[Config] TOKEN_ENCRYPTION_KEY is not set; using an ephemeral key that resets on restart.');
}

export const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  nodeEnv,
  isProduction: nodeEnv === 'production',
  jwtSecret: process.env.JWT_SECRET || ephemeralJwtSecret,
  tokenEncryptionKey: process.env.TOKEN_ENCRYPTION_KEY || ephemeralEncKey,
  cronSecret: process.env.CRON_SECRET || '',
  githubClientId: process.env.GITHUB_CLIENT_ID || '',
  githubClientSecret: process.env.GITHUB_CLIENT_SECRET || '',
  githubCallbackUrl: process.env.GITHUB_CALLBACK_URL || 'http://localhost:3000/api/auth/github/callback',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
  databaseFile: process.env.DATABASE_FILE || path.resolve(__dirname, '../../devprofile.sqlite'),
  geminiApiKey: process.env.GEMINI_API_KEY || ''
};
