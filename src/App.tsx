import { useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  LayoutDashboard,
  PlusCircle,
  Inbox,
  ShieldCheck,
  BookOpen,
  GitBranch,
  Users,
  CalendarClock,
  ScrollText,
  LogOut,
  Menu,
  X,
  Loader2,
} from 'lucide-react';
import {
  auth,
  authFetch,
  signInWithGoogle,
  signInWithGoogleRedirect,
  checkRedirectResult,
  logOut,
} from './lib/firebase.ts';
import {
  clearWorkspaceToken,
  getWorkspaceToken,
  setWorkspaceToken,
} from './lib/workspace-session.ts';
import type {
  AppUser,
  DashboardPayload,
  NavSection,
  ProblemRecord,
} from './types.ts';
import { SignedOutLanding } from './components/SignedOutLanding.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { SubmitProblemView } from './components/SubmitProblemView.tsx';
import { ProblemsView } from './components/ProblemsView.tsx';
import { ProblemDetailView } from './components/ProblemDetailView.tsx';
import { ApprovalsView } from './components/ApprovalsView.tsx';
import { KnowledgeView } from './components/KnowledgeView.tsx';
import { AgentsView, IntegrationsView } from './components/AgentsIntegrationsView.tsx';
import { ResourcesView } from './components/ResourcesView.tsx';
import { AuditLogsView } from './components/AuditLogsView.tsx';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
  { id: 'submit', label: 'Submit Problem', icon: PlusCircle },
  { id: 'problems', label: 'Problems', icon: Inbox },
  { id: 'approvals', label: 'Approvals', icon: ShieldCheck },
  { id: 'knowledge', label: 'Knowledge Base', icon: BookOpen },
  { id: 'agents', label: 'Agents', icon: GitBranch },
  { id: 'resources', label: 'Resources', icon: Users },
  { id: 'integrations', label: 'Integrations', icon: CalendarClock },
  { id: 'audit', label: 'Audit Logs', icon: ScrollText },
];

export default function App() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);

  const [section, setSection] = useState<NavSection>('dashboard');
  const [selectedProblemId, setSelectedProblemId] = useState<number | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const [problems, setProblems] = useState<ProblemRecord[]>([]);
  const [problemsLoading, setProblemsLoading] = useState(false);

  const loadWorkspaceData = useCallback(async () => {
    setDashboardLoading(true);
    setProblemsLoading(true);
    setDashboardError(null);
    try {
      const [dashRes, probRes] = await Promise.all([
        authFetch('/api/dashboard'),
        authFetch('/api/problems'),
      ]);
      const dashJson = await dashRes.json();
      const probJson = await probRes.json();

      if (!dashRes.ok) {
        if (dashRes.status === 401) {
          setCurrentUser(null);
          return;
        }
        throw new Error(dashJson.error || 'Failed to load dashboard.');
      }
      setDashboard(dashJson);
      if (probRes.ok) {
        setProblems(probJson.problems);
      }
    } catch (err) {
      setDashboardError(err instanceof Error ? err.message : 'Unable to connect to ResourceIQ API.');
    } finally {
      setDashboardLoading(false);
      setProblemsLoading(false);
    }
  }, []);

  const syncProfile = useCallback(async () => {
    try {
      const res = await authFetch('/api/me');
      const data = (await res.json().catch(() => ({}))) as {
        user?: AppUser;
        error?: string;
      };
      if (res.status === 401) {
        clearWorkspaceToken();
      }
      if (!res.ok || !data.user) {
        throw new Error(data.error || 'Unable to verify session with server.');
      }
      setCurrentUser(data.user);
      setAuthNotice(null);
      await loadWorkspaceData();
    } catch (err) {
      console.error('Profile sync error:', err);
      setCurrentUser(null);
      const detail = err instanceof Error ? err.message : '';
      setAuthNotice(
        detail
          ? `Could not complete workspace sign-in: ${detail}`
          : 'Could not complete workspace sign-in. Please try again.',
      );
    }
  }, [loadWorkspaceData]);

  const [showRedirectFallback, setShowRedirectFallback] = useState(false);

  const formatAuthError = useCallback((err: unknown): string => {
    const code = (err as { code?: string })?.code ?? '';
    const message = (err as { message?: string })?.message ?? '';
    switch (code) {
      case 'auth/popup-blocked':
        setShowRedirectFallback(true);
        return 'Your browser blocked the Google sign-in pop-up. Allow pop-ups for this site, open the preview in a new browser tab, or use Redirect Sign-In below (code: auth/popup-blocked).';
      case 'auth/popup-closed-by-user':
        setShowRedirectFallback(true);
        return 'The Google sign-in pop-up closed before finishing. If it closed automatically in the embedded preview, open the app in a new browser tab or try Redirect Sign-In below (code: auth/popup-closed-by-user).';
      case 'auth/cancelled-popup-request':
        return 'A previous sign-in window was already open. Wait a moment and click Sign in with Google once (code: auth/cancelled-popup-request).';
      case 'auth/unauthorized-domain':
        return `This domain (${window.location.hostname}) is not authorized for Google Sign-In in Firebase Authentication. Add it under Firebase Console → Authentication → Settings → Authorized domains (code: auth/unauthorized-domain).`;
      case 'auth/operation-not-allowed':
        return 'Google Sign-In is not enabled in this Firebase project yet. Enable the Google provider in Firebase Console → Authentication → Sign-in method (code: auth/operation-not-allowed).';
      case 'auth/network-request-failed':
        return 'Network request failed while contacting Google Sign-In. Check your connection or browser privacy extensions (code: auth/network-request-failed).';
      default:
        setShowRedirectFallback(true);
        return `Google Sign-In failed${code ? ` (${code})` : ''}${message ? `: ${message}` : '. Please allow pop-ups or open the app in a new tab and try again.'}`;
    }
  }, []);

  useEffect(() => {
    checkRedirectResult().catch((err: unknown) => {
      const code = (err as { code?: string })?.code ?? '';
      if (code) {
        console.error('Redirect Sign-In failed:', err);
        setAuthNotice(formatAuthError(err));
      }
    });

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser || getWorkspaceToken()) {
        await syncProfile();
      } else {
        setCurrentUser(null);
      }
      setIsCheckingAuth(false);
    });
    return unsubscribe;
  }, [syncProfile, formatAuthError]);

  const handleLogin = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    setShowRedirectFallback(false);
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error('Google Sign-In failed:', err);
      setAuthNotice(formatAuthError(err));
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleRedirectLogin = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      await signInWithGoogleRedirect();
    } catch (err) {
      console.error('Google Redirect Sign-In failed:', err);
      setAuthNotice(formatAuthError(err));
      setIsSigningIn(false);
    }
  };

  const handleWorkspaceAuth = async (
    mode: 'login' | 'register',
    email: string,
    password: string,
    name?: string,
  ) => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const res = await fetch(
        mode === 'register' ? '/api/auth/register' : '/api/auth/login',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, ...(name ? { name } : {}) }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.token) {
        throw new Error(data.error || 'Unable to sign in. Please try again.');
      }
      setWorkspaceToken(data.token);
      await syncProfile();
    } catch (err) {
      console.error('Workspace sign-in failed:', err);
      setAuthNotice(
        err instanceof Error ? err.message : 'Unable to sign in. Please try again.',
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleLogout = async () => {
    clearWorkspaceToken();
    await logOut();
    setCurrentUser(null);
    setDashboard(null);
    setProblems([]);
    setSelectedProblemId(null);
    setSection('dashboard');
  };

  const navigate = (target: NavSection) => {
    setSelectedProblemId(null);
    setSection(target);
    setMobileNavOpen(false);
  };

  const openProblem = (id: number) => {
    setSelectedProblemId(id);
    setSection('problems');
    setMobileNavOpen(false);
  };

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-[#070B16] flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-slate-300">
          <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
          <span>Loading ResourceIQ…</span>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <SignedOutLanding
        onSignIn={handleLogin}
        onRedirectSignIn={showRedirectFallback ? handleRedirectLogin : undefined}
        onWorkspaceAuth={handleWorkspaceAuth}
        isSigningIn={isSigningIn}
        notice={authNotice}
      />
    );
  }

  const pendingApprovals = dashboard?.kpis.pendingApprovals ?? 0;
  const activeLabel = selectedProblemId
    ? `Issue Detail`
    : NAV_ITEMS.find((i) => i.id === section)?.label ?? 'Overview';

  return (
    <div className="min-h-screen bg-[#070B16] text-slate-100 flex">
      {/* Mobile drawer overlay */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-60 shrink-0 bg-[#0D1426] border-r border-slate-800/80 flex flex-col justify-between transition-transform duration-200 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex flex-col overflow-y-auto">
          <div className="h-16 px-6 flex items-center justify-between border-b border-slate-800/80">
            <button
              onClick={() => navigate('dashboard')}
              className="font-display text-lg font-bold tracking-tight text-white cursor-pointer whitespace-nowrap"
            >
              ResourceIQ
            </button>
            <button
              onClick={() => setMobileNavOpen(false)}
              className="lg:hidden p-1 text-slate-400 hover:text-white cursor-pointer"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="p-3 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = section === item.id && !(item.id === 'problems' && false);
              return (
                <button
                  key={item.id}
                  onClick={() => navigate(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-violet-600/20 text-white border border-violet-500/30'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-violet-300' : 'text-slate-500'}`} />
                    {item.label}
                  </span>
                  {item.id === 'approvals' && pendingApprovals > 0 && (
                    <span className="font-mono text-[11px] text-amber-300 tabular-nums">
                      {pendingApprovals}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Account footer */}
        <div className="p-4 border-t border-slate-800/80 space-y-3">
          <div className="flex items-center gap-3 min-w-0">
            {currentUser.avatarUrl ? (
              <img
                src={currentUser.avatarUrl}
                alt={currentUser.name}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover shrink-0 border border-slate-700"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-violet-600/30 border border-violet-500/40 flex items-center justify-center text-xs font-semibold text-violet-200 shrink-0">
                {currentUser.name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-100 truncate">{currentUser.name}</p>
              <p className="text-[11px] text-slate-400 truncate">
                {currentUser.role} · {currentUser.department}
              </p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-slate-800 hover:bg-slate-800/70 text-xs font-medium text-slate-300 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-[#070B16]/90 backdrop-blur border-b border-slate-800/80 px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-400 hover:text-white cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-500 hidden sm:inline">ResourceIQ</span>
              <span className="text-slate-600 hidden sm:inline">/</span>
              <span className="font-display font-semibold text-slate-100 truncate">
                {activeLabel}
              </span>
            </div>
          </div>

          <button
            onClick={() => navigate('submit')}
            className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Report Problem
          </button>
        </header>

        <main className="flex-1 px-4 sm:px-8 py-8 max-w-[1440px] w-full mx-auto">
          {section === 'dashboard' && (
            <DashboardView
              data={dashboard}
              loading={dashboardLoading}
              error={dashboardError}
              onRetry={loadWorkspaceData}
              onNavigate={navigate}
              onOpenProblem={openProblem}
            />
          )}

          {section === 'submit' && (
            <SubmitProblemView
              defaultDepartment={currentUser.department}
              onCreated={() => loadWorkspaceData()}
              onOpenProblem={openProblem}
            />
          )}

          {section === 'problems' && selectedProblemId === null && (
            <ProblemsView
              problems={problems}
              loading={problemsLoading}
              onOpenProblem={openProblem}
              onNewProblem={() => navigate('submit')}
            />
          )}

          {section === 'problems' && selectedProblemId !== null && (
            <ProblemDetailView
              problemId={selectedProblemId}
              currentUser={currentUser}
              onBack={() => setSelectedProblemId(null)}
              onOpenProblem={openProblem}
              onChanged={loadWorkspaceData}
            />
          )}

          {section === 'approvals' && (
            <ApprovalsView
              currentUser={currentUser}
              onOpenProblem={openProblem}
              onChanged={loadWorkspaceData}
            />
          )}

          {section === 'knowledge' && <KnowledgeView currentUser={currentUser} />}

          {section === 'agents' && <AgentsView onOpenProblem={openProblem} />}

          {section === 'resources' && <ResourcesView />}

          {section === 'integrations' && <IntegrationsView />}

          {section === 'audit' && <AuditLogsView currentUser={currentUser} />}
        </main>
      </div>
    </div>
  );
}
