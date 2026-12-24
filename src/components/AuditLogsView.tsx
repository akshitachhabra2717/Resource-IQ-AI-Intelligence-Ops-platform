import { useEffect, useState, useCallback } from 'react';
import { authFetch } from '../lib/firebase.ts';
import {
  DEPARTMENTS,
  formatRelativeTime,
  type AppUser,
  type AuditLogRecord,
  type UserRole,
} from '../types.ts';

interface ManagedUser {
  id: number;
  email: string;
  name: string;
  role: UserRole;
  department: string;
  createdAt: string;
}

export function AuditLogsView({ currentUser }: { currentUser: AppUser }) {
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canViewUsers = ['admin', 'manager'].includes(currentUser.role);
  const isAdmin = currentUser.role === 'admin';

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const logRes = await authFetch('/api/audit-logs');
      const logData = await logRes.json();
      if (logRes.ok) setLogs(logData.logs);

      if (canViewUsers) {
        const uRes = await authFetch('/api/users');
        const uData = await uRes.json();
        if (uRes.ok) setUsers(uData.users);
      }
    } finally {
      setLoading(false);
    }
  }, [canViewUsers]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateUser = async (userId: number, patch: { role?: UserRole; department?: string }) => {
    setNotice(null);
    setError(null);
    try {
      const res = await authFetch(`/api/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update user.');
      setNotice(`Updated permissions for ${data.user.email}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Audit Log & Access Control</h2>
        <p className="text-sm text-slate-400 mt-1">
          Immutable trail of submissions, AI triage runs, approvals, and role changes stored in PostgreSQL.
        </p>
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

      {canViewUsers && (
        <section className="bg-[#0D1426] border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-800/80">
            <h3 className="font-display text-base font-semibold text-white">
              Workspace Access & Roles
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {isAdmin
                ? 'Admins can update roles and department assignments.'
                : 'Read-only directory. Admin role required to edit permissions.'}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                  <th className="py-3 px-6 font-medium">User</th>
                  <th className="py-3 px-4 font-medium">Email</th>
                  <th className="py-3 px-4 font-medium">Role</th>
                  <th className="py-3 px-6 font-medium">Department</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-6 text-slate-100 font-medium whitespace-nowrap">{u.name}</td>
                    <td className="py-3 px-4 text-xs text-slate-400 whitespace-nowrap">{u.email}</td>
                    <td className="py-3 px-4">
                      {isAdmin ? (
                        <select
                          aria-label={`Role for ${u.email}`}
                          value={u.role}
                          onChange={(e) => updateUser(u.id, { role: e.target.value as UserRole })}
                          className="px-2.5 py-1 bg-[#070B16] border border-slate-800 rounded text-xs text-slate-200"
                        >
                          {['admin', 'manager', 'agent_reviewer', 'employee'].map((r) => (
                            <option key={r} value={r}>{r}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs text-slate-300">{u.role}</span>
                      )}
                    </td>
                    <td className="py-3 px-6">
                      {isAdmin ? (
                        <select
                          aria-label={`Department for ${u.email}`}
                          value={u.department}
                          onChange={(e) => updateUser(u.id, { department: e.target.value })}
                          className="px-2.5 py-1 bg-[#070B16] border border-slate-800 rounded text-xs text-slate-200"
                        >
                          {DEPARTMENTS.map((d) => (
                            <option key={d} value={d}>{d}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs text-slate-300">{u.department}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="bg-[#0D1426] border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800/80">
          <h3 className="font-display text-base font-semibold text-white">Security & Workflow Audit Log</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                <th className="py-3 px-6 font-medium">Actor</th>
                <th className="py-3 px-4 font-medium">Action</th>
                <th className="py-3 px-4 font-medium">Entity</th>
                <th className="py-3 px-4 font-medium">Details</th>
                <th className="py-3 px-6 font-medium text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-sm text-slate-400">Loading audit logs…</td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#131C33]/50">
                    <td className="py-3 px-6 whitespace-nowrap">
                      <p className="text-xs font-medium text-slate-200">{log.actorName}</p>
                      <p className="text-[11px] text-slate-500">{log.actorRole}</p>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-violet-300 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-cyan-400 whitespace-nowrap">
                      {log.entityId}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-300 max-w-md">
                      {log.details}
                    </td>
                    <td className="py-3 px-6 text-xs text-slate-500 text-right whitespace-nowrap tabular-nums">
                      {formatRelativeTime(log.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
