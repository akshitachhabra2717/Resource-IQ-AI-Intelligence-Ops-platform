# ResourceIQ — Low-Level Design (LLD)

## 1. PostgreSQL Database Schema (`src/db/schema.ts`)

- **`users`**: Firebase `uid` (unique), `email`, `name`, `role` (`admin | manager | agent_reviewer | employee`), `department`, `avatar_url`, `created_at`.
- **`employees`**: Resource directory with `skills` (`jsonb` array), `active_tickets`, `max_capacity`, `avg_resolution_hours`, `availability_status`.
- **`problems`**: Core ticket table with `ticket_key` (`RIQ-1001`), `department`, `ai_predicted_department`, `category`, `priority`, `status`, `assigned_employee_id`, `duplicate_of_id`, `duplicate_similarity`, `ai_confidence`, `ai_summary`, `ai_root_cause`, `ai_recommended_solution`, `ai_source`, `tags`, `resolution_notes`, `resolution_hours`, `feedback_rating`, `feedback_comment`.
- **`knowledge_articles`**: Indexed department runbooks with `summary`, `content`, `tags`, `helpful_count`.
- **`approvals`**: Human authorization queue storing `problem_id`, `action_type`, `payload` (`jsonb`), `requested_by_agent`, `status` (`Pending | Approved | Rejected`), reviewer metadata.
- **`agent_runs`**: Persisted ReAct trace per agent (`agent_name`, `status`, `mode`, `reasoning_summary`, `tool_calls`, `structured_output`, `duration_ms`).
- **`integration_events`**: Audit log of `gmail_mock` and `calendar_mock` drafts and proposals (`adapter_mode = 'mock'`).
- **`audit_logs`**: Append-only trail of user actions and state transitions.

## 2. REST API Endpoints (`server.ts`)

| Method | Path | Auth / RBAC | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | Public | Lightweight service & adapter readiness |
| `GET` | `/api/me` | Authenticated | Syncs user profile from Firebase token & returns role |
| `GET` | `/api/dashboard` | Authenticated | KPIs, dept/priority charts, duplicates, workload, recommendations |
| `GET` | `/api/problems` | Authenticated | Filterable department problem list |
| `GET` | `/api/problems/:id` | Authenticated | Full issue detail, agent traces, approvals, KB hits, resource matches |
| `POST` | `/api/problems` | Authenticated | Create issue & optionally execute Supervisor triage |
| `POST` | `/api/problems/:id/triage` | Authenticated | Re-run multi-agent Supervisor workflow |
| `PATCH` | `/api/problems/:id` | `admin`, `manager`, `agent_reviewer` | Update status, department, priority, resolution notes |
| `POST` | `/api/problems/:id/feedback` | Authenticated | Submit 1–5 resolution rating & comment |
| `GET` | `/api/approvals` | Authenticated | List human approval queue |
| `POST` | `/api/approvals/:id/decision` | `admin`, `manager`, `agent_reviewer` | Execute or reject gated agent proposal |
| `GET` | `/api/knowledge` | Authenticated | TF-IDF ranked KB search |
| `POST` | `/api/knowledge` | `admin`, `manager` | Publish new KB runbook |
| `GET` | `/api/resources` | Authenticated | Employee skill & workload directory |
| `GET` | `/api/integrations` | Authenticated | Mock Gmail & Calendar adapter event log |
| `GET` | `/api/agents/runs` | Authenticated | Persisted multi-agent execution traces |
| `GET` | `/api/audit-logs` | Authenticated | Immutable workflow & security audit log |
| `GET` | `/api/users` | `admin`, `manager` | Workspace user directory |
| `PATCH` | `/api/users/:id` | `admin` | Modify user role or department |

## 3. Multi-Agent Pipeline Sequence (`src/services/agents.ts`)

1. **Knowledge Retrieval Agent**: Computes TF-IDF cosine similarity across `knowledge_articles` (top 3 >= 0.08) and historical `problems` (duplicate threshold >= 0.25).
2. **Classification Agent**: Invokes Gemini `ai.interactions.create` (`model: 'gemini-helium'`, `store: false`, JSON schema `response_format`).
3. **Resource Allocation Agent**: Scores employees by department match (35 pts), overlapping skills (up to 45 pts), and free capacity ratio (up to 20 pts).
4. **Human Approval Gate**: Creates `Pending` rows for `assign_resource`, `change_department` (when routed elsewhere), `send_gmail_draft`, and `schedule_calendar_meeting` (High/Critical or escalated).
5. **Communication Agent**: Creates `integration_events` strictly labeled as `mock` adapter proposals awaiting approval.
6. **Analytics Agent & Supervisor Summary**: Records department backlog snapshot and overall orchestration trace.
