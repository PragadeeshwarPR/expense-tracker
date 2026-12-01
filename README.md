# Expense Tracker

**Spend smarter. Save better.**

A personal finance app for India (₹ INR): track income and expenses, import bank statements instead of typing,
set budgets, follow savings goals, see analytics, and ask an AI assistant about your own money.

| Layer | Tech |
|---|---|
| Web | React 19 · TypeScript · Vite · Tailwind CSS v4 · shadcn/ui-style components · Recharts · Lucide |
| API | Node 22 · Express 5 · REST · Zod validation |
| Data | MongoDB (Atlas) via Mongoose |
| Auth | Firebase Authentication (email/password + Google); the API verifies ID tokens server-side |
| AI | Gemini API (server-side only) with user-scoped, read-only tools |

Architecture, data model and API plan: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## What's in the app

| Module | Highlights |
|---|---|
| **Auth** | Register, sign in, Google sign-in, sign out, password reset, protected routes, profile |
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

## Quick start

Prerequisites: **Node 22+**, npm 10+, a **MongoDB** (local Docker or Atlas) and a **Firebase** project.

```bash
npm install
```

1. **MongoDB** — local: `docker run -d --name et-mongo -p 27017:27017 mongo:7`, or create a free [Atlas](https://www.mongodb.com/atlas) cluster (pick a Mumbai region) and use its connection string.
2. **Firebase** — [console.firebase.google.com](https://console.firebase.google.com) → create a project → *Build → Authentication → Sign-in method*: enable **Email/Password** and **Google**. Then *Project settings → General → Your apps → Add web app* and copy the config values.
3. **Configure**:

```bash
cp server/.env.example server/.env
```

```bash
cp web/.env.example web/.env
```

Fill in `server/.env` (`MONGODB_URI`, `FIREBASE_PROJECT_ID`, optionally `GEMINI_API_KEY`) and `web/.env` (the four `VITE_FIREBASE_*` values).

4. **Run**:

```bash
npm run dev
```

Web → http://localhost:5173 · API → http://localhost:4000/api/v1/health. Add `http://localhost:5173` to *Authentication → Settings → Authorized domains* if Google sign-in complains (localhost is allowed by default).

### Enable the AI assistant

Create a key at [Google AI Studio](https://aistudio.google.com/apikey) and set `GEMINI_API_KEY` in `server/.env` (optionally `GEMINI_MODEL`; default `gemini-flash-latest`). Without a key the assistant page explains that it is switched off. The key never reaches the browser.

## Environment variables

**Server** (`server/.env`)

| Variable | Required | Description |
|---|---|---|
| `MONGODB_URI` | ✅ | MongoDB connection string |
| `FIREBASE_PROJECT_ID` | ✅ in production | Verifies Firebase ID tokens against Google's public keys. No service-account secret is needed. Unset in dev → every authenticated route answers `503` |
| `CORS_ORIGINS` | ✅ in production | Comma-separated browser origins allowed to call the API |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | optional | Enables the assistant |
| `PORT`, `NODE_ENV`, `LOG_LEVEL` | optional | Defaults: `4000`, `development`, `info` |
| `TRUST_PROXY` | optional | Reverse-proxy hops in front of the API (`1` on Render/Railway/Fly) so rate limits see real client IPs |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`, `AUTH_FAILURE_LIMIT` | optional | Per-IP request limit and a stricter limit that counts only rejected sign-ins |

**Web** (`web/.env`): `VITE_API_URL` (empty in dev; the API origin in production) and the four public `VITE_FIREBASE_*` identifiers. These are bundled into the browser by design — **never put secrets in `VITE_*` variables.**

## Scripts

| Command | Does |
|---|---|
| `npm run dev` | API (watch) + web dev server |
| `npm run typecheck` | Type-check every workspace |
| `npm test` | All tests. Server tests run against a **real MongoDB** (`MONGODB_TEST_URI`, default `mongodb://127.0.0.1:27017`; each test file uses a throw-away database) |
| `npm run build` | Production builds (`server/dist`, `web/dist`) |
| `npm run e2e:server --workspace server` | **Dev-only** harness API (see below) |

### End-to-end harness (development only)

`server/scripts/e2e-server.ts` runs the real API on a real MongoDB but accepts `Bearer test:<uid>` tokens instead of Firebase tokens and uses a scripted assistant. Start it, then start the web app with `VITE_E2E_AUTH=1 npm run dev:web` to drive the full UI without Firebase/Gemini credentials. It refuses to run when `NODE_ENV=production`, and the web-side switch only exists in `vite dev` (it is compiled out of production builds). The real Firebase verifier rejects these tokens.

## Deployment

**Web → Vercel.** Import the repo, set *Root Directory* to the repository root and keep `web/vercel.json` (SPA rewrites + security headers). Set `VITE_API_URL` and the `VITE_FIREBASE_*` variables. Add your Vercel domain to Firebase *Authentication → Authorized domains*.

**API → any Node host** (Render, Railway, Fly.io, Cloud Run `asia-south1`…). A `Dockerfile` and `render.yaml` are provided. Use a long-lived Node process rather than serverless (file parsing, AI calls). Set the server variables above, `NODE_ENV=production`, `TRUST_PROXY=1`, and put the API's public URL in the web app's `VITE_API_URL`. In Atlas, allow the API host's egress IPs (or use private networking) and prefer an Indian region for data residency.

> The Dockerfile could not be built in the sandbox this project was developed in (its container builds cannot reach the npm registry). The production bundle (`npm run build --workspace server` → `node server/dist/index.js`) *was* started and checked with `NODE_ENV=production`. Treat the first Docker build on your own machine/CI as the real test.

## Security

- **Identity** comes only from a verified Firebase ID token; every query is scoped by the server-derived user id, never by an id supplied by the client. Cross-user access returns `404`. Covered by tests for transactions, budgets, goals, imports, notifications, assistant and account deletion.
- **Input**: every body/query/param is validated with Zod; money is handled as integer paise; search text is regex-escaped; ObjectIds are validated/cast; the query parser rejects nested operators.
- **Uploads**: 10 MB limit, memory-only (never written to disk), type decided by file *content* (magic bytes), 5,000-row cap, PDF passwords used once in memory and never stored or logged. Statements are not retained — only a content hash (for re-upload detection).
- **Transport/headers**: Helmet (API CSP is `default-src 'none'`), strict CORS allow-list, no `x-powered-by`.
- **Abuse limits**: per-IP limit, a separate limit on *failed* authentications, per-user limits on imports and AI messages.
- **Errors** never include stack traces or internals; logs redact credentials and omit query strings.
- **AI**: the model only sees data through read-only tools that are closed over the authenticated user's id; it cannot supply a user id, and tool output is treated as data, not instructions.
- **Secrets** live in server environment variables. `.env` files are git-ignored. The app never asks for UPI PINs, card numbers or bank passwords.
- **Account deletion** re-authenticates you, deletes all your data on the server, then removes your Firebase identity.
- **Dependency audit**: `npm audit` reports advisories in `@grpc/grpc-js`, reached only through Firestore packages bundled inside the Firebase SDKs. This app never uses Firestore (only Firebase Auth), no gRPC/Firestore code ships to the browser, and the suggested "fix" is a downgrade to Firebase 9. Re-check periodically.

## Project layout

```
web/                     React app (features/<module>, components/ui, components/charts)
server/src/modules/      users · categories · transactions · budgets · goals · notifications
                         analytics · imports (parsers, merchant, categorise, dedupe) · assistant · demo
packages/shared/         zod schemas, money (paise) helpers, dates, categories — used by web & server
mobile/                  earlier Expo prototype (local SQLite); not connected to the API
docs/ARCHITECTURE.md     design, schema, API plan
```
