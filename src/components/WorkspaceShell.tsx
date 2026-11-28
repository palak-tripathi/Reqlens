import {
  Activity,
  Bot,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import type { AppRoute } from './Navbar';
import { ReqLensLogo } from './ReqLensLogo';

const AskAgentModal = lazy(() =>
  import('./AskAgentModal').then((m) => ({ default: m.AskAgentModal })),
);

interface WorkspaceShellProps {
  route: AppRoute;
  onNavigate: (next: AppRoute) => void;
  globalSearch?: string;
  onGlobalSearchChange?: (q: string) => void;
  children: ReactNode;
}

export function WorkspaceShell({
  route,
  onNavigate,
  globalSearch = '',
  onGlobalSearchChange,
  children,
}: WorkspaceShellProps) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [localSearch, setLocalSearch] = useState(globalSearch);
  const [globalAgentOpen, setGlobalAgentOpen] = useState(false);

  const handleOpenAgent = () => {
    setMobileOpen(false);
    if (route.view === 'review') {
      window.dispatchEvent(new CustomEvent('reqlens:open-review-agent'));
      return;
    }
    setGlobalAgentOpen(true);
  };

  useEffect(() => {
    const onExternalOpen = () => handleOpenAgent();
    window.addEventListener('reqlens:open-global-agent', onExternalOpen);
    return () => window.removeEventListener('reqlens:open-global-agent', onExternalOpen);
  });

  const navItems: Array<{
    id: string;
    label: string;
    icon: typeof LayoutDashboard;
    active: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'dashboard',
      label: 'Overview',
      icon: LayoutDashboard,
      active: route.view === 'dashboard',
      onClick: () => onNavigate({ view: 'dashboard' }),
    },
    {
      id: 'projects',
      label: 'My Projects',
      icon: FolderKanban,
      active: route.view === 'projects' || route.view === 'project-workspace',
      onClick: () => onNavigate({ view: 'projects' }),
    },
    {
      id: 'new-transcript',
      label: 'New Transcript',
      icon: Plus,
      active: route.view === 'new-transcript',
      onClick: () => onNavigate({ view: 'new-transcript' }),
    },
    {
      id: 'ask-agent',
      label: 'Ask AI Agent',
      icon: Bot,
      active: globalAgentOpen,
      onClick: handleOpenAgent,
    },
    {
      id: 'activity',
      label: 'Recent Activity',
      icon: Activity,
      active: route.view === 'activity',
      onClick: () => onNavigate({ view: 'activity' }),
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: Settings,
      active: route.view === 'settings',
      onClick: () => onNavigate({ view: 'settings' }),
    },
    {
      id: 'support',
      label: 'Help & Support',
      icon: HelpCircle,
      active: route.view === 'support',
      onClick: () => onNavigate({ view: 'support' }),
    },
  ];

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (onGlobalSearchChange) {
      onGlobalSearchChange(localSearch);
    }
    if (route.view !== 'projects' && route.view !== 'dashboard') {
      onNavigate({ view: 'projects' });
    }
  };

  const handleSignOut = async () => {
    await logout();
    onNavigate({ view: 'auth', mode: 'login' });
  };

  const firstName = user?.displayName?.split(' ')[0] || 'there';

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#FFFFFF]/95 dark:bg-[#0E1422]/96 backdrop-blur-xl border-r border-[var(--border-hairline)]">
      <div>
        {/* Brand + Collapse Toggle */}
        <div
          className={`flex items-center border-b border-[var(--border-hairline)] ${
            collapsed ? 'flex-col gap-2.5 px-3 py-4' : 'justify-between px-4 py-4'
          }`}
        >
          <button
            type="button"
            onClick={() => onNavigate({ view: 'dashboard' })}
            className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
          >
            <ReqLensLogo variant="tile" size="xs" />
            {!collapsed && (
              <div className="min-w-0">
                <span className="font-display text-base font-extrabold tracking-tight block leading-none">
                  ReqLens
                </span>
                <span className="mt-1 block text-[11px] font-medium text-[#4F46E5] dark:text-[#38BDF8]">
                  Requirements Studio
                </span>
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden lg:flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#475569] dark:text-[#94A3B8] hover:bg-[#EEF2FF] dark:hover:bg-[#1B2640] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] cursor-pointer transition-colors"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden flex h-11 w-11 items-center justify-center rounded-xl hover:bg-[#EBF0F7] dark:hover:bg-[#1B2640] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav aria-label="Workspace navigation" className="p-3 space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                title={collapsed ? item.label : undefined}
                onClick={() => {
                  item.onClick();
                  setMobileOpen(false);
                }}
                className={`nav-item-interactive w-full flex items-center rounded-xl min-h-[44px] py-2.5 text-sm cursor-pointer border ${
                  collapsed ? 'justify-center px-2' : 'gap-3 px-3.5'
                } ${
                  item.active
                    ? 'bg-gradient-to-r from-[#EEF2FF] to-[#E0F2FE]/80 dark:from-[#1A2544] dark:to-[#132238] border-[#4F46E5]/25 dark:border-[#38BDF8]/35 font-semibold text-[#0F172A] dark:text-[#F1F5F9] shadow-xs'
                    : 'border-transparent font-medium text-[#475569] dark:text-[#94A3B8] hover:bg-[#EBF0F7] dark:hover:bg-[#172138] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    item.active ? 'text-[#4F46E5] dark:text-[#38BDF8]' : ''
                  }`}
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom User Profile */}
      <div className="border-t border-[var(--border-hairline)] p-3 space-y-2">
        {user && (
          <button
            type="button"
            onClick={() => {
              onNavigate({ view: 'settings' });
              setMobileOpen(false);
            }}
            title={collapsed ? user.displayName : undefined}
            className={`nav-item-interactive w-full flex items-center rounded-xl p-2 hover:bg-[#EBF0F7] dark:hover:bg-[#172138] text-left cursor-pointer ${
              collapsed ? 'justify-center' : 'gap-2.5'
            }`}
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#4F46E5] to-[#0284C7] text-xs font-bold text-white shadow-sm">
              {user.displayName.charAt(0).toUpperCase()}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold truncate">{user.displayName}</p>
                <p className="text-[11px] text-[#475569] dark:text-[#94A3B8] truncate">
                  {user.email}
                </p>
              </div>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => void handleSignOut()}
          title={collapsed ? 'Sign Out' : undefined}
          className={`nav-item-interactive w-full flex items-center rounded-xl px-3 py-2 text-xs font-medium text-[#475569] dark:text-[#94A3B8] hover:bg-[#FFE4E6] dark:hover:bg-[#3B1D2A] hover:text-[#BE123C] dark:hover:text-[#FDA4AF] cursor-pointer ${
            collapsed ? 'justify-center' : 'gap-3'
          }`}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!collapsed && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F4F7FB] dark:bg-[#090D16] text-[#0F172A] dark:text-[#F1F5F9]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 ${
          collapsed ? 'w-[76px]' : 'w-[252px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/55 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-[min(84vw,300px)] h-full overflow-y-auto pb-safe">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] surface-glass px-3 sm:px-6 py-2 sm:py-3 pt-safe">
          <div className="flex items-center justify-between gap-2 sm:gap-4 min-h-[40px]">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                className="btn-3d-secondary lg:hidden flex h-10 w-10 items-center justify-center rounded-xl shrink-0 cursor-pointer"
              >
                <Menu className="h-4 w-4" />
              </button>
              <span className="text-xs sm:text-sm font-medium text-[#475569] dark:text-[#94A3B8] truncate">
                Hello, <strong className="text-[#0F172A] dark:text-[#F1F5F9]">{firstName}</strong>
              </span>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <form onSubmit={handleSearchSubmit} className="hidden md:block relative w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#475569] dark:text-[#94A3B8]" />
                <input
                  type="search"
                  value={localSearch}
                  onChange={(e) => {
                    setLocalSearch(e.target.value);
                    onGlobalSearchChange?.(e.target.value);
                  }}
                  placeholder="Search projects..."
                  aria-label="Search projects"
                  className="surface-neu w-full rounded-xl pl-9 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/45"
                />
              </form>

              <button
                type="button"
                onClick={() => setMobileSearchOpen((v) => !v)}
                aria-label={mobileSearchOpen ? 'Close search' : 'Search projects'}
                className="btn-3d-secondary md:hidden flex h-10 w-10 items-center justify-center rounded-xl shrink-0 cursor-pointer"
              >
                {mobileSearchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={handleOpenAgent}
                className="btn-3d-primary inline-flex items-center gap-1.5 rounded-xl px-3 sm:px-3.5 h-10 sm:h-9 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Bot className="h-3.5 w-3.5" />
                <span className="sm:hidden">Ask AI</span>
                <span className="hidden sm:inline">Ask AI Agent</span>
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                className="btn-3d-secondary flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-xl cursor-pointer shrink-0"
              >
                {theme === 'dark' ? (
                  <Sun className="h-4 w-4 text-[#38BDF8]" />
                ) : (
                  <Moon className="h-4 w-4 text-[#4F46E5]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => onNavigate({ view: 'settings' })}
                aria-label="Account settings"
                className="btn-3d-secondary hidden sm:inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>{user?.displayName}</span>
              </button>
            </div>
          </div>

          {/* Mobile expandable project search */}
          {mobileSearchOpen && (
            <form onSubmit={handleSearchSubmit} className="mt-2.5 md:hidden relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#475569] dark:text-[#94A3B8]" />
              <input
                type="search"
                autoFocus
                value={localSearch}
                onChange={(e) => {
                  setLocalSearch(e.target.value);
                  onGlobalSearchChange?.(e.target.value);
                }}
                placeholder="Search projects..."
                aria-label="Search projects"
                className="surface-neu w-full rounded-xl pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/45"
              />
            </form>
          )}
        </header>

        <main className="flex-1 pb-20 lg:pb-0 touch-pan-y">{children}</main>
      </div>

      {/* Mobile Bottom Thumb Navigation Bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed bottom-0 left-0 right-0 z-30 lg:hidden border-t border-[var(--border-hairline)] bg-[#FFFFFF]/95 dark:bg-[#0E1422]/95 backdrop-blur-lg pb-safe"
      >
        <div className="grid grid-cols-5 items-center h-14">
          {[
            {
              id: 'm-dashboard',
              label: 'Overview',
              icon: LayoutDashboard,
              active: route.view === 'dashboard',
              onClick: () => onNavigate({ view: 'dashboard' }),
            },
            {
              id: 'm-projects',
              label: 'Projects',
              icon: FolderKanban,
              active: route.view === 'projects' || route.view === 'project-workspace',
              onClick: () => onNavigate({ view: 'projects' }),
            },
            {
              id: 'm-new',
              label: 'New',
              icon: Plus,
              active: route.view === 'new-transcript',
              onClick: () => onNavigate({ view: 'new-transcript' }),
            },
            {
              id: 'm-agent',
              label: 'AI Agent',
              icon: Bot,
              active: globalAgentOpen,
              onClick: handleOpenAgent,
            },
            {
              id: 'm-settings',
              label: 'Settings',
              icon: Settings,
              active: route.view === 'settings',
              onClick: () => onNavigate({ view: 'settings' }),
            },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={tab.onClick}
                className={`flex flex-col items-center justify-center h-full gap-0.5 text-[10px] font-semibold tracking-tight transition-colors cursor-pointer ${
                  tab.active
                    ? 'text-[#4F46E5] dark:text-[#38BDF8]'
                    : 'text-[#475569] dark:text-[#94A3B8]'
                }`}
              >
                <Icon className="h-[19px] w-[19px] shrink-0" />
                <span className="truncate max-w-[64px]">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {globalAgentOpen && route.view !== 'review' && (
        <Suspense fallback={null}>
          <AskAgentModal
            isOpen={globalAgentOpen}
            onClose={() => setGlobalAgentOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
