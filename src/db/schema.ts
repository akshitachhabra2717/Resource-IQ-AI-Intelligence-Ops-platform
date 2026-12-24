import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const DEPARTMENTS = [
  'HR',
  'IT',
  'Developers',
  'Testing / QA',
  'Interns',
  'Project Management',
  'Design / Creative',
  'Finance',
  'Management',
] as const;

export type Department = (typeof DEPARTMENTS)[number];

export const ROLES = ['admin', 'manager', 'agent_reviewer', 'employee'] as const;
export type UserRole = (typeof ROLES)[number];

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  role: text('role').notNull().default('employee'),
  department: text('department').notNull().default('IT'),
  avatarUrl: text('avatar_url'),
  passwordHash: text('password_hash'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const employees = pgTable('employees', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  department: text('department').notNull(),
  roleTitle: text('role_title').notNull(),
  skills: jsonb('skills').$type<string[]>().notNull(),
  activeTickets: integer('active_tickets').notNull().default(0),
  maxCapacity: integer('max_capacity').notNull().default(6),
  avgResolutionHours: integer('avg_resolution_hours').notNull().default(12),
  avatarUrl: text('avatar_url'),
  availabilityStatus: text('availability_status').notNull().default('available'),
});

export const problems = pgTable('problems', {
  id: serial('id').primaryKey(),
  ticketKey: text('ticket_key').notNull().unique(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  department: text('department').notNull(),
  aiPredictedDepartment: text('ai_predicted_department'),
  category: text('category').notNull().default('General'),
  priority: text('priority').notNull().default('Medium'),
  status: text('status').notNull().default('Open'),
  reporterUserId: integer('reporter_user_id').references(() => users.id, { onDelete: 'set null' }),
  reporterName: text('reporter_name').notNull(),
  reporterEmail: text('reporter_email').notNull(),
  assignedEmployeeId: integer('assigned_employee_id').references(() => employees.id, { onDelete: 'set null' }),
  duplicateOfId: integer('duplicate_of_id'),
  duplicateSimilarity: integer('duplicate_similarity'),
  aiConfidence: integer('ai_confidence'),
  aiSummary: text('ai_summary'),
  aiRootCause: text('ai_root_cause'),
  aiRecommendedSolution: text('ai_recommended_solution'),
  aiSource: text('ai_source'),
  tags: jsonb('tags').$type<string[]>().notNull().default([]),
  resolutionNotes: text('resolution_notes'),
  resolutionHours: integer('resolution_hours'),
  feedbackRating: integer('feedback_rating'),
  feedbackComment: text('feedback_comment'),
  isDemoSeed: boolean('is_demo_seed').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  resolvedAt: timestamp('resolved_at'),
});

export const knowledgeArticles = pgTable('knowledge_articles', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  department: text('department').notNull(),
  category: text('category').notNull(),
  summary: text('summary').notNull(),
  content: text('content').notNull(),
  tags: jsonb('tags').$type<string[]>().notNull().default([]),
  helpfulCount: integer('helpful_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const approvals = pgTable('approvals', {
  id: serial('id').primaryKey(),
  problemId: integer('problem_id')
    .references(() => problems.id, { onDelete: 'cascade' })
    .notNull(),
  actionType: text('action_type').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  requestedByAgent: text('requested_by_agent').notNull(),
  status: text('status').notNull().default('Pending'),
  reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  reviewedByName: text('reviewed_by_name'),
  reviewNotes: text('review_notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  reviewedAt: timestamp('reviewed_at'),
});

export const agentRuns = pgTable('agent_runs', {
  id: serial('id').primaryKey(),
  problemId: integer('problem_id')
    .references(() => problems.id, { onDelete: 'cascade' })
    .notNull(),
  agentName: text('agent_name').notNull(),
  status: text('status').notNull(),
  mode: text('mode').notNull(),
  reasoningSummary: text('reasoning_summary').notNull(),
  toolCalls: jsonb('tool_calls')
    .$type<Array<{ tool: string; input: string; output: string }>>()
    .notNull()
    .default([]),
  structuredOutput: jsonb('structured_output').$type<Record<string, unknown>>().notNull(),
  durationMs: integer('duration_ms').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const integrationEvents = pgTable('integration_events', {
  id: serial('id').primaryKey(),
  problemId: integer('problem_id').references(() => problems.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  eventType: text('event_type').notNull(),
  recipient: text('recipient').notNull(),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  scheduledFor: text('scheduled_for'),
  adapterMode: text('adapter_mode').notNull().default('mock'),
  status: text('status').notNull().default('Drafted (Mock Adapter)'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorName: text('actor_name').notNull(),
  actorEmail: text('actor_email').notNull(),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  details: text('details').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
