import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
  deleteDoc,
} from 'firebase/firestore';
import { ensureGrowerUid, getFirebaseRuntime } from './firebase';
import { idbGet, idbSet } from './localDb';
import { makeQuickSyncHash } from './telemetry';
import { DEFAULT_PRODUCTS } from '../data/products';
import { addDaysIso, computeSafetyIntervals, formatIsoDate } from '../engine/safetyMath';
import type { QueuedEscalationItem, SprayRecord } from '../types';

const LOCAL_STORAGE_KEY = 'harvestsafe_spray_records_v2';
const ESCALATION_QUEUE_KEY = 'harvestsafe_escalation_queue_v1';

export function loadLocalRecords(): SprayRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SprayRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalRecords(records: SprayRecord[]): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota issues
  }
}

// The offline queue (notes and label photos saved with no signal) lives in IndexedDB,
// which has room for photos; localStorage (~5 MB) filled up after a few. The functions
// stay synchronous for callers: they work on an in-memory copy, and every change is
// written through to IndexedDB. Older builds kept the queue in localStorage; it is
// moved across once, on the first load.
let queueCache: QueuedEscalationItem[] | null = null;

function readLegacyQueue(): QueuedEscalationItem[] {
  try {
    const raw = localStorage.getItem(ESCALATION_QUEUE_KEY);
    const parsed = raw ? (JSON.parse(raw) as QueuedEscalationItem[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function loadEscalationQueue(): QueuedEscalationItem[] {
  if (!queueCache) queueCache = readLegacyQueue();
  return queueCache;
}

/** Load the queue from IndexedDB (call once at start), merging any legacy copy. */
export async function initEscalationQueue(): Promise<QueuedEscalationItem[]> {
  const stored = (await idbGet<QueuedEscalationItem[]>(ESCALATION_QUEUE_KEY)) ?? [];
  const byId = new Map(stored.map((q) => [q.id, q]));
  for (const q of [...readLegacyQueue(), ...(queueCache ?? [])]) if (!byId.has(q.id)) byId.set(q.id, q);
  queueCache = [...byId.values()];
  if (await idbSet(ESCALATION_QUEUE_KEY, queueCache)) {
    try {
      localStorage.removeItem(ESCALATION_QUEUE_KEY);
    } catch {
      // ignore
    }
  }
  return queueCache;
}

export function saveEscalationQueue(items: QueuedEscalationItem[]): void {
  queueCache = items;
  void idbSet(ESCALATION_QUEUE_KEY, items).then((ok) => {
    if (ok) return;
    // No IndexedDB (private mode, very old browser): fall back to localStorage, and if
    // that is full, keep every note and drop the photos, since notes matter more.
    try {
      localStorage.setItem(ESCALATION_QUEUE_KEY, JSON.stringify(items));
    } catch {
      try {
        const withoutPhotos = items.map((item) =>
          item.labelPhoto
            ? { ...item, labelPhoto: undefined, labelNote: 'The label photo could not be kept: phone storage was full.' }
            : item
        );
        localStorage.setItem(ESCALATION_QUEUE_KEY, JSON.stringify(withoutPhotos));
      } catch (err) {
        console.warn('[HarvestSafe] Could not save the offline queue:', err);
      }
    }
  });
}

const bySprayDateDesc = (a: SprayRecord, b: SprayRecord) => b.sprayDate.localeCompare(a.sprayDate);

/**
 * Combine this phone's copy with the server's. Pure, so it can be tested.
 *
 * - A record the server has is taken from the server (it is the source of truth).
 * - A record only this phone has, and that never reached the server (`pending_sync`) or
 *   was never meant to (`local_only`, e.g. sample plots), is kept: it is unsent work.
 * - A record only this phone has but marked `synced` was deleted elsewhere: drop it.
 */
export function mergeRecords(local: SprayRecord[], remote: SprayRecord[]): SprayRecord[] {
  const merged = new Map<string, SprayRecord>();
  for (const r of remote) merged.set(r.id, { ...r, syncStatus: 'synced' });
  for (const r of local) {
    if (merged.has(r.id)) continue;
    if (r.syncStatus === 'pending_sync' || r.syncStatus === 'local_only') merged.set(r.id, r);
  }
  return [...merged.values()].sort(bySprayDateDesc);
}

/**
 * Load spray records from user-isolated Firestore path `users/{uid}/spray_records`
 * (with offline IndexedDB cache) when configured, otherwise from localStorage.
 */
export async function fetchAllRecords(): Promise<SprayRecord[]> {
  const rt = getFirebaseRuntime();
  const local = loadLocalRecords();

  if (!rt.configured || !rt.db) {
    return local;
  }

  try {
    const uid = await ensureGrowerUid();
    if (!uid) return local;

    const q = query(
      collection(rt.db, 'users', uid, 'spray_records'),
      orderBy('sprayDate', 'desc')
    );
    const snap = await getDocs(q);
    // Offline, getDocs answers from Firestore's own cache, which may not be complete:
    // never drop a local record on the strength of an offline read.
    if (snap.metadata.fromCache) {
      const cached = snap.docs.map((d) => ({ ...(d.data() as SprayRecord), id: d.id }));
      const ids = new Set(cached.map((r) => r.id));
      return [...cached, ...local.filter((r) => !ids.has(r.id))].sort(bySprayDateDesc);
    }
    const remote = snap.docs.map((d) => ({ ...(d.data() as SprayRecord), id: d.id }));
    const merged = mergeRecords(local, remote);
    saveLocalRecords(merged);
    return merged;
  } catch (err) {
    console.warn('[HarvestSafe] Firestore read fell back to local cache:', err);
    return local;
  }
}

/**
 * Send every record this phone holds that never reached the server: saved before the
 * grower had an account (first use with no signal), or whose write failed. Runs at start
 * and whenever signal returns. Returns the records that are now synced.
 */
export async function syncPendingRecords(): Promise<SprayRecord[]> {
  const rt = getFirebaseRuntime();
  if (!rt.configured || !rt.db || !navigator.onLine) return [];
  const pending = loadLocalRecords().filter((r) => r.syncStatus === 'pending_sync');
  if (pending.length === 0) return [];
  const uid = await ensureGrowerUid();
  if (!uid) return [];

  const sent: SprayRecord[] = [];
  for (const rec of pending) {
    const synced: SprayRecord = { ...rec, syncStatus: 'synced' };
    try {
      await setDoc(doc(rt.db, 'users', uid, 'spray_records', rec.id), synced);
      sent.push(synced);
    } catch (err) {
      console.warn('[HarvestSafe] Pending record still not sent:', rec.id, err);
    }
  }
  if (sent.length > 0) {
    const byId = new Map(sent.map((r) => [r.id, r]));
    saveLocalRecords(loadLocalRecords().map((r) => byId.get(r.id) ?? r));
  }
  return sent;
}

/**
 * Save a grower-confirmed spray record to localStorage immediately
 * and sync to `users/{uid}/spray_records/{id}` in Firestore.
 */
export async function persistSprayRecord(record: SprayRecord): Promise<SprayRecord> {
  const rt = getFirebaseRuntime();
  const syncedRecord: SprayRecord = {
    ...record,
    syncStatus: !rt.configured ? 'local_only' : navigator.onLine ? 'synced' : 'pending_sync',
  };

  const saveLocally = (rec: SprayRecord) => {
    const existing = loadLocalRecords().filter((r) => r.id !== rec.id);
    saveLocalRecords([rec, ...existing].sort((a, b) => b.sprayDate.localeCompare(a.sprayDate)));
  };
  saveLocally(syncedRecord);

  if (rt.configured && rt.db) {
    try {
      const uid = await ensureGrowerUid();
      if (!uid) {
        // No account yet (first use with no signal): keep it as unsent so
        // syncPendingRecords sends it once there is one.
        const pending: SprayRecord = { ...syncedRecord, syncStatus: 'pending_sync' };
        saveLocally(pending);
        return pending;
      }
      {
        const write = setDoc(
          doc(rt.db, 'users', uid, 'spray_records', syncedRecord.id),
          { ...syncedRecord, syncStatus: 'synced' }
        );
        if (!navigator.onLine) {
          // setDoc only resolves on server ack. Offline, Firestore keeps the write in its
          // IndexedDB queue and sends it later, so don't block the save on it.
          write.catch((err) => console.warn('[HarvestSafe] Queued Firestore write failed:', err));
          return syncedRecord;
        }
        await write;
      }
    } catch (err) {
      // Never show "synced" for a record the server refused.
      console.warn('[HarvestSafe] Firestore write failed:', err);
      const pending: SprayRecord = { ...syncedRecord, syncStatus: 'pending_sync' };
      saveLocally(pending);
      return pending;
    }
  }

  return syncedRecord;
}

export async function removeSprayRecord(id: string): Promise<void> {
  const updated = loadLocalRecords().filter((r) => r.id !== id);
  saveLocalRecords(updated);

  const rt = getFirebaseRuntime();
  if (rt.configured && rt.db) {
    try {
      const uid = await ensureGrowerUid();
      if (uid) {
        await deleteDoc(doc(rt.db, 'users', uid, 'spray_records', id));
      }
    } catch (err) {
      console.warn('[HarvestSafe] Firestore delete warning:', err);
    }
  }
}

/**
 * Seed 3 realistic global demo plots (SAFE, WAIT, and MRL RESTRICTED).
 */
export function buildSampleDemoRecords(): SprayRecord[] {
  const today = formatIsoDate(new Date());

  const lambda = DEFAULT_PRODUCTS.find((p) => p.id === 'lambda-cyhalothrin')!;
  const spinosad = DEFAULT_PRODUCTS.find((p) => p.id === 'spinosad')!;
  const dichlorvos = DEFAULT_PRODUCTS.find((p) => p.id === 'dichlorvos')!;

  const r1Date = addDaysIso(today, -2); // WAIT 3 days (5d PHI on tomato)
  const r1Math = computeSafetyIntervals(lambda, 'tomato', r1Date, today);

  const r2Date = addDaysIso(today, -10); // SAFE + EU/US/OMRI Organic Eligible (7d PHI on grape ended)
  const r2Math = computeSafetyIntervals(spinosad, 'grape', r2Date, today);

  const r3Date = addDaysIso(today, -4); // RESTRICTED (21d PHI + EU/EPA Export Ban Alert)
  const r3Math = computeSafetyIntervals(dichlorvos, 'beans', r3Date, today);

  const createdAt = new Date().toISOString();

  return [
    {
      id: 'demo-1',
      rawInput: 'Sprayed Karate Zeon on tomatoes two days ago, North Block.',
      productId: lambda.id,
      productName: 'Karate Zeon (lambda-cyhalothrin)',
      activeIngredient: lambda.activeIngredient,
      crop: 'tomato',
      plot: 'North Block',
      plotAreaHa: 1.8,
      gpsCoords: '36.4681, -119.6204',
      sprayDate: r1Date,
      phiDays: r1Math.phiDays,
      reiHours: r1Math.reiHours,
      safeHarvestDate: r1Math.safeHarvestDate,
      safeReentryIso: r1Math.safeReentryIso,
      markets: lambda.markets,
      confirmedByFarmer: true,
      integrityHash: makeQuickSyncHash(`demo-1|${r1Date}|North Block`),
      syncStatus: 'local_only',
      inferenceRoute: 'ON_DEVICE_FIREBASE',
      createdAt,
    },
    {
      id: 'demo-2',
      rawInput: 'Applied Entrust (Spinosad) on grapes in Vineyard B 10 days ago.',
      productId: spinosad.id,
      productName: 'Entrust (spinosad)',
      activeIngredient: spinosad.activeIngredient,
      crop: 'grape',
      plot: 'Vineyard B',
      plotAreaHa: 2.6,
      gpsCoords: '36.4755, -119.6166',
      sprayDate: r2Date,
      phiDays: r2Math.phiDays,
      reiHours: r2Math.reiHours,
      safeHarvestDate: r2Math.safeHarvestDate,
      safeReentryIso: r2Math.safeReentryIso,
      markets: spinosad.markets,
      confirmedByFarmer: true,
      integrityHash: makeQuickSyncHash(`demo-2|${r2Date}|Vineyard B`),
      syncStatus: 'local_only',
      inferenceRoute: 'ON_DEVICE_FIREBASE',
      createdAt,
    },
    {
      id: 'demo-3',
      rawInput: 'Applied DDVP on beans in Lot 3 four days ago.',
      productId: dichlorvos.id,
      productName: 'DDVP (dichlorvos)',
      activeIngredient: dichlorvos.activeIngredient,
      crop: 'beans',
      plot: 'Lot 3',
      plotAreaHa: 0.8,
      gpsCoords: '36.4684, -119.6249',
      sprayDate: r3Date,
      phiDays: r3Math.phiDays,
      reiHours: r3Math.reiHours,
      safeHarvestDate: r3Math.safeHarvestDate,
      safeReentryIso: r3Math.safeReentryIso,
      markets: dichlorvos.markets,
      restrictedWarning: dichlorvos.restrictedWarning,
      confirmedByFarmer: true,
      integrityHash: makeQuickSyncHash(`demo-3|${r3Date}|Lot 3`),
      syncStatus: 'local_only',
      inferenceRoute: 'ON_DEVICE_FIREBASE',
      createdAt,
    },
  ];
}
