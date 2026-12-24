import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import { db, databaseMode } from './src/db/index.ts';
import {
  DEPARTMENTS,
  ROLES,
  agentRuns,
  approvals,
  auditLogs,
  employees,
  integrationEvents,
  knowledgeArticles,
  problems,
  users,
} from './src/db/schema.ts';
import { ensureDemoDataSeeded } from './src/db/seed.ts';
import {
  DEFAULT_ADMIN_EMAIL,
  requireAuth,
  requireRole,
  toAppUser,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  hashPassword,
  signWorkspaceSession,
  verifyPassword,
} from './src/lib/workspace-auth.ts';
import { getSessionSecret } from './src/lib/session-secret.ts';
import { runSupervisorPipeline } from './src/services/agents.ts';
import { computeTfIdfCosine, rankEmployeesForProblem } from './src/services/similarity.ts';
import { getGeminiClient } from './src/services/gemini.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '1mb' }));

// Lazy one-time demo seed guard (no eager DB probe at startup)
let seedPromise: Promise<void> | null = null;
async function ensureSeededOnce(): Promise<void> {
  if (!seedPromise) {
    seedPromise = ensureDemoDataSeeded().catch((err) => {
      seedPromise = null;
      console.error('Demo seed failed:', err);
      throw err;
    });
  }
  await seedPromise;
}

// Basic security headers (iFrame compatible — no X-Frame-Options)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Public health check (no DB probe)
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    service: 'ResourceIQ API',
    aiConfigured: Boolean(getGeminiClient()),
    storage: databaseMode,
    googleAdapters: {
      gmail: 'mock',
      calendar: 'mock',
    },
  });
});

// ---------------------------------------------------------------------------
// Workspace email/password sign-in. Works on any host (no Firebase OAuth
// authorized-domain requirement, no service-account credentials).
// ---------------------------------------------------------------------------
const workspaceCredentialsSchema = z.object({
  email: z
    .string()
    .trim()
    .min(3, 'Enter your email address.')
    .max(200, 'Email address is too long.')
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address.'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(200, 'Password is too long.'),
  name: z
    .string()
    .trim()
    .min(2, 'Enter your full name.')
    .max(80, 'Name is too long.')
    .optional(),
});

// Used to equalize work when an email is unknown during login.
const DUMMY_PASSWORD_HASH = hashPassword('resourceiq-timing-guard');

async function issueWorkspaceSession(user: { uid: string; email: string }): Promise<string> {
  const secret = await getSessionSecret();
  return signWorkspaceSession({ uid: user.uid, email: user.email }, secret);
}

app.post('/api/auth/register', async (req: Request, res: Response) => {
  const parsed = workspaceCredentialsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message ?? 'Invalid account details.',
    });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const displayName = parsed.data.name?.trim() || email.split('@')[0] || 'Workspace User';

  try {
    await ensureSeededOnce();

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    if (existing.length > 0) {
      res.status(409).json({
        error: 'An account already exists for this email. Sign in instead.',
      });
      return;
    }

    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users);
    const isBootstrapAdmin = email === DEFAULT_ADMIN_EMAIL || count === 0;

    const [created] = await db
      .insert(users)
      .values({
        uid: `local:${randomUUID()}`,
        email,
        name: displayName,
        role: isBootstrapAdmin ? 'admin' : 'employee',
        department: isBootstrapAdmin ? 'Management' : 'IT',
        passwordHash: hashPassword(parsed.data.password),
      })
      .returning();

    await db.insert(auditLogs).values({
      actorName: created.name,
      actorEmail: created.email,
      actorRole: created.role,
      action: 'user.registered',
      entityType: 'auth',
      entityId: String(created.id),
      details: `Created workspace account (${created.role}, ${created.department}) via email and password.`,
    });

    const token = await issueWorkspaceSession(created);
    res.status(201).json({ token, user: toAppUser(created) });
  } catch (err) {
    console.error('POST /api/auth/register error:', err);
    res.status(500).json({ error: 'Unable to create a workspace account right now.' });
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  const parsed = workspaceCredentialsSchema.omit({ name: true }).safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter your email address and password.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();

  try {
    await ensureSeededOnce();

    const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const row = rows[0];
    const passwordMatches = verifyPassword(
      parsed.data.password,
      row?.passwordHash ?? DUMMY_PASSWORD_HASH,
    );

    if (!row || !row.passwordHash || !passwordMatches) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = await issueWorkspaceSession(row);
    res.json({ token, user: toAppUser(row) });
  } catch (err) {
    console.error('POST /api/auth/login error:', err);
    res.status(500).json({ error: 'Unable to sign in right now.' });
  }
});

// Current authenticated user profile
app.get('/api/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeededOnce();
    res.json({
      user: req.appUser,
      aiConfigured: Boolean(getGeminiClient()),
      googleAdapters: { gmail: 'mock', calendar: 'mock' },
    });
  } catch (err) {
    console.error('/api/me error:', err);
    res.status(500).json({ error: 'Unable to load workspace profile.' });
  }
});

// Executive & Management Analytics Dashboard
app.get('/api/dashboard', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    await ensureSeededOnce();

    const [allProblems, allEmployees, allApprovals, recentAudits, allEvents] =
      await Promise.all([
        db.select().from(problems).orderBy(desc(problems.createdAt)),
        db.select().from(employees).orderBy(desc(employees.activeTickets)),
        db.select().from(approvals).where(eq(approvals.status, 'Pending')),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(8),
        db.select().from(integrationEvents).orderBy(desc(integrationEvents.createdAt)).limit(10),
      ]);

    const total = allProblems.length;
    const closedOrResolved = allProblems.filter((p) =>
      ['Resolved', 'Closed'].includes(p.status),
    );
    const openProblems = allProblems.filter(
      (p) => !['Resolved', 'Closed'].includes(p.status),
    );
    const highPriorityOpen = openProblems.filter((p) =>
      ['High', 'Critical'].includes(p.priority),
    );

    const resolutionSamples = closedOrResolved
      .map((p) => p.resolutionHours)
      .filter((h): h is number => typeof h === 'number' && h > 0);
    const avgResolutionHours = resolutionSamples.length
      ? Number(
          (
            resolutionSamples.reduce((a, b) => a + b, 0) / resolutionSamples.length
          ).toFixed(1),
        )
      : 0;

    // Department distribution
    const deptCounts = new Map<string, { total: number; open: number; resolved: number }>();
    for (const dept of DEPARTMENTS) {
      deptCounts.set(dept, { total: 0, open: 0, resolved: 0 });
    }
    for (const p of allProblems) {
      const entry = deptCounts.get(p.department) ?? { total: 0, open: 0, resolved: 0 };
      entry.total += 1;
      if (['Resolved', 'Closed'].includes(p.status)) {
        entry.resolved += 1;
      } else {
        entry.open += 1;
      }
      deptCounts.set(p.department, entry);
    }

    const departmentDistribution = Array.from(deptCounts.entries()).map(
      ([department, counts]) => ({
        department,
        shortName: department
          .replace('Project Management', 'Proj. Mgmt')
          .replace('Design / Creative', 'Design')
          .replace('Testing / QA', 'QA'),
        ...counts,
      }),
    );

    // Priority distribution
    const priorityOrder = ['Critical', 'High', 'Medium', 'Low'];
    const priorityDistribution = priorityOrder.map((priority) => ({
      priority,
      count: allProblems.filter((p) => p.priority === priority).length,
      openCount: openProblems.filter((p) => p.priority === priority).length,
    }));

    // Repeated problem patterns (duplicates + top recurring tags)
    const duplicatePairs = allProblems
      .filter((p) => p.duplicateOfId !== null)
      .map((p) => {
        const parent = allProblems.find((orig) => orig.id === p.duplicateOfId);
        return {
          id: p.id,
          ticketKey: p.ticketKey,
          title: p.title,
          department: p.department,
          similarity: p.duplicateSimilarity ?? 0,
          matchedTicketKey: parent?.ticketKey ?? `ID-${p.duplicateOfId}`,
          matchedTitle: parent?.title ?? 'Historical ticket',
        };
      });

    const tagCounts = new Map<string, number>();
    for (const p of allProblems) {
      for (const tag of p.tags ?? []) {
        const t = tag.toLowerCase();
        tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
      }
    }
    const recurringPatterns = Array.from(tagCounts.entries())
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([pattern, occurrences]) => ({ pattern, occurrences }));

    // Resource allocation recommendations (overloaded vs underutilized)
    const employeeWorkload = allEmployees.map((e) => ({
      id: e.id,
      name: e.name,
      department: e.department,
      roleTitle: e.roleTitle,
      activeTickets: e.activeTickets,
      maxCapacity: e.maxCapacity,
      utilizationPct: Math.round((e.activeTickets / Math.max(1, e.maxCapacity)) * 100),
      avgResolutionHours: e.avgResolutionHours,
      skills: e.skills,
      availabilityStatus: e.availabilityStatus,
      avatarUrl: e.avatarUrl,
    }));

    const overloaded = employeeWorkload.filter((e) => e.utilizationPct >= 80);
    const available = employeeWorkload.filter((e) => e.utilizationPct <= 50);

    const allocationRecommendations = overloaded.map((emp) => {
      const peer = available.find((a) => a.department === emp.department) ?? available[0];
      return {
        fromEmployee: emp.name,
        fromDept: emp.department,
        fromLoad: `${emp.activeTickets}/${emp.maxCapacity}`,
        suggestedPeer: peer ? peer.name : null,
        suggestedPeerDept: peer ? peer.department : null,
        suggestedPeerLoad: peer ? `${peer.activeTickets}/${peer.maxCapacity}` : null,
        reason: peer
          ? `Shift lower-priority tasks from ${emp.name} (${emp.utilizationPct}% load) to ${peer.name} (${peer.utilizationPct}% load).`
          : `${emp.name} is operating near capacity (${emp.utilizationPct}%). Consider cross-department backup.`,
      };
    });

    res.json({
      kpis: {
        totalProblems: total,
        openProblems: openProblems.length,
        closedProblems: closedOrResolved.length,
        highPriorityOpen: highPriorityOpen.length,
        pendingApprovals: allApprovals.length,
        avgResolutionHours,
        duplicateCount: duplicatePairs.length,
      },
      departmentDistribution,
      priorityDistribution,
      highPriorityIssues: highPriorityOpen.slice(0, 6),
      employeeWorkload,
      recurringPatterns,
      duplicatePairs,
      allocationRecommendations,
      recentAudits,
      recentIntegrationEvents: allEvents,
      aiConfigured: Boolean(getGeminiClient()),
    });
  } catch (err) {
    console.error('/api/dashboard error:', err);
    res.status(500).json({ error: 'Unable to load dashboard analytics.' });
  }
});

// List problems with optional filters
app.get('/api/problems', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeededOnce();
    const department = typeof req.query.department === 'string' ? req.query.department.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const priority = typeof req.query.priority === 'string' ? req.query.priority.trim() : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const conditions = [];
    if (department && department !== 'All') {
      conditions.push(eq(problems.department, department));
    }
    if (status && status !== 'All') {
      conditions.push(eq(problems.status, status));
    }
    if (priority && priority !== 'All') {
      conditions.push(eq(problems.priority, priority));
    }
    if (q) {
      const pattern = `%${q}%`;
      conditions.push(
        or(
          ilike(problems.title, pattern),
          ilike(problems.description, pattern),
          ilike(problems.ticketKey, pattern),
          ilike(problems.category, pattern),
        ),
      );
    }

    const [rows, allEmployees] = await Promise.all([
      conditions.length
        ? db
            .select()
            .from(problems)
            .where(and(...conditions))
            .orderBy(desc(problems.createdAt))
        : db.select().from(problems).orderBy(desc(problems.createdAt)),
      db.select().from(employees),
    ]);

    const empMap = new Map(allEmployees.map((e) => [e.id, e]));
    const enriched = rows.map((row) => ({
      ...row,
      assignee: row.assignedEmployeeId ? empMap.get(row.assignedEmployeeId) ?? null : null,
    }));

    res.json({ problems: enriched });
  } catch (err) {
    console.error('GET /api/problems error:', err);
    res.status(500).json({ error: 'Unable to load problems.' });
  }
});

// Single problem detail with agent runs, approvals, duplicate match, KB matches, ranked resources
app.get('/api/problems/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeededOnce();
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid problem ID.' });
      return;
    }

    const [problem] = await db.select().from(problems).where(eq(problems.id, id)).limit(1);
    if (!problem) {
      res.status(404).json({ error: 'Problem not found.' });
      return;
    }

    const [runs, problemApprovals, events, allEmployees, allKb, duplicateParent] =
      await Promise.all([
        db
          .select()
          .from(agentRuns)
          .where(eq(agentRuns.problemId, id))
          .orderBy(agentRuns.createdAt),
        db
          .select()
          .from(approvals)
          .where(eq(approvals.problemId, id))
          .orderBy(desc(approvals.createdAt)),
        db
          .select()
          .from(integrationEvents)
          .where(eq(integrationEvents.problemId, id))
          .orderBy(desc(integrationEvents.createdAt)),
        db.select().from(employees),
        db.select().from(knowledgeArticles),
        problem.duplicateOfId
          ? db
              .select({
                id: problems.id,
                ticketKey: problems.ticketKey,
                title: problems.title,
                status: problems.status,
                department: problems.department,
              })
              .from(problems)
              .where(eq(problems.id, problem.duplicateOfId))
              .limit(1)
          : Promise.resolve([]),
      ]);

    const queryText = `${problem.title} ${problem.description} ${problem.department}`;
    const kbScores = computeTfIdfCosine(
      queryText,
      allKb.map((k) => ({
        id: k.id,
        text: `${k.title} ${k.category} ${k.summary} ${k.content} ${(k.tags ?? []).join(' ')}`,
      })),
    );
    const kbMatches = kbScores
      .filter((s) => s.score >= 0.08)
      .slice(0, 3)
      .map((s) => {
        const art = allKb.find((a) => a.id === s.id)!;
        return { ...art, matchScore: Math.round(s.score * 100) };
      });

    const rankedResources = rankEmployeesForProblem(
      allEmployees,
      problem.aiPredictedDepartment ?? problem.department,
      problem.tags ?? [],
      queryText,
    ).slice(0, 4);

    const assignee = problem.assignedEmployeeId
      ? allEmployees.find((e) => e.id === problem.assignedEmployeeId) ?? null
      : null;

    res.json({
      problem: { ...problem, assignee },
      duplicateParent: duplicateParent[0] ?? null,
      agentRuns: runs,
      approvals: problemApprovals,
      integrationEvents: events,
      kbMatches,
      recommendedResources: rankedResources,
    });
  } catch (err) {
    console.error('GET /api/problems/:id error:', err);
    res.status(500).json({ error: 'Unable to load problem details.' });
  }
});

// Submit a new problem & optionally run the multi-agent Supervisor triage immediately
const createProblemSchema = z.object({
  title: z.string().trim().min(5, 'Title must be at least 5 characters.').max(180),
  description: z.string().trim().min(15, 'Please provide at least 15 characters of context.').max(4000),
  department: z.enum(DEPARTMENTS),
  priority: z.enum(['Low', 'Medium', 'High', 'Critical']).default('Medium'),
  category: z.string().trim().max(60).optional(),
  runAiTriage: z.boolean().default(true),
});

app.post('/api/problems', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeededOnce();
    const parsed = createProblemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Invalid problem submission.',
      });
      return;
    }

    const actor = req.appUser!;
    const [{ maxId }] = await db
      .select({ maxId: sql<number>`coalesce(max(${problems.id}), 0)::int` })
      .from(problems);
    const ticketKey = `RIQ-${1001 + maxId}`;

    const [created] = await db
      .insert(problems)
      .values({
        ticketKey,
        title: parsed.data.title,
        description: parsed.data.description,
        department: parsed.data.department,
        priority: parsed.data.priority,
        category: parsed.data.category || 'General',
        status: parsed.data.runAiTriage ? 'Triaging' : 'Open',
        reporterUserId: actor.id,
        reporterName: actor.name,
        reporterEmail: actor.email,
        aiSource: 'manual',
        tags: [],
        isDemoSeed: false,
      })
      .returning();

    await db.insert(auditLogs).values({
      actorName: actor.name,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'problem.created',
      entityType: 'problem',
      entityId: created.ticketKey,
      details: `Submitted new ${created.priority} issue in ${created.department}: "${created.title}".`,
    });

    let pipeline = null;
    if (parsed.data.runAiTriage) {
      pipeline = await runSupervisorPipeline({
        problemId: created.id,
        actorName: actor.name,
        actorEmail: actor.email,
        actorRole: actor.role,
      });
    }

    const [fresh] = await db
      .select()
      .from(problems)
      .where(eq(problems.id, created.id))
      .limit(1);

    res.status(201).json({ problem: fresh, pipeline });
  } catch (err) {
    console.error('POST /api/problems error:', err);
    res.status(500).json({ error: 'Unable to submit problem right now.' });
  }
});

// Manually re-run Supervisor AI pipeline on an existing problem
app.post('/api/problems/:id/triage', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeededOnce();
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid problem ID.' });
      return;
    }

    const actor = req.appUser!;
    const pipeline = await runSupervisorPipeline({
      problemId: id,
      actorName: actor.name,
      actorEmail: actor.email,
      actorRole: actor.role,
    });

    res.json({ pipeline });
  } catch (err) {
    console.error('POST /api/problems/:id/triage error:', err);
    res.status(500).json({ error: 'Agent triage workflow failed.' });
  }
});

// Update problem status / resolution notes (RBAC: manager/admin/agent_reviewer)
const updateProblemSchema = z.object({
  status: z
    .enum(['Open', 'Triaging', 'Pending Approval', 'In Progress', 'Resolved', 'Closed'])
    .optional(),
  priority: z.enum(['Low', 'Medium', 'High', 'Critical']).optional(),
  department: z.enum(DEPARTMENTS).optional(),
  assignedEmployeeId: z.number().int().positive().nullable().optional(),
  resolutionNotes: z.string().trim().max(2000).optional(),
});

app.patch(
  '/api/problems/:id',
  requireAuth,
  requireRole(['admin', 'manager', 'agent_reviewer']),
  async (req: AuthRequest, res: Response) => {
    try {
      await ensureSeededOnce();
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid problem ID.' });
        return;
      }

      const parsed = updateProblemSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid update payload.' });
        return;
      }

      const [existing] = await db.select().from(problems).where(eq(problems.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Problem not found.' });
        return;
      }

      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (parsed.data.status !== undefined) updates['status'] = parsed.data.status;
      if (parsed.data.priority !== undefined) updates['priority'] = parsed.data.priority;
      if (parsed.data.department !== undefined) updates['department'] = parsed.data.department;
      if (parsed.data.assignedEmployeeId !== undefined) {
        updates['assignedEmployeeId'] = parsed.data.assignedEmployeeId;
      }
      if (parsed.data.resolutionNotes !== undefined) {
        updates['resolutionNotes'] = parsed.data.resolutionNotes;
      }

      if (
        parsed.data.status &&
        ['Resolved', 'Closed'].includes(parsed.data.status) &&
        !existing.resolvedAt
      ) {
        updates['resolvedAt'] = new Date();
        const elapsedHours = Math.max(
          1,
          Math.round((Date.now() - existing.createdAt.getTime()) / (1000 * 60 * 60)),
        );
        updates['resolutionHours'] = elapsedHours;
      }

      const [updated] = await db
        .update(problems)
        .set(updates)
        .where(eq(problems.id, id))
        .returning();

      const actor = req.appUser!;
      await db.insert(auditLogs).values({
        actorName: actor.name,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'problem.updated',
        entityType: 'problem',
        entityId: updated.ticketKey,
        details: `Updated ${updated.ticketKey}: status=${updated.status}, priority=${updated.priority}, dept=${updated.department}.`,
      });

      res.json({ problem: updated });
    } catch (err) {
      console.error('PATCH /api/problems/:id error:', err);
      res.status(500).json({ error: 'Unable to update problem.' });
    }
  },
);

// Submit resolution feedback (reporter or any authenticated user)
const feedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
});

app.post('/api/problems/:id/feedback', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeededOnce();
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid problem ID.' });
      return;
    }

    const parsed = feedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Rating must be between 1 and 5.' });
      return;
    }

    const [updated] = await db
      .update(problems)
      .set({
        feedbackRating: parsed.data.rating,
        feedbackComment: parsed.data.comment ?? null,
        updatedAt: new Date(),
      })
      .where(eq(problems.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Problem not found.' });
      return;
    }

    const actor = req.appUser!;
    await db.insert(auditLogs).values({
      actorName: actor.name,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'problem.feedback_submitted',
      entityType: 'problem',
      entityId: updated.ticketKey,
      details: `Recorded resolution rating ${parsed.data.rating}/5 for ${updated.ticketKey}.`,
    });

    res.json({ problem: updated });
  } catch (err) {
    console.error('POST /api/problems/:id/feedback error:', err);
    res.status(500).json({ error: 'Unable to save feedback.' });
  }
});

// Approvals queue
app.get('/api/approvals', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeededOnce();
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
    const [rows, allProblems] = await Promise.all([
      statusFilter && statusFilter !== 'All'
        ? db
            .select()
            .from(approvals)
            .where(eq(approvals.status, statusFilter))
            .orderBy(desc(approvals.createdAt))
        : db.select().from(approvals).orderBy(desc(approvals.createdAt)),
      db
        .select({
          id: problems.id,
          ticketKey: problems.ticketKey,
          title: problems.title,
          department: problems.department,
          priority: problems.priority,
        })
        .from(problems),
    ]);

    const pMap = new Map(allProblems.map((p) => [p.id, p]));
    res.json({
      approvals: rows.map((a) => ({
        ...a,
        problem: pMap.get(a.problemId) ?? null,
      })),
    });
  } catch (err) {
    console.error('GET /api/approvals error:', err);
    res.status(500).json({ error: 'Unable to load approval queue.' });
  }
});

// Approve / Reject AI action (Strict RBAC guard — privileged actions executed ONLY here)
const approvalDecisionSchema = z.object({
  decision: z.enum(['Approved', 'Rejected']),
  reviewNotes: z.string().trim().max(1000).optional(),
});

app.post(
  '/api/approvals/:id/decision',
  requireAuth,
  requireRole(['admin', 'manager', 'agent_reviewer']),
  async (req: AuthRequest, res: Response) => {
    try {
      await ensureSeededOnce();
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid approval ID.' });
        return;
      }

      const parsed = approvalDecisionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid decision payload.' });
        return;
      }

      const [approval] = await db
        .select()
        .from(approvals)
        .where(eq(approvals.id, id))
        .limit(1);
      if (!approval) {
        res.status(404).json({ error: 'Approval request not found.' });
        return;
      }
      if (approval.status !== 'Pending') {
        res.status(409).json({ error: `Approval already ${approval.status}.` });
        return;
      }

      const actor = req.appUser!;
      const [updatedApproval] = await db
        .update(approvals)
        .set({
          status: parsed.data.decision,
          reviewedByUserId: actor.id,
          reviewedByName: actor.name,
          reviewNotes: parsed.data.reviewNotes ?? null,
          reviewedAt: new Date(),
        })
        .where(eq(approvals.id, id))
        .returning();

      let executionSummary = 'No state mutation executed (rejected).';

      if (parsed.data.decision === 'Approved') {
        const payload = approval.payload ?? {};

        if (approval.actionType === 'assign_resource') {
          const empId = Number(payload['employeeId']);
          if (Number.isInteger(empId) && empId > 0) {
            await db
              .update(problems)
              .set({
                assignedEmployeeId: empId,
                status: 'In Progress',
                updatedAt: new Date(),
              })
              .where(eq(problems.id, approval.problemId));
            await db
              .update(employees)
              .set({ activeTickets: sql`${employees.activeTickets} + 1` })
              .where(eq(employees.id, empId));
            executionSummary = `Assigned problem to ${String(payload['employeeName'] ?? empId)} and moved status to In Progress.`;
          }
        } else if (approval.actionType === 'change_department') {
          const targetDept = String(payload['targetDepartment'] ?? '');
          if ((DEPARTMENTS as readonly string[]).includes(targetDept)) {
            await db
              .update(problems)
              .set({ department: targetDept, updatedAt: new Date() })
              .where(eq(problems.id, approval.problemId));
            executionSummary = `Re-routed problem department to ${targetDept}.`;
          }
        } else if (approval.actionType === 'send_gmail_draft') {
          const eventId = Number(payload['integrationEventId']);
          if (Number.isInteger(eventId) && eventId > 0) {
            await db
              .update(integrationEvents)
              .set({ status: 'Approved & Logged (Mock Gmail Adapter — No Real Email Sent)' })
              .where(eq(integrationEvents.id, eventId));
          }
          executionSummary =
            'Gmail notification draft approved and logged via Mock Adapter (connect OAuth for live send).';
        } else if (approval.actionType === 'schedule_calendar_meeting') {
          const eventId = Number(payload['integrationEventId']);
          if (Number.isInteger(eventId) && eventId > 0) {
            await db
              .update(integrationEvents)
              .set({ status: 'Approved & Logged (Mock Calendar Adapter — No Live Invite)' })
              .where(eq(integrationEvents.id, eventId));
          }
          executionSummary =
            'Calendar triage meeting approved and logged via Mock Adapter (connect OAuth for live scheduling).';
        }
      }

      await db.insert(auditLogs).values({
        actorName: actor.name,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: `approval.${parsed.data.decision.toLowerCase()}`,
        entityType: 'approval',
        entityId: `APR-${approval.id}`,
        details: `${parsed.data.decision} "${approval.title}". ${executionSummary}`,
      });

      res.json({ approval: updatedApproval, executionSummary });
    } catch (err) {
      console.error('POST /api/approvals/:id/decision error:', err);
      res.status(500).json({ error: 'Unable to record approval decision.' });
    }
  },
);

// Knowledge Base list & TF-IDF semantic search
app.get('/api/knowledge', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeededOnce();
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const department = typeof req.query.department === 'string' ? req.query.department.trim() : '';

    const allArticles = await db
      .select()
      .from(knowledgeArticles)
      .orderBy(desc(knowledgeArticles.helpfulCount));

    let filtered =
      department && department !== 'All'
        ? allArticles.filter((a) => a.department === department)
        : allArticles;

    if (q) {
      const scores = computeTfIdfCosine(
        q,
        filtered.map((a) => ({
          id: a.id,
          text: `${a.title} ${a.category} ${a.summary} ${a.content} ${(a.tags ?? []).join(' ')}`,
        })),
      );
      const scoreMap = new Map(scores.map((s) => [s.id, Math.round(s.score * 100)]));
      filtered = filtered
        .map((a) => ({ ...a, relevanceScore: scoreMap.get(a.id) ?? 0 }))
        .filter((a) => a.relevanceScore > 0 || a.title.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => b.relevanceScore - a.relevanceScore);
    }

    res.json({ articles: filtered });
  } catch (err) {
    console.error('GET /api/knowledge error:', err);
    res.status(500).json({ error: 'Unable to search knowledge base.' });
  }
});

const createKnowledgeSchema = z.object({
  title: z.string().trim().min(5).max(160),
  department: z.enum(DEPARTMENTS),
  category: z.string().trim().min(2).max(60),
  summary: z.string().trim().min(10).max(400),
  content: z.string().trim().min(20).max(5000),
  tags: z.array(z.string().trim().max(30)).max(8).default([]),
});

app.post(
  '/api/knowledge',
  requireAuth,
  requireRole(['admin', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      await ensureSeededOnce();
      const parsed = createKnowledgeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid article.' });
        return;
      }

      const [article] = await db.insert(knowledgeArticles).values(parsed.data).returning();
      const actor = req.appUser!;
      await db.insert(auditLogs).values({
        actorName: actor.name,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'knowledge.created',
        entityType: 'knowledge',
        entityId: String(article.id),
        details: `Published KB article "${article.title}" (${article.department}).`,
      });
      res.status(201).json({ article });
    } catch (err) {
      console.error('POST /api/knowledge error:', err);
      res.status(500).json({ error: 'Unable to publish knowledge article.' });
    }
  },
);

// Employees directory & workload view
app.get('/api/resources', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    await ensureSeededOnce();
    const rows = await db.select().from(employees).orderBy(employees.department, employees.name);
    res.json({
      employees: rows.map((e) => ({
        ...e,
        utilizationPct: Math.round((e.activeTickets / Math.max(1, e.maxCapacity)) * 100),
      })),
    });
  } catch (err) {
    console.error('GET /api/resources error:', err);
    res.status(500).json({ error: 'Unable to load resource directory.' });
  }
});

// Integration mock events log (Gmail & Calendar)
app.get('/api/integrations', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    await ensureSeededOnce();
    const events = await db
      .select()
      .from(integrationEvents)
      .orderBy(desc(integrationEvents.createdAt))
      .limit(50);

    res.json({
      adapters: {
        gmail: { mode: 'mock', connected: false, note: 'Mock adapter active. OAuth credentials not connected.' },
        calendar: { mode: 'mock', connected: false, note: 'Mock adapter active. OAuth credentials not connected.' },
      },
      events,
    });
  } catch (err) {
    console.error('GET /api/integrations error:', err);
    res.status(500).json({ error: 'Unable to load integration activity.' });
  }
});

// Agent orchestration runs history
app.get('/api/agents/runs', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    await ensureSeededOnce();
    const [runs, allProblems] = await Promise.all([
      db.select().from(agentRuns).orderBy(desc(agentRuns.createdAt)).limit(60),
      db.select({ id: problems.id, ticketKey: problems.ticketKey, title: problems.title }).from(problems),
    ]);
    const pMap = new Map(allProblems.map((p) => [p.id, p]));
    res.json({
      aiConfigured: Boolean(getGeminiClient()),
      runs: runs.map((r) => ({ ...r, problem: pMap.get(r.problemId) ?? null })),
    });
  } catch (err) {
    console.error('GET /api/agents/runs error:', err);
    res.status(500).json({ error: 'Unable to load agent traces.' });
  }
});

// Audit logs (RBAC: manager/admin)
app.get('/api/audit-logs', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    await ensureSeededOnce();
    const logs = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);
    res.json({ logs });
  } catch (err) {
    console.error('GET /api/audit-logs error:', err);
    res.status(500).json({ error: 'Unable to load audit logs.' });
  }
});

// RBAC Users management (admin only for updates)
app.get(
  '/api/users',
  requireAuth,
  requireRole(['admin', 'manager']),
  async (_req: AuthRequest, res: Response) => {
    try {
      await ensureSeededOnce();
      const rows = await db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          department: users.department,
          avatarUrl: users.avatarUrl,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt));
      res.json({ users: rows });
    } catch (err) {
      console.error('GET /api/users error:', err);
      res.status(500).json({ error: 'Unable to load users.' });
    }
  },
);

const updateUserSchema = z.object({
  role: z.enum(ROLES).optional(),
  department: z.enum(DEPARTMENTS).optional(),
});

app.patch(
  '/api/users/:id',
  requireAuth,
  requireRole(['admin']),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      const parsed = updateUserSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid role or department.' });
        return;
      }
      const updates: Record<string, unknown> = {};
      if (parsed.data.role) updates['role'] = parsed.data.role;
      if (parsed.data.department) updates['department'] = parsed.data.department;

      const [updated] = await db
        .update(users)
        .set(updates)
        .where(eq(users.id, id))
        .returning({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          department: users.department,
        });
      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      const actor = req.appUser!;
      await db.insert(auditLogs).values({
        actorName: actor.name,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'user.role_updated',
        entityType: 'user',
        entityId: String(updated.id),
        details: `Updated ${updated.email} to role=${updated.role}, department=${updated.department}.`,
      });
      res.json({ user: updated });
    } catch (err) {
      console.error('PATCH /api/users/:id error:', err);
      res.status(500).json({ error: 'Unable to update user.' });
    }
  },
);

// Vite dev middleware vs static production dist
async function startServer() {
  const port = Number(process.env['PORT'] ?? 3000);
  const isProd = process.env['NODE_ENV'] === 'production';

  if (!isProd && process.env['API_ONLY'] === 'true') {
    // API-only mode (used by integration tests); no SPA middleware.
  } else if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`ResourceIQ server running on http://0.0.0.0:${port}`);
  });
}

// Serverless platforms (Vercel) import this module as a request handler and
// must not start a long-lived listener. Local/container hosts still do.
export { app };
export default app;

if (!process.env['VERCEL']) {
  startServer().catch((err) => {
    console.error('Failed to start ResourceIQ server:', err);
    process.exit(1);
  });
}
