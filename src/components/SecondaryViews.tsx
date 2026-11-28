import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  HelpCircle,
  Loader2,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useMountedRef } from '../hooks/useMountedRef';
import { apiClient, ApiClientError } from '../lib/apiClient';
import type { ActivityEvent } from '../types/reqlens';
import { sanitizePlainText } from '../utils/sanitize';
import { formatTimestamp } from '../utils/transcript';
import type { AppRoute } from './Navbar';

export function RecentActivityView({
  onNavigate,
}: {
  onNavigate: (next: AppRoute) => void;
}) {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useMountedRef();

  useEffect(() => {
    apiClient
      .getDashboard()
      .then((res) => {
        if (mountedRef.current) setEvents(res.recentActivity);
      })
      .catch((err) => {
        if (mountedRef.current) {
          setError(err instanceof ApiClientError ? err.message : 'Unable to load activity.');
        }
      })
      .finally(() => {
        if (mountedRef.current) setLoading(false);
      });
  }, [mountedRef]);

  return (
    <div className="mx-auto max-w-[960px] px-4 sm:px-6 py-5 sm:py-8 space-y-5 sm:space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
          Recent Activity
        </h1>
        <p className="mt-1 text-sm text-[#475569] dark:text-[#94A3B8]">
          Chronological record of project updates, transcript extractions, and review decisions.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#F43F5E]/40 bg-[#FFE4E6]/85 dark:bg-[#3B1D2A]/85 p-4 text-sm"
        >
          {error}
        </div>
      )}

      <div className="surface-clay rounded-2xl p-4 sm:p-6">
        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#475569] dark:text-[#94A3B8]">
            <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5] dark:text-[#38BDF8]" />
            <span>Loading activity...</span>
          </div>
        ) : events.length === 0 ? (
          <div className="py-12 text-center">
            <Clock className="mx-auto h-7 w-7 text-[#4F46E5] dark:text-[#38BDF8]" />
            <h2 className="mt-3 font-display text-lg font-semibold">No recent activity</h2>
            <p className="mt-1.5 text-sm text-[#475569] dark:text-[#94A3B8]">
              Create a project and analyze a transcript to populate your activity timeline.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {events.map((evt) => (
              <div
                key={evt.id}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{evt.title}</p>
                  <p className="mt-0.5 text-xs text-[#475569] dark:text-[#94A3B8] tabular-nums">
                    {evt.detail} · {formatTimestamp(evt.timestamp)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onNavigate(
                      evt.transcriptId
                        ? { view: 'review', transcriptId: evt.transcriptId }
                        : { view: 'project-workspace', projectId: evt.projectId },
                    )
                  }
                  className="btn-3d-secondary w-full sm:w-auto min-h-[40px] sm:min-h-[34px] text-center rounded-xl sm:rounded-lg px-3.5 py-2 sm:py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  Open
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function SettingsProfileView() {
  const { user, updateDisplayName } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const mountedRef = useMountedRef();

  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileMessage(null);
    setProfileError(null);
    const cleaned = sanitizePlainText(displayName, 80);
    if (cleaned.length < 2) {
      setProfileError('Display name must be at least 2 characters.');
      return;
    }
    setSavingProfile(true);
    try {
      await updateDisplayName(cleaned);
      if (mountedRef.current) setProfileMessage('Profile details updated.');
    } catch (err) {
      if (mountedRef.current) {
        setProfileError(err instanceof ApiClientError ? err.message : 'Unable to save profile.');
      }
    } finally {
      if (mountedRef.current) setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPasswordMessage(null);
    setPasswordError(null);
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setPasswordError('New password must be at least 8 characters and include both a letter and a number.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      const res = await apiClient.changePassword({ currentPassword, newPassword });
      if (!mountedRef.current) return;
      setPasswordMessage(res.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err) {
      if (mountedRef.current) {
        setPasswordError(
          err instanceof ApiClientError ? err.message : 'Unable to update password.',
        );
      }
    } finally {
      if (mountedRef.current) setSavingPassword(false);
    }
  };

  return (
    <div className="mx-auto max-w-[820px] px-4 sm:px-6 py-5 sm:py-8 space-y-6 sm:space-y-8">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
          Settings &amp; Profile
        </h1>
        <p className="mt-1 text-sm text-[#475569] dark:text-[#94A3B8]">
          Manage your profile details, theme preference, and security credentials.
        </p>
      </div>

      {/* Profile Settings */}
      <section className="surface-clay rounded-2xl p-5 sm:p-6 space-y-5">
        <h2 className="font-display text-lg font-bold">Profile Details</h2>

        {profileError && (
          <div className="flex items-center gap-2 rounded-xl bg-[#FFE4E6]/85 dark:bg-[#3B1D2A]/85 p-3 text-xs">
            <AlertCircle className="h-4 w-4 shrink-0 text-[#BE123C] dark:text-[#FDA4AF]" />
            <span>{profileError}</span>
          </div>
        )}
        {profileMessage && (
          <div className="flex items-center gap-2 rounded-xl bg-[#D1FAE5]/80 dark:bg-[#11302A]/85 p-3 text-xs">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#059669] dark:text-[#34D399]" />
            <span>{profileMessage}</span>
          </div>
        )}

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="settings-name" className="block text-sm font-medium mb-1.5">
                Full Name
              </label>
              <input
                id="settings-name"
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="surface-neu w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1.5">Email Address</label>
              <input
                type="email"
                disabled
                value={user?.email || ''}
                className="surface-neu w-full rounded-xl px-3.5 py-2.5 text-sm opacity-70"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="btn-3d-primary inline-flex w-full sm:w-auto min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold cursor-pointer"
          >
            {savingProfile && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>Save Profile</span>
          </button>
        </form>
      </section>

      {/* Appearance */}
      <section className="surface-clay rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold">Theme Preference</h2>
          <p className="mt-1 text-xs text-[#475569] dark:text-[#94A3B8]">
            Switch between Midnight Obsidian Navy Dark Mode and Crisp Ice-Slate White Light Mode.
          </p>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          className="btn-3d-secondary inline-flex w-full sm:w-auto min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold cursor-pointer shrink-0"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4 text-[#38BDF8]" /> : <Moon className="h-4 w-4 text-[#4F46E5]" />}
          <span>{theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}</span>
        </button>
      </section>

      {/* Security / Change Password */}
      <section className="surface-clay rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-[#4F46E5] dark:text-[#38BDF8]" />
          <h2 className="font-display text-lg font-bold">Account Security</h2>
        </div>

        {user?.authProvider === 'google' ? (
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9]/85 dark:bg-[#0C1220]/90 p-4 text-xs leading-relaxed text-[#475569] dark:text-[#94A3B8]">
            Signed in via Google Sign-In. Password management and multi-factor authentication are
            handled directly by your Google account.
          </div>
        ) : (
          <>
            {passwordError && (
              <div className="flex items-center gap-2 rounded-xl bg-[#FFE4E6]/85 dark:bg-[#3B1D2A]/85 p-3 text-xs">
                <AlertCircle className="h-4 w-4 shrink-0 text-[#BE123C] dark:text-[#FDA4AF]" />
                <span>{passwordError}</span>
              </div>
            )}
            {passwordMessage && (
              <div className="flex items-center gap-2 rounded-xl bg-[#D1FAE5]/80 dark:bg-[#11302A]/85 p-3 text-xs">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#059669] dark:text-[#34D399]" />
                <span>{passwordMessage}</span>
              </div>
            )}

            <form onSubmit={handleChangePassword} autoComplete="off" className="space-y-4">
              <div>
                <label htmlFor="current-password" className="block text-sm font-medium mb-1.5">
                  Current Password
                </label>
                <input
                  id="current-password"
                  name="reqlens-current-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="surface-neu w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="new-pw" className="block text-sm font-medium mb-1.5">
                    New Password
                  </label>
                  <input
                    id="new-pw"
                    name="reqlens-updated-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="surface-neu w-full rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="confirm-new-pw" className="block text-sm font-medium mb-1.5">
                    Confirm New Password
                  </label>
                  <input
                    id="confirm-new-pw"
                    name="reqlens-confirm-updated-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    className="surface-neu w-full rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingPassword}
                className="btn-3d-secondary inline-flex w-full sm:w-auto min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold cursor-pointer"
              >
                {savingPassword && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Update Password</span>
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}

export function HelpSupportView({ onNavigate }: { onNavigate: (next: AppRoute) => void }) {
  return (
    <div className="mx-auto max-w-[920px] px-4 sm:px-6 py-5 sm:py-8 space-y-6 sm:space-y-8">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
          Help &amp; Support
        </h1>
        <p className="mt-1 text-sm text-[#475569] dark:text-[#94A3B8]">
          Quick reference for ReqLens workflows, source traceability, auto-tagging, and APIs.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
        {[
          {
            icon: FileText,
            title: 'Supported Transcript & Audio Inputs',
            body: 'Paste raw meeting notes directly, drop UTF-8 plain-text (.txt) files up to 512 KB, or capture live microphone / audio recordings (.webm, .mp3, .wav, .ogg, .m4a) for automated speech transcription.',
          },
          {
            icon: HelpCircle,
            title: 'Auto-Tagging & Line Traceability',
            body: 'Requirements are automatically tagged as Functional, Non-Functional, or Compliance, and every extracted artifact is verified against L1–LN line references or flagged as Unverified.',
          },
          {
            icon: CheckCircle2,
            title: 'Review & API Integration',
            body: 'Use Approve, Reject, Edit, and Reopen inside the split-pane Review Workspace, generate personal rql_live_ REST API keys, or configure custom HTTPS webhook endpoints to push JSON specs to your own API.',
          },
          {
            icon: ShieldCheck,
            title: 'Word (.docx) Specification Export',
            body: 'Click Export & Webhook inside any completed Review Workspace to download a structured Word document covering Functional, Non-Functional, and Compliance sections.',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.title} className="surface-clay rounded-2xl p-5 sm:p-6 space-y-2.5">
              <Icon className="h-5 w-5 text-[#4F46E5] dark:text-[#38BDF8]" />
              <h2 className="font-display text-base font-bold">{card.title}</h2>
              <p className="text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                {card.body}
              </p>
            </div>
          );
        })}
      </div>

      <div className="surface-clay rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-bold">Ready to analyze a transcript?</h2>
          <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
            Start from your dashboard or jump directly into transcript submission.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate({ view: 'new-transcript' })}
          className="btn-3d-primary w-full sm:w-auto min-h-[44px] rounded-xl px-5 py-2.5 text-sm font-semibold whitespace-nowrap cursor-pointer"
        >
          Analyze a Transcript →
        </button>
      </div>
    </div>
  );
}
