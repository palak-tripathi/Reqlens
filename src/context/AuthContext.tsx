import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  apiClient,
  clearApiCache,
  setAuthToken,
  setUnauthorizedHandler,
} from '../lib/apiClient';
import { isFirebaseConfigured, loadFirebaseAuth } from '../lib/firebase';
import type { User } from '../types/reqlens';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  googleEnabled: boolean;
  login: (email: string, password: string) => Promise<User>;
  signup: (email: string, password: string, displayName: string) => Promise<User>;
  loginWithGoogle: (rememberSession?: boolean) => Promise<User>;
  updateDisplayName: (displayName: string) => Promise<User>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const userRef = useRef<User | null>(null);
  const mountedRef = useRef(true);
  const firebaseExchangeRef = useRef(false);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const refreshSession = useCallback(async () => {
    try {
      const data = await apiClient.getSession();
      if (!mountedRef.current) return;
      if (data.authenticated && data.user && data.token) {
        setAuthToken(data.token);
        setUser(data.user);
        return;
      }
      throw new Error('NO_ACTIVE_SESSION');
    } catch {
      if (isFirebaseConfigured) {
        try {
          const bundle = await loadFirebaseAuth();
          const fbUser = bundle?.auth.currentUser;
          if (fbUser) {
            const idToken = await fbUser.getIdToken();
            setAuthToken(idToken);
            const session = await apiClient.loginWithFirebaseToken(idToken, true);
            if (!mountedRef.current) return;
            setAuthToken(session.token);
            setUser(session.user);
            return;
          }
        } catch {
          // fall through to signed-out state
        }
      }
      if (!mountedRef.current) return;
      setAuthToken(null);
      setUser(null);
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    setUnauthorizedHandler(() => {
      setAuthToken(null);
      clearApiCache();
      if (mountedRef.current) {
        setUser(null);
      }
    });

    void refreshSession();

    let unsubscribe: (() => void) | null = null;
    let cancelled = false;

    if (isFirebaseConfigured) {
      const attachListener = async () => {
        try {
          const [bundle, { getRedirectResult, onAuthStateChanged }] = await Promise.all([
            loadFirebaseAuth(),
            import('firebase/auth'),
          ]);
          if (cancelled || !bundle) return;

          try {
            const redirectCred = await getRedirectResult(bundle.auth);
            if (
              !cancelled &&
              redirectCred?.user &&
              !userRef.current &&
              !firebaseExchangeRef.current
            ) {
              firebaseExchangeRef.current = true;
              try {
                const idToken = await redirectCred.user.getIdToken();
                setAuthToken(idToken);
                const session = await apiClient.loginWithFirebaseToken(idToken, true);
                if (!mountedRef.current) return;
                setAuthToken(session.token);
                setUser(session.user);
              } finally {
                firebaseExchangeRef.current = false;
              }
            }
          } catch {
            // ignore redirect result errors during initial mount
          }

          unsubscribe = onAuthStateChanged(bundle.auth, async (fbUser) => {
            if (fbUser && !userRef.current && !firebaseExchangeRef.current) {
              firebaseExchangeRef.current = true;
              try {
                const idToken = await fbUser.getIdToken();
                setAuthToken(idToken);
                const session = await apiClient.loginWithFirebaseToken(idToken, true);
                if (!mountedRef.current) return;
                setAuthToken(session.token);
                setUser(session.user);
              } catch {
                // ignore silent refresh failure
              } finally {
                firebaseExchangeRef.current = false;
                if (mountedRef.current) {
                  setLoading(false);
                }
              }
            }
          });
        } catch {
          // ignore lazy Firebase listener failure
        }
      };

      const timer = window.setTimeout(() => void attachListener(), 150);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
        mountedRef.current = false;
        setUnauthorizedHandler(null);
        unsubscribe?.();
      };
    }

    return () => {
      mountedRef.current = false;
      setUnauthorizedHandler(null);
    };
  }, [refreshSession]);

  const login = async (email: string, password: string): Promise<User> => {
    clearApiCache();
    const data = await apiClient.login({ email, password });
    setAuthToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const signup = async (
    email: string,
    password: string,
    displayName: string,
  ): Promise<User> => {
    clearApiCache();
    const data = await apiClient.signup({ email, password, displayName });
    setAuthToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const loginWithGoogle = async (rememberSession = true): Promise<User> => {
    const bundle = await loadFirebaseAuth();
    if (!bundle) {
      throw new Error(
        'Google Sign-In is not configured in this environment. Add VITE_FIREBASE_* keys or use Email & Password.',
      );
    }
    const { signInWithPopup, signInWithRedirect } = await import('firebase/auth');
    firebaseExchangeRef.current = true;
    try {
      const credential = await signInWithPopup(bundle.auth, bundle.googleAuthProvider);
      const idToken = await credential.user.getIdToken();
      clearApiCache();
      setAuthToken(idToken);
      const data = await apiClient.loginWithFirebaseToken(idToken, rememberSession);
      setAuthToken(data.token);
      setUser(data.user);
      return data.user;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const isTopLevelWindow = typeof window !== 'undefined' && window.self === window.top;
      if (
        isTopLevelWindow &&
        (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
      ) {
        await signInWithRedirect(bundle.auth, bundle.googleAuthProvider);
        return new Promise<User>(() => {
          // Browser redirects to Google sign-in page
        });
      }
      throw err;
    } finally {
      firebaseExchangeRef.current = false;
    }
  };

  const updateDisplayName = async (displayName: string): Promise<User> => {
    const data = await apiClient.updateProfile({ displayName });
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    try {
      const tasks: Array<Promise<unknown>> = [apiClient.logout()];
      if (isFirebaseConfigured) {
        const bundle = await loadFirebaseAuth();
        if (bundle) {
          const { signOut: firebaseSignOut } = await import('firebase/auth');
          tasks.push(firebaseSignOut(bundle.auth));
        }
      }
      await Promise.allSettled(tasks);
    } finally {
      clearApiCache();
      setAuthToken(null);
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        googleEnabled: isFirebaseConfigured,
        login,
        signup,
        loginWithGoogle,
        updateDisplayName,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
