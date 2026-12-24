import { useEffect, useState, useCallback } from 'react';
import { Check, X, ShieldCheck } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  formatRelativeTime,
  statusTextClass,
  type AppUser,
  type ApprovalRecord,
} from '../types.ts';

interface ApprovalsViewProps {
  currentUser: AppUser;
  onOpenProblem: (id: number) => void;
  onChanged: () => void;
}

export function ApprovalsView({ currentUser, onOpenProblem, onChanged }: ApprovalsViewProps) {
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [filter, setFilter] = useState<'Pending' | 'Approved' | 'Rejected' | 'All'>('Pending');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canDecide = ['admin', 'manager', 'agent_reviewer'].includes(currentUser.role);

  const loadApprovals = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`/api/approvals?status=${encodeURIComponent(filter)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load approvals.');
      setApprovals(data.approvals);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch approval queue.');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    loadApprovals();
  }, [loadApprovals]);

  const decide = async (id: number, decision: 'Approved' | 'Rejected') => {
    setBusyId(id);
    setNotice(null);
    setError(null);
    try {
      const res = await authFetch(`/api/approvals/${id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not process approval.');
      setNotice(`${decision}: ${data.executionSummary}`);
      await loadApprovals();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Decision request failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Human Approval Workflow</h2>
          <p className="text-sm text-slate-400 mt-1">
            AI agents cannot assign owners, re-route departments, send Gmail notifications, or schedule Calendar meetings without authorized approval here.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#0D1426] border border-slate-800 rounded-lg">
          {(['Pending', 'Approved', 'Rejected', 'All'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                filter === tab
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {!canDecide && (
        <div className="flex items-center gap-2.5 px-4 py-3 rounded-lg bg-[#0D1426] border border-slate-800 text-xs text-slate-300">
          <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
          Signed in as <strong className="text-white">{currentUser.role}</strong>. View-only access to the approval queue; Admin, Manager, or Reviewer permissions are required to authorize actions.
        </div>
      )}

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

      <div className="bg-[#0D1426] border border-slate-800/80 rounded-xl divide-y divide-slate-800/70">
        {loading ? (
          <div className="p-8 text-sm text-slate-400 animate-pulse">Loading approval requests…</div>
        ) : approvals.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-400">
            No {filter.toLowerCase()} approval requests.
          </div>
        ) : (
          approvals.map((apr) => (
            <div key={apr.id} className="p-6 flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div className="space-y-1.5 max-w-3xl">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <span className="font-mono text-violet-300">APR-{apr.id}</span>
                  <span>·</span>
                  <span>{apr.requestedByAgent}</span>
                  <span>·</span>
                  <span className={statusTextClass(apr.status)}>{apr.status}</span>
                  <span>·</span>
                  <span>{formatRelativeTime(apr.createdAt)}</span>
                  {apr.problem && (
                    <>
                      <span>·</span>
                      <button
                        onClick={() => onOpenProblem(apr.problem!.id)}
                        className="font-mono text-cyan-400 hover:underline cursor-pointer"
                      >
                        {apr.problem.ticketKey}
                      </button>
                    </>
                  )}
                </div>
                <h3 className="text-base font-semibold text-white">{apr.title}</h3>
                <p className="text-sm text-slate-300 leading-relaxed">{apr.description}</p>
                {apr.reviewedByName && (
                  <p className="text-xs text-slate-500 pt-1">
                    {apr.status} by {apr.reviewedByName}
                    {apr.reviewedAt ? ` · ${formatRelativeTime(apr.reviewedAt)}` : ''}
                  </p>
                )}
              </div>

              {apr.status === 'Pending' && canDecide && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    disabled={busyId === apr.id}
                    onClick={() => decide(apr.id, 'Approved')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" /> Approve
                  </button>
                  <button
                    disabled={busyId === apr.id}
                    onClick={() => decide(apr.id, 'Rejected')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 hover:bg-rose-900 text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
