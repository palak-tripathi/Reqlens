import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  FileCheck2,
  GitCompare,
  Loader2,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { apiClient, ApiClientError } from '../lib/apiClient';
import authPrismImg from '../assets/images/auth_reqlens_prism_1795709684554.jpg';
import { sanitizePlainText } from '../utils/sanitize';
import type { AppRoute } from './Navbar';
import { ReqLensLogo } from './ReqLensLogo';

interface AuthScreenProps {
  initialMode: 'login' | 'signup' | 'forgot' | 'reset';
  onNavigate: (next: AppRoute) => void;
}

export function AuthScreen({ initialMode, onNavigate }: AuthScreenProps) {
  const { login, signup, loginWithGoogle, googleEnabled } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot' | 'reset'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberSession, setRememberSession] = useState(true);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [fieldsUnlocked, setFieldsUnlocked] = useState(false);

  const resetCredentialInputs = () => {
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setDisplayName('');
    setResetToken('');
    setNewPassword('');
    setShowPassword(false);
  };

  useEffect(() => {
    setMode(initialMode);
    resetCredentialInputs();
    setFieldsUnlocked(false);
    setError(null);
    setNotice(null);
  }, [initialMode]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);

    try {
      const cleanEmail = sanitizePlainText(email, 254).toLowerCase();
      if (mode === 'login') {
        await login(cleanEmail, password);
        onNavigate({ view: 'dashboard' });
      } else if (mode === 'signup') {
        const cleanName = sanitizePlainText(displayName, 80);
        if (cleanName.length < 2) {
          throw new Error('Please enter your full name (at least 2 characters).');
        }
        if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
          throw new Error('Password must be at least 8 characters and include both a letter and a number.');
        }
        if (password !== confirmPassword) {
          throw new Error('Passwords do not match. Please verify both password fields.');
        }
        await signup(cleanEmail, password, cleanName);
        onNavigate({ view: 'dashboard' });
      } else if (mode === 'forgot') {
        const res = await apiClient.forgotPassword(cleanEmail);
        setNotice(res.message);
      } else if (mode === 'reset') {
        if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
          throw new Error('New password must be at least 8 characters and include both a letter and a number.');
        }
        const res = await apiClient.resetPassword({
          token: sanitizePlainText(resetToken, 256),
          newPassword,
        });
        setNotice(res.message);
        setMode('login');
      }
    } catch (err) {
      if (err instanceof ApiClientError || err instanceof Error) {
        setError(err.message);
      } else {
        setError('Authentication failed. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleAuth = async () => {
    setError(null);
    setNotice(null);
    setGoogleLoading(true);
    try {
      await loginWithGoogle(rememberSession);
      onNavigate({ view: 'dashboard' });
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('Google sign-in popup was closed before completing authentication.');
      } else if (code === 'auth/popup-blocked') {
        setError(
          'Your browser blocked the Google sign-in popup. Allow popups for this site or open the app in a new tab.',
        );
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setError(
          `Google Sign-In is not authorized for "${host}" yet. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains, or sign in with Email & Password below.`,
        );
      } else if (code === 'auth/operation-not-allowed') {
        setError(
          'Google Sign-In is disabled in Firebase Console. Enable Google under Authentication → Sign-in method.',
        );
      } else if (code === 'auth/network-request-failed') {
        setError('Network error contacting Google Sign-In. Please check your connection or use Email & Password.');
      } else if (err instanceof ApiClientError || err instanceof Error) {
        setError(err.message);
      } else {
        setError('Unable to complete Google Sign-In. Please try again.');
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#F4F7FB] dark:bg-[#090D16] text-[#0F172A] dark:text-[#F1F5F9] grid grid-cols-1 lg:grid-cols-12">
      {/* Subtle Ambient Backdrop Lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 -left-24 h-[380px] w-[380px] rounded-full bg-[#E0E7FF]/75 dark:bg-[#6366F1]/18 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 right-12 h-[420px] w-[420px] rounded-full bg-[#E0F2FE]/85 dark:bg-[#38BDF8]/12 blur-3xl"
      />

      {/* Mobile Compact Brand Bar (keeps Sign In / Google form immediately visible above the fold) */}
      <div className="relative z-10 flex lg:hidden items-center justify-between gap-4 border-b border-[var(--border-hairline)] bg-[#FFFFFF]/90 dark:bg-[#0E1422]/92 backdrop-blur-xl px-4 py-3.5 pt-safe">
        <div className="inline-flex items-center gap-2.5 text-left">
          <ReqLensLogo variant="tile" size="xs" />
          <div>
            <span className="font-display text-base font-extrabold tracking-tight block leading-none">
              ReqLens
            </span>
            <span className="text-[11px] font-medium text-[#4F46E5] dark:text-[#38BDF8]">
              Requirements Intelligence
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="btn-3d-secondary flex h-10 w-10 items-center justify-center rounded-xl shrink-0 cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4 text-[#38BDF8]" /> : <Moon className="h-4 w-4 text-[#4F46E5]" />}
        </button>
      </div>

      {/* Left Brand & Sculpted Visual Showcase (Desktop first, below form on mobile) */}
      <div className="relative z-10 order-2 lg:order-1 lg:col-span-6 flex flex-col justify-between border-t lg:border-t-0 lg:border-r border-[var(--border-hairline)] bg-[#FFFFFF]/88 dark:bg-[#0E1422]/90 backdrop-blur-xl p-5 sm:p-10 lg:p-14">
        <div className="hidden lg:flex items-center justify-between gap-4">
          <div className="inline-flex items-center gap-3 text-left">
            <ReqLensLogo variant="tile" size="sm" />
            <div>
              <span className="font-display text-lg font-extrabold tracking-tight block leading-none">
                ReqLens
              </span>
              <span className="text-[11px] font-medium text-[#4F46E5] dark:text-[#38BDF8]">
                Requirements Intelligence
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="btn-3d-secondary flex h-9 w-9 items-center justify-center rounded-xl shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4 text-[#38BDF8]" /> : <Moon className="h-4 w-4 text-[#4F46E5]" />}
          </button>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="my-4 lg:my-8 space-y-5 lg:space-y-6"
        >
          <div className="surface-clay relative overflow-hidden rounded-3xl p-2 sm:p-2.5 max-w-[500px] mx-auto lg:mx-0">
            <div className="relative overflow-hidden rounded-2xl aspect-[4/3] bg-[#090D16]">
              {!imgFailed ? (
                <img
                  src={authPrismImg}
                  alt="ReqLens optical lens refracting specification layers"
                  loading="eager"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="h-full w-full object-cover transition-transform duration-500 hover:scale-[1.02]"
                />
              ) : (
                <div className="h-full w-full bg-gradient-to-br from-[#1B2640] via-[#131B2E] to-[#090D16] flex flex-col items-center justify-center gap-3 p-8 text-center text-[#E0E7FF]">
                  <ReqLensLogo size="lg" />
                  <p className="font-display text-lg font-bold">
                    ReqLens Traceability Workspace
                  </p>
                </div>
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090D16]/45 via-transparent to-transparent"
              />
            </div>
          </div>

          <div className="max-w-lg space-y-3">
            <h1 className="font-display text-xl sm:text-3xl font-extrabold tracking-tight [text-wrap:balance]">
              Turn Conversations Into Verified Requirements.
            </h1>
            <p className="text-sm sm:text-base leading-relaxed text-[#475569] dark:text-[#94A3B8]">
              Analyze stakeholder transcripts and voice recordings to uncover atomic requirements,
              cross-statement conflicts, missing gaps, and clean Word specifications.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-xl">
            {[
              {
                icon: FileCheck2,
                title: 'Line Traceability',
                desc: 'Every requirement anchored to L1–LN.',
              },
              {
                icon: GitCompare,
                title: 'Conflict & Gaps',
                desc: 'Flags contradictions before build.',
              },
              {
                icon: ShieldCheck,
                title: 'Verified Export',
                desc: 'Instant .docx & JSON delivery.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="surface-clay rounded-2xl p-3.5 space-y-1.5">
                  <div className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#E0E7FF] dark:bg-[#1B2640] text-[#4F46E5] dark:text-[#38BDF8]">
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <p className="font-display text-xs font-bold">{item.title}</p>
                  <p className="text-[11px] leading-snug text-[#475569] dark:text-[#94A3B8]">
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </motion.div>

        <div className="text-xs text-[#475569] dark:text-[#94A3B8]">
          Encrypted session workspace · Role-verified access · Personal API &amp; DOCX export
        </div>
      </div>

      {/* Right Glass + Clay Authentication Card */}
      <div className="relative z-10 order-1 lg:order-2 lg:col-span-6 flex items-center justify-center px-4 py-6 sm:px-6 sm:py-14">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
          className="surface-glass w-full max-w-[452px] rounded-3xl p-5 sm:p-8"
        >
          {(mode === 'login' || mode === 'signup') && (
            <div className="surface-neu mb-5 sm:mb-6 grid grid-cols-2 gap-1.5 rounded-2xl p-1.5">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  resetCredentialInputs();
                  setError(null);
                  setNotice(null);
                }}
                className={`rounded-xl py-2.5 text-sm font-semibold transition-all cursor-pointer ${
                  mode === 'login'
                    ? 'surface-clay text-[#0F172A] dark:text-[#F1F5F9] border border-[#4F46E5]/30 dark:border-[#38BDF8]/35'
                    : 'text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  resetCredentialInputs();
                  setError(null);
                  setNotice(null);
                }}
                className={`rounded-xl py-2.5 text-sm font-semibold transition-all cursor-pointer ${
                  mode === 'signup'
                    ? 'surface-clay text-[#0F172A] dark:text-[#F1F5F9] border border-[#4F46E5]/30 dark:border-[#38BDF8]/35'
                    : 'text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          <div className="mb-6">
            <h2 className="font-display text-2xl font-extrabold tracking-tight">
              {mode === 'login' && 'Welcome back'}
              {mode === 'signup' && 'Create your workspace'}
              {mode === 'forgot' && 'Reset your password'}
              {mode === 'reset' && 'Set a new password'}
            </h2>
            <p className="mt-1.5 text-sm text-[#475569] dark:text-[#94A3B8]">
              {mode === 'login' && 'Sign in with your ReqLens credentials.'}
              {mode === 'signup' && 'Start organizing transcripts and requirements in seconds.'}
              {mode === 'forgot' && 'Request a one-time password reset token.'}
              {mode === 'reset' && 'Enter your reset token and choose a new password.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-2xl border border-[#F43F5E]/40 bg-[#FFE4E6]/85 dark:bg-[#3B1D2A]/85 p-3.5 text-sm"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#BE123C] dark:text-[#FDA4AF]" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mb-5 flex items-start gap-2.5 rounded-2xl border border-[#10B981]/35 bg-[#D1FAE5]/80 dark:bg-[#11302A]/85 p-3.5 text-sm"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#059669] dark:text-[#34D399]" />
              <span>{notice}</span>
            </div>
          )}

          {(mode === 'login' || mode === 'signup') && googleEnabled && (
            <div className="mb-5">
              <button
                type="button"
                disabled={googleLoading || loading}
                onClick={() => void handleGoogleAuth()}
                className="btn-3d-secondary w-full inline-flex items-center justify-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-semibold disabled:opacity-60 cursor-pointer"
              >
                {googleLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.3 0 6.08-1.09 8.11-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.23 1.18-3.25 0-6.01-2.19-7-5.14H1.01v3.14C3.03 21.18 7.19 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5 14.03c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.17H1.01A11.98 11.98 0 0 0 0 11.67c0 1.94.46 3.77 1.01 5.5l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.19 0 3.03 2.82 1.01 6.83l3.99 3.14c.99-2.95 3.75-5.22 7-5.22Z"
                    />
                  </svg>
                )}
                <span>{googleLoading ? 'Signing in with Google...' : 'Continue with Google'}</span>
              </button>

              <div className="relative flex items-center justify-center my-5">
                <span className="h-px w-full bg-[var(--border-hairline)]" />
                <span className="px-3 text-xs font-medium text-[#475569] dark:text-[#94A3B8] shrink-0">
                  or continue with email
                </span>
                <span className="h-px w-full bg-[var(--border-hairline)]" />
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} autoComplete="off" className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="block text-sm font-semibold mb-1.5">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  name="reqlens-full-name"
                  type="text"
                  autoComplete="off"
                  readOnly={!fieldsUnlocked}
                  onFocus={() => setFieldsUnlocked(true)}
                  onMouseDown={() => setFieldsUnlocked(true)}
                  required
                  minLength={2}
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Elena Vance"
                  className="surface-neu w-full rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/50"
                />
              </div>
            )}

            {(mode === 'login' || mode === 'signup' || mode === 'forgot') && (
              <div>
                <label htmlFor="auth-email" className="block text-sm font-semibold mb-1.5">
                  Work Email
                </label>
                <input
                  id="auth-email"
                  name="reqlens-work-email"
                  type="email"
                  autoComplete="off"
                  readOnly={!fieldsUnlocked}
                  onFocus={() => setFieldsUnlocked(true)}
                  onMouseDown={() => setFieldsUnlocked(true)}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="analyst@company.com"
                  className="surface-neu w-full rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/50"
                />
              </div>
            )}

            {(mode === 'login' || mode === 'signup') && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="auth-password" className="block text-sm font-semibold">
                    Password
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        resetCredentialInputs();
                        setError(null);
                        setNotice(null);
                      }}
                      className="text-xs font-semibold text-[#4F46E5] dark:text-[#38BDF8] hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="auth-password"
                    name="reqlens-secret-pass"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    readOnly={!fieldsUnlocked}
                    onFocus={() => setFieldsUnlocked(true)}
                    onMouseDown={() => setFieldsUnlocked(true)}
                    required
                    minLength={mode === 'signup' ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter password'}
                    className="surface-neu w-full rounded-xl pl-3.5 pr-10 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-lg text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}

            {mode === 'signup' && (
              <div className="space-y-3">
                <p className="text-[11px] text-[#475569] dark:text-[#94A3B8]">
                  Use at least 8 characters including at least 1 letter and 1 number.
                </p>
                <div>
                  <label htmlFor="auth-confirm-password" className="block text-sm font-semibold mb-1.5">
                    Confirm Password
                  </label>
                  <input
                    id="auth-confirm-password"
                    name="confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    className="surface-neu w-full rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/50"
                  />
                </div>
              </div>
            )}

            {mode === 'login' && (
              <label className="flex items-center gap-2.5 min-h-[40px] text-xs text-[#475569] dark:text-[#94A3B8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberSession}
                  onChange={(e) => setRememberSession(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border-hairline)] accent-[#4F46E5] dark:accent-[#38BDF8]"
                />
                <span>Keep my session active across page reloads</span>
              </label>
            )}

            {mode === 'reset' && (
              <>
                <div>
                  <label htmlFor="reset-token" className="block text-sm font-semibold mb-1.5">
                    Reset Token
                  </label>
                  <input
                    id="reset-token"
                    name="reqlens-reset-token"
                    type="text"
                    autoComplete="off"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Paste one-time reset token"
                    className="surface-neu w-full rounded-xl px-3.5 py-2.5 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/50"
                  />
                </div>
                <div>
                  <label htmlFor="new-password" className="block text-sm font-semibold mb-1.5">
                    New Password
                  </label>
                  <input
                    id="new-password"
                    name="reqlens-new-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="surface-neu w-full rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/50"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading || googleLoading}
              className="btn-3d-primary w-full inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-sm font-bold disabled:opacity-60 cursor-pointer"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {mode === 'login' && 'Sign In to ReqLens'}
                {mode === 'signup' && 'Create Account'}
                {mode === 'forgot' && 'Request Reset Token'}
                {mode === 'reset' && 'Update Password'}
              </span>
            </button>
          </form>

          {(mode === 'forgot' || mode === 'reset') && (
            <div className="mt-6 border-t border-[var(--border-hairline)] pt-4 flex items-center justify-between text-sm text-[#475569] dark:text-[#94A3B8]">
              {mode === 'forgot' ? (
                <button
                  type="button"
                  onClick={() => {
                    setMode('reset');
                    resetCredentialInputs();
                    setError(null);
                    setNotice(null);
                  }}
                  className="font-medium hover:underline cursor-pointer"
                >
                  Already have a token?
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  resetCredentialInputs();
                  setError(null);
                  setNotice(null);
                }}
                className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] hover:underline cursor-pointer"
              >
                Back to Sign In
              </button>
            </div>
          )}
        </motion.div>
      </div>
    </div>
  );
}
