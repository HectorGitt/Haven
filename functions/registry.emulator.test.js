// The EU import end to end against the Firestore emulator, with the EU servers stubbed.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { LABELS, labelHash, loadCuratedLabels, refreshCuratedLabels } from './labels.js';
import { EU_META, EU_MRLS, EU_SOURCES, EU_SUBSTANCES, refreshEuRegistry } from './registry.js';

before(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with the Firestore emulator.');
  if (!getApps().length) initializeApp({ projectId: 'demo-haven' });
});

const substances = [
  { substance_name: 'lambda-Cyhalothrin', substance_status: 'Approved', expiry_date: '31/01/2029', pest_res_mrl_webpage: 'x?pest_res_id_list=140' },
  { substance_name: 'Spinetoram', substance_status: 'Not approved', expiry_date: '30/06/2024', pest_res_mrl_webpage: 'x?pest_res_id_list=805' },
];
const limits = [
  { pesticide_residue_id: 140, product_code: '0231010', product_name: 'Tomatoes', mrl_value: '0.07', mrl_value_only: '0.07', applicability: 1, application_date: '11/02/2025', regulation_number: 'Reg. (EU) 2025/115' },
];
const ndjsonResponse = (rows) => new Response(rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
const stubFetch = (subs, mrls) => async (url) =>
  url === EU_SOURCES.substances ? ndjsonResponse(subs) : url === EU_SOURCES.mrls ? ndjsonResponse(mrls) : new Response('', { status: 404 });
const small = { minSubstances: 2, minLimits: 1, minCropLimits: 1 };

test('the EU section is written to labels, only when it changes, and survives the daily refresh', async () => {
  const db = getFirestore();
  await refreshCuratedLabels({ db, curated: loadCuratedLabels() });

  const first = await refreshEuRegistry({ db, fetchFn: stubFetch(substances, limits), labelHash, labelsCollection: LABELS, sanity: small });
  assert.ok(first.updated >= 2);
  const lambda = (await db.doc(`${LABELS}/lambda-cyhalothrin`).get()).data();
  assert.equal(lambda.eu.approved, true);
  assert.equal(lambda.eu.crops.tomato[0].value, 0.07);
  const spinetoram = (await db.doc(`${LABELS}/spinetoram`).get()).data();
  assert.equal(spinetoram.eu.approved, false);
  assert.equal(spinetoram.eu.crops.tomato[0].isDefault, true);

  const again = await refreshEuRegistry({ db, fetchFn: stubFetch(substances, limits), labelHash, labelsCollection: LABELS, sanity: small });
  assert.equal(again.updated, 0, 'unchanged EU data is not rewritten');

  // The daily reviewed-table refresh rewrites a changed label but keeps its EU section.
  const changed = loadCuratedLabels().map((e) => (e.id === 'lambda-cyhalothrin' ? { ...e, reiHours: 30 } : e));
  await refreshCuratedLabels({ db, curated: changed });
  const after = (await db.doc(`${LABELS}/lambda-cyhalothrin`).get()).data();
  assert.equal(after.reiHours, 30);
  assert.equal(after.eu?.crops?.tomato?.[0]?.value, 0.07, 'EU section kept');
});

test('a broken EU download writes nothing', async () => {
  const db = getFirestore();
  const before = (await db.doc(`${LABELS}/lambda-cyhalothrin`).get()).data().euHash;
  await assert.rejects(
    refreshEuRegistry({ db, fetchFn: stubFetch(substances.slice(0, 1), limits), labelHash, labelsCollection: LABELS, sanity: small }),
    /incomplete/
  );
  await assert.rejects(
    refreshEuRegistry({ db, fetchFn: async () => new Response('', { status: 503 }), labelHash, labelsCollection: LABELS, sanity: small }),
    /download failed/
  );
  assert.equal((await db.doc(`${LABELS}/lambda-cyhalothrin`).get()).data().euHash, before);
});

test('all EU substances and every current limit on the crops get their own collections', async () => {
  const db = getFirestore();
  const otherResidue = { ...limits[0], pesticide_residue_id: 555, pesticide_residue_name: 'Something else', mrl_value: '0.5', mrl_value_only: '0.5' };
  const subs = [...substances, { substance_name: 'Plant oils / Citronella oil', substance_status: 'Approved' }];

  const first = await refreshEuRegistry({ db, fetchFn: stubFetch(subs, [...limits, otherResidue]), labelHash, labelsCollection: LABELS, sanity: small });
  assert.equal(first.substances, 3);
  assert.equal(first.cropLimits, 2);
  assert.equal((await db.collection(EU_SUBSTANCES).get()).size, 3);
  const oil = (await db.doc(`${EU_SUBSTANCES}/Plant oils %2F Citronella oil`).get()).data();
  assert.equal(oil.name, 'Plant oils / Citronella oil');
  const other = (await db.doc(`${EU_MRLS}/555_0231010`).get()).data();
  assert.equal(other.value, 0.5);
  assert.deepEqual(other.crops, ['tomato']);
  assert.equal(other.residueName, 'Something else');
  assert.equal((await db.doc(EU_META).get()).data().cropLimits, 2);

  // The lookup the app will run for an unknown bottle: a lower-case name prefix.
  const found = await db.collection(EU_SUBSTANCES).where('searchName', '>=', 'plant oils').where('searchName', '<', 'plant oilt').get();
  assert.equal(found.size, 1);

  const again = await refreshEuRegistry({ db, fetchFn: stubFetch(subs, [...limits, otherResidue]), labelHash, labelsCollection: LABELS, sanity: small });
  assert.deepEqual([again.substancesWritten, again.mrlsWritten], [0, 0], 'unchanged rows are not rewritten');

  // The EU drops a substance and a limit: both go.
  const dropped = await refreshEuRegistry({ db, fetchFn: stubFetch(substances, limits), labelHash, labelsCollection: LABELS, sanity: small });
  assert.deepEqual([dropped.substancesDeleted, dropped.mrlsDeleted], [1, 1]);
  assert.equal((await db.doc(`${EU_MRLS}/555_0231010`).get()).exists, false);
});
