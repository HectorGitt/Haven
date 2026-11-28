import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInAnonymously,
  onAuthStateChanged,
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

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
};

let runtime: FirebaseRuntime | null = null;
let authUidPromise: Promise<string | null> | null = null;

export function getFirebaseRuntime(): FirebaseRuntime {
  if (runtime) return runtime;

  const isConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);
  const defaultCloudModel = import.meta.env.VITE_CLOUD_MODEL || 'gemini-3.8-flash';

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

  // Silent Anonymous Auth to isolate grower/judge sessions securely
  let auth: Auth | null = null;
  try {
    auth = getAuth(app);
  } catch (err) {
    console.warn('[HarvestSafe] Auth init warning:', err);
  }

  // App Check (required for #BuildHybridAI)
  let appCheck: AppCheck | null = null;
  try {
    const debugMode = import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG === 'true';
    if (debugMode && typeof self !== 'undefined') {
      // A pre-registered token (firebase appcheck:debugtokens:create) works with no console
      // step; `true` makes the SDK print a fresh one that must be registered by hand.
      const registeredToken = import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN;
      (self as unknown as Record<string, unknown>).FIREBASE_APPCHECK_DEBUG_TOKEN =
        registeredToken || true;
    }
    const siteKey = import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY;
    if (siteKey || debugMode) {
      // In debug mode the provider is never called, so a placeholder key is fine there.
      appCheck = initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(siteKey || 'debug-placeholder-key'),
        isTokenAutoRefreshEnabled: true,
      });
    } else {
      console.warn('[HarvestSafe] App Check skipped: no reCAPTCHA Enterprise site key in this build.');
    }
  } catch (err) {
    console.warn('[HarvestSafe] App Check init warning:', err);
  }

  // Firestore with offline IndexedDB persistence
  let db: Firestore | null = null;
  try {
    db = initializeFirestore(app, {
      // Optional record fields (restrictedWarning, safeReentryIso…) are often undefined;
      // without this every such write throws and the record never syncs.
      ignoreUndefinedProperties: true,
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch (err) {
    console.warn('[HarvestSafe] Firestore offline persistence init warning:', err);
  }

  // Firebase AI Logic (Gemini Developer API backend)
  const ai = getAI(app, { backend: new GoogleAIBackend() });

  // Firebase Remote Config
  let remoteConfig: RemoteConfig | null = null;
  try {
    remoteConfig = getRemoteConfig(app);
    remoteConfig.settings.minimumFetchIntervalMillis = 60_000;
    remoteConfig.defaultConfig = {
      cloud_model_name: defaultCloudModel,
      product_phi_table_json: JSON.stringify(DEFAULT_PRODUCTS),
    };
  } catch (err) {
    console.warn('[HarvestSafe] Remote Config init warning:', err);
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

/**
 * Ensures an isolated Firebase Anonymous Auth UID exists (persisted across reloads/offline).
 */
export async function ensureGrowerUid(): Promise<string | null> {
  const rt = getFirebaseRuntime();
  if (!rt.configured || !rt.auth) return null;
  if (rt.auth.currentUser) return rt.auth.currentUser.uid;
  if (authUidPromise) return authUidPromise;

  authUidPromise = new Promise<string | null>((resolve) => {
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
        console.warn('[HarvestSafe] Anonymous sign-in skipped:', err);
        resolve(null);
      }
    });
  });

  return authUidPromise;
}

/**
 * Fetch product PHI table & cloud model name from Firebase Remote Config
 * when online, falling back safely to the bundled DEFAULT_PRODUCTS table.
 */
export async function syncRemoteConfigProducts(): Promise<{
  products: ProductEntry[];
  cloudModelName: string;
  source: 'remote_config' | 'bundled_default';
}> {
  const rt = getFirebaseRuntime();
  if (!rt.remoteConfig || !navigator.onLine) {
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
    console.warn('[HarvestSafe] Remote Config fetch skipped (offline or unconfigured):', err);
  }

  return {
    products: DEFAULT_PRODUCTS,
    cloudModelName: rt.cloudModelName,
    source: 'bundled_default',
  };
}
