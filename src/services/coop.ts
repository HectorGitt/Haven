import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { ensureGrowerUid, getFirebaseRuntime } from './firebase';
import { diffDaysIso, formatIsoDate, normalizeCropName } from '../engine/safetyMath';
import type { CoopMemberLot, CoopSession, HarvestSafetyState, PlotSafetySummary } from '../types';

const SESSION_KEY = 'haven_coop_session_v1';
const LOCAL_COOP_LOTS_PREFIX = 'haven_coop_local_lots_';
const LOCAL_DEVICE_UID_KEY = 'haven_local_device_uid_v1';

function getLocalDeviceUid(): string {
  try {
    let id = localStorage.getItem(LOCAL_DEVICE_UID_KEY);
    if (!id) {
      const rand = Math.random().toString(36).slice(2, 10);
      id = `local_${rand}`;
      localStorage.setItem(LOCAL_DEVICE_UID_KEY, id);
    }
    return id;
  } catch {
    return 'local_solo';
  }
}

export function normalizeCoopCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 12);
}

export function generateCoopCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export function loadCoopSession(): CoopSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CoopSession;
    return parsed?.code ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCoopSession(session: CoopSession | null): void {
  try {
    if (!session) localStorage.removeItem(SESSION_KEY);
    else localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

function loadLocalRoomLots(code: string): CoopMemberLot[] {
  try {
    const raw = localStorage.getItem(`${LOCAL_COOP_LOTS_PREFIX}${code}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CoopMemberLot[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalRoomLots(code: string, lots: CoopMemberLot[]): void {
  try {
    localStorage.setItem(`${LOCAL_COOP_LOTS_PREFIX}${code}`, JSON.stringify(lots));
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('haven_coop_live');
      ch.postMessage({ code });
      ch.close();
    }
  } catch {
    // Ignore
  }
}

function slugKey(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'plot';
}

/**
 * Create or join a live Cooperative room by 4–12 character code.
 * Uses Firestore when configured + online, and falls back seamlessly to
 * cross-tab local room sync in Local Demo Mode or while offline.
 */
export async function joinOrCreateCoopRoom(input: {
  code: string;
  coopName?: string;
  growerName: string;
  farmCode: string;
}): Promise<{ session: CoopSession; mode: 'firestore' | 'local' }> {
  const code = normalizeCoopCode(input.code);
  if (code.length < 4) {
    throw new Error('Co-op code must be at least 4 characters (letters or numbers).');
  }
  const growerName = input.growerName.trim().slice(0, 120) || 'Member farm';
  const farmCode = input.farmCode.trim().toUpperCase().slice(0, 40) || 'FARM-01';
  const now = new Date().toISOString();

  const rt = getFirebaseRuntime();
  let coopName = input.coopName?.trim().slice(0, 120) || `Co-op ${code}`;
  let mode: 'firestore' | 'local' = 'local';

  if (rt.configured && rt.db && navigator.onLine) {
    const uid = await ensureGrowerUid();
    if (uid) {
      const roomRef = doc(rt.db, 'coops', code);
      const existing = await getDoc(roomRef);
      if (existing.exists()) {
        const data = existing.data() as { name?: string };
        if (data.name) coopName = data.name;
        await ensureMembership({ code, coopName, growerName, farmCode, joinedAt: now });
      } else {
        // A new room and its creator's manager membership, in one write.
        const batch = writeBatch(rt.db);
        batch.set(roomRef, { code, name: coopName, createdByUid: uid, createdAt: now, updatedAt: now });
        batch.set(doc(rt.db, 'coops', code, 'members', uid), {
          role: 'manager',
          growerName,
          farmCode,
          joinedAt: now,
        });
        await batch.commit();
        membershipChecked.add(`${code}/${uid}`);
      }
      mode = 'firestore';
    }
  }

  const session: CoopSession = {
    code,
    coopName,
    growerName,
    farmCode,
    joinedAt: now,
  };
  saveCoopSession(session);
  return { session, mode };
}

export type CoopRole = 'manager' | 'grower' | 'inspector';

export interface CoopMember {
  uid: string;
  role: CoopRole;
  growerName: string;
  farmCode?: string;
  joinedAt: string;
}

const membershipChecked = new Set<string>();

/**
 * Make sure this grower has a membership in the room. Only members can read a room's lots,
 * so rooms joined before roles existed get one on first use: the room's creator becomes
 * its manager, everyone else a grower. Runs once per room per session.
 */
export async function ensureMembership(session: CoopSession): Promise<CoopRole | null> {
  const rt = getFirebaseRuntime();
  if (!rt.configured || !rt.db || !navigator.onLine) return null;
  const uid = await ensureGrowerUid();
  if (!uid) return null;
  const key = `${session.code}/${uid}`;
  const ref = doc(rt.db, 'coops', session.code, 'members', uid);
  try {
    const mine = await getDoc(ref);
    if (mine.exists()) {
      membershipChecked.add(key);
      return (mine.data() as CoopMember).role;
    }
  } catch {
    // Not a member yet: reading your own membership is refused until it exists.
  }
  if (membershipChecked.has(key)) return null;
  try {
    const room = await getDoc(doc(rt.db, 'coops', session.code));
    if (!room.exists()) return null;
    const role: CoopRole = (room.data() as { createdByUid?: string }).createdByUid === uid ? 'manager' : 'grower';
    await setDoc(ref, {
      role,
      growerName: session.growerName.slice(0, 120) || 'Member farm',
      farmCode: session.farmCode.slice(0, 40),
      joinedAt: session.joinedAt || new Date().toISOString(),
    });
    membershipChecked.add(key);
    return role;
  } catch (err) {
    console.warn('[Haven] Could not join the co-op room:', err);
    return null;
  }
}

/** Live list of the room's members (members only). */
export function subscribeCoopMembers(code: string, onMembers: (members: CoopMember[]) => void): () => void {
  const rt = getFirebaseRuntime();
  if (!rt.configured || !rt.db) return () => {};
  const db = rt.db;
  let unsub: Unsubscribe | null = null;
  let cancelled = false;
  void ensureGrowerUid().then((uid) => {
    if (!uid || cancelled) return;
    unsub = onSnapshot(
      collection(db, 'coops', code, 'members'),
      (snap) =>
        onMembers(
          snap.docs
            .map((d) => ({ ...(d.data() as Omit<CoopMember, 'uid'>), uid: d.id }))
            .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt))
        ),
      (err) => console.warn('[Haven] Co-op members listener:', err)
    );
  });
  return () => {
    cancelled = true;
    unsub?.();
  };
}

/** Leave a room: remove your lots from it, then your membership. */
export async function leaveCoopRoom(code: string): Promise<void> {
  const rt = getFirebaseRuntime();
  if (!rt.configured || !rt.db || !navigator.onLine) return;
  const uid = rt.auth?.currentUser?.uid;
  if (!uid) return;
  try {
    const mine = await getDocs(query(collection(rt.db, 'coops', code, 'lots'), where('ownerUid', '==', uid)));
    const batch = writeBatch(rt.db);
    mine.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(rt.db, 'coops', code, 'members', uid));
    await batch.commit();
    membershipChecked.delete(`${code}/${uid}`);
  } catch (err) {
    console.warn('[Haven] Leaving the co-op room did not finish:', err);
  }
}

/** Managers: change a member's role. */
export async function setMemberRole(code: string, memberUid: string, role: CoopRole): Promise<void> {
  const rt = getFirebaseRuntime();
  if (!rt.db) return;
  await updateDoc(doc(rt.db, 'coops', code, 'members', memberUid), { role });
}

/** Managers: remove a member and the lots they published in this room. */
export async function removeMember(code: string, memberUid: string): Promise<void> {
  const rt = getFirebaseRuntime();
  if (!rt.db) return;
  const lots = await getDocs(query(collection(rt.db, 'coops', code, 'lots'), where('ownerUid', '==', memberUid)));
  const batch = writeBatch(rt.db);
  lots.docs.forEach((d) => batch.delete(d.ref));
  batch.delete(doc(rt.db, 'coops', code, 'members', memberUid));
  await batch.commit();
}

/**
 * Publish this grower's confirmed plot summaries into the active Co-op room
 * so the packhouse gatekeeper and other co-op members see live harvest readiness.
 */
export async function syncPlotsToCoopRoom(
  session: CoopSession,
  plots: PlotSafetySummary[],
  defaultLotKg = 1200
): Promise<void> {
  const rt = getFirebaseRuntime();
  const uid = (rt.configured ? await ensureGrowerUid() : null) ?? getLocalDeviceUid();
  const now = new Date().toISOString();

  const myLots: CoopMemberLot[] = plots.map((p) => {
    const lotId = `${uid}_${slugKey(p.plot)}_${slugKey(normalizeCropName(p.crop))}`;
    const estimatedKg = Math.max(100, Math.round((p.plotAreaHa || 1) * defaultLotKg));
    return {
      id: lotId,
      ownerUid: uid,
      growerName: session.growerName,
      farmCode: session.farmCode,
      plot: p.plot.slice(0, 120),
      crop: p.crop.slice(0, 80),
      estimatedKg,
      lastProduct: p.latestRecord.productName.slice(0, 200),
      lastSprayDate: p.latestRecord.sprayDate,
      safeHarvestDate: p.safeHarvestDate,
      daysRemaining: p.daysRemaining,
      repeatSprays14d: p.repeatWarning?.count14d ?? 1,
      status: p.status,
      euExportEligible: p.euExportEligible,
      usEpaEligible: p.usEpaEligible,
      omriOrganicEligible: p.omriOrganicEligible,
      integrityHash: p.latestRecord.integrityHash,
      updatedAt: now,
      createdAt: now,
    } as CoopMemberLot & { createdAt: string };
  });

  // Always update local room mirror immediately
  const others = loadLocalRoomLots(session.code).filter((l) => l.ownerUid !== uid);
  saveLocalRoomLots(session.code, [...myLots, ...others]);

  if (rt.configured && rt.db && uid && !uid.startsWith('local_')) {
    try {
      const role = await ensureMembership(session);
      if (role === 'inspector') return; // inspectors read lots; they don't publish
      for (const lot of myLots) {
        const payload: Record<string, unknown> = {
          id: lot.id,
          ownerUid: uid,
          growerName: lot.growerName,
          farmCode: lot.farmCode,
          plot: lot.plot,
          crop: lot.crop,
          estimatedKg: lot.estimatedKg,
          lastProduct: lot.lastProduct,
          lastSprayDate: lot.lastSprayDate,
          safeHarvestDate: lot.safeHarvestDate,
          daysRemaining: lot.daysRemaining,
          repeatSprays14d: lot.repeatSprays14d ?? 1,
          status: lot.status,
          euExportEligible: lot.euExportEligible,
          usEpaEligible: lot.usEpaEligible,
          omriOrganicEligible: lot.omriOrganicEligible,
          integrityHash: lot.integrityHash,
          updatedAt: now,
        };
        const write = setDoc(doc(rt.db, 'coops', session.code, 'lots', lot.id), payload, {
          merge: true,
        });
        if (navigator.onLine) await write;
        else write.catch(() => {});
      }
    } catch (err) {
      console.warn('[Haven] Co-op lot sync warning:', err);
    }
  }
}

export async function removeUserLotsFromCoop(
  code: string,
  lotIds: string[]
): Promise<void> {
  const rt = getFirebaseRuntime();
  const uid = (rt.configured ? await ensureGrowerUid() : null) ?? getLocalDeviceUid();
  const kept = loadLocalRoomLots(code).filter((l) => l.ownerUid !== uid && !lotIds.includes(l.id));
  saveLocalRoomLots(code, kept);

  if (rt.configured && rt.db && uid && !uid.startsWith('local_')) {
    for (const id of lotIds) {
      try {
        await deleteDoc(doc(rt.db, 'coops', code, 'lots', id));
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}

/**
 * Subscribe to live member lots in a Cooperative room (`onSnapshot` on Firestore
 * + `BroadcastChannel` for instant multi-tab local sync).
 * Recomputes `daysRemaining` against today's date so stale wait counts never appear.
 */
export function subscribeCoopLots(
  code: string,
  onLots: (lots: CoopMemberLot[], liveSource: 'firestore' | 'local') => void
): () => void {
  const rt = getFirebaseRuntime();
  let unsubFirestore: Unsubscribe | null = null;
  // Once Firestore is delivering, the local cache is only a mirror of it: its change
  // notices (which this same tab also hears) must not relabel the room as local.
  let firestoreLive = false;
  let activeUid: string | null = rt.auth?.currentUser?.uid ?? null;
  const localUid = getLocalDeviceUid();

  const recomputeToday = (rawLots: CoopMemberLot[]): CoopMemberLot[] => {
    const today = formatIsoDate(new Date());
    return rawLots
      .map((l) => {
        const daysRemaining = Math.max(0, diffDaysIso(today, l.safeHarvestDate));
        const isYou = Boolean(
          (activeUid && l.ownerUid === activeUid) || l.ownerUid === localUid
        );
        const status: HarvestSafetyState =
          daysRemaining === 0
            ? 'SAFE'
            : l.status === 'RESTRICTED'
              ? 'RESTRICTED'
              : 'WAIT';
        return {
          ...l,
          daysRemaining,
          status,
          isCurrentUser: isYou,
        };
      })
      .sort((a, b) => Number(Boolean(b.isCurrentUser)) - Number(Boolean(a.isCurrentUser)));
  };

  // Emit local room cache immediately
  onLots(recomputeToday(loadLocalRoomLots(code)), 'local');

  if (rt.configured && rt.db) {
    void ensureGrowerUid().then((uid) => {
      activeUid = uid;
      if (!rt.db || !uid) return;
      unsubFirestore = onSnapshot(
        collection(rt.db, 'coops', code, 'lots'),
        (snap) => {
          const remote: CoopMemberLot[] = snap.docs.map((d) => ({
            ...(d.data() as CoopMemberLot),
            id: d.id,
          }));
          firestoreLive = true;
          saveLocalRoomLots(code, remote);
          onLots(recomputeToday(remote), 'firestore');
        },
        (err) => {
          console.warn('[Haven] Co-op live listener fallback:', err);
          firestoreLive = false;
          onLots(recomputeToday(loadLocalRoomLots(code)), 'local');
        }
      );
    });
  }

  let ch: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    ch = new BroadcastChannel('haven_coop_live');
    ch.onmessage = (ev: MessageEvent<{ code?: string }>) => {
      if (ev.data?.code === code && !firestoreLive) {
        onLots(recomputeToday(loadLocalRoomLots(code)), 'local');
      }
    };
  }

  const onStorage = (e: StorageEvent) => {
    if (e.key === `${LOCAL_COOP_LOTS_PREFIX}${code}` && !firestoreLive) {
      onLots(recomputeToday(loadLocalRoomLots(code)), 'local');
    }
  };
  window.addEventListener('storage', onStorage);

  return () => {
    unsubFirestore?.();
    ch?.close();
    window.removeEventListener('storage', onStorage);
  };
}
