import { test } from 'node:test';
import assert from 'node:assert/strict';
import { labelHash, loadCuratedLabels, planLabelWrites } from './labels.js';

const karate = { id: 'lambda-cyhalothrin', defaultPhiDays: 7, cropPhiDays: { tomato: 5 } };
const dithane = { id: 'mancozeb', defaultPhiDays: 7, cropPhiDays: {} };
const stored = (e, origin = 'curated') => ({ ...e, origin, contentHash: labelHash(e) });

test('an empty table gets every reviewed label', () => {
  const { upserts, deletes } = planLabelWrites([], [karate, dithane]);
  assert.deepEqual(upserts.map((u) => [u.id, u.origin]), [['lambda-cyhalothrin', 'curated'], ['mancozeb', 'curated']]);
  assert.deepEqual(deletes, []);
});

test('unchanged labels are not rewritten; changed ones are', () => {
  const changed = { ...karate, cropPhiDays: { tomato: 7 } };
  const { upserts } = planLabelWrites([stored(karate), stored(dithane)], [changed, dithane]);
  assert.deepEqual(upserts.map((u) => u.id), ['lambda-cyhalothrin']);
  assert.equal(upserts[0].cropPhiDays.tomato, 7);
});

test('a reviewed label that was removed is deleted', () => {
  const { deletes } = planLabelWrites([stored(karate), stored(dithane)], [karate]);
  assert.deepEqual(deletes, ['mancozeb']);
});

test("rows from other importers are never overwritten or deleted", () => {
  const fromRegistry = stored({ id: 'bifenthrin', defaultPhiDays: 7, cropPhiDays: {} }, 'registry');
  const clash = stored({ ...karate, defaultPhiDays: 99 }, 'registry');
  const { upserts, deletes } = planLabelWrites([fromRegistry, clash], [karate]);
  assert.deepEqual(upserts, []);
  assert.deepEqual(deletes, []);
});

test('the shipped reviewed table loads and every entry has an id', () => {
  const curated = loadCuratedLabels();
  assert.ok(curated.length >= 32);
  assert.ok(curated.every((e) => typeof e.id === 'string' && e.id.length > 0));
});
