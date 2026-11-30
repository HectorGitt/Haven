import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildEuSection,
  collectMrls,
  euDate,
  indexSubstances,
  loadEuMapping,
  residueIdFromUrl,
  wantedPairs,
} from './registry.js';

// Records shaped exactly like the EU downloads (fields trimmed to what Haven reads).
const substanceRows = [
  {
    substance_name: 'lambda-Cyhalothrin', substance_status: 'Approved', approval_date: '01/04/2016',
    expiry_date: '31/01/2029', as_cas_number: '91465-08-6',
    pesticide_residue_linked: 'Lambda-cyhalothrin (includes gamma-cyhalothrin)',
    pest_res_mrl_webpage: 'https://ec.europa.eu/.../details?lg_code=EN&pest_res_id_list=140',
  },
  { substance_name: 'lambda-Cyhalothrin', substance_status: 'Approved' }, // repeated row
  {
    substance_name: 'Spinetoram', substance_status: 'Not approved', expiry_date: '30/06/2024',
    pest_res_mrl_webpage: 'https://ec.europa.eu/.../details?lg_code=EN&pest_res_id_list=805',
  },
];
const mrl = (rid, code, value, applicability, date, reg) => ({
  pesticide_residue_id: rid, product_code: code, product_name: 'Tomatoes', mrl_value: value,
  mrl_value_only: value.replace('*', ''), applicability, application_date: date, regulation_number: reg,
});

test('dates and residue ids are read from the EU formats', () => {
  assert.equal(euDate('31/01/2029'), '2029-01-31');
  assert.equal(euDate(null), null);
  assert.equal(residueIdFromUrl('x?lg_code=EN&pest_res_id_list=140'), 140);
});

test('substances are indexed once each, with their residue', () => {
  const idx = indexSubstances(substanceRows);
  assert.equal(idx.size, 2);
  assert.deepEqual(
    { ...idx.get('lambda-Cyhalothrin'), residueName: undefined },
    { name: 'lambda-Cyhalothrin', status: 'Approved', approvalDate: '2016-04-01', expiryDate: '2029-01-31', cas: '91465-08-6', residueId: 140, residueName: undefined }
  );
});

test('only the current MRL is kept: the latest applicable, never a superseded one', () => {
  const mrls = collectMrls(
    [
      mrl(140, '0231010', '0.2', 2, '03/05/2021', 'Reg. (EU) 2021/590'), // no longer applicable
      mrl(140, '0231010', '0.07', 1, '11/02/2025', 'Reg. (EU) 2025/115'),
      mrl(140, '0231010', '0.05', 0, '01/01/2027', 'Reg. (EU) 2026/999'), // not yet applicable
      mrl(140, '0130010', '0.08', 1, '11/02/2025', 'x'), // a product Haven didn't ask for
      mrl(999, '0231010', '1', 1, '11/02/2025', 'x'), // a residue Haven didn't ask for
    ],
    { residueIds: new Set([140]), codes: new Set(['0231010']) }
  );
  assert.equal(mrls.size, 1);
  const hit = mrls.get('140|0231010');
  assert.equal(hit.value, 0.07);
  assert.equal(hit.regulation, 'Reg. (EU) 2025/115');
  assert.equal(hit.atLod, false);
});

test('a limit marked * is at the limit of determination', () => {
  const mrls = collectMrls([mrl(805, '0231010', '0.01*', 1, '01/09/2008', 'x')], {
    residueIds: new Set([805]),
    codes: new Set(['0231010']),
  });
  assert.equal(mrls.get('805|0231010').atLod, true);
});

test('the eu section gives status, and per crop the EU limit or the EU default', () => {
  const mapping = {
    source: 'EU Pesticides Database',
    substances: { 'lambda-cyhalothrin': ['lambda-Cyhalothrin'], spinetoram: ['Spinetoram'] },
    crops: { tomato: ['0231010'] },
    unmappedCrops: { cowpea: 'not guessed' },
  };
  const idx = indexSubstances(substanceRows);
  const mrls = collectMrls([mrl(140, '0231010', '0.07', 1, '11/02/2025', 'Reg. (EU) 2025/115')], wantedPairs(mapping, idx));

  const lambda = buildEuSection('lambda-cyhalothrin', mapping, idx, mrls);
  assert.equal(lambda.approved, true);
  assert.equal(lambda.crops.tomato[0].value, 0.07);
  assert.equal(lambda.crops.tomato[0].isDefault, false);
  assert.deepEqual(lambda.unmappedCrops, ['cowpea']);

  const spinetoram = buildEuSection('spinetoram', mapping, idx, mrls);
  assert.equal(spinetoram.approved, false);
  assert.equal(spinetoram.substances[0].expiryDate, '2024-06-30');
  assert.deepEqual(
    [spinetoram.crops.tomato[0].value, spinetoram.crops.tomato[0].isDefault, spinetoram.crops.tomato[0].atLod],
    [0.01, true, true],
    'no specific limit: the EU default 0.01 mg/kg applies'
  );
});

test('the shipped mapping covers every reviewed label and every crop but cowpea', () => {
  const mapping = loadEuMapping();
  const curated = JSON.parse(readFileSync(new URL('./data/curated-labels.json', import.meta.url), 'utf8'));
  for (const p of curated) assert.ok(mapping.substances[p.id]?.length, `${p.id} has no EU mapping`);
  assert.ok(mapping.unmappedCrops.cowpea);
  assert.equal(Object.keys(mapping.crops).length, 17);
});
