// "Delete my account and data": everything Haven holds about one grower, server-side.
// Order matters: data first, the sign-in account last. If anything fails part-way the
// grower can still sign in and run it again; every step is safe to repeat.
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

/** Where a grower's data lives. Exported so tests and the export can share one list. */
export const OWNED = {
  userTree: (uid) => `users/${uid}`, // spray_records, shelf_products, devices
  passports: 'lot_passports', // public crate QR passports, field ownerUid
  coopLots: 'lots', // coops/{code}/lots, field ownerUid (collection group)
  rateLimits: 'rate_limits', // per-endpoint counters, field uid
};

async function deleteQuery(db, query) {
  let deleted = 0;
  for (;;) {
    const snap = await query.limit(300).get();
    if (snap.empty) return deleted;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    deleted += snap.size;
  }
}

/**
 * Delete every document a grower owns, then their sign-in account. Co-op rooms they
 * created stay (other members use them); only their own lots in those rooms are removed.
 */
export async function deleteGrowerData(uid, { db = getFirestore(), auth = getAuth() } = {}) {
  if (typeof uid !== 'string' || uid.length < 6) throw new Error('A valid uid is required.');
  const counts = {};
  const userRef = db.doc(OWNED.userTree(uid));
  await db.recursiveDelete(userRef);
  counts.userTree = 'deleted';
  counts.passports = await deleteQuery(db, db.collection(OWNED.passports).where('ownerUid', '==', uid));
  counts.coopLots = await deleteQuery(db, db.collectionGroup(OWNED.coopLots).where('ownerUid', '==', uid));
  counts.rateLimits = await deleteQuery(db, db.collection(OWNED.rateLimits).where('uid', '==', uid));
  try {
    await auth.deleteUser(uid);
    counts.account = 'deleted';
  } catch (err) {
    if (err?.code !== 'auth/user-not-found') throw err;
    counts.account = 'already gone';
  }
  return counts;
}
