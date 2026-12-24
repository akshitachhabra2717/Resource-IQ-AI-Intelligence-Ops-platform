import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { ArrowUpRight, AlertCircle } from 'lucide-react';
import {
  formatRelativeTime,
  priorityTextClass,
  statusTextClass,
  type DashboardPayload,
  type NavSection,
} from '../types.ts';

interface DashboardViewProps {
  data: DashboardPayload | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onNavigate: (section: NavSection) => void;
  onOpenProblem: (problemId: number) => void;
}

export function DashboardView({
  data,
  loading,
  error,
  onRetry,
  onNavigate,
  onOpenProblem,
}: DashboardViewProps) {
  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-[#0D1426] border border-slate-800/80" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 h-80 rounded-xl bg-[#0D1426] border border-slate-800/80" />
          <div className="lg:col-span-4 h-80 rounded-xl bg-[#0D1426] border border-slate-800/80" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-8 rounded-xl bg-[#0D1426] border border-slate-800 text-center space-y-3">
        <AlertCircle className="w-6 h-6 text-rose-400 mx-auto" />
        <p className="text-sm text-slate-200">{error || 'Unable to load dashboard metrics.'}</p>
        <button
          onClick={onRetry}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-violet-600 hover:bg-violet-500 text-white cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const { kpis } = data;

  const kpiCards = [
    { label: 'Total Problems', value: kpis.totalProblems, hint: 'Across 9 depts' },
    { label: 'Open Issues', value: kpis.openProblems, hint: 'Active queue', accent: 'text-cyan-300' },
    { label: 'Resolved / Closed', value: kpis.closedProblems, hint: 'Completed', accent: 'text-emerald-400' },
    { label: 'High-Priority Open', value: kpis.highPriorityOpen, hint: 'Needs focus', accent: 'text-amber-300' },
    { label: 'Pending Approvals', value: kpis.pendingApprovals, hint: 'Human gate', accent: 'text-violet-300' },
    { label: 'Avg Resolution', value: `${kpis.avgResolutionHours}h`, hint: 'Mean cycle time' },
  ];

  return (
    <div className="space-y-8">
      {/* Header strip */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Enterprise Operations Overview
          </h2>
          <p className="text-sm text-slate-400 mt-1">
            Cross-department issue volume, workload utilization, recurring patterns, and human-approved triage activity.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-400 whitespace-nowrap">
            {data.aiConfigured ? 'Gemini triage enabled' : 'GEMINI_API_KEY unset'} · Google adapters: mock
          </span>
        </div>
      </div>

      {/* 6 KPI row */}
      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className="bg-[#0D1426] border border-slate-800/80 rounded-xl p-4 flex flex-col justify-between"
          >
            <p className="text-xs text-slate-400 truncate">{card.label}</p>
            <p className={`font-mono text-2xl font-semibold tabular-nums mt-2 ${card.accent ?? 'text-white'}`}>
              {card.value}
            </p>
            <p className="text-xs text-slate-500 mt-1">{card.hint}</p>
          </div>
        ))}
      </section>

      {/* Charts row */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                Department-Wise Problem Distribution
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">Open vs resolved volume per department</p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-violet-500" /> Open
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-cyan-500" /> Resolved
              </span>
            </div>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.departmentDistribution} margin={{ top: 8, right: 8, left: -20, bottom: 20 }}>
                <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="shortName"
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  axisLine={{ stroke: '#1e293b' }}
                  tickLine={false}
                  angle={-20}
                  textAnchor="end"
                  interval={0}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(124, 58, 237, 0.08)' }}
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #334155',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#f8fafc',
                  }}
                />
                <Bar dataKey="open" name="Open" stackId="a" fill="#7c3aed" radius={[0, 0, 0, 0]} />
                <Bar dataKey="resolved" name="Resolved" stackId="a" fill="#06b6d4" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 flex flex-col">
          <div className="mb-5">
            <h3 className="font-display text-base font-semibold text-white">
              Priority Breakdown
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">Total vs unresolved by urgency</p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data.priorityDistribution}
                layout="vertical"
                margin={{ top: 8, right: 16, left: 4, bottom: 8 }}
              >
                <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" horizontal={false} />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  axisLine={{ stroke: '#1e293b' }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="priority"
                  width={62}
                  tick={{ fill: '#cbd5e1', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(6, 182, 212, 0.08)' }}
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #334155',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#f8fafc',
                  }}
                />
                <Bar dataKey="count" name="Total" fill="#334155" radius={[0, 4, 4, 0]} barSize={14} />
                <Bar dataKey="openCount" name="Open" fill="#8b5cf6" radius={[0, 4, 4, 0]} barSize={14} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* High-priority unresolved issues + Resource Allocation Recommendations */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-[#0D1426] border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-800/80 flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                High-Priority Unresolved Issues
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">Active Critical and High severity items</p>
            </div>
            <button
              onClick={() => onNavigate('problems')}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer whitespace-nowrap"
            >
              View all <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                  <th className="py-3 px-6 font-medium">Ticket</th>
                  <th className="py-3 px-4 font-medium">Issue</th>
                  <th className="py-3 px-4 font-medium">Dept</th>
                  <th className="py-3 px-4 font-medium">Priority</th>
                  <th className="py-3 px-6 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {data.highPriorityIssues.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-6 text-center text-sm text-slate-400">
                      No high-priority unresolved issues.
                    </td>
                  </tr>
                ) : (
                  data.highPriorityIssues.map((issue) => (
                    <tr
                      key={issue.id}
                      onClick={() => onOpenProblem(issue.id)}
                      className="hover:bg-[#131C33] transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-6 font-mono text-xs text-cyan-300 whitespace-nowrap tabular-nums">
                        {issue.ticketKey}
                      </td>
                      <td className="py-3.5 px-4 text-slate-100 max-w-xs truncate">
                        {issue.title}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-400 whitespace-nowrap">
                        {issue.department}
                      </td>
                      <td className={`py-3.5 px-4 text-xs whitespace-nowrap ${priorityTextClass(issue.priority)}`}>
                        {issue.priority}
                      </td>
                      <td className={`py-3.5 px-6 text-xs text-right whitespace-nowrap ${statusTextClass(issue.status)}`}>
                        {issue.status}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-5">
          <div>
            <h3 className="font-display text-base font-semibold text-white">
              Resource Allocation Recommendations
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Load balancing suggestions derived from live ticket capacity
            </p>
          </div>
          {data.allocationRecommendations.length === 0 ? (
            <p className="text-sm text-slate-400 py-4">
              All specialists are currently balanced below 80% capacity.
            </p>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {data.allocationRecommendations.map((rec, idx) => (
                <div key={idx} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                  <p className="text-sm font-medium text-slate-100">
                    {rec.fromEmployee} <span className="text-slate-500 font-normal">· {rec.fromDept} ({rec.fromLoad})</span>
                  </p>
                  <p className="text-xs text-slate-300 leading-relaxed">{rec.reason}</p>
                </div>
              ))}
            </div>
          )}

          <div className="pt-4 border-t border-slate-800/80">
            <h4 className="text-xs font-semibold text-slate-300 mb-3">
              Repeated Problem Patterns
            </h4>
            {data.duplicatePairs.length > 0 && (
              <div className="space-y-2 mb-3">
                {data.duplicatePairs.map((dup) => (
                  <button
                    key={dup.id}
                    type="button"
                    onClick={() => onOpenProblem(dup.id)}
                    className="w-full text-left py-2 border-b border-slate-800/50 hover:text-cyan-300 transition-colors cursor-pointer"
                  >
                    <p className="text-xs text-slate-200">
                      <span className="font-mono text-cyan-400">{dup.ticketKey}</span> matches{' '}
                      <span className="font-mono text-violet-300">{dup.matchedTicketKey}</span>{' '}
                      <span className="text-slate-400">· {dup.similarity}% similarity</span>
                    </p>
                    <p className="text-xs text-slate-500 truncate mt-0.5">{dup.title}</p>
                  </button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-400">
              {data.recurringPatterns.map((p) => (
                <span key={p.pattern} className="tabular-nums">
                  {p.pattern} <span className="text-slate-500">({p.occurrences})</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Employee workload & Recent audit */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-semibold text-white">Employee Workload</h3>
              <p className="text-xs text-slate-400 mt-0.5">Active assigned tickets vs max capacity</p>
            </div>
            <button
              onClick={() => onNavigate('resources')}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
            >
              Directory <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-3.5">
            {data.employeeWorkload.slice(0, 6).map((emp) => {
              const pct = emp.utilizationPct ?? Math.round((emp.activeTickets / Math.max(1, emp.maxCapacity)) * 100);
              const barColor =
                pct >= 80 ? 'bg-rose-500' : pct >= 60 ? 'bg-amber-400' : 'bg-cyan-500';
              return (
                <div key={emp.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-200 font-medium">
                      {emp.name}{' '}
                      <span className="text-slate-500 font-normal">· {emp.department}</span>
                    </span>
                    <span className="font-mono text-slate-300 tabular-nums">
                      {emp.activeTickets}/{emp.maxCapacity} ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${barColor}`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-semibold text-white">Recent Audit Activity</h3>
              <p className="text-xs text-slate-400 mt-0.5">Tracked mutations and approvals</p>
            </div>
            <button
              onClick={() => onNavigate('audit')}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
            >
              Full log <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-800/60">
            {data.recentAudits.slice(0, 5).map((log) => (
              <div key={log.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="text-slate-200 font-medium">{log.actorName}</span>
                  <span className="tabular-nums">{formatRelativeTime(log.createdAt)}</span>
                </div>
                <p className="text-xs text-slate-400 mt-1 line-clamp-2">{log.details}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
