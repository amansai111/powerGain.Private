import { useState, type FormEvent } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ArrowRight, KeyRound, ShieldCheck, UserPlus } from 'lucide-react';
import { auth, googleAuthProvider } from '../lib/firebase';
import type { AuthUser } from '../types/store';
import { apiFetch, setAuthToken } from '../utils/api';
import { STORE_INFO, type ThemeId } from '../utils/theme';
import { BrandLogoImage } from './BrandMark';
import { ThemeSwitcher } from './ThemeSwitcher';

interface AuthGateProps {
  hasClaimedAdmin: boolean;
  theme: ThemeId;
  onThemeChange: (next: ThemeId) => void;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthGate({
  hasClaimedAdmin,
  theme,
  onThemeChange,
  onAuthenticated,
}: AuthGateProps) {
  const [mode, setMode] = useState<'login' | 'claim'>(
    hasClaimedAdmin ? 'login' : 'claim'
  );
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCredentialSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'claim') {
        const res = await apiFetch<{ token: string; user: AuthUser }>(
          '/api/auth/claim-admin',
          {
            method: 'POST',
            body: JSON.stringify({
              username,
              password,
              name: fullName,
              email,
            }),
          }
        );
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else {
        const res = await apiFetch<{ token: string; user: AuthUser }>(
          '/api/auth/login',
          {
            method: 'POST',
            body: JSON.stringify({ username, password }),
          }
        );
        setAuthToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    setError(null);
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await cred.user.getIdToken();
      setAuthToken(idToken);
      const res = await apiFetch<{ user: AuthUser }>('/api/auth/firebase', {
        method: 'POST',
      });
      onAuthenticated(res.user);
    } catch (err) {
      setAuthToken(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Google sign-in could not be completed.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--pg-bg)] text-[var(--pg-text)] flex flex-col items-center justify-center p-4 sm:p-8 gap-4">
      <div className="w-full max-w-4xl flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-[var(--pg-muted)]">
          Theme Preference
        </span>
        <ThemeSwitcher theme={theme} onChange={onThemeChange} compact />
      </div>

      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 border border-[var(--pg-border)] rounded-xl overflow-hidden bg-[var(--pg-surface)] shadow-sm">
        {/* Left Brand Context Column */}
        <div className="lg:col-span-5 p-8 flex flex-col justify-between bg-[var(--pg-sidebar)] border-b lg:border-b-0 lg:border-r border-[var(--pg-border)]">
          <div>
            <div className="flex flex-col items-start gap-4 mb-6">
              <BrandLogoImage className="w-28 h-28" />
              <div>
                <div className="font-display text-xl font-bold tracking-tight text-[var(--pg-text)]">
                  Power<span className="text-[var(--pg-accent-text)]">Gain</span> Supplements Store
                </div>
                <div className="text-xs text-[var(--pg-muted)] mt-1 leading-relaxed">
                  {STORE_INFO.address}
                </div>
              </div>
            </div>

            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--pg-text)] leading-tight [text-wrap:balance]">
              Simple Counter Billing &amp; Store Control
            </h1>
            <p className="mt-2.5 text-sm text-[var(--pg-text-2)] leading-relaxed">
              Manage POS billing, Excel inventory imports, customer dues, and
              supplier restocks from one clean workspace.
            </p>
          </div>

          <div className="mt-8 pt-5 border-t border-[var(--pg-border)] space-y-2 text-xs text-[var(--pg-muted)]">
            <div className="flex items-center justify-between gap-2">
              <span>Developer</span>
              <span className="text-[var(--pg-text)] font-medium">
                {STORE_INFO.creator}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Contact No.</span>
              <span className="font-mono text-[var(--pg-accent-text)] font-semibold">
                {STORE_INFO.contactNumber}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Tax Billing</span>
              <span className="text-[var(--pg-text)] font-medium">
                CGST / SGST &amp; IGST
              </span>
            </div>
          </div>
        </div>

        {/* Right Form Column */}
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center">
          <div className="flex items-center gap-1 p-1 bg-[var(--pg-surface-alt)] rounded-lg border border-[var(--pg-border)] mb-6">
            {!hasClaimedAdmin && (
              <button
                type="button"
                onClick={() => {
                  setMode('claim');
                  setError(null);
                }}
                className={`flex-1 py-2 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 ${
                  mode === 'claim'
                    ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                    : 'text-[var(--pg-muted)] hover:text-[var(--pg-text)]'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                Claim Admin Account
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 py-2 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 ${
                mode === 'login'
                  ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                  : 'text-[var(--pg-muted)] hover:text-[var(--pg-text)]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              Staff / Admin Login
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 px-3.5 py-2.5 rounded-lg bg-[var(--pg-alert-bg)] border border-[var(--pg-alert-border)] text-[var(--pg-alert-text)] text-xs"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleCredentialSubmit} className="space-y-4">
            {mode === 'claim' && !hasClaimedAdmin && (
              <>
                <div className="px-3.5 py-2.5 rounded-lg bg-[var(--pg-accent-soft)] border border-[var(--pg-accent)]/40 text-[var(--pg-text)] text-xs flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-[var(--pg-accent-text)] shrink-0 mt-0.5" />
                  <span>
                    First-run setup: create the primary Store Admin credentials.
                    You can add Staff accounts anytime from Reports &amp; Admin.
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      htmlFor="claim-name"
                      className="block text-xs font-medium text-[var(--pg-text-2)] mb-1.5"
                    >
                      Admin Full Name
                    </label>
                    <input
                      id="claim-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g., Aman Sai"
                      className="w-full px-3 py-2.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-sm text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="claim-email"
                      className="block text-xs font-medium text-[var(--pg-text-2)] mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="claim-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="owner@powergain.in"
                      className="w-full px-3 py-2.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-sm text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label
                htmlFor="auth-username"
                className="block text-xs font-medium text-[var(--pg-text-2)] mb-1.5"
              >
                Username
              </label>
              <input
                id="auth-username"
                type="text"
                required
                minLength={3}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter username"
                autoComplete="username"
                className="w-full px-3 py-2.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-sm text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-[var(--pg-text-2)] mb-1.5"
              >
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                autoComplete={mode === 'claim' ? 'new-password' : 'current-password'}
                className="w-full px-3 py-2.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-sm text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] disabled:opacity-60 text-[var(--pg-accent-fg)] font-semibold text-sm transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {loading
                ? 'Authenticating...'
                : mode === 'claim' && !hasClaimedAdmin
                  ? 'Create Admin & Enter Store'
                  : 'Sign In to Dashboard'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="my-5 flex items-center gap-3 text-xs text-[var(--pg-muted)]">
            <div className="h-px flex-1 bg-[var(--pg-border)]" />
            <span>or</span>
            <div className="h-px flex-1 bg-[var(--pg-border)]" />
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleLogin}
            className="w-full py-2.5 px-4 rounded-lg bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-[var(--pg-text)] text-sm font-medium transition-colors flex items-center justify-center gap-2.5 whitespace-nowrap"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.52-1.14 2.82-2.4 3.68l3.71 2.88c2.17-2 3.71-4.94 3.71-8.8z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.71-2.88c-.98.66-2.23 1.06-3.57 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
            </svg>
            Sign in with Google
          </button>
        </div>
      </div>
    </div>
  );
}
