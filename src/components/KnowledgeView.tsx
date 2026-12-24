import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { Search, Plus, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  DEPARTMENTS,
  type AppUser,
  type Department,
  type KnowledgeArticle,
} from '../types.ts';

interface KnowledgeViewProps {
  currentUser: AppUser;
}

export function KnowledgeView({ currentUser }: KnowledgeViewProps) {
  const [articles, setArticles] = useState<KnowledgeArticle[]>([]);
  const [query, setQuery] = useState('');
  const [department, setDepartment] = useState('All');
  const [selected, setSelected] = useState<KnowledgeArticle | null>(null);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newDept, setNewDept] = useState<Department>('IT');
  const [newCategory, setNewCategory] = useState('');
  const [newSummary, setNewSummary] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newTags, setNewTags] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const canCreate = ['admin', 'manager'].includes(currentUser.role);

  const loadArticles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (department !== 'All') params.set('department', department);
      const res = await authFetch(`/api/knowledge?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to search knowledge base.');
      setArticles(data.articles);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load knowledge base.');
    } finally {
      setLoading(false);
    }
  }, [query, department]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadArticles();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadArticles]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await authFetch('/api/knowledge', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle,
          department: newDept,
          category: newCategory,
          summary: newSummary,
          content: newContent,
          tags: newTags
            .split(',')
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not publish article.');
      setShowCreate(false);
      setNewTitle('');
      setNewCategory('');
      setNewSummary('');
      setNewContent('');
      setNewTags('');
      await loadArticles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create article.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Knowledge Base</h2>
          <p className="text-sm text-slate-400 mt-1">
            Indexed enterprise runbooks ranked with TF-IDF cosine similarity for fast self-service and AI retrieval.
          </p>
        </div>
        {canCreate && (
          <button
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            {showCreate ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {showCreate ? 'Cancel' : 'Publish Article'}
          </button>
        )}
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-[#0D1426] border border-slate-800/80 rounded-xl p-6 space-y-4">
          <h3 className="font-display text-base font-semibold text-white">Publish New Runbook</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <input
              required
              minLength={5}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Article title"
              className="md:col-span-2 px-3.5 py-2 bg-[#070B16] border border-slate-800 rounded-lg text-sm text-slate-100"
            />
            <select
              value={newDept}
              onChange={(e) => setNewDept(e.target.value as Department)}
              className="px-3 py-2 bg-[#070B16] border border-slate-800 rounded-lg text-sm text-slate-100"
            >
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <input
              required
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder="Category (e.g., Access & Network)"
              className="px-3.5 py-2 bg-[#070B16] border border-slate-800 rounded-lg text-sm text-slate-100"
            />
            <input
              value={newTags}
              onChange={(e) => setNewTags(e.target.value)}
              placeholder="Tags (comma separated, e.g., vpn, mfa)"
              className="px-3.5 py-2 bg-[#070B16] border border-slate-800 rounded-lg text-sm text-slate-100"
            />
          </div>
          <input
            required
            minLength={10}
            value={newSummary}
            onChange={(e) => setNewSummary(e.target.value)}
            placeholder="Concise 1-sentence summary"
            className="w-full px-3.5 py-2 bg-[#070B16] border border-slate-800 rounded-lg text-sm text-slate-100"
          />
          <textarea
            required
            minLength={20}
            rows={4}
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder="Step-by-step resolution instructions…"
            className="w-full px-3.5 py-2 bg-[#070B16] border border-slate-800 rounded-lg text-sm text-slate-100"
          />
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold cursor-pointer"
          >
            {saving ? 'Publishing…' : 'Save Article'}
          </button>
        </form>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search runbooks (e.g. VPN MFA, Playwright flaky, payroll cutoff)…"
            className="w-full pl-10 pr-4 py-2 bg-[#0D1426] border border-slate-800 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
          />
        </div>
        <select
          aria-label="Filter knowledge base by department"
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
          className="px-3.5 py-2 bg-[#0D1426] border border-slate-800 rounded-lg text-xs text-slate-200"
        >
          <option value="All">All departments</option>
          {DEPARTMENTS.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-rose-950/50 border border-rose-800/70 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-[#0D1426] border border-slate-800/80 rounded-xl divide-y divide-slate-800/70">
          {loading ? (
            <div className="p-8 text-sm text-slate-400 animate-pulse">Searching runbooks…</div>
          ) : articles.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-400">
              No knowledge articles matched your search query.
            </div>
          ) : (
            articles.map((art) => (
              <button
                key={art.id}
                type="button"
                onClick={() => setSelected(art)}
                className={`w-full text-left p-5 transition-colors cursor-pointer ${
                  selected?.id === art.id ? 'bg-[#131C33]' : 'hover:bg-[#131C33]/60'
                }`}
              >
                <div className="flex items-center justify-between gap-3 text-xs text-slate-400 mb-1">
                  <span>{art.department} · {art.category}</span>
                  {typeof art.relevanceScore === 'number' && art.relevanceScore > 0 ? (
                    <span className="font-mono text-cyan-300 tabular-nums">{art.relevanceScore}% match</span>
                  ) : (
                    <span className="tabular-nums">{art.helpfulCount} helpful</span>
                  )}
                </div>
                <p className="font-semibold text-slate-100 text-sm">{art.title}</p>
                <p className="text-xs text-slate-400 mt-1 line-clamp-2">{art.summary}</p>
              </button>
            ))
          )}
        </div>

        <aside className="lg:col-span-5 bg-[#0D1426] border border-slate-800/80 rounded-xl p-6">
          {selected ? (
            <div className="space-y-4">
              <p className="text-xs text-cyan-400">
                {selected.department} · {selected.category}
              </p>
              <h3 className="font-display text-lg font-bold text-white leading-snug">
                {selected.title}
              </h3>
              <p className="text-sm text-slate-300">{selected.summary}</p>
              <div className="pt-4 border-t border-slate-800/80 text-sm text-slate-200 whitespace-pre-line leading-relaxed">
                {selected.content}
              </div>
              {selected.tags.length > 0 && (
                <p className="pt-4 border-t border-slate-800/80 text-xs text-slate-500">
                  Indexed keywords: {selected.tags.join(', ')}
                </p>
              )}
            </div>
          ) : (
            <div className="py-12 text-center text-sm text-slate-400">
              Select an article to inspect full resolution steps.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
