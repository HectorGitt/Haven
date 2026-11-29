// The label table the server loads into Firestore must match the copy built into the app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_PRODUCTS } from '../src/data/products';
import { toLabelTable } from '../src/services/labels';

test('functions/data/curated-labels.json matches the bundled table (run scripts/export-label-table.ts)', () => {
  const exported = JSON.parse(readFileSync('functions/data/curated-labels.json', 'utf8'));
  assert.deepEqual(exported, JSON.parse(JSON.stringify(DEFAULT_PRODUCTS)));
});

test('every reviewed label cites its source and has sane intervals', () => {
  for (const p of DEFAULT_PRODUCTS) {
    assert.ok(p.labelCitation && p.labelCitation.length > 8, `${p.id} needs a citation`);
    assert.ok(p.defaultPhiDays >= 0 && p.defaultPhiDays <= 365, `${p.id} PHI`);
    assert.ok(p.reiHours >= 0 && p.reiHours <= 720, `${p.id} REI`);
    for (const [crop, d] of Object.entries(p.cropPhiDays)) assert.ok(d >= 0 && d <= 365, `${p.id} ${crop}`);
  }
});

test('label documents become the table: server fields dropped, missing built-in labels kept', () => {
  const karate = DEFAULT_PRODUCTS.find((p) => p.id === 'lambda-cyhalothrin')!;
  const table = toLabelTable([
    { ...karate, defaultPhiDays: 11, origin: 'curated', contentHash: 'abc', updatedAt: { seconds: 1 } },
    { id: 'broken-row', defaultPhiDays: 'seven' },
  ]);
  const fromServer = table.find((p) => p.id === 'lambda-cyhalothrin')!;
  assert.equal(fromServer.defaultPhiDays, 11, 'the server copy wins');
  assert.equal('origin' in fromServer || 'contentHash' in fromServer || 'updatedAt' in fromServer, false);
  assert.equal(table.some((p) => p.id === 'broken-row'), false, 'malformed rows are ignored');
  assert.equal(table.length, DEFAULT_PRODUCTS.length, 'every other built-in label is still there');
});
