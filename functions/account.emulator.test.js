// Runs against the Firestore and Auth emulators:
//   npx firebase-tools emulators:exec --only firestore,auth --project demo-haven "npm run test:emulator"
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { deleteGrowerData } from './account.js';

before(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Run with the Firestore and Auth emulators (see the comment at the top).');
  }
  if (!getApps().length) initializeApp({ projectId: 'demo-haven' });
});

test("deleting a grower removes all of their data and none of anyone else's", async () => {
  const db = getFirestore();
  const auth = getAuth();
  const me = 'grower-me-0001';
  const other = 'grower-other-0002';
  await auth.createUser({ uid: me });
  await auth.createUser({ uid: other });

  for (const uid of [me, other]) {
    await db.doc(`users/${uid}/spray_records/r1`).set({ plot: 'North Block' });
    await db.doc(`users/${uid}/shelf_products/s1`).set({ brandName: 'X' });
    await db.doc(`users/${uid}/devices/d1`).set({ token: 't' });
    await db.doc(`lot_passports/p-${uid}`).set({ ownerUid: uid });
    await db.doc(`coops/ROOM01/lots/l-${uid}`).set({ ownerUid: uid });
    await db.doc(`coops/ROOM02/lots/l-${uid}`).set({ ownerUid: uid });
    await db.doc(`rate_limits/${uid}_weather`).set({ uid, count: 1, start: 0 });
  }
  await db.doc('coops/ROOM01').set({ createdByUid: me, code: 'ROOM01' });

  const counts = await deleteGrowerData(me, { db, auth });
  assert.equal(counts.passports, 1);
  assert.equal(counts.coopLots, 2);
  assert.equal(counts.rateLimits, 1);
  assert.equal(counts.account, 'deleted');

  const exists = async (path) => (await db.doc(path).get()).exists;
  for (const path of [
    `users/${me}/spray_records/r1`,
    `users/${me}/shelf_products/s1`,
    `users/${me}/devices/d1`,
    `lot_passports/p-${me}`,
    `coops/ROOM01/lots/l-${me}`,
    `coops/ROOM02/lots/l-${me}`,
    `rate_limits/${me}_weather`,
  ]) {
    assert.equal(await exists(path), false, `${path} should be deleted`);
  }
  for (const path of [
    `users/${other}/spray_records/r1`,
    `lot_passports/p-${other}`,
    `coops/ROOM01/lots/l-${other}`,
    `rate_limits/${other}_weather`,
  ]) {
    assert.equal(await exists(path), true, `${path} belongs to someone else and must stay`);
  }
  assert.equal(await exists('coops/ROOM01'), true, 'a room others use stays');
  await assert.rejects(auth.getUser(me), /no user record|user-not-found/i);
  await auth.getUser(other);

  // Running it again is safe (a retry after a partial failure).
  const again = await deleteGrowerData(me, { db, auth });
  assert.equal(again.account, 'already gone');
});
