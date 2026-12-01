import { bootstrap } from './bootstrap';

/**
 * Vercel serverless entry. The module is evaluated once per cold start: configuration is validated and the
 * (small) Postgres pool is opened, then every request is handled by the same Express app.
 * Migrations are NOT run here — apply them once with `npm run migrate` or the Supabase CLI/dashboard.
 */
const { app } = await bootstrap();
export default app;
