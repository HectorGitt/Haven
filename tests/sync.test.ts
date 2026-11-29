// Merging this phone's records with the server's must never lose unsent work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeRecords } from '../src/services/storage';
import { scrub } from '../src/services/monitoring';
import type { SprayRecord } from '../src/types';

const rec = (id: string, sprayDate: string, syncStatus: SprayRecord['syncStatus']): SprayRecord =>
  ({ id, sprayDate, syncStatus, plot: 'North Block', crop: 'tomato' }) as SprayRecord;

test('a record written with no signal and never sent is kept', () => {
  const local = [rec('offline-1', '2026-11-28', 'pending_sync')];
  const merged = mergeRecords(local, [rec('server-1', '2026-11-20', 'synced')]);
  assert.deepEqual(merged.map((r) => r.id), ['offline-1', 'server-1']);
  assert.equal(merged[0].syncStatus, 'pending_sync', 'still waiting to be sent');
});

test('sample plots that live only on this phone are kept', () => {
  const merged = mergeRecords([rec('sample-1', '2026-11-25', 'local_only')], []);
  assert.deepEqual(merged.map((r) => r.id), ['sample-1']);
});

test('the server copy wins for records it has, and is marked synced', () => {
  const local = [{ ...rec('a', '2026-11-28', 'pending_sync'), plot: 'Old name' }];
  const remote = [{ ...rec('a', '2026-11-28', 'pending_sync'), plot: 'Back Plot' }];
  const [only] = mergeRecords(local, remote);
  assert.equal(only.plot, 'Back Plot');
  assert.equal(only.syncStatus, 'synced');
});

test('a synced record the server no longer has was deleted on another device', () => {
  const merged = mergeRecords([rec('gone', '2026-11-27', 'synced')], []);
  assert.equal(merged.length, 0);
});

test('newest spray first', () => {
  const merged = mergeRecords(
    [rec('old', '2026-11-01', 'pending_sync')],
    [rec('new', '2026-11-28', 'synced')]
  );
  assert.deepEqual(merged.map((r) => r.id), ['new', 'old']);
});

test('error reports drop query strings and fragments from URLs', () => {
  assert.equal(
    scrub('at https://haven-spray-diary.web.app/assets/a.js?lat=6.5&lon=3.4:10:5 and http://x.test/p#token'),
    'at https://haven-spray-diary.web.app/assets/a.js and http://x.test/p'
  );
});
