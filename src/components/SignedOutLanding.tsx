import { useState, type FormEvent } from 'react';
import { ShieldCheck, GitBranch, SearchCheck, BarChart3 } from 'lucide-react';

interface SignedOutLandingProps {
  onSignIn: () => void;
  onRedirectSignIn?: () => void;
  onWorkspaceAuth: (
    mode: 'login' | 'register',
    email: string,
    password: string,
    name?: string,
  ) => Promise<void> | void;
  isSigningIn: boolean;
  notice: string | null;
}

export function SignedOutLanding({
  onSignIn,
  onRedirectSignIn,
  onWorkspaceAuth,
  isSigningIn,
  notice,
}: SignedOutLandingProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleWorkspaceSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting || isSigningIn) return;
    setIsSubmitting(true);
    try {
      await onWorkspaceAuth(mode, email.trim(), password, mode === 'register' ? name.trim() : undefined);
    } finally {
      setIsSubmitting(false);
    }
  };

  const busy = isSubmitting || isSigningIn;

  return (
    <div className="min-h-screen bg-[#070B16] text-slate-100 flex flex-col">
      {/* Clean 3-zone top bar */}
      <header className="w-full border-b border-slate-800/80 px-6 lg:px-10 h-16 flex items-center justify-between gap-8">
        <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
          ResourceIQ
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm text-slate-400">
          <span className="whitespace-nowrap shrink-0">Triage Workflow</span>
          <span className="whitespace-nowrap shrink-0">Approval Governance</span>
          <span className="whitespace-nowrap shrink-0">Knowledge Search</span>
          <span className="whitespace-nowrap shrink-0">Analytics</span>
        </nav>
        <button
          onClick={onSignIn}
          disabled={isSigningIn}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-violet-600 hover:bg-violet-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
        >
          {isSigningIn ? 'Signing in…' : 'Sign In'}
        </button>
      </header>

      {/* Main split hero */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Left: Calm executive positioning + Google auth */}
        <section className="lg:col-span-6 flex flex-col justify-center px-6 sm:px-12 lg:px-16 py-12 lg:py-16">
          <div className="max-w-xl">
            <p className="text-xs font-medium text-cyan-400 tracking-wide mb-4">
              Enterprise Operations · Cross-Department Resolution
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-bold text-white leading-[1.1] text-balance mb-5">
              One Workplace. Every Problem. One Intelligent Solution.
            </h1>
            <p className="text-base text-slate-300 leading-relaxed mb-8 max-w-lg">
              Centralize issues across HR, IT, Engineering, QA, Finance, Design, and Management.
              ResourceIQ classifies incoming problems, detects duplicates, retrieves knowledge-base
              fixes, matches available specialists, and holds every privileged action for human approval.
            </p>

            <div className="flex flex-col sm:flex-row sm:items-center gap-4 mb-6">
              <button
                type="button"
                className="gsi-material-button"
                onClick={onSignIn}
                disabled={isSigningIn}
              >
                <svg
                  className="w-[18px] h-[18px] shrink-0"
                  viewBox="0 0 48 48"
                  aria-hidden="true"
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>{isSigningIn ? 'Connecting…' : 'Sign in with Google'}</span>
              </button>
              <span className="text-xs text-slate-400">
                Role-based workspace access backed by PostgreSQL
              </span>
            </div>

            <div className="mb-6 rounded-xl border border-slate-800/80 bg-[#0D1426]/70 p-5">
              <p className="text-xs font-semibold text-slate-200 mb-1">
                Or use a workspace account
              </p>
              <p className="text-[11px] text-slate-400 mb-4">
                Works on any domain without Google OAuth configuration. New accounts start as employees; the first account becomes the workspace admin.
              </p>
              <form onSubmit={handleWorkspaceSubmit} className="space-y-3">
                {mode === 'register' && (
                  <div>
                    <label htmlFor="workspace-name" className="block text-[11px] font-medium text-slate-300 mb-1">
                      Full name
                    </label>
                    <input
                      id="workspace-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      minLength={2}
                      placeholder="Ananya Verma"
                      className="w-full rounded-lg bg-[#070B16] border border-slate-700 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
                    />
                  </div>
                )}
                <div>
                  <label htmlFor="workspace-email" className="block text-[11px] font-medium text-slate-300 mb-1">
                    Work email
                  </label>
                  <input
                    id="workspace-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    placeholder="you@company.com"
                    className="w-full rounded-lg bg-[#070B16] border border-slate-700 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label htmlFor="workspace-password" className="block text-[11px] font-medium text-slate-300 mb-1">
                    Password
                  </label>
                  <input
                    id="workspace-password"
                    name="password"
                    type="password"
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={8}
                    placeholder="At least 8 characters"
                    className="w-full rounded-lg bg-[#070B16] border border-slate-700 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isSubmitting
                    ? 'Please wait…'
                    : mode === 'login'
                      ? 'Sign in to workspace'
                      : 'Create workspace account'}
                </button>
              </form>
              <button
                type="button"
                onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
                disabled={busy}
                className="mt-3 text-[11px] font-medium text-violet-300 hover:text-violet-200 cursor-pointer disabled:opacity-60"
              >
                {mode === 'login'
                  ? 'Need an account? Create one'
                  : 'Already have an account? Sign in'}
              </button>
            </div>

            {notice && (
              <div
                role="alert"
                className="mb-6 px-4 py-3 rounded-lg bg-rose-950/60 border border-rose-800/70 text-sm text-rose-200 space-y-3"
              >
                <p>{notice}</p>
                {onRedirectSignIn && (
                  <button
                    type="button"
                    onClick={onRedirectSignIn}
                    disabled={isSigningIn}
                    className="px-3.5 py-1.5 rounded-md bg-slate-100 hover:bg-white text-slate-900 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                  >
                    Try Redirect Sign-In instead
                  </button>
                )}
              </div>
            )}

            <div className="pt-8 border-t border-slate-800/80 grid grid-cols-2 gap-x-8 gap-y-5 text-sm">
              <div className="flex items-start gap-3">
                <GitBranch className="w-4 h-4 text-violet-400 mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold text-slate-100">Supervisor Orchestration</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    6 coordinated agents with traceable tool steps
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-cyan-400 mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold text-slate-100">Human Approval Gate</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Zero autonomous assignments or dispatches
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <SearchCheck className="w-4 h-4 text-violet-400 mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold text-slate-100">Duplicate & KB Match</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    TF-IDF cosine ranking across tickets and runbooks
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <BarChart3 className="w-4 h-4 text-cyan-400 mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold text-slate-100">Workload Intelligence</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Skill matching balanced against active capacity
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Right: Architectural visual with measured scrim */}
        <section className="lg:col-span-6 relative min-h-[360px] lg:min-h-full overflow-hidden border-t lg:border-t-0 lg:border-l border-slate-800/80 bg-[#0B1224]">
          <img
            src="/src/assets/images/resourceiq_hero_network_1798105835070.jpg"
            alt="ResourceIQ dark navy enterprise operations architecture"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-80"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#070B16]/90 via-[#070B16]/35 to-transparent" />
          <div className="absolute bottom-8 left-8 right-8">
            <div className="grid grid-cols-3 gap-6 pt-5 border-t border-white/15">
              <div>
                <p className="font-mono text-2xl font-semibold text-white tabular-nums">9</p>
                <p className="text-xs text-slate-300 mt-1">Departments Unified</p>
              </div>
              <div>
                <p className="font-mono text-2xl font-semibold text-white tabular-nums">6</p>
                <p className="text-xs text-slate-300 mt-1">Specialized Agents</p>
              </div>
              <div>
                <p className="font-mono text-2xl font-semibold text-white tabular-nums">100%</p>
                <p className="text-xs text-slate-300 mt-1">Approval-Gated Actions</p>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
