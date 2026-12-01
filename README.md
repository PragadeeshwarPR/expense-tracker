# Expense Tracker

**Spend smarter. Save better.**

A personal finance app for India (₹ INR): track income and expenses, import bank statements instead of typing,
set budgets, follow savings goals, see analytics, and ask an AI assistant about your own money.

| Layer | Tech |
|---|---|
| Web | React 19 · TypeScript · Vite · Tailwind CSS v4 · shadcn/ui-style components · Recharts · Lucide |
| API | Node 22 · Express 5 · REST · Zod validation |
| Auth | **Supabase Auth** (email/password + Google). The API verifies Supabase access tokens against the project's public signing keys |
| Data | **Supabase Postgres** — plain SQL migrations in `supabase/migrations`, accessed by the API with `pg` |
| AI | Gemini API (server-side only) with user-scoped, read-only tools |

Design notes: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## What's in the app

| Module | Highlights |
|---|---|
| **Auth** | Register (with email confirmation), sign in, Google sign-in, sign out, password reset by email, protected routes, profile |
| **Dashboard** | Income, expenses, available balance, money in goals, 6-month income vs expenses, category donut, budgets, goals, recent transactions |
| **Transactions** | Add / edit / delete, search, filter by date, category, payment method and type, sort, pagination, totals for the filtered set |
| **Import** | CSV and text-based PDF statements → merchant detection → auto-categorisation → duplicate detection → **preview & approve** → commit, with history and one-click undo |
| **Budgets** | Overall and per-category monthly limits, live remaining/percent, warning thresholds, overspend alerts, copy last month |
| **Analytics** | Daily / weekly / monthly / yearly series, category comparison vs previous period, savings trend & rate |
| **Goals** | Targets, dates, contributions, completion %, milestone notifications |
| **Assistant** | Ask questions in plain language; answers come only from your own data via server-side tools |
| **Settings** | Profile, theme (light/dark/system), display currency, notification preferences, demo data, security, account deletion |

### Honest limits (please read)

- **No live UPI / bank feeds.** Google Pay, PhonePe and BHIM do not offer public transaction-history APIs, and nothing here pretends otherwise. UPI payments appear in your **bank statement**, which you import. The ingestion layer (`server/src/modules/imports`) normalises every source into one schema and is built so that an Android-notification adapter or a regulated **Account Aggregator** adapter can be added later — both need Google Play policy review / RBI FIU registration and a licensed partner, so they are **not implemented** and the UI never simulates a bank connection.
- **Bank statement formats vary.** The CSV parser maps columns by header synonyms (Withdrawal/Deposit, Debit/Credit, Amount + DR/CR, signed amounts) and the PDF parser rebuilds the table from text positions. They are tested on synthetic statements shaped like common Indian bank layouts — **not on real statements from every bank** — so always skim the import preview. Scanned (image) PDFs are rejected with an explanation; OCR is not included.
- **Weekly summary** is stored as a preference but no weekly emails are sent yet.
- **Display currency** changes the symbol/format only; amounts are not converted.
- The AI assistant answers from your data but can still phrase things wrongly; it is general guidance, not financial advice.

## Set up Supabase (≈10 minutes)

1. **Create a project** at [supabase.com/dashboard](https://supabase.com/dashboard). Choose an Indian-nearby region (e.g. *Mumbai, ap-south-1*) and save the **database password**.
2. **Auth → Sign In / Providers**: *Email* is on by default (keep **Confirm email** on). To offer Google sign-in, enable *Google* and paste a Client ID/secret from the [Google Cloud console](https://console.cloud.google.com/apis/credentials) (authorised redirect URI: the callback URL Supabase shows you).
3. **Auth → URL Configuration**: set *Site URL* to your web app (`http://localhost:5173` for development) and add **Redirect URLs**: `http://localhost:5173/**` and, later, `https://<your-app>.vercel.app/**`. Password-reset links return to `/reset-password`.
4. **Auth → SMTP** (production): Supabase's built-in mailer is heavily rate-limited and meant for testing only. Configure a real SMTP provider before inviting users.
5. **Collect values** — *Project Settings → API*: **Project URL** and **anon/publishable key** (public; for the web app). *Connect → Session pooler*: the **connection string** for the API (use this one for a long-running server; it works over IPv4).
6. *(Optional, recommended)* Project Settings → API → turn **off** the Data API / remove `public` from the exposed schemas. The app never uses it; the tables are also locked down with row-level security and revoked privileges (see Security), but not exposing them at all is the strongest setting.

## Run it locally

Prerequisites: **Node 22+** and Docker (for a local Postgres) — or use your Supabase database directly.

```bash
npm install
```

```bash
docker run -d --name et-pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:17
```

```bash
cp server/.env.example server/.env
```

```bash
cp web/.env.example web/.env
```

Fill in `server/.env` (`SUPABASE_URL`, and `DATABASE_URL` — the default already points at the Docker Postgres) and `web/.env` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`). Then:

```bash
npm run dev
```

Web → http://localhost:5173 · API → http://localhost:4000/api/v1/health. With `AUTO_MIGRATE=true` (the example default) the schema is applied on start. To use your **Supabase database** instead of Docker, set `DATABASE_URL` to the session-pooler string — the same migrations apply.

### Database migrations

SQL lives in [`supabase/migrations`](supabase/migrations) using the Supabase CLI's naming (`YYYYMMDDHHMMSS_name.sql`) and progress is recorded in `supabase_migrations.schema_migrations`, so either tool works:

```bash
npm run migrate --workspace server
```

or `supabase db push` from the Supabase CLI. Add new schema changes as **new** migration files; never edit an applied one.

### Enable the AI assistant

Create a key at [Google AI Studio](https://aistudio.google.com/apikey) and set `GEMINI_API_KEY` in `server/.env` (optionally `GEMINI_MODEL`; default `gemini-flash-latest`). Without a key the assistant page explains that it is switched off. The key never reaches the browser.

## Environment variables

**Server** (`server/.env`, see `server/.env.example`)

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | ✅ | Postgres connection string (Supabase *Session pooler* in production) |
| `SUPABASE_URL` | ✅ in production | Project URL; tokens are verified against `<url>/auth/v1/.well-known/jwks.json`. Unset in dev → authenticated routes answer `503` |
| `CORS_ORIGINS` | ✅ in production | Comma-separated browser origins allowed to call the API |
| `AUTO_MIGRATE` | optional | `true` applies pending migrations on start (default `false`) |
| `DATABASE_SSL_CA` | optional | PEM of Supabase's CA certificate → full TLS verification. Without it the connection is encrypted but the certificate is not verified |
| `SUPABASE_JWT_SECRET` | optional | Only for projects still on the legacy HS256 secret |
| `SUPABASE_SERVICE_ROLE_KEY` | optional, **secret** | Lets *Delete account* also remove the Supabase login. Server-only; never expose it |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | optional | Enables the assistant |
| `PORT`, `NODE_ENV`, `LOG_LEVEL`, `DATABASE_POOL_MAX` | optional | Defaults: `4000`, `development`, `info`, `10` |
| `TRUST_PROXY` | optional | Reverse-proxy hops in front of the API (`1` on Render/Railway/Fly) so rate limits see real client IPs |
| `RATE_LIMIT_*`, `AUTH_FAILURE_LIMIT` | optional | Per-IP request limit, and a stricter one counting only rejected sign-ins |

**Web** (`web/.env`): `VITE_API_URL` (empty in dev; the API origin in production), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. These are bundled into the browser by design — **never put the service-role key or any secret in `VITE_*` variables.**

## Scripts

| Command | Does |
|---|---|
| `npm run dev` | API (watch) + web dev server |
| `npm run typecheck` | Type-check every workspace |
| `npm test` | All tests. Server tests run against a **real PostgreSQL** (`TEST_DATABASE_URL`, default `postgres://postgres:postgres@127.0.0.1:5432/postgres`); each test file gets a throw-away database with the real migrations applied |
| `npm run build` | Production builds (`server/dist`, `web/dist`) |
| `npm run migrate --workspace server` | Apply pending migrations |
| `npm run e2e:server --workspace server` | **Dev-only** harness API (see below) |

### End-to-end harness (development only)

`server/scripts/e2e-server.ts` runs the real API on a real Postgres but accepts `Bearer test:<name>` tokens instead of Supabase tokens and uses a scripted assistant. Start it, then start the web app with `VITE_E2E_AUTH=1 npm run dev:web` to drive the full UI without Supabase/Gemini credentials. It refuses to run when `NODE_ENV=production`, and the web-side switch only exists in `vite dev` (compiled out of production builds). The real verifier rejects these tokens.

## Deployment

**Web → Vercel.** Import the repo, set *Root Directory* to the repository root and keep `web/vercel.json` (SPA rewrites + security headers). Set `VITE_API_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Add the Vercel URL to Supabase *Auth → URL Configuration* (Site URL and Redirect URLs).

**API → any Node host** (Render, Railway, Fly.io, Cloud Run `asia-south1`…). A `Dockerfile` and `render.yaml` are provided. Use a long-lived Node process rather than serverless (file parsing, AI calls). Set `NODE_ENV=production`, `TRUST_PROXY=1`, `AUTO_MIGRATE=true`, `DATABASE_URL`, `SUPABASE_URL`, `CORS_ORIGINS`, and put the API's public URL in the web app's `VITE_API_URL`.

> The Dockerfile could not be built in the sandbox this project was developed in (its container builds cannot reach the npm registry). The production bundle (`npm run build --workspace server`, then `node server/dist/index.js` and `node server/dist/migrate-cli.js`) *was* started and checked. Treat your first Docker build on your own machine/CI as the real test.

## Security

- **Identity** comes only from a verified Supabase access token (signature, issuer, audience `authenticated`, role, non-anonymous, UUID subject; algorithms pinned so a public key can never be used as an HMAC secret). Every query is scoped by that verified user id — never an id from the client. Cross-user access returns `404`. Covered by tests for transactions, budgets, goals, imports, notifications, assistant and account deletion.
- **Defence in depth in the database:** row-level security is enabled on every table with **no policies**, and privileges are revoked from Supabase's `anon` and `authenticated` roles, so the public Data API can read or write nothing even if the anon key leaks. A test fails if a table is ever added without RLS. Check constraints and foreign keys back up API validation (positive integer paise, enums, ownership).
- **Input**: every body/query/param is validated with Zod; money is integer paise; all SQL uses bind parameters (search text is LIKE-escaped); the query parser rejects nested operators.
- **Uploads**: 10 MB limit, memory-only (never written to disk), type decided by file *content* (magic bytes), 5,000-row cap, PDF passwords used once in memory and never stored or logged. Statements are not retained — only a content hash (for re-upload detection).
- **Transport/headers**: Helmet (API CSP is `default-src 'none'`), strict CORS allow-list, no `x-powered-by`; TLS to the database (set `DATABASE_SSL_CA` for full certificate verification).
- **Abuse limits**: per-IP limit, a separate limit on *failed* authentications, per-user limits on imports and AI messages.
- **Errors** never include stack traces or internals; logs redact credentials and omit query strings.
- **AI**: the model only sees data through read-only tools closed over the authenticated user's id; it cannot supply a user id, and tool output is treated as data, not instructions.
- **Secrets** live in server environment variables; `.env` files are git-ignored. The app never asks for UPI PINs, card numbers or bank passwords.
- **Account deletion** re-checks your password (password users), deletes all your data (every table cascades from your profile) and, if the server has `SUPABASE_SERVICE_ROLE_KEY`, removes your Supabase login too; otherwise it tells you the login was kept.
- **Dependencies**: `npm audit` reports 0 vulnerabilities (CI fails on high-severity production advisories).

## Project layout

```
supabase/migrations/     SQL schema (tables, indexes, constraints, RLS) — Supabase CLI compatible
web/                     React app (features/<module>, components/ui, components/charts)
server/src/modules/      users · categories · transactions · budgets · goals · notifications
                         analytics · imports (parsers, merchant, categorise, dedupe) · assistant · demo
server/src/lib/          db (pg pool), migrate, auth/tokenVerifier (Supabase JWT), errors, logger
packages/shared/         zod schemas, money (paise) helpers, dates, categories — used by web & server
mobile/                  earlier Expo prototype (local SQLite); not connected to the API
docs/ARCHITECTURE.md     design notes
```
