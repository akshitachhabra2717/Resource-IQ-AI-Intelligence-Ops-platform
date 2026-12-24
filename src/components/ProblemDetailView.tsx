import { useEffect, useState, useCallback, type FormEvent } from 'react';
import {
  ArrowLeft,
  RefreshCw,
  Check,
  X,
  Star,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  DEPARTMENTS,
  formatRelativeTime,
  priorityTextClass,
  statusTextClass,
  type AgentRunRecord,
  type AppUser,
  type ApprovalRecord,
  type EmployeeRecord,
  type IntegrationEvent,
  type KnowledgeArticle,
  type ProblemRecord,
} from '../types.ts';

interface ProblemDetailPayload {
  problem: ProblemRecord;
  duplicateParent: {
    id: number;
    ticketKey: string;
    title: string;
    status: string;
    department: string;
  } | null;
  agentRuns: AgentRunRecord[];
  approvals: ApprovalRecord[];
  integrationEvents: IntegrationEvent[];
  kbMatches: KnowledgeArticle[];
  recommendedResources: EmployeeRecord[];
}

interface ProblemDetailViewProps {
  problemId: number;
  currentUser: AppUser;
  onBack: () => void;
  onOpenProblem: (id: number) => void;
  onChanged: () => void;
}

export function ProblemDetailView({
  problemId,
  currentUser,
  onBack,
  onOpenProblem,
  onChanged,
}: ProblemDetailViewProps) {
  const [detail, setDetail] = useState<ProblemDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [statusDraft, setStatusDraft] = useState('');
  const [deptDraft, setDeptDraft] = useState('');
  const [resolutionDraft, setResolutionDraft] = useState('');

  const [rating, setRating] = useState(5);
  const [feedbackComment, setFeedbackComment] = useState('');

  const canManage = ['admin', 'manager', 'agent_reviewer'].includes(currentUser.role);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`/api/problems/${problemId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load issue.');
      setDetail(data);
      setStatusDraft(data.problem.status);
      setDeptDraft(data.problem.department);
      setResolutionDraft(data.problem.resolutionNotes ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load issue details.');
    } finally {
      setLoading(false);
    }
  }, [problemId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleRetriage = async () => {
    setBusyAction('triage');
    setNotice(null);
    try {
      const res = await authFetch(`/api/problems/${problemId}/triage`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Triage failed.');
      const aiState = data.pipeline?.aiStatus;
      setNotice(
        aiState === 'completed'
          ? 'Supervisor Agent completed multi-agent triage with Gemini.'
          : data.pipeline?.aiError || 'Triage pipeline completed with deterministic engines only.',
      );
      await loadDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run agent triage.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleApprovalDecision = async (approvalId: number, decision: 'Approved' | 'Rejected') => {
    setBusyAction(`apr-${approvalId}`);
    setNotice(null);
    try {
      const res = await authFetch(`/api/approvals/${approvalId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action failed.');
      setNotice(`${decision}: ${data.executionSummary}`);
      await loadDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to apply approval decision.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpdateProblem = async (e: FormEvent) => {
    e.preventDefault();
    setBusyAction('update');
    setNotice(null);
    try {
      const res = await authFetch(`/api/problems/${problemId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: statusDraft,
          department: deptDraft,
          resolutionNotes: resolutionDraft,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed.');
      setNotice('Issue updated and recorded in audit log.');
      await loadDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save changes.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleFeedback = async (e: FormEvent) => {
    e.preventDefault();
    setBusyAction('feedback');
    setNotice(null);
    try {
      const res = await authFetch(`/api/problems/${problemId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ rating, comment: feedbackComment }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save feedback.');
      setNotice('Thank you — resolution feedback recorded.');
      setFeedbackComment('');
      await loadDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit feedback.');
    } finally {
      setBusyAction(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-8 w-40 bg-[#0D1426] rounded" />
        <div className="h-44 bg-[#0D1426] border border-slate-800 rounded-xl" />
        <div className="h-72 bg-[#0D1426] border border-slate-800 rounded-xl" />
      </div>
    );
  }

  if (error && !detail) {
    return (
      <div className="space-y-4">
        <button onClick={onBack} className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white cursor-pointer">
          <ArrowLeft className="w-4 h-4" /> Back to problems
        </button>
        <div className="p-6 rounded-xl bg-rose-950/50 border border-rose-800/70 text-sm text-rose-200">
          {error}
        </div>
      </div>
    );
  }

  if (!detail) return null;
  const { problem, duplicateParent, agentRuns, approvals, integrationEvents, kbMatches, recommendedResources } = detail;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Department Issues
        </button>
        <button
          onClick={handleRetriage}
          disabled={busyAction === 'triage'}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
        >
          {busyAction === 'triage' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          Run Supervisor Triage
        </button>
      </div>

      {notice && (
        <div className="px-4 py-3 rounded-lg bg-cyan-950/50 border border-cyan-800/70 text-sm text-cyan-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="px-4 py-3 rounded-lg bg-rose-950/50 border border-rose-800/70 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Primary issue header */}
      <section className="bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span className="font-mono text-cyan-300">{problem.ticketKey}</span>
          <span>·</span>
          <span>{problem.department}</span>
          <span>·</span>
          <span>{problem.category}</span>
          <span>·</span>
          <span className={priorityTextClass(problem.priority)}>{problem.priority} priority</span>
          <span>·</span>
          <span className={statusTextClass(problem.status)}>{problem.status}</span>
          <span>·</span>
          <span>Reported {formatRelativeTime(problem.createdAt)} by {problem.reporterName}</span>
        </div>

        <h2 className="font-display text-2xl font-bold text-white leading-snug">
          {problem.title}
        </h2>
        <p className="text-sm text-slate-300 leading-relaxed max-w-4xl">
          {problem.description}
        </p>

        <div className="pt-4 border-t border-slate-800/70 flex flex-wrap items-center gap-x-8 gap-y-2 text-xs text-slate-400">
          <span>Assigned owner: <strong className="text-slate-200">{problem.assignee?.name ?? 'Unassigned'}</strong></span>
          <span>AI source: <strong className="text-slate-200">{problem.aiSource ?? 'manual'}</strong></span>
          {problem.aiConfidence && (
            <span className="tabular-nums">Confidence: <strong className="text-slate-200">{problem.aiConfidence}%</strong></span>
          )}
          {problem.tags.length > 0 && (
            <span>Tags: <strong className="text-slate-300">{problem.tags.join(', ')}</strong></span>
          )}
        </div>
      </section>

      {duplicateParent && (
        <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-950/35 border border-amber-800/60 text-sm text-amber-100">
          <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
          <div>
            <p className="font-medium">
              Potential duplicate detected ({problem.duplicateSimilarity ?? 0}% text similarity)
            </p>
            <p className="text-xs text-amber-200/80 mt-1">
              Closely resembles{' '}
              <button
                onClick={() => onOpenProblem(duplicateParent.id)}
                className="underline font-mono text-amber-200 hover:text-white cursor-pointer"
              >
                {duplicateParent.ticketKey}
              </button>
              : {duplicateParent.title} ({duplicateParent.status}).
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left main column */}
        <div className="lg:col-span-7 space-y-6">
          {/* AI analysis */}
          <section className="bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-semibold text-white">
              Investigation & Recommended Solution
            </h3>
            {problem.aiSummary || problem.aiRootCause || problem.aiRecommendedSolution ? (
              <div className="space-y-4 text-sm">
                {problem.aiSummary && (
                  <div>
                    <p className="text-xs text-slate-400 mb-1">Summary</p>
                    <p className="text-slate-200 leading-relaxed">{problem.aiSummary}</p>
                  </div>
                )}
                {problem.aiRootCause && (
                  <div className="pt-3 border-t border-slate-800/70">
                    <p className="text-xs text-slate-400 mb-1">Root-Cause Hypothesis</p>
                    <p className="text-slate-200 leading-relaxed">{problem.aiRootCause}</p>
                  </div>
                )}
                {problem.aiRecommendedSolution && (
                  <div className="pt-3 border-t border-slate-800/70">
                    <p className="text-xs text-slate-400 mb-1">Recommended Resolution Plan</p>
                    <p className="text-slate-200 leading-relaxed whitespace-pre-line">
                      {problem.aiRecommendedSolution}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-slate-400">
                No AI diagnosis stored yet. Run Supervisor Triage to generate structured analysis.
              </p>
            )}
          </section>

          {/* Approval gate */}
          <section className="bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-white">
                Approval-Gated Actions ({approvals.length})
              </h3>
              <span className="text-xs text-slate-400">
                {canManage ? 'You can approve or reject' : 'Manager / Reviewer required'}
              </span>
            </div>
            {approvals.length === 0 ? (
              <p className="text-sm text-slate-400">No approval requests generated for this ticket.</p>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {approvals.map((apr) => (
                  <div key={apr.id} className="py-4 first:pt-0 last:pb-0 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-100">{apr.title}</p>
                      <span className={`text-xs font-medium ${statusTextClass(apr.status)}`}>
                        {apr.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{apr.description}</p>
                    <p className="text-xs text-slate-500">
                      Requested by {apr.requestedByAgent}
                      {apr.reviewedByName ? ` · Reviewed by ${apr.reviewedByName}` : ''}
                    </p>
                    {apr.status === 'Pending' && canManage && (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busyAction === `apr-${apr.id}`}
                          onClick={() => handleApprovalDecision(apr.id, 'Approved')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          <Check className="w-3.5 h-3.5" /> Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyAction === `apr-${apr.id}`}
                          onClick={() => handleApprovalDecision(apr.id, 'Rejected')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-rose-900 text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          <X className="w-3.5 h-3.5" /> Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Agent execution trace */}
          <section className="bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-semibold text-white">
              Multi-Agent ReAct Trace ({agentRuns.length})
            </h3>
            {agentRuns.length === 0 ? (
              <p className="text-sm text-slate-400">No agent runs recorded for this issue yet.</p>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {agentRuns.map((run) => (
                  <div key={run.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-100">{run.agentName}</span>
                      <span className="text-slate-500 tabular-nums">
                        <span className={statusTextClass(run.status)}>{run.status}</span> · {run.mode} · {run.durationMs}ms
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{run.reasoningSummary}</p>
                    {run.toolCalls.length > 0 && (
                      <div className="pt-1 space-y-1">
                        {run.toolCalls.map((tc, i) => (
                          <p key={i} className="font-mono text-[11px] text-slate-500">
                            {tc.tool}({tc.input}) → {tc.output}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right column */}
        <aside className="lg:col-span-5 space-y-6">
          {/* Status & Resolution controls (RBAC) */}
          {canManage && (
            <form onSubmit={handleUpdateProblem} className="bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-4">
              <h3 className="font-display text-base font-semibold text-white">Update Status & Resolution</h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Status</label>
                  <select
                    value={statusDraft}
                    onChange={(e) => setStatusDraft(e.target.value)}
                    className="w-full px-3 py-2 bg-[#070B16] border border-slate-800 rounded-lg text-xs text-slate-100"
                  >
                    {['Open', 'Triaging', 'Pending Approval', 'In Progress', 'Resolved', 'Closed'].map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Department</label>
                  <select
                    value={deptDraft}
                    onChange={(e) => setDeptDraft(e.target.value)}
                    className="w-full px-3 py-2 bg-[#070B16] border border-slate-800 rounded-lg text-xs text-slate-100"
                  >
                    {DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Resolution notes</label>
                <textarea
                  rows={3}
                  value={resolutionDraft}
                  onChange={(e) => setResolutionDraft(e.target.value)}
                  placeholder="Document final fix or handoff summary…"
                  className="w-full px-3 py-2 bg-[#070B16] border border-slate-800 rounded-lg text-xs text-slate-100 placeholder:text-slate-500"
                />
              </div>
              <button
                type="submit"
                disabled={busyAction === 'update'}
                className="w-full py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {busyAction === 'update' ? 'Saving…' : 'Save Changes'}
              </button>
            </form>
          )}

          {/* Recommended Resources */}
          <section className="bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-semibold text-white">Matched Specialists</h3>
            <div className="divide-y divide-slate-800/70">
              {recommendedResources.map((emp) => (
                <div key={emp.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-100">{emp.name}</span>
                    <span className="font-mono text-xs text-cyan-300 tabular-nums">
                      {emp.matchScore ?? 0}% fit
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {emp.roleTitle} · {emp.department} · {emp.activeTickets}/{emp.maxCapacity} load
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Knowledge Base Matches */}
          <section className="bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-semibold text-white">Relevant Knowledge Articles</h3>
            {kbMatches.length === 0 ? (
              <p className="text-xs text-slate-400">No closely matching runbooks found.</p>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {kbMatches.map((art) => (
                  <div key={art.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="font-medium text-slate-100">{art.title}</span>
                      <span className="font-mono text-xs text-violet-300 tabular-nums shrink-0">
                        {art.matchScore}%
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">{art.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Mock Gmail & Calendar Events */}
          {integrationEvents.length > 0 && (
            <section className="bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-4">
              <h3 className="font-display text-base font-semibold text-white">
                Google Integration Drafts (Mock)
              </h3>
              <div className="divide-y divide-slate-800/70">
                {integrationEvents.map((ev) => (
                  <div key={ev.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                    <p className="text-xs font-semibold text-cyan-300">
                      {ev.provider === 'gmail_mock' ? 'Gmail Draft' : 'Calendar Proposal'} · {ev.status}
                    </p>
                    <p className="text-sm text-slate-100">{ev.subject}</p>
                    <p className="text-xs text-slate-400">To: {ev.recipient}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Resolution Feedback */}
          <form onSubmit={handleFeedback} className="bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-semibold text-white">Resolution Feedback</h3>
            {problem.feedbackRating ? (
              <div className="space-y-1 text-sm">
                <p className="text-amber-300 font-medium tabular-nums">
                  Rated {problem.feedbackRating}/5
                </p>
                {problem.feedbackComment && (
                  <p className="text-xs text-slate-300">{problem.feedbackComment}</p>
                )}
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setRating(n)}
                      aria-label={`Rate ${n} stars`}
                      className="p-1 cursor-pointer"
                    >
                      <Star
                        className={`w-5 h-5 ${n <= rating ? 'text-amber-400 fill-amber-400' : 'text-slate-600'}`}
                      />
                    </button>
                  ))}
                </div>
                <textarea
                  rows={2}
                  value={feedbackComment}
                  onChange={(e) => setFeedbackComment(e.target.value)}
                  placeholder="Share optional notes on triage quality or turnaround…"
                  className="w-full px-3 py-2 bg-[#070B16] border border-slate-800 rounded-lg text-xs text-slate-100 placeholder:text-slate-500"
                />
                <button
                  type="submit"
                  disabled={busyAction === 'feedback'}
                  className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Submit Feedback
                </button>
              </>
            )}
          </form>
        </aside>
      </div>
    </div>
  );
}
