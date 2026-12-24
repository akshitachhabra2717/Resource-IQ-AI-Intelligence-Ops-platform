import { useEffect, useState } from 'react';
import { authFetch } from '../lib/firebase.ts';
import type { EmployeeRecord } from '../types.ts';

export function ResourcesView() {
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const res = await authFetch('/api/resources');
        const data = await res.json();
        if (res.ok) setEmployees(data.employees);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Employee Skills & Workload</h2>
        <p className="text-sm text-slate-400 mt-1">
          Live capacity and domain skills queried by the Resource Allocation Agent when recommending issue owners.
        </p>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 animate-pulse">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-44 rounded-xl bg-[#0D1426] border border-slate-800/80" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {employees.map((emp) => {
            const pct = emp.utilizationPct ?? Math.round((emp.activeTickets / Math.max(1, emp.maxCapacity)) * 100);
            const barColor =
              pct >= 80 ? 'bg-rose-500' : pct >= 60 ? 'bg-amber-400' : 'bg-cyan-500';
            const initials = emp.name
              .split(' ')
              .map((w) => w[0])
              .join('')
              .slice(0, 2)
              .toUpperCase();

            return (
              <div
                key={emp.id}
                className="bg-[#0D1426] border border-slate-800/80 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start gap-3.5">
                  {emp.avatarUrl ? (
                    <img
                      src={emp.avatarUrl}
                      alt={emp.name}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-full object-cover shrink-0 border border-slate-700"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-display text-xs font-semibold text-slate-200 shrink-0">
                      {initials}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-white truncate">{emp.name}</h3>
                    <p className="text-xs text-slate-400 truncate">{emp.roleTitle}</p>
                    <p className="text-xs text-cyan-400 mt-0.5">{emp.department}</p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">Active capacity</span>
                    <span className="font-mono text-slate-200 tabular-nums">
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

                <div className="pt-3 border-t border-slate-800/70 space-y-1">
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {emp.skills.join(' · ')}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    Avg resolution: {emp.avgResolutionHours}h · {emp.email}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
