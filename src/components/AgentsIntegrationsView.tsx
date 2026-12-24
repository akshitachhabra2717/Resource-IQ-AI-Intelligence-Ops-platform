import { useEffect, useState } from 'react';
import { authFetch } from '../lib/firebase.ts';
import {
  formatRelativeTime,
  statusTextClass,
  type AgentRunRecord,
  type IntegrationEvent,
} from '../types.ts';

const AGENT_ROSTER = [
  {
    name: 'Supervisor Agent',
    role: 'Orchestrates all specialist agents and enforces the human-in-the-loop approval gate before any privileged mutation.',
    mode: 'Orchestrator',
  },
  {
    name: 'Classification Agent',
    role: 'Routes department, category, priority, root-cause hypothesis, and solution steps via Gemini Interactions API.',
    mode: 'gemini-helium',
  },
  {
    name: 'Knowledge Retrieval Agent',
    role: 'Ranks enterprise runbooks and detects duplicate historical issues using TF-IDF cosine similarity.',
    mode: 'TF-IDF Cosine',
  },
  {
    name: 'Resource Allocation Agent',
    role: 'Matches required skills against employee directory capabilities, department fit, and live capacity.',
    mode: 'Capacity Scorer',
  },
  {
    name: 'Communication Agent',
    role: 'Prepares Gmail notifications and Google Calendar triage proposals inside mock adapters awaiting approval.',
    mode: 'Mock Adapter',
  },
  {
    name: 'Analytics Agent',
    role: 'Evaluates recurring department issue clusters, open backlogs, and resolution patterns.',
    mode: 'SQL Analytics',
  },
];

export function AgentsView({ onOpenProblem }: { onOpenProblem: (id: number) => void }) {
  const [runs, setRuns] = useState<AgentRunRecord[]>([]);
  const [aiConfigured, setAiConfigured] = useState<boolean>(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const res = await authFetch('/api/agents/runs');
        const data = await res.json();
        if (res.ok) {
          setRuns(data.runs);
          setAiConfigured(Boolean(data.aiConfigured));
        }
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">AI Agent Orchestration</h2>
        <p className="text-sm text-slate-400 mt-1">
          Structured ReAct-style workflow with authorization guardrails. Gemini API status:{' '}
          <strong className={aiConfigured ? 'text-emerald-400' : 'text-amber-300'}>
            {aiConfigured ? 'Connected (server-side)' : 'GEMINI_API_KEY not set — deterministic engines only'}
          </strong>
        </p>
      </div>

      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {AGENT_ROSTER.map((agent) => (
          <div key={agent.name} className="bg-[#0D1426] border border-slate-800/80 rounded-xl p-5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-white">{agent.name}</h3>
              <span className="font-mono text-[11px] text-cyan-300">{agent.mode}</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">{agent.role}</p>
          </div>
        ))}
      </section>

      <section className="bg-[#0D1426] border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800/80">
          <h3 className="font-display text-base font-semibold text-white">Recent Agent Execution Trace</h3>
          <p className="text-xs text-slate-400 mt-0.5">Persisted PostgreSQL audit of ReAct tool calls and decisions</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                <th className="py-3 px-6 font-medium">Agent</th>
                <th className="py-3 px-4 font-medium">Ticket</th>
                <th className="py-3 px-4 font-medium">Outcome</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">Mode</th>
                <th className="py-3 px-6 font-medium text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-sm text-slate-400">Loading traces…</td>
                </tr>
              ) : runs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-sm text-slate-400">
                    No agent runs recorded yet. Submit a problem to trigger the Supervisor Agent.
                  </td>
                </tr>
              ) : (
                runs.map((run) => (
                  <tr key={run.id} className="hover:bg-[#131C33]/60">
                    <td className="py-3.5 px-6 text-xs font-medium text-slate-100 whitespace-nowrap">
                      {run.agentName}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {run.problem ? (
                        <button
                          onClick={() => onOpenProblem(run.problem!.id)}
                          className="font-mono text-xs text-cyan-400 hover:underline cursor-pointer"
                        >
                          {run.problem.ticketKey}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-500">—</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-300 max-w-md truncate">
                      {run.reasoningSummary}
                    </td>
                    <td className={`py-3.5 px-4 text-xs whitespace-nowrap ${statusTextClass(run.status)}`}>
                      {run.status}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                      {run.mode}
                    </td>
                    <td className="py-3.5 px-6 text-xs text-slate-500 text-right whitespace-nowrap tabular-nums">
                      {formatRelativeTime(run.createdAt)}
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

export function IntegrationsView() {
  const [events, setEvents] = useState<IntegrationEvent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const res = await authFetch('/api/integrations');
        const data = await res.json();
        if (res.ok) setEvents(data.events);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Google Workspace Integrations</h2>
        <p className="text-sm text-slate-400 mt-1">
          Transparent adapter status. Gmail and Google Calendar currently run in <strong>Mock Adapter</strong> mode — no live emails or calendar invites are sent until OAuth scopes are connected.
        </p>
      </div>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-white">Gmail Notification Adapter</h3>
            <span className="text-xs font-medium text-amber-300">Mock Adapter</span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Drafts structured triage summaries and logs them only after human approval. Never claims live delivery without verified Gmail OAuth credentials.
          </p>
        </div>

        <div className="bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-white">Google Calendar Adapter</h3>
            <span className="text-xs font-medium text-amber-300">Mock Adapter</span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Proposes cross-department triage meetings for High/Critical issues and stores approved proposals in PostgreSQL pending live Calendar OAuth connection.
          </p>
        </div>
      </section>

      <section className="bg-[#0D1426] border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800/80">
          <h3 className="font-display text-base font-semibold text-white">Drafted & Approved Adapter Events</h3>
        </div>
        <div className="divide-y divide-slate-800/70">
          {loading ? (
            <div className="p-8 text-sm text-slate-400">Loading adapter activity…</div>
          ) : events.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">
              No Gmail or Calendar mock events generated yet.
            </div>
          ) : (
            events.map((ev) => (
              <div key={ev.id} className="p-5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-cyan-300">
                    {ev.provider === 'gmail_mock' ? 'Gmail (Mock)' : 'Google Calendar (Mock)'} · {ev.status}
                  </span>
                  <span className="text-slate-500 tabular-nums">{formatRelativeTime(ev.createdAt)}</span>
                </div>
                <p className="text-sm font-medium text-white">{ev.subject}</p>
                <p className="text-xs text-slate-400">Recipient(s): {ev.recipient}</p>
                {ev.scheduledFor && (
                  <p className="text-xs text-slate-400 font-mono tabular-nums">
                    Proposed slot: {new Date(ev.scheduledFor).toLocaleString()}
                  </p>
                )}
                <p className="text-xs text-slate-300 leading-relaxed pt-1">{ev.body}</p>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
