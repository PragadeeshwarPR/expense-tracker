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
  /** Postgres connection string (Supabase: use the *Session pooler* string for a long-running server). */
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .refine((v) => /^postgres(ql)?:\/\//.test(v), 'DATABASE_URL must be a postgres:// connection string'),
  /** PEM of the Supabase CA certificate; enables full TLS verification of the database server. */
  DATABASE_SSL_CA: z.string().optional(),
  /** Largest accepted statement upload. Vercel functions cap request bodies at 4.5 MB, so set 4 there. */
  MAX_UPLOAD_MB: z.coerce.number().min(1).max(25).default(10),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  /** Apply pending migrations when the server starts. */
  AUTO_MIGRATE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** Supabase project URL, e.g. https://abcd1234.supabase.co. Tokens are verified against its public keys. */
  SUPABASE_URL: z.string().url().optional(),
  /** Only for projects still using the legacy HS256 JWT secret. */
  SUPABASE_JWT_SECRET: z.string().optional(),
  /** Secret key; lets account deletion also remove the Supabase login. Server-only. */
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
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
  if (env.NODE_ENV === 'production' && !env.SUPABASE_URL) {
    throw new Error('Invalid environment configuration:\n  - SUPABASE_URL: required in production');
  }
  return env;
}
