import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  setDoc,
} from 'firebase/firestore';
import { ensureGrowerUid, getFirebaseRuntime } from './firebase';
import type { ProductEntry, ShelfProductRecord } from '../types';

const SHELF_STORAGE_KEY = 'haven_shelf_products_v1';

export function loadLocalShelfProducts(): ShelfProductRecord[] {
  try {
    const raw = localStorage.getItem(SHELF_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ShelfProductRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalShelfProducts(items: ShelfProductRecord[]): void {
  try {
    localStorage.setItem(SHELF_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota issues
  }
}

export function shelfRecordToProductEntry(rec: ShelfProductRecord): ProductEntry {
  const brandLower = rec.brandName.toLowerCase();
  const activeLower = rec.activeIngredient.toLowerCase();
  return {
    id: rec.id,
    activeIngredient: rec.activeIngredient,
    commonBrands: [rec.brandName],
    aliases: Array.from(new Set([brandLower, activeLower.split(/\s+/)[0] || brandLower])).filter(
      (x) => x.length >= 3
    ),
    category: rec.category,
    whoClass: 'U',
    defaultPhiDays: rec.defaultPhiDays,
    cropPhiDays: {},
    reiHours: rec.reiHours,
    markets: {
      // Unverified custom bottle labels are conservatively held from automated EU/US export clearance
      euExportAllowed: false,
      usEpaAllowed: false,
      omriOrganic: false,
      euMrlNote: 'Grower-entered bottle label — verify destination export MRL manually.',
    },
    sourceType: 'grower_bottle_label',
    labelCitation:
      rec.labelCitation ||
      (rec.registrationNumber
        ? `Grower bottle label (Reg. ${rec.registrationNumber})`
        : 'Grower bottle label (confirmed by farmer)'),
    labelNote: 'Saved from physical product label by grower. Waiting period applies as confirmed.',
  };
}

export async function fetchShelfProducts(): Promise<ShelfProductRecord[]> {
  const rt = getFirebaseRuntime();
  const local = loadLocalShelfProducts();
  if (!rt.configured || !rt.db) return local;

  try {
    const uid = await ensureGrowerUid();
    if (!uid) return local;
    const snap = await getDocs(collection(rt.db, 'users', uid, 'shelf_products'));
    const remote: ShelfProductRecord[] = snap.docs.map((d) => ({
      ...(d.data() as ShelfProductRecord),
      id: d.id,
    }));
    if (remote.length > 0) {
      const byId = new Map(remote.map((r) => [r.id, r]));
      for (const l of local) if (!byId.has(l.id)) byId.set(l.id, l);
      const merged = [...byId.values()];
      saveLocalShelfProducts(merged);
      return merged;
    }
    return local;
  } catch {
    return local;
  }
}

export async function persistShelfProduct(rec: ShelfProductRecord): Promise<ShelfProductRecord> {
  const existing = loadLocalShelfProducts().filter((x) => x.id !== rec.id);
  const next = [rec, ...existing];
  saveLocalShelfProducts(next);

  const rt = getFirebaseRuntime();
  if (rt.configured && rt.db) {
    try {
      const uid = await ensureGrowerUid();
      if (uid) {
        const write = setDoc(doc(rt.db, 'users', uid, 'shelf_products', rec.id), rec);
        if (navigator.onLine) await write;
        else write.catch(() => {});
      }
    } catch (err) {
      console.warn('[Haven] Shelf product sync warning:', err);
    }
  }
  return rec;
}

export async function removeShelfProduct(id: string): Promise<void> {
  saveLocalShelfProducts(loadLocalShelfProducts().filter((x) => x.id !== id));
  const rt = getFirebaseRuntime();
  if (rt.configured && rt.db) {
    try {
      const uid = await ensureGrowerUid();
      if (uid) await deleteDoc(doc(rt.db, 'users', uid, 'shelf_products', id));
    } catch {
      // Ignore
    }
  }
}
