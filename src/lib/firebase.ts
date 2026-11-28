import type { FirebaseOptions } from 'firebase/app';
import type { Auth, GoogleAuthProvider } from 'firebase/auth';

const optionalLocalConfigs = import.meta.glob<{ default?: FirebaseOptions }>(
  '../../firebase-applet-config.json',
  { eager: true },
);
const localJsonConfig = Object.values(optionalLocalConfigs)[0]?.default;

function cleanFirebaseEnv(raw: string | undefined): string {
  return raw ? raw.trim().replace(/^['"]|['"]$/g, '') : '';
}

const isAiStudioPreviewHost =
  typeof window !== 'undefined' && window.location.hostname.endsWith('.run.app');

const envVarsConfig: FirebaseOptions = {
  apiKey: cleanFirebaseEnv(import.meta.env.VITE_FIREBASE_API_KEY),
  authDomain: cleanFirebaseEnv(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
  projectId: cleanFirebaseEnv(import.meta.env.VITE_FIREBASE_PROJECT_ID),
  appId: cleanFirebaseEnv(import.meta.env.VITE_FIREBASE_APP_ID),
};

const hasCompleteLocalJsonConfig = Boolean(
  localJsonConfig?.apiKey && localJsonConfig?.authDomain && localJsonConfig?.projectId,
);

const envFirebaseConfig: FirebaseOptions =
  isAiStudioPreviewHost && hasCompleteLocalJsonConfig
    ? {
        apiKey: localJsonConfig!.apiKey,
        authDomain: localJsonConfig!.authDomain,
        projectId: localJsonConfig!.projectId,
        appId: localJsonConfig!.appId || envVarsConfig.appId || '',
      }
    : {
        apiKey: envVarsConfig.apiKey || localJsonConfig?.apiKey || '',
        authDomain: envVarsConfig.authDomain || localJsonConfig?.authDomain || '',
        projectId: envVarsConfig.projectId || localJsonConfig?.projectId || '',
        appId: envVarsConfig.appId || localJsonConfig?.appId || '',
      };

export const isFirebaseConfigured = Boolean(
  envFirebaseConfig.apiKey && envFirebaseConfig.authDomain && envFirebaseConfig.projectId,
);

interface FirebaseAuthBundle {
  auth: Auth;
  googleAuthProvider: GoogleAuthProvider;
}

let bundlePromise: Promise<FirebaseAuthBundle | null> | null = null;

/**
 * Lazy-loads the Firebase SDK only when Google OAuth is configured and needed,
 * keeping initial Splash & Login bundle size small for fast cold loads.
 */
export function loadFirebaseAuth(): Promise<FirebaseAuthBundle | null> {
  if (!isFirebaseConfigured) {
    return Promise.resolve(null);
  }
  if (!bundlePromise) {
    bundlePromise = (async () => {
      const [{ initializeApp }, { getAuth, GoogleAuthProvider }] = await Promise.all([
        import('firebase/app'),
        import('firebase/auth'),
      ]);
      const app = initializeApp(envFirebaseConfig);
      const auth = getAuth(app);
      const googleAuthProvider = new GoogleAuthProvider();
      googleAuthProvider.setCustomParameters({ prompt: 'select_account' });
      return { auth, googleAuthProvider };
    })();
  }
  return bundlePromise;
}
