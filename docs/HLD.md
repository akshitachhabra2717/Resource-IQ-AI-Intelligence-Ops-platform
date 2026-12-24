# ResourceIQ — High-Level Design (HLD)

## 1. System Context

```text
[ Browser SPA (React 19 + Recharts + Firebase Client SDK) ]
                         |
           HTTPS + Bearer Firebase ID Token
                         |
                         v
[ Express API Server (server.ts) + RBAC Middleware ]
      |                  |                  |
      v                  v                  v
[ PostgreSQL ]   [ Gemini Interactions ]  [ Mock Google Adapters ]
(Cloud SQL +     (gemini-helium JSON      (Gmail Draft & Calendar
 Drizzle ORM)     structured outputs)      Proposal logging)
```

## 2. Core Architectural Principles

1. **Human-in-the-Loop Authorization Boundary**: AI agents analyze, retrieve, rank, and propose—they **never** directly assign tickets, re-route departments, send emails, or book calendar meetings. All privileged mutations pass through the `approvals` table and require an authorized `admin`, `manager`, or `agent_reviewer` decision.
2. **Honest AI & Integration Signaling**:
   - Missing or failing `GEMINI_API_KEY` calls are logged transparently (`skipped` / `failed`), never masked with fake predictions.
   - Gmail and Google Calendar operate via clearly marked `mock` adapters persisted to `integration_events` until live OAuth credentials are configured.
3. **Zero Eager Startup Probes**: Database pooling (`pg.Pool`) connects lazily on first authenticated request. Demo seeding runs idempotently once via an in-memory promise guard.

## 3. Conceptual Mapping to Enterprise Blueprint

| Blueprint Layer | Current Running Implementation | Production Scale-Out Target |
|---|---|---|
| Frontend | React 19 + TypeScript + Recharts | Same |
| API Service | Express + TypeScript (`server.ts`) + Zod | FastAPI / Python or Node microservice |
| Relational DB | Cloud SQL PostgreSQL + Drizzle ORM | PostgreSQL / Supabase + pgvector |
| Agent Graph | Supervisor + 5 specialists (`src/services/agents.ts`) | LangGraph stateful graph |
| Knowledge Index | TF-IDF cosine similarity (`src/services/similarity.ts`) | LlamaIndex + vector embeddings |
| Tool Protocol | Typed agent tool trace persisted in `agent_runs` | MCP server adapters |
| ML Analytics | Deterministic TF-IDF + SQL aggregations | Scikit-learn classifiers & clustering |
