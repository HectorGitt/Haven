/**
 * Knowing when Haven breaks on a real phone. Uncaught errors and unhandled promise
 * rejections go to the `reportClientError` function, which writes them for Google Cloud
 * Error Reporting. Only the message, stack and page path are sent: never notes, plot
 * names or locations. Firebase Performance Monitoring records load and network timings.
 */
import { getFunctions, httpsCallable } from 'firebase/functions';
import { getFirebaseRuntime } from './firebase';

declare const __HAVEN_RELEASE__: string;
export const RELEASE = typeof __HAVEN_RELEASE__ === 'string' ? __HAVEN_RELEASE__ : 'dev';

const MAX_REPORTS_PER_SESSION = 10;
const sent = new Set<string>();
let reportCount = 0;

/** Strip query strings and fragments, which can carry personal data, from URLs in text. */
export function scrub(text: string): string {
  return text.replace(/(https?:\/\/[^\s?#)]+)[?#][^\s)]*/g, '$1');
}

export function reportError(err: unknown, kind: string): void {
  try {
    const rt = getFirebaseRuntime();
    if (!rt.app || !navigator.onLine || reportCount >= MAX_REPORTS_PER_SESSION) return;
    const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err));
    const message = scrub(`${e.name}: ${e.message}`).slice(0, 500);
    // The same error from a loop or a re-render is reported once per session.
    const key = `${message}|${(e.stack ?? '').split('\n')[1] ?? ''}`;
    if (sent.has(key)) return;
    sent.add(key);
    reportCount++;
    void httpsCallable(getFunctions(rt.app, 'europe-west1'), 'reportClientError')({
      message,
      stack: scrub(e.stack ?? '').slice(0, 4000),
      path: location.pathname,
      release: RELEASE,
      kind,
    }).catch(() => {
      // Never let reporting an error cause another one.
    });
  } catch {
    // ignore
  }
}

let installed = false;

/** Install the global handlers and start performance monitoring. Call once at start-up. */
export function startMonitoring(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (ev) => reportError(ev.error ?? ev.message, 'window.error'));
  window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason, 'unhandledrejection'));

  const rt = getFirebaseRuntime();
  // Not in dev, and not in emulator builds (their fake API key can't reach Firebase).
  if (rt.app && !import.meta.env.DEV && import.meta.env.VITE_USE_EMULATORS !== 'true') {
    void import('firebase/performance')
      .then(({ getPerformance }) => getPerformance(rt.app!))
      .catch((err) => console.warn('[Haven] Performance monitoring not started:', err));
  }
}
