import { deleteToken, getMessaging, getToken, isSupported } from 'firebase/messaging';
import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { ensureGrowerUid, getFirebaseRuntime } from './firebase';
import { sha256Hex } from './passport';

const env: Record<string, string | undefined> =
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const VAPID_KEY = env.VITE_FIREBASE_VAPID_KEY || '';
const STATE_KEY = 'haven_reminders_device_v1';

/**
 * The app's service worker. On a first visit it registers just after the page loads, so
 * wait a few seconds for it rather than deciding too early that reminders aren't possible.
 */
async function appServiceWorker(timeoutMs = 6000): Promise<ServiceWorkerRegistration | null> {
  const now = await navigator.serviceWorker.getRegistration();
  if (now) return now;
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

export type ReminderSupport = 'ready' | 'needs-install' | 'blocked' | 'unsupported';

/**
 * Whether this browser can get harvest-day reminders. They need the installed app's
 * service worker (production build), the Push API and a web push key.
 */
export async function reminderSupport(): Promise<ReminderSupport> {
  if (!VAPID_KEY || !getFirebaseRuntime().configured) return 'unsupported';
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return 'unsupported';
  if (!(await isSupported().catch(() => false))) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await appServiceWorker();
  return reg ? 'ready' : 'needs-install';
}

export function remindersOn(): boolean {
  try {
    return Boolean(localStorage.getItem(STATE_KEY)) && Notification.permission === 'granted';
  } catch {
    return false;
  }
}

/** Ask permission, get this device's push token and register it with its time zone. */
export async function enableReminders(
  opts: { confirm?: boolean } = {}
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const rt = getFirebaseRuntime();
  if (!rt.app || !rt.db) return { ok: false, reason: 'This build is not connected to Firebase.' };
  const reg = await appServiceWorker();
  if (!reg) return { ok: false, reason: 'Open Haven from its web address (or install it) to turn on reminders.' };

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, reason: 'Notifications are blocked for Haven in this browser’s settings.' };
  }
  const uid = await ensureGrowerUid();
  if (!uid) return { ok: false, reason: 'Needs signal to set up reminders.' };

  try {
    const token = await getToken(getMessaging(rt.app), {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: reg,
    });
    const deviceId = (await sha256Hex(token)).slice(0, 32);
    await setDoc(doc(rt.db, 'users', uid, 'devices', deviceId), {
      token,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      createdAt: new Date().toISOString(),
    });
    localStorage.setItem(STATE_KEY, deviceId);
    // One notification straight away, so the farmer sees it works on this phone.
    if (opts.confirm !== false) {
      await httpsCallable(getFunctions(rt.app, 'europe-west1'), 'confirmReminders')({}).catch((err) =>
        console.warn('[HarvestSafe] Confirmation notification not sent:', err)
      );
    }
    return { ok: true };
  } catch (err) {
    console.warn('[HarvestSafe] Reminder setup failed:', err);
    return { ok: false, reason: 'Could not set up reminders. Try again with signal.' };
  }
}

export async function disableReminders(): Promise<void> {
  const rt = getFirebaseRuntime();
  const deviceId = localStorage.getItem(STATE_KEY);
  localStorage.removeItem(STATE_KEY);
  if (!rt.app || !rt.db || !deviceId) return;
  try {
    const uid = await ensureGrowerUid();
    if (uid) await deleteDoc(doc(rt.db, 'users', uid, 'devices', deviceId));
    await deleteToken(getMessaging(rt.app));
  } catch (err) {
    console.warn('[HarvestSafe] Reminder removal failed:', err);
  }
}
