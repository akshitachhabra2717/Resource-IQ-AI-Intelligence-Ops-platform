# ResourceIQ — Enterprise Problem Solving Platform

> One Workplace. Every Problem. One Intelligent Solution.

ResourceIQ is a cross-department enterprise problem-solving platform that centralizes issue intake across **HR, IT, Developers, Testing / QA, Interns, Project Management, Design / Creative, Finance, and Management**. Incoming issues are processed by a multi-agent orchestration workflow that classifies severity and routing, detects probable duplicates, searches enterprise knowledge-base runbooks, recommends specialists based on skills and live capacity, drafts communication proposals, and enforces human approval before any privileged action executes.

## Running Stack (MVP)

This deployed workspace runs on:
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, Lucide Icons
- **Backend API**: Node.js + Express (`server.ts`) with Zod input validation
- **Database**: Cloud SQL PostgreSQL + Drizzle ORM (`src/db/schema.ts`)
- **Authentication & RBAC**: Firebase Authentication (Google Sign-In) with server-side cryptographic ID token verification via `firebase-admin`
- **AI Orchestration**: Server-side `@google/genai` Interactions API (`gemini-helium`) with structured JSON output and ReAct-style persisted traces
- **Retrieval & Matching**: Real TF-IDF cosine similarity engine (`src/services/similarity.ts`) for duplicate detection, knowledge-base ranking, and skill/capacity scoring
- **Google Integrations**: Explicit **Mock Adapters** for Gmail notifications and Google Calendar meeting invites (no fabricated live delivery claims)

## Local Setup & Scripts

```bash
npm install
npm run dev      # Starts Express + Vite middleware on http://0.0.0.0:3000
npm run lint     # TypeScript type check
npm run build    # Production Vite build
npm run start    # Production Express server
```

Environment variables (documented in `.env.example`):
- `GEMINI_API_KEY` — Enables real Gemini classification in the Classification Agent. If absent, the pipeline records `skipped` instead of fabricating predictions.
- `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` — Runtime PostgreSQL connection parameters.
- `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` — Schema push credentials used by `src/db/drizzle.config.ts`.
- `RESOURCEIQ_ADMIN_EMAIL` — Optional bootstrap admin email granted `admin` role on first sign-in.

## Deploying on Vercel

This repo includes `vercel.json`, so Vercel builds the Vite frontend to `dist` and runs the Express API (`server.ts`) as one serverless function via `api/index.ts` — the Dockerfile is not used on Vercel.

1. Push this repo to GitHub, then import it at vercel.com/new (framework preset: **Vite**; the settings come from `vercel.json`).
2. Add a hosted Postgres database, e.g. Neon or Vercel Postgres, and set its connection string as `DATABASE_URL` in Vercel → Settings → Environment Variables (tables are created automatically on first boot). On Vercel, without a database the embedded store falls back to in-memory and data disappears between cold starts.
3. Add `RESOURCEIQ_SESSION_SECRET` (any long random string), `GEMINI_API_KEY` (optional, enables AI triage), and `RESOURCEIQ_ADMIN_EMAIL` (optional) in the same settings page.
4. Deploy, then use workspace email/password sign-up on the Vercel URL (first account becomes admin). Google sign-in additionally requires adding the Vercel domain under Firebase → Authentication → Settings → Authorized domains.
5. Or via CLI: `npx vercel` (preview) / `npx vercel --prod` (production).

## Security Safeguards

- Server-side cryptographic verification of Firebase ID tokens on all `/api/*` data routes.
- Role-based access control (`admin`, `manager`, `agent_reviewer`, `employee`) guarding approvals, status updates, KB publishing, and user role changes.
- Parameterized Drizzle ORM queries against PostgreSQL (no raw SQL string interpolation).
- Zod request payload validation and strict error sanitization.
- Immutable `audit_logs` table capturing submissions, AI triage runs, approvals, updates, and role changes.
- **Note**: Standard TLS transport is assumed in deployment; end-to-end client-side encryption is **not** claimed.

## Architecture Docs

- [`docs/HLD.md`](docs/HLD.md) — High-Level Design & reference mapping
- [`docs/LLD.md`](docs/LLD.md) — Low-Level Design, schema, API contracts, and agent sequence
