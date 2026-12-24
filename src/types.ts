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
export type UserRole = 'admin' | 'manager' | 'agent_reviewer' | 'employee';

export type NavSection =
  | 'dashboard'
  | 'submit'
  | 'problems'
  | 'approvals'
  | 'knowledge'
  | 'agents'
  | 'resources'
  | 'integrations'
  | 'audit';

export interface AppUser {
  id: number;
  uid: string;
  email: string;
  name: string;
  role: UserRole;
  department: string;
  avatarUrl: string | null;
}

export interface EmployeeRecord {
  id: number;
  name: string;
  email: string;
  department: string;
  roleTitle: string;
  skills: string[];
  activeTickets: number;
  maxCapacity: number;
  avgResolutionHours: number;
  avatarUrl: string | null;
  availabilityStatus: string;
  utilizationPct?: number;
  matchScore?: number;
  skillMatches?: string[];
  recommendationReason?: string;
}

export interface ProblemRecord {
  id: number;
  ticketKey: string;
  title: string;
  description: string;
  department: string;
  aiPredictedDepartment: string | null;
  category: string;
  priority: 'Low' | 'Medium' | 'High' | 'Critical';
  status: 'Open' | 'Triaging' | 'Pending Approval' | 'In Progress' | 'Resolved' | 'Closed';
  reporterName: string;
  reporterEmail: string;
  assignedEmployeeId: number | null;
  assignee?: EmployeeRecord | null;
  duplicateOfId: number | null;
  duplicateSimilarity: number | null;
  aiConfidence: number | null;
  aiSummary: string | null;
  aiRootCause: string | null;
  aiRecommendedSolution: string | null;
  aiSource: string | null;
  tags: string[];
  resolutionNotes: string | null;
  resolutionHours: number | null;
  feedbackRating: number | null;
  feedbackComment: string | null;
  isDemoSeed: boolean;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface ApprovalRecord {
  id: number;
  problemId: number;
  actionType: string;
  title: string;
  description: string;
  payload: Record<string, unknown>;
  requestedByAgent: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  reviewedByName: string | null;
  reviewNotes: string | null;
  createdAt: string;
  reviewedAt: string | null;
  problem?: {
    id: number;
    ticketKey: string;
    title: string;
    department: string;
    priority: string;
  } | null;
}

export interface AgentRunRecord {
  id: number;
  problemId: number;
  agentName: string;
  status: string;
  mode: string;
  reasoningSummary: string;
  toolCalls: Array<{ tool: string; input: string; output: string }>;
  structuredOutput: Record<string, unknown>;
  durationMs: number;
  createdAt: string;
  problem?: {
    id: number;
    ticketKey: string;
    title: string;
  } | null;
}

export interface KnowledgeArticle {
  id: number;
  title: string;
  department: string;
  category: string;
  summary: string;
  content: string;
  tags: string[];
  helpfulCount: number;
  relevanceScore?: number;
  matchScore?: number;
  createdAt: string;
}

export interface IntegrationEvent {
  id: number;
  problemId: number | null;
  provider: string;
  eventType: string;
  recipient: string;
  subject: string;
  body: string;
  scheduledFor: string | null;
  adapterMode: string;
  status: string;
  createdAt: string;
}

export interface AuditLogRecord {
  id: number;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export interface DashboardPayload {
  kpis: {
    totalProblems: number;
    openProblems: number;
    closedProblems: number;
    highPriorityOpen: number;
    pendingApprovals: number;
    avgResolutionHours: number;
    duplicateCount: number;
  };
  departmentDistribution: Array<{
    department: string;
    shortName: string;
    total: number;
    open: number;
    resolved: number;
  }>;
  priorityDistribution: Array<{
    priority: string;
    count: number;
    openCount: number;
  }>;
  highPriorityIssues: ProblemRecord[];
  employeeWorkload: EmployeeRecord[];
  recurringPatterns: Array<{ pattern: string; occurrences: number }>;
  duplicatePairs: Array<{
    id: number;
    ticketKey: string;
    title: string;
    department: string;
    similarity: number;
    matchedTicketKey: string;
    matchedTitle: string;
  }>;
  allocationRecommendations: Array<{
    fromEmployee: string;
    fromDept: string;
    fromLoad: string;
    suggestedPeer: string | null;
    suggestedPeerDept: string | null;
    suggestedPeerLoad: string | null;
    reason: string;
  }>;
  recentAudits: AuditLogRecord[];
  recentIntegrationEvents: IntegrationEvent[];
  aiConfigured: boolean;
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function priorityTextClass(priority: string): string {
  switch (priority) {
    case 'Critical':
      return 'text-rose-400 font-semibold';
    case 'High':
      return 'text-amber-400 font-semibold';
    case 'Medium':
      return 'text-cyan-300 font-medium';
    default:
      return 'text-slate-400 font-medium';
  }
}

export function statusTextClass(status: string): string {
  switch (status) {
    case 'Resolved':
    case 'Closed':
    case 'Approved':
    case 'completed':
      return 'text-emerald-400';
    case 'Pending Approval':
    case 'Pending':
    case 'needs_approval':
      return 'text-amber-300';
    case 'In Progress':
    case 'Triaging':
      return 'text-cyan-300';
    case 'Rejected':
    case 'failed':
      return 'text-rose-400';
    default:
      return 'text-slate-300';
  }
}
