/**
 * Accounts. Every grower starts anonymous (no sign-up, works with no signal). "Save your
 * diary" links that same account to Google or a phone number, so the uid and every
 * record stay put and the diary survives a lost phone or a cleared browser.
 *
 * If the Google account or number already belongs to a Haven account (a new phone,
 * a reinstalled app), we sign in to that account and copy this phone's own records
 * across, so nothing written here is lost. Sample plots are never copied.
 */
import {
  GoogleAuthProvider,
  PhoneAuthProvider,
  RecaptchaVerifier,
  linkWithPopup,
  linkWithPhoneNumber,
  signInWithCredential,
  signOut,
  type AuthCredential,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { getFirebaseRuntime } from './firebase';
import {
  fetchAllRecords,
  loadEscalationQueue,
  loadLocalRecords,
  saveLocalRecords,
  syncPendingRecords,
} from './storage';
import { fetchShelfProducts, loadLocalShelfProducts } from './shelf';

export interface AccountInfo {
  signedIn: boolean;
  anonymous: boolean;
  label: string | null;
  providers: string[];
}

export function describeAccount(user: User | null | undefined): AccountInfo {
  if (!user) return { signedIn: false, anonymous: true, label: null, providers: [] };
  const providers = user.providerData.map((p) => p.providerId);
  return {
    signedIn: true,
    anonymous: user.isAnonymous,
    label: user.isAnonymous ? null : user.email || user.phoneNumber || user.displayName || 'Your account',
    providers,
  };
}

export type LinkResult =
  | { ok: true; switched: boolean; copied: number }
  | { ok: false; reason: string };

/** Copy this phone's own records and shelf bottles into the account now signed in. */
async function copyLocalDataTo(uid: string): Promise<number> {
  const rt = getFirebaseRuntime();
  if (!rt.db) return 0;
  // Real records only: sample plots (local_only) never go into a real account.
  const records = loadLocalRecords().filter((r) => r.syncStatus !== 'local_only');
  saveLocalRecords(
    loadLocalRecords().map((r) => (r.syncStatus === 'local_only' ? r : { ...r, syncStatus: 'pending_sync' }))
  );
  await syncPendingRecords();
  for (const s of loadLocalShelfProducts()) {
    try {
      await setDoc(doc(rt.db, 'users', uid, 'shelf_products', s.id), s);
    } catch (err) {
      console.warn('[Haven] Shelf bottle not copied:', s.id, err);
    }
  }
  return records.length;
}

/** The credential is already someone's Haven account: sign in to it and bring this phone's data. */
async function switchToExisting(credential: AuthCredential): Promise<LinkResult> {
  const rt = getFirebaseRuntime();
  if (!rt.auth) return { ok: false, reason: 'Sign-in is not available in this build.' };
  const cred = await signInWithCredential(rt.auth, credential);
  const copied = await copyLocalDataTo(cred.user.uid);
  return { ok: true, switched: true, copied };
}

function friendly(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request')
    return 'Sign-in was closed before it finished.';
  if (code === 'auth/popup-blocked') return 'The browser blocked the sign-in window. Allow pop-ups for Haven and try again.';
  if (code === 'auth/network-request-failed') return 'Needs signal to save your diary to an account.';
  if (code === 'auth/invalid-phone-number') return 'That phone number doesn’t look right. Include the country code, e.g. +234…';
  if (code === 'auth/invalid-verification-code') return 'That code is not right. Check the SMS and try again.';
  if (code === 'auth/code-expired') return 'That code has expired. Ask for a new one.';
  if (code === 'auth/too-many-requests') return 'Too many tries. Wait a few minutes and try again.';
  if (code === 'auth/operation-not-allowed')
    return 'This sign-in method is not switched on for Haven yet.';
  return 'Could not save your diary to an account. Try again.';
}

export async function linkWithGoogle(): Promise<LinkResult> {
  const rt = getFirebaseRuntime();
  const user = rt.auth?.currentUser;
  if (!rt.auth || !user) return { ok: false, reason: 'Needs signal to save your diary to an account.' };
  try {
    await linkWithPopup(user, new GoogleAuthProvider());
    return { ok: true, switched: false, copied: 0 };
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === 'auth/credential-already-in-use' || code === 'auth/email-already-in-use') {
      const credential = GoogleAuthProvider.credentialFromError(err as never);
      if (credential) {
        try {
          return await switchToExisting(credential);
        } catch (e) {
          return { ok: false, reason: friendly(e) };
        }
      }
    }
    return { ok: false, reason: friendly(err) };
  }
}

let verifier: RecaptchaVerifier | null = null;

/** Send the SMS code. `containerId` is an element the invisible reCAPTCHA can attach to. */
export async function sendPhoneCode(
  phoneNumber: string,
  containerId: string
): Promise<{ ok: true; confirmation: ConfirmationResult } | { ok: false; reason: string }> {
  const rt = getFirebaseRuntime();
  const user = rt.auth?.currentUser;
  if (!rt.auth || !user) return { ok: false, reason: 'Needs signal to save your diary to an account.' };
  try {
    verifier?.clear();
    verifier = new RecaptchaVerifier(rt.auth, containerId, { size: 'invisible' });
    const confirmation = await linkWithPhoneNumber(user, phoneNumber.trim(), verifier);
    return { ok: true, confirmation };
  } catch (err) {
    return { ok: false, reason: friendly(err) };
  }
}

export async function confirmPhoneCode(confirmation: ConfirmationResult, code: string): Promise<LinkResult> {
  try {
    await confirmation.confirm(code.trim());
    return { ok: true, switched: false, copied: 0 };
  } catch (err) {
    const e = err as { code?: string };
    if (e.code === 'auth/credential-already-in-use' || e.code === 'auth/account-exists-with-different-credential') {
      const credential = PhoneAuthProvider.credentialFromError(err as never);
      if (credential) {
        try {
          return await switchToExisting(credential);
        } catch (e2) {
          return { ok: false, reason: friendly(e2) };
        }
      }
    }
    return { ok: false, reason: friendly(err) };
  }
}

/**
 * "Download my data": the grower's diary, shelf and offline notes as one JSON file, read
 * from their account (and this phone, for anything not yet sent). Label photos are left
 * out to keep the file small; the note says so.
 */
export async function exportMyData(): Promise<Blob> {
  const user = getFirebaseRuntime().auth?.currentUser;
  const [records, shelf] = await Promise.all([fetchAllRecords(), fetchShelfProducts()]);
  const queue = loadEscalationQueue().map((q) => ({ ...q, labelPhoto: q.labelPhoto ? '(photo not included)' : undefined }));
  const data = {
    exportedAt: new Date().toISOString(),
    app: 'Haven spray diary',
    account: user
      ? { uid: user.uid, anonymous: user.isAnonymous, email: user.email, phoneNumber: user.phoneNumber }
      : null,
    sprayRecords: records.filter((r) => r.syncStatus !== 'local_only'),
    farmShelf: shelf,
    offlineNotes: queue,
  };
  return new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
}

/**
 * "Delete my account and data": the deleteMyAccount function removes everything on the
 * server (diary, shelf, devices, passports, co-op lots, the sign-in account); then this
 * phone's copy is cleared. Needs signal, so it can't half-finish.
 */
export async function deleteMyAccount(): Promise<{ ok: true } | { ok: false; reason: string }> {
  const rt = getFirebaseRuntime();
  if (!rt.app || !navigator.onLine) return { ok: false, reason: 'Needs signal to delete your account.' };
  try {
    const { getFunctions, httpsCallable } = await import('firebase/functions');
    await httpsCallable(getFunctions(rt.app, 'europe-west1'), 'deleteMyAccount')({ confirm: 'DELETE' });
    await signOutAndClear();
    return { ok: true };
  } catch (err) {
    console.warn('[Haven] Account deletion failed:', err);
    return {
      ok: false,
      reason: 'Deleting did not finish. Some data may already be gone; try again to complete it.',
    };
  }
}

/** Records on this phone that have not reached the server yet; signing out would lose them. */
export function unsentRecordCount(): number {
  return loadLocalRecords().filter((r) => r.syncStatus === 'pending_sync').length;
}

/**
 * Sign out and remove this phone's copy of the diary (for shared phones). The diary stays
 * in the account. Callers must check unsentRecordCount() first.
 */
export async function signOutAndClear(): Promise<void> {
  const rt = getFirebaseRuntime();
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('harvestsafe_') || key.startsWith('haven_')) localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
  try {
    indexedDB.deleteDatabase('haven');
  } catch {
    // ignore
  }
  if (rt.auth) await signOut(rt.auth);
  if (rt.db) {
    const { clearIndexedDbPersistence, terminate } = await import('firebase/firestore');
    try {
      await terminate(rt.db);
      await clearIndexedDbPersistence(rt.db);
    } catch (err) {
      console.warn('[Haven] Could not clear the offline Firestore cache:', err);
    }
  }
}
