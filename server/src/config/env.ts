import { z } from 'zod';

const csv = z
  .string()
  .default('')
  .transform((s) =>
    s
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGINS: csv,
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(1500),
  AUTH_FAILURE_LIMIT: z.coerce.number().int().positive().default(60),
  MONGODB_URI: z
    .string()
    .min(1, 'MONGODB_URI is required')
    .refine((v) => v.startsWith('mongodb://') || v.startsWith('mongodb+srv://'), 'MONGODB_URI must be a MongoDB URI'),
  /** Firebase project id — the only Firebase setting the API needs (verifies ID tokens with Google's public keys). */
  FIREBASE_PROJECT_ID: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Parses and validates environment variables. Fails fast with a readable message listing every
 * problem — but never echoes values, since some are secrets.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  const env = result.data;
  if (env.NODE_ENV === 'production' && env.CORS_ORIGINS.length === 0) {
    throw new Error('Invalid environment configuration:\n  - CORS_ORIGINS: required in production');
  }
  if (env.NODE_ENV === 'production' && !env.FIREBASE_PROJECT_ID) {
    throw new Error('Invalid environment configuration:\n  - FIREBASE_PROJECT_ID: required in production');
  }
  return env;
}
