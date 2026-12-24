import { desc, eq, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  DEPARTMENTS,
  agentRuns,
  approvals,
  auditLogs,
  employees,
  integrationEvents,
  knowledgeArticles,
  problems,
} from '../db/schema.ts';
import { getGeminiClient } from './gemini.ts';
import { computeTfIdfCosine, rankEmployeesForProblem } from './similarity.ts';

export interface ClassificationOutput {
  department: string;
  category: string;
  priority: 'Low' | 'Medium' | 'High' | 'Critical';
  confidence: number;
  summary: string;
  rootCauseHypothesis: string;
  recommendedSolution: string;
  requiredSkills: string[];
  tags: string[];
  escalationNeeded: boolean;
  emailSubject: string;
  emailBody: string;
  suggestedMeetingTitle: string;
}

export interface AgentPipelineResult {
  aiStatus: 'completed' | 'ai_unavailable' | 'ai_error';
  aiError?: string;
  classification: ClassificationOutput | null;
  duplicates: Array<{
    id: number;
    ticketKey: string;
    title: string;
    status: string;
    department: string;
    similarity: number;
  }>;
  kbMatches: Array<{
    id: number;
    title: string;
    department: string;
    category: string;
    summary: string;
    score: number;
  }>;
  recommendedResources: ReturnType<typeof rankEmployeesForProblem>;
  createdApprovalIds: number[];
  mockEventsCreated: number;
  runsRecorded: number;
}

const CLASSIFICATION_SCHEMA = {
  type: 'object',
  properties: {
    department: {
      type: 'string',
      enum: [...DEPARTMENTS],
      description: 'The single best-matching department responsible for solving this problem.',
    },
    category: {
      type: 'string',
      description: 'Short category label (e.g., Access & Identity, Payroll, CI/CD Pipeline, Regression Bug, Onboarding).',
    },
    priority: {
      type: 'string',
      enum: ['Low', 'Medium', 'High', 'Critical'],
      description: 'Operational urgency based on user impact and business risk.',
    },
    confidence: {
      type: 'integer',
      description: 'Estimated classification confidence from 40 to 99.',
    },
    summary: {
      type: 'string',
      description: 'Concise 1-2 sentence executive summary of the problem.',
    },
    rootCauseHypothesis: {
      type: 'string',
      description: 'Plausible root cause hypothesis grounded strictly in the issue description and retrieved KB articles.',
    },
    recommendedSolution: {
      type: 'string',
      description: 'Actionable step-by-step resolution plan referencing relevant KB guidance when matched.',
    },
    requiredSkills: {
      type: 'array',
      items: { type: 'string' },
      description: '2 to 4 concrete technical or domain skills required to resolve the issue.',
    },
    tags: {
      type: 'array',
      items: { type: 'string' },
      description: '2 to 4 concise lowercase keyword tags.',
    },
    escalationNeeded: {
      type: 'boolean',
      description: 'True if management escalation or immediate triage call is warranted.',
    },
    emailSubject: {
      type: 'string',
      description: 'Professional notification subject line for the drafted email.',
    },
    emailBody: {
      type: 'string',
      description: 'Concise notification email body summarizing the issue and pending approval action.',
    },
    suggestedMeetingTitle: {
      type: 'string',
      description: 'Concise title for a triage meeting if cross-department coordination helps.',
    },
  },
  required: [
    'department',
    'category',
    'priority',
    'confidence',
    'summary',
    'rootCauseHypothesis',
    'recommendedSolution',
    'requiredSkills',
    'tags',
    'escalationNeeded',
    'emailSubject',
    'emailBody',
    'suggestedMeetingTitle',
  ],
};

function normalizeDepartment(dept: string | undefined, fallback: string): string {
  if (!dept) return fallback;
  const match = DEPARTMENTS.find((d) => d.toLowerCase() === dept.toLowerCase());
  return match ?? fallback;
}

export async function runSupervisorPipeline(params: {
  problemId: number;
  actorName: string;
  actorEmail: string;
  actorRole: string;
}): Promise<AgentPipelineResult> {
  const { problemId, actorName, actorEmail, actorRole } = params;
  const pipelineStart = Date.now();

  const [problem] = await db
    .select()
    .from(problems)
    .where(eq(problems.id, problemId))
    .limit(1);

  if (!problem) {
    throw new Error(`Problem ${problemId} not found.`);
  }

  const queryText = `${problem.title} ${problem.description} ${problem.department}`;

  // STEP 1: Knowledge Retrieval Agent (TF-IDF Cosine Retrieval + Duplicate Detection)
  const kbStart = Date.now();
  const [allKb, otherProblems, allEmployees] = await Promise.all([
    db.select().from(knowledgeArticles),
    db
      .select({
        id: problems.id,
        ticketKey: problems.ticketKey,
        title: problems.title,
        description: problems.description,
        status: problems.status,
        department: problems.department,
      })
      .from(problems)
      .where(ne(problems.id, problemId))
      .orderBy(desc(problems.createdAt))
      .limit(100),
    db.select().from(employees),
  ]);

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
      const article = allKb.find((a) => a.id === s.id)!;
      return {
        id: article.id,
        title: article.title,
        department: article.department,
        category: article.category,
        summary: article.summary,
        score: Math.round(s.score * 100),
      };
    });

  const dupScores = computeTfIdfCosine(
    `${problem.title} ${problem.description}`,
    otherProblems.map((p) => ({
      id: p.id,
      text: `${p.title} ${p.description}`,
    })),
  );

  const duplicates = dupScores
    .filter((s) => s.score >= 0.25)
    .slice(0, 3)
    .map((s) => {
      const match = otherProblems.find((p) => p.id === s.id)!;
      return {
        id: match.id,
        ticketKey: match.ticketKey,
        title: match.title,
        status: match.status,
        department: match.department,
        similarity: Math.round(s.score * 100),
      };
    });

  const kbDuration = Date.now() - kbStart;

  await db.insert(agentRuns).values({
    problemId,
    agentName: 'Knowledge Retrieval Agent',
    status: 'completed',
    mode: 'deterministic-engine',
    reasoningSummary: `Indexed ${allKb.length} KB articles and compared against ${otherProblems.length} historical problems using TF-IDF cosine similarity. Found ${kbMatches.length} relevant article(s) and ${duplicates.length} duplicate candidate(s).`,
    toolCalls: [
      {
        tool: 'kb_tfidf_search',
        input: problem.title,
        output: kbMatches.length
          ? kbMatches.map((m) => `${m.title} (${m.score}%)`).join('; ')
          : 'No articles exceeded similarity threshold.',
      },
      {
        tool: 'duplicate_cosine_scan',
        input: `${otherProblems.length} historical records`,
        output: duplicates.length
          ? duplicates.map((d) => `${d.ticketKey} (${d.similarity}%)`).join('; ')
          : 'No probable duplicates detected.',
      },
    ],
    structuredOutput: {
      kbMatches,
      duplicates,
    },
    durationMs: kbDuration,
  });

  // STEP 2: Problem Classification Agent (Real Gemini Interactions API)
  const ai = getGeminiClient();
  let classification: ClassificationOutput | null = null;
  let aiStatus: AgentPipelineResult['aiStatus'] = 'ai_unavailable';
  let aiError: string | undefined;

  const classStart = Date.now();
  if (!ai) {
    aiStatus = 'ai_unavailable';
    aiError =
      'GEMINI_API_KEY is not configured on the server. AI classification was skipped rather than generating simulated predictions.';

    await db.insert(agentRuns).values({
      problemId,
      agentName: 'Classification Agent',
      status: 'skipped',
      mode: 'deterministic-engine',
      reasoningSummary: aiError,
      toolCalls: [],
      structuredOutput: { error: aiError, departmentFallback: problem.department },
      durationMs: Date.now() - classStart,
    });
  } else {
    try {
      const kbContext = kbMatches.length
        ? kbMatches
            .map((k, idx) => `${idx + 1}. [${k.department}] ${k.title}: ${k.summary}`)
            .join('\n')
        : 'No closely matching knowledge-base articles were retrieved.';

      const dupContext = duplicates.length
        ? duplicates
            .map((d) => `${d.ticketKey} (${d.similarity}% similarity, ${d.status}): ${d.title}`)
            .join('\n')
        : 'No probable duplicate tickets detected.';

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are the ResourceIQ Problem Classification & Triage Agent. Analyze the employee issue objectively, classify it into the single best-matching department, assess priority accurately, cite retrieved KB guidance when helpful, and draft concise communication text. Never claim you executed emails, meetings, or assignments — only propose recommendations for human approval.',
        input: [
          `Ticket: ${problem.ticketKey}`,
          `Title: ${problem.title}`,
          `Reporter Selected Department: ${problem.department}`,
          `Description: ${problem.description}`,
          `Retrieved Knowledge Base Context:\n${kbContext}`,
          `Duplicate Candidates:\n${dupContext}`,
          `Respond strictly using the JSON schema.`,
        ].join('\n\n'),
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: CLASSIFICATION_SCHEMA,
        },
      });

      const rawJson = interaction.output_text?.trim();
      if (!rawJson) {
        throw new Error('Gemini returned an empty response payload.');
      }

      const parsed = JSON.parse(rawJson) as ClassificationOutput;
      classification = {
        ...parsed,
        department: normalizeDepartment(parsed.department, problem.department),
        confidence: Math.min(99, Math.max(40, Math.round(parsed.confidence || 75))),
        requiredSkills: Array.isArray(parsed.requiredSkills) ? parsed.requiredSkills.slice(0, 5) : [],
        tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 5) : [],
      };
      aiStatus = 'completed';

      await db.insert(agentRuns).values({
        problemId,
        agentName: 'Classification Agent',
        status: 'completed',
        mode: 'gemini-helium',
        reasoningSummary: `Classified as ${classification.department} / ${classification.category} with ${classification.priority} priority (${classification.confidence}% confidence).`,
        toolCalls: [
          {
            tool: 'gemini_interactions_structured_classify',
            input: `Ticket ${problem.ticketKey}`,
            output: `${classification.department} · ${classification.priority} · ${classification.category}`,
          },
        ],
        structuredOutput: classification as unknown as Record<string, unknown>,
        durationMs: Date.now() - classStart,
      });
    } catch (err) {
      aiStatus = 'ai_error';
      aiError = err instanceof Error ? err.message : 'Gemini classification request failed.';
      console.error('Classification Agent failed:', err);

      await db.insert(agentRuns).values({
        problemId,
        agentName: 'Classification Agent',
        status: 'failed',
        mode: 'gemini-helium',
        reasoningSummary: `AI classification failed: ${aiError}. No fabricated prediction was stored.`,
        toolCalls: [],
        structuredOutput: { error: aiError },
        durationMs: Date.now() - classStart,
      });
    }
  }

  // STEP 3: Resource Allocation Agent (Skill + Capacity Matching)
  const resStart = Date.now();
  const targetDepartment = classification?.department ?? problem.department;
  const requiredSkills = classification?.requiredSkills ?? [];
  const ranked = rankEmployeesForProblem(
    allEmployees,
    targetDepartment,
    requiredSkills,
    `${problem.title} ${problem.description}`,
  );
  const topCandidate = ranked[0] ?? null;

  await db.insert(agentRuns).values({
    problemId,
    agentName: 'Resource Allocation Agent',
    status: topCandidate ? 'needs_approval' : 'completed',
    mode: 'deterministic-engine',
    reasoningSummary: topCandidate
      ? `Ranked ${ranked.length} employees for ${targetDepartment}. Top match: ${topCandidate.name} (${topCandidate.matchScore}% fit — ${topCandidate.recommendationReason}). Queued assignment for human approval.`
      : 'No employees available in the directory to recommend.',
    toolCalls: [
      {
        tool: 'skill_workload_matcher',
        input: `dept=${targetDepartment}, skills=[${requiredSkills.join(', ')}]`,
        output: ranked
          .slice(0, 3)
          .map((r) => `${r.name} (${r.matchScore}%)`)
          .join(', '),
      },
    ],
    structuredOutput: {
      targetDepartment,
      requiredSkills,
      topMatches: ranked.slice(0, 3),
    },
    durationMs: Date.now() - resStart,
  });

  // STEP 4: Create Pending Human Approvals (Authorization Gate — NO autonomous privileged execution!)
  const createdApprovalIds: number[] = [];

  if (topCandidate) {
    const [assignmentApproval] = await db
      .insert(approvals)
      .values({
        problemId,
        actionType: 'assign_resource',
        title: `Assign ${problem.ticketKey} to ${topCandidate.name}`,
        description: `Recommended ${topCandidate.department} owner (${topCandidate.roleTitle}) with ${topCandidate.matchScore}% fit based on skills and capacity (${topCandidate.activeTickets}/${topCandidate.maxCapacity} active tickets).`,
        payload: {
          employeeId: topCandidate.id,
          employeeName: topCandidate.name,
          employeeEmail: topCandidate.email,
          department: topCandidate.department,
          matchScore: topCandidate.matchScore,
        },
        requestedByAgent: 'Resource Allocation Agent',
        status: 'Pending',
      })
      .returning();
    createdApprovalIds.push(assignmentApproval.id);
  }

  if (classification && classification.department !== problem.department) {
    const [deptApproval] = await db
      .insert(approvals)
      .values({
        problemId,
        actionType: 'change_department',
        title: `Re-route ${problem.ticketKey} from ${problem.department} to ${classification.department}`,
        description: `AI Classification Agent determined ${classification.department} is better suited (${classification.confidence}% confidence). Requires manager confirmation before changing ownership.`,
        payload: {
          previousDepartment: problem.department,
          targetDepartment: classification.department,
          confidence: classification.confidence,
        },
        requestedByAgent: 'Classification Agent',
        status: 'Pending',
      })
      .returning();
    createdApprovalIds.push(deptApproval.id);
  }

  // STEP 5: Communication Agent (Draft Gmail & Calendar Mock Adapter proposals)
  const commStart = Date.now();
  const recipient = topCandidate?.email ?? problem.reporterEmail;
  const emailSubject =
    classification?.emailSubject ??
    `[ResourceIQ] Triage Pending Approval: ${problem.ticketKey} — ${problem.title}`;
  const emailBody =
    classification?.emailBody ??
    `Issue ${problem.ticketKey} ("${problem.title}") in ${targetDepartment} has completed initial analysis. Recommended owner: ${topCandidate ? topCandidate.name : 'Unassigned'}. Please review pending approvals in ResourceIQ.`;
  const meetingTitle =
    classification?.suggestedMeetingTitle ??
    `Triage Review: ${problem.ticketKey} (${targetDepartment})`;

  const [emailDraft] = await db
    .insert(integrationEvents)
    .values({
      problemId,
      provider: 'gmail_mock',
      eventType: 'email_notification',
      recipient,
      subject: emailSubject,
      body: emailBody,
      adapterMode: 'mock',
      status: 'Drafted (Mock Adapter — Awaiting Approval)',
    })
    .returning();

  let mockEventsCreated = 1;

  const [gmailApproval] = await db
    .insert(approvals)
    .values({
      problemId,
      actionType: 'send_gmail_draft',
      title: `Approve notification email to ${recipient}`,
      description: `Send triage summary email via Gmail adapter (currently running in Mock Adapter mode until OAuth is connected). Subject: "${emailSubject}".`,
      payload: {
        integrationEventId: emailDraft.id,
        recipient,
        subject: emailSubject,
        adapterMode: 'mock',
      },
      requestedByAgent: 'Communication Agent',
      status: 'Pending',
    })
    .returning();
  createdApprovalIds.push(gmailApproval.id);

  const shouldProposeMeeting =
    classification?.escalationNeeded ||
    classification?.priority === 'High' ||
    classification?.priority === 'Critical' ||
    problem.priority === 'High' ||
    problem.priority === 'Critical';

  if (shouldProposeMeeting) {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    tomorrow.setMinutes(0, 0, 0);
    tomorrow.setHours(10);
    const scheduledIso = tomorrow.toISOString();

    const [calendarDraft] = await db
      .insert(integrationEvents)
      .values({
        problemId,
        provider: 'calendar_mock',
        eventType: 'meeting_invite',
        recipient: `${problem.reporterEmail}, ${recipient}`,
        subject: meetingTitle,
        body: `Cross-department triage session for ${problem.ticketKey}. Agenda: confirm root cause, review KB references, and finalize remediation owner.`,
        scheduledFor: scheduledIso,
        adapterMode: 'mock',
        status: 'Proposed (Mock Adapter — Awaiting Approval)',
      })
      .returning();
    mockEventsCreated += 1;

    const [calApproval] = await db
      .insert(approvals)
      .values({
        problemId,
        actionType: 'schedule_calendar_meeting',
        title: `Schedule triage meeting for ${problem.ticketKey}`,
        description: `Propose Google Calendar invite "${meetingTitle}" (Mock Adapter mode) with ${problem.reporterEmail} and ${recipient}.`,
        payload: {
          integrationEventId: calendarDraft.id,
          scheduledFor: scheduledIso,
          attendees: [problem.reporterEmail, recipient],
          subject: meetingTitle,
          adapterMode: 'mock',
        },
        requestedByAgent: 'Communication Agent',
        status: 'Pending',
      })
      .returning();
    createdApprovalIds.push(calApproval.id);
  }

  await db.insert(agentRuns).values({
    problemId,
    agentName: 'Communication Agent',
    status: 'needs_approval',
    mode: 'deterministic-engine',
    reasoningSummary: `Drafted ${mockEventsCreated} mock integration item(s) (Gmail notification${shouldProposeMeeting ? ' + Calendar triage invite' : ''}). External dispatch blocked until human approval is granted.`,
    toolCalls: [
      {
        tool: 'gmail_mock_draft',
        input: recipient,
        output: `Draft #${emailDraft.id} queued`,
      },
      ...(shouldProposeMeeting
        ? [
            {
              tool: 'calendar_mock_propose',
              input: meetingTitle,
              output: 'Meeting proposal queued for approval',
            },
          ]
        : []),
    ],
    structuredOutput: {
      emailDraftId: emailDraft.id,
      meetingProposed: shouldProposeMeeting,
      adapterMode: 'mock',
    },
    durationMs: Date.now() - commStart,
  });

  // STEP 6: Analytics Agent (Live pattern & bottleneck check)
  const analyticsStart = Date.now();
  const sameDeptCount = otherProblems.filter((p) => p.department === targetDepartment).length + 1;
  const openInDept = otherProblems.filter(
    (p) => p.department === targetDepartment && !['Resolved', 'Closed'].includes(p.status),
  ).length + 1;

  await db.insert(agentRuns).values({
    problemId,
    agentName: 'Analytics Agent',
    status: 'completed',
    mode: 'deterministic-engine',
    reasoningSummary: `${targetDepartment} now has ${sameDeptCount} tracked issues (${openInDept} open). ${duplicates.length > 0 ? `Detected recurring pattern matching ${duplicates[0].ticketKey} (${duplicates[0].similarity}% similarity).` : 'No recurring cluster match above 25% threshold.'}`,
    toolCalls: [
      {
        tool: 'dept_pattern_summary',
        input: targetDepartment,
        output: `${sameDeptCount} total / ${openInDept} active`,
      },
    ],
    structuredOutput: {
      department: targetDepartment,
      totalInDepartment: sameDeptCount,
      openInDepartment: openInDept,
      hasDuplicateCluster: duplicates.length > 0,
    },
    durationMs: Date.now() - analyticsStart,
  });

  // STEP 7: Update Problem record with verified outputs only (never overwrite with fake AI values)
  const bestDuplicate = duplicates[0] ?? null;
  await db
    .update(problems)
    .set({
      aiPredictedDepartment: classification?.department ?? null,
      category: classification?.category ?? problem.category,
      priority: classification?.priority ?? problem.priority,
      status: 'Pending Approval',
      duplicateOfId: bestDuplicate?.id ?? null,
      duplicateSimilarity: bestDuplicate?.similarity ?? null,
      aiConfidence: classification?.confidence ?? null,
      aiSummary: classification?.summary ?? null,
      aiRootCause: classification?.rootCauseHypothesis ?? null,
      aiRecommendedSolution: classification?.recommendedSolution ?? null,
      aiSource: aiStatus === 'completed' ? 'gemini-helium' : 'manual',
      tags: classification?.tags?.length ? classification.tags : problem.tags,
      updatedAt: new Date(),
    })
    .where(eq(problems.id, problemId));

  // STEP 8: Supervisor Agent summary trace
  const totalDuration = Date.now() - pipelineStart;
  await db.insert(agentRuns).values({
    problemId,
    agentName: 'Supervisor Agent',
    status: 'needs_approval',
    mode: aiStatus === 'completed' ? 'gemini-helium' : 'deterministic-engine',
    reasoningSummary: `Orchestrated 5 specialist agents in ${totalDuration}ms. Authorization guard enforced: created ${createdApprovalIds.length} pending human approval item(s). AI classification status: ${aiStatus}.`,
    toolCalls: [
      {
        tool: 'enforce_human_approval_gate',
        input: `${createdApprovalIds.length} privileged action(s)`,
        output: 'Held in Pending Approval queue',
      },
    ],
    structuredOutput: {
      aiStatus,
      approvalIds: createdApprovalIds,
      duplicatesFound: duplicates.length,
      kbArticlesFound: kbMatches.length,
      totalDurationMs: totalDuration,
    },
    durationMs: totalDuration,
  });

  await db.insert(auditLogs).values({
    actorName,
    actorEmail,
    actorRole,
    action: 'agent.pipeline_completed',
    entityType: 'agent',
    entityId: problem.ticketKey,
    details: `Supervisor Agent ran triage on ${problem.ticketKey} (AI status: ${aiStatus}). Queued ${createdApprovalIds.length} approval request(s).`,
  });

  return {
    aiStatus,
    aiError,
    classification,
    duplicates,
    kbMatches,
    recommendedResources: ranked.slice(0, 4),
    createdApprovalIds,
    mockEventsCreated,
    runsRecorded: 6,
  };
}
