import { LogOut, Moon, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { ReqLensLogo } from './ReqLensLogo';

export type AppRoute =
  | { view: 'splash' }
  | { view: 'auth'; mode: 'login' | 'signup' | 'forgot' | 'reset' }
  | { view: 'dashboard' }
  | { view: 'projects'; selectedProjectId?: string }
  | { view: 'project-workspace'; projectId: string }
  | { view: 'new-transcript'; projectId?: string }
  | { view: 'processing'; transcriptId: string }
  | { view: 'review'; transcriptId: string }
  | { view: 'activity' }
  | { view: 'settings' }
  | { view: 'support' };

interface NavbarProps {
  route: AppRoute;
  onNavigate: (next: AppRoute) => void;
}

export function Navbar({ onNavigate }: NavbarProps) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const handleLogout = async () => {
    await logout();
    onNavigate({ view: 'auth', mode: 'login' });
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] surface-glass">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-6 px-6 py-3.5">
        <button
          type="button"
          onClick={() =>
            onNavigate(user ? { view: 'dashboard' } : { view: 'auth', mode: 'login' })
          }
          className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ReqLensLogo variant="tile" size="xs" />
          <span>ReqLens</span>
        </button>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="btn-3d-secondary flex h-9 w-9 items-center justify-center rounded-xl cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {user && (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="btn-3d-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
