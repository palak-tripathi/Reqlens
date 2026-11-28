import { Loader2 } from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { CursorEffect } from './components/CursorEffect';
import { type AppRoute } from './components/Navbar';
import { SplashScreen } from './components/SplashScreen';
import { WorkspaceShell } from './components/WorkspaceShell';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';

const loadAuthScreen = () => import('./components/AuthScreen');
const loadMainDashboard = () => import('./components/MainDashboard');
const loadProjectsDashboard = () => import('./components/ProjectsDashboard');
const loadProjectWorkspace = () => import('./components/ProjectWorkspace');
const loadNewTranscriptScreen = () => import('./components/NewTranscriptScreen');
const loadProcessingScreen = () => import('./components/ProcessingScreen');
const loadReviewWorkspace = () => import('./components/ReviewWorkspace');
const loadSecondaryViews = () => import('./components/SecondaryViews');

const AuthScreen = lazy(() =>
  loadAuthScreen().then((m) => ({ default: m.AuthScreen })),
);
const MainDashboard = lazy(() =>
  loadMainDashboard().then((m) => ({ default: m.MainDashboard })),
);
const ProjectsDashboard = lazy(() =>
  loadProjectsDashboard().then((m) => ({ default: m.ProjectsDashboard })),
);
const ProjectWorkspace = lazy(() =>
  loadProjectWorkspace().then((m) => ({ default: m.ProjectWorkspace })),
);
const NewTranscriptScreen = lazy(() =>
  loadNewTranscriptScreen().then((m) => ({ default: m.NewTranscriptScreen })),
);
const ProcessingScreen = lazy(() =>
  loadProcessingScreen().then((m) => ({ default: m.ProcessingScreen })),
);
const ReviewWorkspace = lazy(() =>
  loadReviewWorkspace().then((m) => ({ default: m.ReviewWorkspace })),
);
const RecentActivityView = lazy(() =>
  loadSecondaryViews().then((m) => ({ default: m.RecentActivityView })),
);
const SettingsProfileView = lazy(() =>
  loadSecondaryViews().then((m) => ({ default: m.SettingsProfileView })),
);
const HelpSupportView = lazy(() =>
  loadSecondaryViews().then((m) => ({ default: m.HelpSupportView })),
);

function ViewFallback() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center">
      <Loader2 className="h-5 w-5 animate-spin text-[#4F46E5] dark:text-[#38BDF8]" />
    </div>
  );
}

function parseHashToRoute(hash: string): AppRoute {
  const cleaned = hash.replace(/^#/, '');
  if (!cleaned) {
    return { view: 'splash' };
  }
  const [pathPart, queryPart] = cleaned.split('?');
  const params = new URLSearchParams(queryPart || '');

  if (pathPart === '/auth') {
    const modeParam = params.get('mode');
    const mode =
      modeParam === 'login' || modeParam === 'forgot' || modeParam === 'reset'
        ? modeParam
        : 'signup';
    return { view: 'auth', mode };
  }
  if (pathPart === '/dashboard') {
    return { view: 'dashboard' };
  }
  if (pathPart === '/projects') {
    return { view: 'projects', selectedProjectId: params.get('project') || undefined };
  }
  if (pathPart.startsWith('/project/')) {
    const projectId = pathPart.slice('/project/'.length);
    if (projectId) return { view: 'project-workspace', projectId };
  }
  if (pathPart === '/new-transcript') {
    return { view: 'new-transcript', projectId: params.get('project') || undefined };
  }
  if (pathPart.startsWith('/processing/')) {
    const transcriptId = pathPart.slice('/processing/'.length);
    if (transcriptId) return { view: 'processing', transcriptId };
  }
  if (pathPart.startsWith('/review/')) {
    const transcriptId = pathPart.slice('/review/'.length);
    if (transcriptId) return { view: 'review', transcriptId };
  }
  if (pathPart === '/activity') {
    return { view: 'activity' };
  }
  if (pathPart === '/settings') {
    return { view: 'settings' };
  }
  if (pathPart === '/support') {
    return { view: 'support' };
  }
  return { view: 'splash' };
}

function routeToHash(route: AppRoute): string {
  switch (route.view) {
    case 'splash':
      return '';
    case 'auth':
      return `#/auth?mode=${route.mode}`;
    case 'dashboard':
      return '#/dashboard';
    case 'projects':
      return route.selectedProjectId
        ? `#/projects?project=${encodeURIComponent(route.selectedProjectId)}`
        : '#/projects';
    case 'project-workspace':
      return `#/project/${encodeURIComponent(route.projectId)}`;
    case 'new-transcript':
      return route.projectId
        ? `#/new-transcript?project=${encodeURIComponent(route.projectId)}`
        : '#/new-transcript';
    case 'processing':
      return `#/processing/${encodeURIComponent(route.transcriptId)}`;
    case 'review':
      return `#/review/${encodeURIComponent(route.transcriptId)}`;
    case 'activity':
      return '#/activity';
    case 'settings':
      return '#/settings';
    case 'support':
      return '#/support';
  }
}

function AppShell() {
  const { user, loading } = useAuth();
  const [route, setRoute] = useState<AppRoute>(() => parseHashToRoute(window.location.hash));
  const [globalSearch, setGlobalSearch] = useState('');

  const navigate = useCallback((next: AppRoute) => {
    const nextHash = routeToHash(next);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    setRoute(next);
  }, []);

  useEffect(() => {
    const handleHashChange = () => {
      setRoute(parseHashToRoute(window.location.hash));
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Preload AuthScreen right after Splash renders so clicking OPEN REQLENS is instantaneous
  useEffect(() => {
    if (route.view === 'splash') {
      const timer = window.setTimeout(() => {
        void loadAuthScreen();
        if (user) {
          void loadMainDashboard();
        }
      }, 40);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [route.view, user]);

  // Preload workspace route chunks quietly once authenticated so navigation is instantaneous
  useEffect(() => {
    if (!user) return undefined;
    const timer = window.setTimeout(() => {
      void loadMainDashboard();
      void loadProjectsDashboard();
      void loadProjectWorkspace();
      void loadNewTranscriptScreen();
      void loadProcessingScreen();
      void loadReviewWorkspace();
      void loadSecondaryViews();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [user]);

  const isProtected = route.view !== 'splash' && route.view !== 'auth';

  useEffect(() => {
    if (!loading && !user && isProtected) {
      navigate({ view: 'auth', mode: 'signup' });
    }
  }, [loading, user, isProtected, navigate]);

  useEffect(() => {
    if (!loading && user && route.view === 'auth') {
      navigate({ view: 'dashboard' });
    }
  }, [loading, user, route.view, navigate]);

  if (loading && isProtected) {
    return (
      <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#090D16] flex items-center justify-center">
        <div className="surface-clay rounded-2xl px-6 py-4 flex items-center gap-3 text-sm text-[#475569] dark:text-[#94A3B8]">
          <Loader2 className="h-5 w-5 animate-spin text-[#4F46E5] dark:text-[#38BDF8]" />
          <span>Restoring session...</span>
        </div>
      </div>
    );
  }

  if (route.view === 'splash') {
    return (
      <SplashScreen
        ready={!loading}
        onComplete={() =>
          navigate(user ? { view: 'dashboard' } : { view: 'auth', mode: 'login' })
        }
      />
    );
  }

  if (route.view === 'auth') {
    return (
      <Suspense fallback={<ViewFallback />}>
        <motion.div
          key="auth"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.14 }}
        >
          <AuthScreen initialMode={route.mode} onNavigate={navigate} />
        </motion.div>
      </Suspense>
    );
  }

  if (!user) {
    return null;
  }

  return (
    <WorkspaceShell
      route={route}
      onNavigate={navigate}
      globalSearch={globalSearch}
      onGlobalSearchChange={setGlobalSearch}
    >
      <Suspense fallback={<ViewFallback />}>
        <motion.div
          key={route.view}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
        >
          {route.view === 'dashboard' && (
            <MainDashboard searchQuery={globalSearch} onNavigate={navigate} />
          )}
          {route.view === 'projects' && (
            <ProjectsDashboard
              initialSelectedProjectId={route.selectedProjectId}
              externalSearch={globalSearch}
              onNavigate={navigate}
            />
          )}
          {route.view === 'project-workspace' && (
            <ProjectWorkspace projectId={route.projectId} onNavigate={navigate} />
          )}
          {route.view === 'new-transcript' && (
            <NewTranscriptScreen initialProjectId={route.projectId} onNavigate={navigate} />
          )}
          {route.view === 'processing' && (
            <ProcessingScreen transcriptId={route.transcriptId} onNavigate={navigate} />
          )}
          {route.view === 'review' && (
            <ReviewWorkspace transcriptId={route.transcriptId} onNavigate={navigate} />
          )}
          {route.view === 'activity' && <RecentActivityView onNavigate={navigate} />}
          {route.view === 'settings' && <SettingsProfileView />}
          {route.view === 'support' && <HelpSupportView onNavigate={navigate} />}
        </motion.div>
      </Suspense>
    </WorkspaceShell>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <AuthProvider>
          <CursorEffect />
          <AppShell />
        </AuthProvider>
      </ThemeProvider>
    </MotionConfig>
  );
}
