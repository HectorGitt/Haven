// Runs against the Firestore emulator (see account.emulator.test.js for the command).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { LABELS, LABEL_META, loadCuratedLabels, refreshCuratedLabels } from './labels.js';

before(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with the Firestore emulator.');
  if (!getApps().length) initializeApp({ projectId: 'demo-haven' });
});

test('the reviewed table loads into Firestore, and only real changes are rewritten', async () => {
  const db = getFirestore();
  const curated = loadCuratedLabels();
  await db.collection(LABELS).doc('bifenthrin').set({ id: 'bifenthrin', origin: 'registry', defaultPhiDays: 7 });

  const first = await refreshCuratedLabels({ db, curated });
  assert.equal(first.upserted, curated.length);
  assert.equal((await db.collection(LABELS).get()).size, curated.length + 1);
  assert.equal((await db.doc(LABEL_META).get()).data().count, curated.length + 1);

  const again = await refreshCuratedLabels({ db, curated });
  assert.deepEqual([again.upserted, again.deleted], [0, 0], 'nothing changed, nothing rewritten');

  const changed = curated.map((e) =>
    e.id === 'lambda-cyhalothrin' ? { ...e, cropPhiDays: { ...e.cropPhiDays, tomato: 9 } } : e
  );
  const third = await refreshCuratedLabels({ db, curated: changed });
  assert.equal(third.upserted, 1);
  assert.equal((await db.doc(`${LABELS}/lambda-cyhalothrin`).get()).data().cropPhiDays.tomato, 9);
  assert.equal((await db.doc(`${LABELS}/bifenthrin`).get()).data().origin, 'registry', 'registry row untouched');
});
