// The label table lives in Firestore (label_products/{id}): one document per active
// ingredient, readable by anyone, written only here. Phones subscribe to it, so a change
// reaches every open phone at once, and Firestore's offline cache keeps it on the phone.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

export const LABELS = 'label_products';
export const LABEL_META = 'label_meta/current';

/** The reviewed table (exported from the app by scripts/export-label-table.ts). */
export function loadCuratedLabels() {
  return JSON.parse(readFileSync(new URL('./data/curated-labels.json', import.meta.url), 'utf8'));
}

/** JSON with object keys sorted at every level, so equal content always hashes the same. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Stable content hash of one label (nested crop intervals included), so unchanged documents aren't rewritten. */
export function labelHash(entry) {
  return createHash('sha256').update(canonical(entry)).digest('hex').slice(0, 16);
}

/**
 * Pure: given what Firestore holds and the reviewed list, decide what to write.
 * - New or changed reviewed labels are upserted (tagged origin "curated").
 * - A curated label no longer in the reviewed list is deleted.
 * - Labels from other origins (registry imports, approved grower bottles) are never
 *   touched here; their own importers own them.
 */
export function planLabelWrites(current, curated) {
  const byId = new Map(current.map((d) => [d.id, d]));
  const upserts = [];
  for (const entry of curated) {
    const hash = labelHash(entry);
    const existing = byId.get(entry.id);
    if (existing && existing.origin !== 'curated') continue; // never overwrite another importer's row
    if (!existing || existing.contentHash !== hash) upserts.push({ ...entry, origin: 'curated', contentHash: hash });
  }
  const wanted = new Set(curated.map((e) => e.id));
  const deletes = current.filter((d) => d.origin === 'curated' && !wanted.has(d.id)).map((d) => d.id);
  return { upserts, deletes };
}

/** Bring Firestore in line with the reviewed list. Returns what changed. */
export async function refreshCuratedLabels({ db = getFirestore(), curated = loadCuratedLabels() } = {}) {
  const snap = await db.collection(LABELS).get();
  const current = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const { upserts, deletes } = planLabelWrites(current, curated);
  const writer = db.bulkWriter();
  const byId = new Map(current.map((d) => [d.id, d]));
  for (const e of upserts) {
    // Keep what other importers added to the document (the EU registry section).
    const prev = byId.get(e.id);
    const keep = prev?.eu ? { eu: prev.eu, euHash: prev.euHash } : {};
    writer.set(db.collection(LABELS).doc(e.id), { ...e, ...keep, updatedAt: FieldValue.serverTimestamp() });
  }
  for (const id of deletes) writer.delete(db.collection(LABELS).doc(id));
  await writer.close();
  const total = snap.size + upserts.filter((u) => !current.some((c) => c.id === u.id)).length - deletes.length;
  await db.doc(LABEL_META).set({ count: total, curatedCount: curated.length, updatedAt: FieldValue.serverTimestamp() });
  return { upserted: upserts.length, deleted: deletes.length, total };
}
