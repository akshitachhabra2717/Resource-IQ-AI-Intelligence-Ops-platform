import { useState, useMemo } from 'react';
import { Search, Plus } from 'lucide-react';
import {
  DEPARTMENTS,
  formatRelativeTime,
  priorityTextClass,
  statusTextClass,
  type ProblemRecord,
} from '../types.ts';

interface ProblemsViewProps {
  problems: ProblemRecord[];
  loading: boolean;
  onOpenProblem: (id: number) => void;
  onNewProblem: () => void;
}

const STATUSES = ['All', 'Open', 'Triaging', 'Pending Approval', 'In Progress', 'Resolved', 'Closed'];
const PRIORITIES = ['All', 'Critical', 'High', 'Medium', 'Low'];

export function ProblemsView({
  problems,
  loading,
  onOpenProblem,
  onNewProblem,
}: ProblemsViewProps) {
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [priorityFilter, setPriorityFilter] = useState('All');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return problems.filter((p) => {
      if (deptFilter !== 'All' && p.department !== deptFilter) return false;
      if (statusFilter !== 'All' && p.status !== statusFilter) return false;
      if (priorityFilter !== 'All' && p.priority !== priorityFilter) return false;
      if (q) {
        return (
          p.title.toLowerCase().includes(q) ||
          p.ticketKey.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [problems, query, deptFilter, statusFilter, priorityFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Department Issues</h2>
          <p className="text-sm text-slate-400 mt-1">
            Filter across all 9 departments, inspect AI classifications, duplicates, and assigned owners.
          </p>
        </div>
        <button
          onClick={onNewProblem}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          Report Problem
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by ticket ID, title, category, or description…"
            className="w-full pl-10 pr-4 py-2 bg-[#0D1426] border border-slate-800 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by department"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-3 py-2 bg-[#0D1426] border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-violet-500"
          >
            <option value="All">All departments</option>
            {DEPARTMENTS.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 bg-[#0D1426] border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-violet-500"
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>{s === 'All' ? 'All statuses' : s}</option>
            ))}
          </select>
          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="px-3 py-2 bg-[#0D1426] border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-violet-500"
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>{p === 'All' ? 'All priorities' : p}</option>
            ))}
          </select>
        </div>
      </div>

      <p className="text-xs text-slate-500 tabular-nums">
        Showing {filtered.length} of {problems.length} reported problems
      </p>

      {/* Dense table */}
      <div className="bg-[#0D1426] border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                <th className="py-3 px-5 font-medium">Ticket</th>
                <th className="py-3 px-4 font-medium">Problem</th>
                <th className="py-3 px-4 font-medium">Department</th>
                <th className="py-3 px-4 font-medium">Priority</th>
                <th className="py-3 px-4 font-medium">Owner</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-5 font-medium text-right">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={7} className="py-4 px-5">
                      <div className="h-5 bg-slate-800/50 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-5 text-center text-sm text-slate-400">
                    No issues match the selected filters.
                  </td>
                </tr>
              ) : (
                filtered.map((prob) => (
                  <tr
                    key={prob.id}
                    onClick={() => onOpenProblem(prob.id)}
                    className="hover:bg-[#131C33] transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 px-5 font-mono text-xs text-cyan-300 whitespace-nowrap tabular-nums">
                      {prob.ticketKey}
                    </td>
                    <td className="py-3.5 px-4 max-w-md">
                      <p className="text-slate-100 font-medium truncate">{prob.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {prob.category}
                        {prob.duplicateSimilarity ? ` · Possible duplicate (${prob.duplicateSimilarity}%)` : ''}
                        {prob.aiSource === 'gemini-helium' ? ' · Gemini triaged' : ''}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-300 whitespace-nowrap">
                      {prob.department}
                    </td>
                    <td className={`py-3.5 px-4 text-xs whitespace-nowrap ${priorityTextClass(prob.priority)}`}>
                      {prob.priority}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-400 whitespace-nowrap">
                      {prob.assignee?.name ?? 'Unassigned'}
                    </td>
                    <td className={`py-3.5 px-4 text-xs whitespace-nowrap ${statusTextClass(prob.status)}`}>
                      {prob.status}
                    </td>
                    <td className="py-3.5 px-5 text-xs text-slate-500 text-right whitespace-nowrap tabular-nums">
                      {formatRelativeTime(prob.updatedAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
