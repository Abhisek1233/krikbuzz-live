import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default('0.0.0.0'),
  APP_ORIGIN: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().optional().default(''),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('24h'),
  ADMIN_EMAIL: z.string().email().default('admin@krikbuzz.local'),
  ADMIN_PASSWORD: z.string().min(6).default('change-me-admin-password'),
  ADMIN_NAME: z.string().min(2).default('Match Referee'),
  DEMO_MATCH_ID: z.string().min(1).default('demo'),
  MATCH_OVERS: z.coerce.number().int().min(1).max(20).default(5),
  BALL_INTERVAL_MS: z.coerce.number().int().min(100).max(60000).default(2500),
  INTER_INNINGS_DELAY_MS: z.coerce.number().int().min(0).max(60000).default(5000),
  INTER_CYCLE_DELAY_MS: z.coerce.number().int().min(0).max(60000).default(6000),
  ENABLE_SIMULATOR: z
    .enum(['true', 'false'])
    .optional()
    .default('true')
    .transform((v) => v === 'true'),
  LLM_PROVIDER: z.enum(['gemini', 'groq', 'none']).default('none'),
  LLM_API_KEY: z.string().optional().default(''),
  LLM_MODEL: z.string().default('gemini-2.0-flash'),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(200).max(15000).default(2500),
  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),
  VAPID_SUBJECT: z.string().default('mailto:ops@krikbuzz.local'),
  LEADER_INTERNAL_URL: z.string().optional().default(''),
});

/**
 * Validates and returns typed runtime configuration from process.env.
 * Fails fast on startup if required variables are missing or invalid.
 * @param {NodeJS.ProcessEnv} [source]
 */
export function loadEnv(source = process.env) {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}
