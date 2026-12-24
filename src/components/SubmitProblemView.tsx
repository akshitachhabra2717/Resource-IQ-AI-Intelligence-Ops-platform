import { useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { DEPARTMENTS, type Department, type ProblemRecord } from '../types.ts';
import { authFetch } from '../lib/firebase.ts';

interface PipelineSummary {
  aiStatus: 'completed' | 'ai_unavailable' | 'ai_error';
  aiError?: string;
  classification: {
    department: string;
    category: string;
    priority: string;
    confidence: number;
    summary: string;
    recommendedSolution: string;
  } | null;
  duplicates: Array<{ ticketKey: string; title: string; similarity: number }>;
  kbMatches: Array<{ title: string; department: string; score: number }>;
  recommendedResources: Array<{ name: string; department: string; matchScore: number }>;
  createdApprovalIds: number[];
  mockEventsCreated: number;
}

interface SubmitProblemViewProps {
  defaultDepartment: string;
  onCreated: (problem: ProblemRecord) => void;
  onOpenProblem: (problemId: number) => void;
}

const SAMPLE_TEMPLATES = [
  {
    label: 'IT · VPN & MFA',
    department: 'IT' as Department,
    priority: 'High' as const,
    title: 'Corporate VPN disconnecting repeatedly during Okta MFA verification',
    description:
      'After updating macOS this morning, my WireGuard VPN tunnel disconnects every 15 minutes and Okta Verify keeps prompting for re-authentication during database queries.',
  },
  {
    label: 'HR · Payroll',
    department: 'HR' as Department,
    priority: 'High' as const,
    title: 'Bonus adjustment missing from monthly direct deposit slip',
    description:
      'My approved Q4 performance bonus adjustment is missing from the payroll portal slip generated today. Manager approval was submitted before the 25th cutoff.',
  },
  {
    label: 'QA · Staging Bug',
    department: 'Testing / QA' as Department,
    priority: 'Medium' as const,
    title: 'Playwright regression test failing on checkout webhook timeout',
    description:
      'Staging end-to-end tests are intermittently timing out waiting for the payment confirmation webhook callback on shard 2 during parallel nightly runs.',
  },
];

export function SubmitProblemView({
  defaultDepartment,
  onCreated,
  onOpenProblem,
}: SubmitProblemViewProps) {
  const validDept = (DEPARTMENTS as readonly string[]).includes(defaultDepartment)
    ? (defaultDepartment as Department)
    : 'IT';

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [department, setDepartment] = useState<Department>(validDept);
  const [priority, setPriority] = useState<'Low' | 'Medium' | 'High' | 'Critical'>('Medium');
  const [runAiTriage, setRunAiTriage] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    problem: ProblemRecord;
    pipeline: PipelineSummary | null;
  } | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await authFetch('/api/problems', {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          department,
          priority,
          runAiTriage,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit problem.');
      }
      setResult({ problem: data.problem, pipeline: data.pipeline });
      onCreated(data.problem);
      setTitle('');
      setDescription('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-800/80">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Report an Enterprise Problem</h2>
          <p className="text-sm text-slate-400 mt-1">
            Submit an issue across any department. The Supervisor Agent will classify, scan for duplicates, search runbooks, and queue approval-gated actions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {SAMPLE_TEMPLATES.map((tpl) => (
            <button
              key={tpl.label}
              type="button"
              onClick={() => {
                setDepartment(tpl.department);
                setPriority(tpl.priority);
                setTitle(tpl.title);
                setDescription(tpl.description);
                setResult(null);
              }}
              className="px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-[#131C33] hover:bg-slate-800 border border-slate-800 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              Load: {tpl.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form onSubmit={handleSubmit} className="lg:col-span-7 space-y-6">
          <div>
            <label htmlFor="prob-title" className="block text-sm font-medium text-slate-200 mb-2">
              Problem title
            </label>
            <input
              id="prob-title"
              type="text"
              required
              minLength={5}
              maxLength={180}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Summarize the issue in one clear sentence"
              className="w-full px-4 py-2.5 bg-[#0D1426] border border-slate-800 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-500 transition-colors"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="prob-dept" className="block text-sm font-medium text-slate-200 mb-2">
                Department
              </label>
              <select
                id="prob-dept"
                value={department}
                onChange={(e) => setDepartment(e.target.value as Department)}
                className="w-full px-3.5 py-2.5 bg-[#0D1426] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-violet-500"
              >
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="prob-priority" className="block text-sm font-medium text-slate-200 mb-2">
                Initial urgency
              </label>
              <select
                id="prob-priority"
                value={priority}
                onChange={(e) =>
                  setPriority(e.target.value as 'Low' | 'Medium' | 'High' | 'Critical')
                }
                className="w-full px-3.5 py-2.5 bg-[#0D1426] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-violet-500"
              >
                <option value="Low">Low</option>
                <option value="Medium">Medium</option>
                <option value="High">High</option>
                <option value="Critical">Critical</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="prob-desc" className="block text-sm font-medium text-slate-200 mb-2">
              Detailed description & impact
            </label>
            <textarea
              id="prob-desc"
              required
              minLength={15}
              rows={6}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Include systems affected, steps to reproduce, blocked teams, or deadlines…"
              className="w-full px-4 py-3 bg-[#0D1426] border border-slate-800 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-500 transition-colors leading-relaxed"
            />
          </div>

          <label className="flex items-start gap-3 p-4 rounded-lg bg-[#0D1426] border border-slate-800/80 cursor-pointer">
            <input
              type="checkbox"
              checked={runAiTriage}
              onChange={(e) => setRunAiTriage(e.target.checked)}
              className="mt-1 accent-violet-500"
            />
            <div>
              <p className="text-sm font-medium text-slate-100">
                Run multi-agent triage immediately after submission
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                Invokes Classification (Gemini), Knowledge Retrieval & Duplicate Scan (TF-IDF), Resource Matching, and Communication Draft (Mock Adapter). No action executes without human approval.
              </p>
            </div>
          </label>

          {error && (
            <div role="alert" className="px-4 py-3 rounded-lg bg-rose-950/60 border border-rose-800/70 text-sm text-rose-200">
              {error}
            </div>
          )}

          <div className="flex items-center gap-4">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Submitting & Triaging…
                </>
              ) : (
                <>
                  Submit Problem
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </form>

        {/* Right: What happens / Triage result */}
        <aside className="lg:col-span-5 bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-5">
          {!result ? (
            <>
              <h3 className="font-display text-base font-semibold text-white">
                How triage works
              </h3>
              <ol className="space-y-4 text-sm text-slate-300">
                <li className="pb-3 border-b border-slate-800/70">
                  <p className="font-medium text-slate-100">01. Knowledge & Duplicate Scan</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Computes TF-IDF cosine similarity against indexed runbooks and historical tickets to catch duplicates before assignment.
                  </p>
                </li>
                <li className="pb-3 border-b border-slate-800/70">
                  <p className="font-medium text-slate-100">02. AI Classification Agent</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Calls the server-side Gemini API for department routing, severity, root-cause hypothesis, and resolution steps.
                  </p>
                </li>
                <li className="pb-3 border-b border-slate-800/70">
                  <p className="font-medium text-slate-100">03. Skill & Workload Matching</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Ranks specialists by department fit, overlapping skills, and remaining active capacity.
                  </p>
                </li>
                <li>
                  <p className="font-medium text-slate-100">04. Human Approval Gate</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Queues assignment, re-routing, Gmail drafts, and Calendar invites for manager authorization before anything changes.
                  </p>
                </li>
              </ol>
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-mono text-xs text-cyan-400">{result.problem.ticketKey}</p>
                  <h3 className="font-display text-base font-semibold text-white">
                    Submitted & Queued for Review
                  </h3>
                </div>
              </div>

              {result.pipeline && result.pipeline.aiStatus !== 'completed' && (
                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-950/40 border border-amber-800/60 text-xs text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{result.pipeline.aiError || 'AI classification was unavailable.'}</span>
                </div>
              )}

              {result.pipeline?.classification && (
                <div className="space-y-1.5 text-sm border-t border-slate-800/80 pt-4">
                  <p className="text-xs text-slate-400">
                    Gemini Classification · {result.pipeline.classification.department} ·{' '}
                    {result.pipeline.classification.priority} ·{' '}
                    {result.pipeline.classification.confidence}% confidence
                  </p>
                  <p className="text-slate-200">{result.pipeline.classification.summary}</p>
                </div>
              )}

              {result.pipeline && (
                <div className="grid grid-cols-2 gap-3 border-t border-slate-800/80 pt-4 text-xs">
                  <div>
                    <p className="text-slate-400">Duplicate Candidates</p>
                    <p className="font-mono text-lg text-white tabular-nums mt-0.5">
                      {result.pipeline.duplicates.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">KB Articles Matched</p>
                    <p className="font-mono text-lg text-white tabular-nums mt-0.5">
                      {result.pipeline.kbMatches.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Pending Approvals</p>
                    <p className="font-mono text-lg text-amber-300 tabular-nums mt-0.5">
                      {result.pipeline.createdApprovalIds.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Mock Adapter Drafts</p>
                    <p className="font-mono text-lg text-cyan-300 tabular-nums mt-0.5">
                      {result.pipeline.mockEventsCreated}
                    </p>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => onOpenProblem(result.problem.id)}
                className="w-full py-2.5 px-4 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Inspect {result.problem.ticketKey} & Agent Trace
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
