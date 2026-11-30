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

/** Pure: turn label documents into the table, keeping built-in labels the server lacks. */
export function toLabelTable(docs: Record<string, unknown>[]): ProductEntry[] {
  const fromServer = docs
    .map((d) => {
      const entry = { ...d } as Record<string, unknown>;
      for (const f of SERVER_FIELDS) delete entry[f];
      return entry as unknown as ProductEntry;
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
