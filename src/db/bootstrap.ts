/**
 * DDL for the embedded Postgres (PGlite) storage used when SQL_HOST is not
 * configured. Mirrors src/db/schema.ts so Drizzle queries behave identically on
 * both backends. Statements are idempotent.
 */
export const SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  uid text NOT NULL UNIQUE,
  email text NOT NULL,
  name text NOT NULL,
  role text NOT NULL DEFAULT 'employee',
  department text NOT NULL DEFAULT 'IT',
  avatar_url text,
  password_hash text,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS employees (
  id serial PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  department text NOT NULL,
  role_title text NOT NULL,
  skills jsonb NOT NULL,
  active_tickets integer NOT NULL DEFAULT 0,
  max_capacity integer NOT NULL DEFAULT 6,
  avg_resolution_hours integer NOT NULL DEFAULT 12,
  avatar_url text,
  availability_status text NOT NULL DEFAULT 'available'
);

CREATE TABLE IF NOT EXISTS problems (
  id serial PRIMARY KEY,
  ticket_key text NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL,
  department text NOT NULL,
  ai_predicted_department text,
  category text NOT NULL DEFAULT 'General',
  priority text NOT NULL DEFAULT 'Medium',
  status text NOT NULL DEFAULT 'Open',
  reporter_user_id integer REFERENCES users(id) ON DELETE SET NULL,
  reporter_name text NOT NULL,
  reporter_email text NOT NULL,
  assigned_employee_id integer REFERENCES employees(id) ON DELETE SET NULL,
  duplicate_of_id integer,
  duplicate_similarity integer,
  ai_confidence integer,
  ai_summary text,
  ai_root_cause text,
  ai_recommended_solution text,
  ai_source text,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  resolution_notes text,
  resolution_hours integer,
  feedback_rating integer,
  feedback_comment text,
  is_demo_seed boolean NOT NULL DEFAULT false,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  resolved_at timestamp
);

CREATE TABLE IF NOT EXISTS knowledge_articles (
  id serial PRIMARY KEY,
  title text NOT NULL,
  department text NOT NULL,
  category text NOT NULL,
  summary text NOT NULL,
  content text NOT NULL,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  helpful_count integer NOT NULL DEFAULT 0,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS approvals (
  id serial PRIMARY KEY,
  problem_id integer NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
  action_type text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  payload jsonb NOT NULL,
  requested_by_agent text NOT NULL,
  status text NOT NULL DEFAULT 'Pending',
  reviewed_by_user_id integer REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by_name text,
  review_notes text,
  created_at timestamp NOT NULL DEFAULT now(),
  reviewed_at timestamp
);

CREATE TABLE IF NOT EXISTS agent_runs (
  id serial PRIMARY KEY,
  problem_id integer NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
  agent_name text NOT NULL,
  status text NOT NULL,
  mode text NOT NULL,
  reasoning_summary text NOT NULL,
  tool_calls jsonb NOT NULL DEFAULT '[]'::jsonb,
  structured_output jsonb NOT NULL,
  duration_ms integer NOT NULL DEFAULT 0,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS integration_events (
  id serial PRIMARY KEY,
  problem_id integer REFERENCES problems(id) ON DELETE CASCADE,
  provider text NOT NULL,
  event_type text NOT NULL,
  recipient text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  scheduled_for text,
  adapter_mode text NOT NULL DEFAULT 'mock',
  status text NOT NULL DEFAULT 'Drafted (Mock Adapter)',
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id serial PRIMARY KEY,
  actor_name text NOT NULL,
  actor_email text NOT NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  details text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_settings (
  key text PRIMARY KEY,
  value text NOT NULL
);
`;
