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

const euInfo = (status: string, expiryDate: string | null) => ({
  approved: status === 'Approved',
  substances: [{ name: 'Spinetoram', status, approvalDate: null, expiryDate, cas: null, residue: null }],
  crops: {},
  unmappedCrops: [],
  source: 'EU Pesticides Database',
  importedAt: '2026-11-30T00:00:00.000Z',
});

test('a substance the EU no longer approves holds EU export and says why', () => {
  const spinetoram = DEFAULT_PRODUCTS.find((p) => p.id === 'spinetoram')!;
  assert.equal(spinetoram.markets.euExportAllowed, true, 'the reviewed table still says EU-OK');
  const [fromServer] = toLabelTable([{ ...spinetoram, eu: euInfo('Not approved', '2024-06-30'), euHash: 'x' }]);
  assert.equal(fromServer.markets.euExportAllowed, false);
  assert.match(fromServer.restrictedWarning ?? '', /Not approved in the EU: Spinetoram \(approval ended 30 Jun 2024\)/);
  assert.equal(fromServer.markets.usEpaAllowed, spinetoram.markets.usEpaAllowed, 'other markets untouched');
  assert.equal(fromServer.defaultPhiDays, spinetoram.defaultPhiDays, 'the waiting period still comes from the label');
});

test('the EU registry never loosens a label', () => {
  const dichlorvos = DEFAULT_PRODUCTS.find((p) => p.id === 'dichlorvos')!;
  assert.equal(dichlorvos.markets.euExportAllowed, false);
  const [held] = toLabelTable([{ ...dichlorvos, eu: euInfo('Approved', '2030-01-01') }]);
  assert.equal(held.markets.euExportAllowed, false, 'an EU approval does not lift a reviewed hold');
  assert.equal(held.restrictedWarning, dichlorvos.restrictedWarning);

  const karate = DEFAULT_PRODUCTS.find((p) => p.id === 'lambda-cyhalothrin')!;
  const [ok] = toLabelTable([{ ...karate, eu: euInfo('Approved', '2029-01-31') }]);
  assert.equal(ok.markets.euExportAllowed, true);
  assert.equal(ok.restrictedWarning, karate.restrictedWarning);
});
