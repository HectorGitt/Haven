import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInAnonymously,
  onAuthStateChanged,
  connectAuthEmulator,
  type Auth,
} from 'firebase/auth';
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  type AppCheck,
} from 'firebase/app-check';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  connectFirestoreEmulator,
  type Firestore,
} from 'firebase/firestore';
import {
  getRemoteConfig,
  fetchAndActivate,
  getString,
  type RemoteConfig,
} from 'firebase/remote-config';
import { getAI, GoogleAIBackend, type AI } from 'firebase/ai';
import { DEFAULT_PRODUCTS } from '../data/products';
import type { ProductEntry } from '../types';

export interface FirebaseRuntime {
  configured: boolean;
  app: FirebaseApp | null;
  auth: Auth | null;
  ai: AI | null;
  db: Firestore | null;
  remoteConfig: RemoteConfig | null;
  appCheck: AppCheck | null;
  cloudModelName: string;
}

const metaEnv: Record<string, string | undefined> =
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

const firebaseConfig = {
  apiKey: metaEnv.VITE_FIREBASE_API_KEY || '',
  authDomain: metaEnv.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: metaEnv.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: metaEnv.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: metaEnv.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: metaEnv.VITE_FIREBASE_APP_ID || '',
};

let runtime: FirebaseRuntime | null = null;
let authUidPromise: Promise<string | null> | null = null;

export function getFirebaseRuntime(): FirebaseRuntime {
  if (runtime) return runtime;

  const isConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);
  const defaultCloudModel = metaEnv.VITE_CLOUD_MODEL || 'gemini-3.8-flash';

  if (!isConfigured) {
    runtime = {
      configured: false,
      app: null,
      auth: null,
      ai: null,
      db: null,
      remoteConfig: null,
      appCheck: null,
      cloudModelName: defaultCloudModel,
    };
    return runtime;
  }

  const app = initializeApp(firebaseConfig);

  let auth: Auth | null = null;
  try {
    auth = getAuth(app);
  } catch (err) {
    console.warn('[Haven] Auth init warning:', err);
  }

  // End-to-end tests build the app against the local Auth and Firestore emulators.
  const useEmulators = metaEnv.VITE_USE_EMULATORS === 'true';
  if (useEmulators && auth) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  }

  let appCheck: AppCheck | null = null;
  try {
    // App Check can't attest against emulators, so it is off in emulator builds.
    if (useEmulators) throw new Error('App Check is off when using emulators.');
    const debugMode = metaEnv.VITE_FIREBASE_APPCHECK_DEBUG === 'true';
    if (debugMode && typeof self !== 'undefined') {
      const registeredToken = metaEnv.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN;
      (self as unknown as Record<string, unknown>).FIREBASE_APPCHECK_DEBUG_TOKEN =
        registeredToken || true;
    }
    const siteKey = metaEnv.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY;
    if (siteKey || debugMode) {
      appCheck = initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(siteKey || 'debug-placeholder-key'),
        isTokenAutoRefreshEnabled: true,
      });
    } else {
      console.warn('[Haven] App Check skipped: no reCAPTCHA Enterprise site key in this build.');
    }
  } catch (err) {
    console.warn('[Haven] App Check init warning:', err);
  }

  let db: Firestore | null = null;
  try {
    db = initializeFirestore(app, {
      ignoreUndefinedProperties: true,
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
    if (useEmulators) connectFirestoreEmulator(db, '127.0.0.1', 8080);
  } catch (err) {
    console.warn('[Haven] Firestore offline persistence init warning:', err);
  }

  const ai = getAI(app, { backend: new GoogleAIBackend() });

  let remoteConfig: RemoteConfig | null = null;
  try {
    remoteConfig = getRemoteConfig(app);
    remoteConfig.settings.minimumFetchIntervalMillis = 60_000;
    remoteConfig.defaultConfig = {
      cloud_model_name: defaultCloudModel,
      product_phi_table_json: JSON.stringify(DEFAULT_PRODUCTS),
    };
  } catch (err) {
    console.warn('[Haven] Remote Config init warning:', err);
  }

  runtime = {
    configured: true,
    app,
    auth,
    ai,
    db,
    remoteConfig,
    appCheck,
    cloudModelName: defaultCloudModel,
  };

  return runtime;
}

export async function ensureGrowerUid(): Promise<string | null> {
  const rt = getFirebaseRuntime();
  if (!rt.configured || !rt.auth) return null;
  if (rt.auth.currentUser) return rt.auth.currentUser.uid;
  if (authUidPromise) return authUidPromise;

  const attempt = new Promise<string | null>((resolve) => {
    const auth = rt.auth!;
    const unsub = onAuthStateChanged(auth, async (user) => {
      unsub();
      if (user) {
        resolve(user.uid);
        return;
      }
      if (!navigator.onLine) {
        resolve(null);
        return;
      }
      try {
        const cred = await signInAnonymously(auth);
        resolve(cred.user.uid);
      } catch (err) {
        console.warn('[Haven] Anonymous sign-in skipped:', err);
        resolve(null);
      }
    });
  });
  authUidPromise = attempt;
  // Only remember a success: after a failed sign-in (no signal, network error) the next
  // call must try again, or unsent records would wait until the app restarts.
  void attempt.then((uid) => {
    if (!uid && authUidPromise === attempt) authUidPromise = null;
  });

  return attempt;
}

export async function syncRemoteConfigProducts(): Promise<{
  products: ProductEntry[];
  cloudModelName: string;
  source: 'remote_config' | 'bundled_default';
}> {
  const rt = getFirebaseRuntime();
  if (!rt.remoteConfig || !navigator.onLine || metaEnv.VITE_USE_EMULATORS === 'true') {
    return {
      products: DEFAULT_PRODUCTS,
      cloudModelName: rt.cloudModelName,
      source: 'bundled_default',
    };
  }

  try {
    await fetchAndActivate(rt.remoteConfig);
    const modelName = getString(rt.remoteConfig, 'cloud_model_name') || rt.cloudModelName;
    const rawTable = getString(rt.remoteConfig, 'product_phi_table_json');
    rt.cloudModelName = modelName;

    if (rawTable) {
      const parsed = JSON.parse(rawTable) as ProductEntry[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return {
          products: parsed,
          cloudModelName: modelName,
          source: 'remote_config',
        };
      }
    }
  } catch (err) {
    console.warn('[Haven] Remote Config fetch skipped (offline or unconfigured):', err);
  }

  return {
    products: DEFAULT_PRODUCTS,
    cloudModelName: rt.cloudModelName,
    source: 'bundled_default',
  };
}
