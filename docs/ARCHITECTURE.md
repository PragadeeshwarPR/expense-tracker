# Expense Tracker — Architecture & Delivery Plan

> **Update — Supabase.** Authentication moved from Firebase to **Supabase Auth** and the database from MongoDB to **Supabase Postgres**.
> Sections 1–8 below are the original design and still describe behaviour, API and phases accurately, but where they say
> "MongoDB / Mongoose / Firebase" read **Postgres / SQL (`pg`) / Supabase Auth**. The authoritative schema is
> `supabase/migrations/20260101000000_init.sql`; see **§10** for what changed and why.


> **Spend smarter. Save better.**
> Personal finance platform for India (default currency INR ₹). Product name is defined once in
> `packages/shared/src/brand.ts` so it can be renamed (e.g. to "SpendSense") in one place.

---

## 1. Proposed architecture

```
                         ┌────────────────────────────── Browser ───────────────────────────────┐
                         │  web/  React 19 + TS + Vite · Tailwind v4 · shadcn/ui · Recharts      │
                         │  TanStack Query (server state) · React Router · Firebase Auth SDK     │
                         └───────────────┬───────────────────────────────────────▲──────────────┘
                                         │ HTTPS  Authorization: Bearer <Firebase ID token>
                                         ▼                                       │ JSON
┌──────────────────────────────────────── server/  Node 22 · Express 5 · TypeScript ───────────────────────────────┐
│ helmet · CORS allowlist · rate limits · pino logs · zod validation · central error handler                       │
│ requireAuth ── verifies ID token with firebase-admin ── resolves req.user (Mongo user doc)                      │
│                                                                                                                  │
│ modules/  users · categories · transactions · budgets · analytics · goals · notifications · assistant · imports │
│                                                                                                                  │
│ ingestion/  ┌ adapters ───────────────┐   ┌ pipeline ───────────────────────────────────────────────┐           │
│             │ manual                  │   │ normalise → validate → merchant match → categorise →    │           │
│             │ csv  (per-bank parsers) │──▶│ fingerprint/dedupe → stage (ImportRows) → user approval │──▶ Mongo  │
│             │ pdf  (per-bank parsers) │   │ → commit as Transactions (source + importId recorded)   │           │
│             │ android-notification ⏳ │   └─────────────────────────────────────────────────────────┘           │
│             │ account-aggregator   ⏳ │   ⏳ = interface only; disabled until policy/regulatory approval        │
│             └─────────────────────────┘                                                                      │
│ ai/  Gemini (server-side key) with function calling → tools run scoped queries for req.user only               │
└──────────────────────────────────────────────┬───────────────────────────────────────────────────────────────────┘
                                               ▼
                                 MongoDB Atlas (ap-south-1 / Mumbai) via Mongoose
```

**Key principles**

- **Money is integer paise** (`amountMinor`) end to end — never floats. Formatting with `en-IN` grouping (₹1,23,456.78) happens only at the edge.
- **Ownership on every query.** Every collection except system data carries `userId`; services take `userId` from `req.user` (never from the request body/params) and every query filters on it.
- **Shared contracts.** `packages/shared` holds zod schemas, enums, categories and money helpers used by both web and server, so validation rules can't drift.
- **Modules are vertical slices** (`model → service → routes → tests`), so features can be built and tested phase by phase.
- **Honest integrations.** No simulated bank connections or fake live feeds. Demo data (Phase 2) is visibly labelled and never written to a real account.

**Hosting**

| Piece | Host | Notes |
|---|---|---|
| `web/` | Vercel | Static Vite build; `VITE_*` env vars hold only public Firebase config + API URL |
| `server/` | Render / Railway / Fly.io (or Cloud Run `asia-south1`) | Long-lived Node process — better than serverless for file parsing and AI calls. Prefer an Indian region for data residency (DPDP Act). |
| Database | MongoDB Atlas, Mumbai | Encryption at rest + TLS; IP allowlist / private endpoint for the API host |
| Auth | Firebase Authentication | Email/password + Google; password recovery via Firebase |
| AI | Gemini API | Key lives only on the server |

---

## 2. Folder structure

```
expense-tracker/
├── package.json               npm workspaces: packages/*, server, web
├── docs/ARCHITECTURE.md
├── .github/workflows/ci.yml   typecheck · test (with Mongo service) · build
├── packages/shared/src/
│   ├── brand.ts               app name, tagline, brand colours
│   ├── money.ts               paise ⇄ rupees, INR formatting, parsing "1,23,456.78"
│   ├── enums.ts               transaction types, payment methods, source adapters
│   ├── categories.ts          default category catalogue (icon, colour, keywords)
│   └── schemas/               zod schemas: transaction, budget, goal, import, user…
├── server/src/
│   ├── index.ts               boot: env → db → listen, graceful shutdown
│   ├── app.ts                 createApp(deps) — express app factory (testable)
│   ├── config/env.ts          zod-validated process.env
│   ├── lib/                   db, logger, errors (AppError), async helpers
│   ├── middleware/            auth, validate, rate-limit, error, not-found
│   ├── modules/<name>/        model.ts · service.ts · routes.ts · *.test.ts
│   ├── ingestion/
│   │   ├── types.ts           RawTransaction, NormalisedTransaction, SourceAdapter
│   │   ├── pipeline.ts
│   │   ├── adapters/          manual · csv · pdf · android-notification · account-aggregator
│   │   ├── parsers/csv/       generic + bank profiles (HDFC, ICICI, SBI, Axis, Kotak…)
│   │   ├── parsers/pdf/       text-layer extraction + bank profiles + generic table heuristic
│   │   ├── merchant/          UPI narration parsing, merchant aliases
│   │   ├── categorise/        keyword rules → user history → optional Gemini fallback
│   │   └── dedupe/            fingerprints + fuzzy window matching
│   └── ai/                    gemini client, tool definitions, prompt
├── web/src/
│   ├── main.tsx · app/        router, providers, protected route
│   ├── components/ui/         shadcn/ui primitives (button, card, dialog, input…)
│   ├── components/layout/     app shell, sidebar, top bar, theme toggle
│   ├── components/charts/     Recharts wrappers in brand style
│   ├── features/<module>/     pages, hooks (TanStack Query), forms per module
│   ├── lib/                   api client, firebase, format, utils (cn)
│   └── styles/globals.css     Tailwind v4 + design tokens (light/dark)
└── mobile/                    earlier Expo prototype (local SQLite) — kept, not yet wired to the API
```

---

## 3. Database schema (MongoDB / Mongoose)

All documents have `createdAt` / `updatedAt`. `userId` is an `ObjectId` ref to `users`.

### users
| field | type | notes |
|---|---|---|
| firebaseUid | string, **unique** | from verified ID token only |
| email | string | lower-cased |
| displayName, photoURL | string? | |
| preferences.theme | `light \| dark \| system` | |
| preferences.currency | string, default `INR` | ISO 4217 |
| preferences.locale | string, default `en-IN` | |
| preferences.notifications | `{ budgetAlerts, goalMilestones, importComplete, weeklySummary }` booleans | |
| onboardedAt | Date? | |

### categories
| field | type | notes |
|---|---|---|
| userId | ObjectId | seeded per user from the shared catalogue at signup |
| name, slug | string | |
| kind | `expense \| income` | |
| icon, color | string | Lucide icon name; colour from a curated set |
| keywords | string[] | used by the categoriser |
| isDefault, archived | boolean | archived instead of deleted when transactions reference it |

Indexes: `{ userId, kind, slug }` unique.

### transactions
| field | type | notes |
|---|---|---|
| userId | ObjectId, required | |
| type | `expense \| income` | (transfers modelled later) |
| amountMinor | int > 0 | paise |
| currency | string | default `INR` |
| date | Date | value date, stored at UTC midnight of the local (IST) day |
| description | string ≤ 200 | user-facing title |
| merchant | `{ raw?, name? }` | `raw` = original narration, `name` = matched merchant |
| categoryId | ObjectId ref categories | |
| paymentMethod | `upi \| card \| netbanking \| cash \| wallet \| bank_transfer \| cheque \| other` | |
| notes | string ≤ 1000 | |
| tags | string[] | |
| source | `{ adapter: manual\|csv\|pdf\|android_notification\|account_aggregator, importId?, externalRef? }` | provenance |
| fingerprint | string | sha256(type, amount, date, normalised narration) for dedupe |
| categorisation | `{ method: user\|rule\|history\|ai, confidence }` | explainability |
| account | `{ bankName?, last4? }` | **never** full account numbers |

Indexes: `{ userId, date: -1 }`, `{ userId, categoryId, date: -1 }`, `{ userId, paymentMethod, date: -1 }`, `{ userId, fingerprint }`, text index on `description, merchant.name, notes`.

### budgets
`userId`, `month` (`YYYY-MM`), `categoryId` (null = overall monthly budget), `limitMinor`, `alertThresholdPct` (default 80).
Index: `{ userId, month, categoryId }` unique. Spend is **computed** from transactions, never stored, so it can't go stale.

### savingsgoals
`userId`, `name`, `targetMinor`, `targetDate?`, `icon`, `color`, `status` (`active | completed | archived`),
`contributions: [{ _id, amountMinor, date, note }]` (embedded — bounded and always read with the goal), `savedMinor` (denormalised sum, updated atomically with contributions).

### imports
`userId`, `adapter` (`csv | pdf`), `parserId` (e.g. `csv:hdfc`, `pdf:generic`), `fileName`, `fileSha256`, `fileSize`,
`status` (`staged | committed | discarded | failed`), `period { from, to }`, `stats { total, duplicates, invalid, committed, skipped }`, `error?`, `committedAt?`.
**Raw files are not stored** — parsed in memory, only the hash is kept (re-upload detection).
Index: `{ userId, createdAt: -1 }`, `{ userId, fileSha256 }`.

### importrows (staging for preview/approval)
`importId`, `userId`, `rowIndex`, `normalised` (transaction draft), `raw` (original cells/line for audit), `issues[]`, `duplicateOf?` (transaction id), `include` (bool, default `!duplicate && valid`).
TTL index removes uncommitted rows after 7 days.

### notifications
`userId`, `type` (`budget_threshold | budget_exceeded | goal_milestone | import_complete | system`), `title`, `body`, `data`, `readAt?`, `dedupeKey` (unique per user — prevents the same budget alert firing twice).
TTL: 180 days.

### aiconversations
`userId`, `title`, `messages: [{ role: user|assistant|tool, content, toolName?, createdAt }]` (capped at last N in prompts).
Index: `{ userId, updatedAt: -1 }`.

---

## 4. API endpoint plan (`/api/v1`, JSON, all except `/health` require `Authorization: Bearer <idToken>`)

| Area | Endpoints |
|---|---|
| Health | `GET /health` (liveness + db status) |
| Me | `GET /me` (creates user + seeds categories on first call) · `PATCH /me` (profile, preferences) · `DELETE /me` (deletes all user data + Firebase user) |
| Categories | `GET /categories` · `POST /categories` · `PATCH /categories/:id` · `DELETE /categories/:id` (archives if in use) |
| Transactions | `GET /transactions?q&from&to&type&categoryId&paymentMethod&page&limit&sort` · `POST /transactions` · `GET /transactions/:id` · `PATCH /transactions/:id` · `DELETE /transactions/:id` |
| Dashboard | `GET /dashboard?month=YYYY-MM` (totals, balance, savings, recent, budget + goal overview) |
| Analytics | `GET /analytics/spending?granularity=day\|week\|month\|year&from&to` · `GET /analytics/categories?from&to` · `GET /analytics/income-vs-expense?from&to&granularity` · `GET /analytics/savings-trend?months=12` |
| Imports | `POST /imports` (multipart: `file`, optional `pdfPassword`, optional `parserId`) → parse + stage · `GET /imports` · `GET /imports/:id` · `GET /imports/:id/rows?page` · `PATCH /imports/:id/rows/:rowId` (include, category, description) · `POST /imports/:id/commit` · `DELETE /imports/:id` |
| Budgets | `GET /budgets?month` · `POST /budgets` · `PATCH /budgets/:id` · `DELETE /budgets/:id` · `GET /budgets/status?month` · `POST /budgets/copy` (copy previous month) |
| Goals | `GET /goals` · `POST /goals` · `PATCH /goals/:id` · `DELETE /goals/:id` · `POST /goals/:id/contributions` · `DELETE /goals/:id/contributions/:cid` |
| Notifications | `GET /notifications?unread` · `PATCH /notifications/:id` (read) · `POST /notifications/read-all` |
| Assistant | `GET /assistant/conversations` · `POST /assistant/conversations` · `GET /assistant/conversations/:id` · `POST /assistant/conversations/:id/messages` · `DELETE /assistant/conversations/:id` |

Errors use one shape: `{ error: { code, message, details? } }` with correct HTTP status; stack traces are never returned.

---

## 5. Ingestion design (statement import)

```ts
interface SourceAdapter {
  id: 'manual' | 'csv' | 'pdf' | 'android_notification' | 'account_aggregator';
  enabled: boolean;                       // future adapters ship disabled
  extract(input): Promise<RawTransaction[]>;
}
interface StatementParser {                // many per adapter, one per bank format
  id: string;                              // 'csv:hdfc', 'pdf:sbi', 'csv:generic'
  detect(sample): number;                  // 0..1 confidence; best match wins, user can override
  parse(input): RawTransaction[];
}
```

- **CSV**: header-row detection (statements often have preamble lines), column mapping per bank profile, generic fallback that infers Date / Narration / Debit / Credit / Amount+Dr/Cr / Balance columns.
- **PDF**: text-layer extraction with positions (pdf.js) → line reconstruction → bank profile or generic table heuristic. Password-protected statements (common in India) accept a **PDF file password** used only in memory and never stored or logged — this is not a bank login. Scanned PDFs without a text layer are rejected with a clear message (OCR is a later add-on).
- **Normalise**: Indian date formats (`dd/mm/yyyy`, `dd-MMM-yy`…), amounts with Indian grouping, Dr/Cr columns or signs → `type` + `amountMinor`.
- **Merchant matching**: parse UPI/IMPS/NEFT/POS narrations (e.g. `UPI/DR/4123…/SWIGGY/YESB/…`) → merchant name + payment method; alias table maps variants (e.g. `ZOMATO LTD`, `zomato@hdfcbank`).
- **Categorise**: (1) user's own history for that merchant, (2) keyword rules from the category catalogue, (3) optional Gemini batch for the remaining unknowns (only merchant + narration sent, no identifiers), else "Uncategorised". Confidence is stored.
- **Dedupe**: exact fingerprint match + fuzzy match (same amount & type, ±1 day, similar narration) against existing transactions *and* within the file. Flagged rows default to excluded; the user decides.
- **Approval**: nothing is written to `transactions` until the user commits the preview.
- **Future adapters**: Android notification capture (opt-in, subject to Google Play policy on notification access) and RBI Account Aggregator (requires FIU registration + AA partner). Only interfaces exist; both are disabled and the UI says so honestly.

## 6. AI assistant design

- Gemini is called **only from the server**. The model gets tool definitions such as `get_spending_summary(from, to, categorySlug?)`, `get_top_categories(from, to)`, `get_budget_status(month)`, `get_savings_capacity(month)`, `list_transactions(filters, limit≤50)`.
- Tool executors receive `userId` from the authenticated request — the model can't choose or override it — so it can only ever see the caller's data.
- The system prompt requires answers to be grounded in tool results; if data is missing it must say so rather than estimate. Amounts are returned pre-formatted in INR.
- A stricter per-user rate limit applies, and prompts and responses are not logged in full.

## 7. Security checklist

Firebase ID-token verification on every request (with revocation check on sensitive ops) · ownership filters in every service · zod validation on body/query/params · `helmet`, strict CORS allowlist · global + per-route rate limits (auth, imports, AI) · uploads: size limit (10 MB), MIME + magic-byte check, memory storage only, parse timeouts · secrets only in server env, `.env` gitignored, `.env.example` documented · generic error messages in production · no UPI PINs, card numbers or bank passwords — ever · account deletion removes all user documents.

---

## 8. Implementation phases

| # | Phase | Exit criteria |
|---|---|---|
| 1 | **Project setup & architecture** | Workspaces, shared package, Express skeleton (env, logging, errors, security middleware, `/health`), React shell with brand theme + dark mode, CI, tests passing |
| 2 | UI/UX with labelled demo data | All screens built responsively against a demo data layer with a visible "Demo data" badge |
| 3 | Authentication & protected routes | Firebase sign-up/in/out, password reset, profile; server token verification; `/me` |
| 4 | Backend + MongoDB integration | Models, indexes, ownership middleware, category seeding; UI switched from demo data to the API |
| 5 | Transaction management | CRUD, search, filters, pagination, history — tested |
| 6 | Statement import | CSV + PDF adapters, bank parsers, normaliser, merchant matcher, categoriser, dedupe, preview & commit, import history |
| 7 | Budgets & analytics | Budget CRUD + status + warnings; aggregation endpoints; charts |
| 8 | AI assistant | Gemini tool calling, conversations, grounding tests |
| 9 | Savings goals & notifications | Goals + contributions; budget/goal/import notifications |
| 10 | Hardening & deployment | Security tests, responsive QA, Vercel + API deploy, runbook |

---

## 9. Implementation status (as built)

All ten phases are implemented; the plan above was followed with these deliberate differences:

| Plan | As built | Why |
|---|---|---|
| Phase 2 builds all screens on demo data first | Screens were built directly on the real API. **Demo data** is a server feature (`POST /me/demo-data`): ~3 months of sample records flagged `isDemo`, labelled "Demo" in the UI, removable with one click, and turned into real data if you edit them | Avoids throw-away mock layers; keeps demo data honest and separate |
| `FIREBASE_SERVICE_ACCOUNT_BASE64` for firebase-admin | Only `FIREBASE_PROJECT_ID`. ID tokens are verified with Google's public keys | No long-lived secret to leak or rotate |
| `DELETE /me` also deletes the Firebase user | The API deletes all data; the **browser** re-authenticates and deletes the Firebase identity | Needs no service account; re-authentication is enforced by Firebase |
| `GET /analytics/spending`, `/income-vs-expense` | `GET /analytics/series` (income + expense per day/week/month/year bucket, gaps filled), `/analytics/categories`, `/analytics/savings-trend`, plus `GET /dashboard` | One series endpoint serves both charts |
| Imports: `DELETE /imports/:id` | Discards a staged import **or undoes a committed one** (removes exactly the transactions it created). `POST /imports/:id/rows/bulk` select all / none | Safer re-imports |
| Gemini fallback categoriser | Not built. Categorisation is user history → keyword rules (default + custom category keywords) → "Other" with a visible "needs a category" flag | Sends no financial text to a third party; AI is limited to the assistant |
| Per-bank PDF/CSV profiles (HDFC, ICICI, SBI…) | One header-synonym CSV mapper and one position-based PDF table parser, with a display-only layout hint. Format coverage is tested on synthetic statements | Real statements from each bank were not available; claiming bank-specific support would be untrue. New parsers plug into `extract()` in `imports/pipeline.ts` |
| Weekly summary notification | Preference stored, delivery not implemented | Needs an email/push provider |
| Rate limits | Per-IP, plus a separate limit on *failed* authentications, plus per-user limits for imports and AI | Don't throttle normal SPA traffic |
| firebase (web) v13 | Pinned to v12.x | v13 requires Node ≥ 24.12; v12 works on Node 20/22 with the same Auth API |

### Money & dates

Amounts are integer **paise** end to end (`amountMinor`). Dates are `YYYY-MM-DD` strings in the API and UTC-midnight `Date`s in MongoDB, so a transaction dated 5 March is on 5 March for everyone. "Today" for budgets and the assistant is computed in `Asia/Kolkata`.


---

## 10. Supabase migration (current data & auth layer)

| Topic | Decision |
|---|---|
| **Scope** | Supabase for **both** auth and database. One vendor to set up; Postgres suits financial data (constraints, transactions, SQL aggregates) better than documents |
| **Trust boundary** | The Express API remains the only client of the database. It verifies the Supabase JWT and scopes every query by the verified `sub`. The browser never talks to the database, so there are no RLS policies to get wrong |
| **RLS as defence in depth** | RLS is enabled on every table with **no** policies and privileges are revoked from `anon`/`authenticated`: Supabase's public Data API sees nothing even if the anon key leaks. The API's database role bypasses RLS. A test fails if a table lacks RLS |
| **Token verification** | `jose` + the project's JWKS (`/auth/v1/.well-known/jwks.json`), ES256/RS256 only; HS256 only if the legacy `SUPABASE_JWT_SECRET` is set. No secret is required for modern projects |
| **Ids** | `profiles.id` is the Supabase user id (UUID). When the `auth` schema exists, `profiles.id → auth.users(id) on delete cascade`, so deleting a user in the Supabase dashboard removes all their data; every other table cascades from `profiles` |
| **Money / dates** | `bigint` paise with `check (amount_minor > 0 and ≤ 1e13)`; `date` columns (no timezones); ISO week starts Monday via `date_trunc('week', …)` |
| **Embedded → relational** | Goal contributions, import rows and assistant messages became child tables. A goal's `saved_minor` is updated in the same transaction as its contribution (row-locked) so concurrent deposits cannot be lost |
| **Duplicate detection** | Same fingerprint logic; commit is one set-based `insert … select … where not exists` inside a transaction, after an atomic `staged → committing` claim |
| **TTLs** | Mongo TTL indexes were replaced by opportunistic cleanup: stale staged imports (7 days) when a new one is staged; notifications older than 180 days when a new one is created |
| **Migrations** | `supabase/migrations/*.sql`, applied by `npm run migrate` / `AUTO_MIGRATE` (advisory-locked, transactional, recorded in `supabase_migrations.schema_migrations`) or by `supabase db push` |
| **Account deletion** | Server deletes the profile (cascade). If `SUPABASE_SERVICE_ROLE_KEY` is configured it also calls the Auth admin API to remove the login; the API reports `identityDeleted` honestly |
| **Sign-up** | Email confirmation (Supabase default) is supported: the UI shows "check your email" and never claims the user is signed in before the link is used. Password reset lands on `/reset-password` with a recovery session |
| **Bug fixed during port** | The savings trend previously cut each month off at day 28; it now uses the real month end |
