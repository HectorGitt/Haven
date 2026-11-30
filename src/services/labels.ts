/**
 * The label table: every waiting period Haven uses comes from here, never from the AI.
 * It lives in Firestore (label_products), written only by the server. The app subscribes,
 * so a correction reaches every open phone at once, and Firestore's offline cache keeps the
 * table on the phone. The copy built into the app is the floor for a first launch with no
 * signal.
 */
import { collection, onSnapshot } from 'firebase/firestore';
import { getFirebaseRuntime } from './firebase';
import { DEFAULT_PRODUCTS } from '../data/products';
import type { ProductEntry } from '../types';

export type LabelSource = 'firestore' | 'firestore_cached' | 'bundled';

/** Server bookkeeping fields that aren't part of a label. */
const SERVER_FIELDS = ['origin', 'contentHash', 'updatedAt', 'euHash'] as const;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2024-06-30' -> '30 Jun 2024'. */
function euDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/**
 * Pure: apply the EU registry import to a label. It can only make a label stricter: when the
 * EU no longer approves one of its active substances, EU export is held and the label says why.
 * A label the reviewed table already holds for the EU is left as reviewed.
 */
export function applyEuRegistry(p: ProductEntry): ProductEntry {
  if (!p.eu || p.eu.approved !== false || !p.markets.euExportAllowed) return p;
  const notApproved = p.eu.substances.filter((s) => s.status !== 'Approved');
  if (!notApproved.length) return p;
  const what = notApproved
    .map((s) => (s.expiryDate ? `${s.name} (approval ended ${euDay(s.expiryDate)})` : s.name))
    .join(', ');
  const euNote = `Not approved in the EU: ${what}. Source: EU Pesticides Database. Residues risk rejection at the EU border.`;
  return {
    ...p,
    markets: { ...p.markets, euExportAllowed: false, euMrlNote: euNote },
    restrictedWarning: p.restrictedWarning ? `${p.restrictedWarning} ${euNote}` : euNote,
  };
}

/** Pure: turn label documents into the table, keeping built-in labels the server lacks. */
export function toLabelTable(docs: Record<string, unknown>[]): ProductEntry[] {
  const fromServer = docs
    .map((d) => {
      const entry = { ...d } as Record<string, unknown>;
      for (const f of SERVER_FIELDS) delete entry[f];
      return applyEuRegistry(entry as unknown as ProductEntry);
    })
    .filter(
      (p) =>
        typeof p.id === 'string' &&
        typeof p.defaultPhiDays === 'number' &&
        typeof p.reiHours === 'number' &&
        Array.isArray(p.commonBrands)
    );
  const ids = new Set(fromServer.map((p) => p.id));
  return [...fromServer, ...DEFAULT_PRODUCTS.filter((p) => !ids.has(p.id))];
}

/** Subscribe to the label table. Calls back with the built-in copy first, then live data. */
export function subscribeLabelTable(onTable: (products: ProductEntry[], source: LabelSource) => void): () => void {
  onTable(DEFAULT_PRODUCTS, 'bundled');
  const rt = getFirebaseRuntime();
  if (!rt.configured || !rt.db) return () => {};
  return onSnapshot(
    collection(rt.db, 'label_products'),
    { includeMetadataChanges: true },
    (snap) => {
      if (snap.empty) return; // not loaded yet, or nothing cached: keep what we have
      onTable(
        toLabelTable(snap.docs.map((d) => ({ ...d.data(), id: d.id }))),
        snap.metadata.fromCache ? 'firestore_cached' : 'firestore'
      );
    },
    (err) => console.warn('[Haven] Label table listener:', err)
  );
}
