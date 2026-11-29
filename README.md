# Expense Tracker

**Spend smarter. Save better.**

A personal finance platform for India (₹ INR): track income and expenses, import bank statements,
set budgets, follow savings goals and ask an AI assistant about your own money.

> Status: **Phase 1 of 10 — project setup & architecture.** Module screens describe what's coming;
> see [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the architecture, data model, API plan and roadmap.

## Repository layout

| Path | What |
|---|---|
| `web/` | React 19 + TypeScript + Vite, Tailwind CSS v4, shadcn/ui, Recharts, Lucide |
| `server/` | Node 22 + Express 5 REST API, MongoDB via Mongoose |
| `packages/shared/` | Zod schemas, money helpers (integer paise), enums and categories shared by web & server |
| `mobile/` | Earlier Expo prototype (local SQLite) — kept for reference, not wired to the API |
| `docs/` | Architecture & delivery plan |

## Prerequisites

- Node.js **22+** and npm 10+
- MongoDB — either a [MongoDB Atlas](https://www.mongodb.com/atlas) cluster or a local instance:
  ```bash
  docker run -d --name et-mongo -p 27017:27017 mongo:7
  ```

## Getting started

```bash
npm install
```

```bash
cp server/.env.example server/.env
```

```bash
cp web/.env.example web/.env
```

```bash
npm run dev
```

- Web: http://localhost:5173 (proxies `/api` to the server)
- API: http://localhost:4000/api/v1/health

## Scripts (run from the repo root)

| Command | Does |
|---|---|
| `npm run dev` | API (watch mode) + web dev server |
| `npm run typecheck` | Type-checks every workspace |
| `npm test` | Unit + integration tests (server tests need MongoDB; set `MONGODB_TEST_URI` if not on `127.0.0.1:27017`) |
| `npm run build` | Production builds (`server/dist`, `web/dist`) |

## Environment variables

**Server** (`server/.env` — see `server/.env.example`)

| Variable | Required | Description |
|---|---|---|
| `MONGODB_URI` | ✅ | MongoDB connection string (Atlas `mongodb+srv://…` in production) |
| `PORT` | | API port (default `4000`) |
| `NODE_ENV` | | `development` / `test` / `production` |
| `CORS_ORIGINS` | ✅ in prod | Comma-separated browser origins allowed to call the API |
| `TRUST_PROXY` | | Reverse-proxy hops in front of the API (for correct client IPs in rate limiting) |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` | | Global per-IP rate limit |
| `LOG_LEVEL` | | pino log level (default `info`) |
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | Phase 3 | Base64 service-account JSON for verifying Firebase ID tokens |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Phase 8 | AI assistant — **server-side only** |

**Web** (`web/.env` — see `web/.env.example`)

| Variable | Description |
|---|---|
| `VITE_API_URL` | API origin in production; empty in development (Vite proxy) |
| `VITE_FIREBASE_*` | Firebase web config (Phase 3) — public identifiers, not secrets |

Never put secrets in `VITE_*` variables: they are bundled into the browser.

## Security principles

The app never asks for UPI PINs, card numbers or bank passwords. Statement files are parsed in memory and not stored.
Every API query is scoped to the authenticated user. See `docs/ARCHITECTURE.md` §7.
