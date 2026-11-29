import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localDateAndHour, plotsClearingOn, reminderText } from './harvest.js';

test('a plot clears only when its strictest record does', () => {
  const records = [
    { plot: 'North Block', crop: 'tomato', safeHarvestDate: '2026-12-02' },
    { plot: 'north block', crop: 'Tomato', safeHarvestDate: '2026-12-09' }, // later spray, same plot
    { plot: 'Vineyard B', crop: 'grape', safeHarvestDate: '2026-12-02' },
  ];
  assert.deepEqual(plotsClearingOn(records, '2026-12-02').map((p) => p.plot), ['Vineyard B']);
  assert.deepEqual(plotsClearingOn(records, '2026-12-09').map((p) => p.plot), ['north block']);
});

test('reminder text names plots and flags export restrictions', () => {
  assert.equal(reminderText([]), null);
  const one = reminderText([{ plot: 'Lot 3', crop: 'beans', restricted: true }]);
  assert.equal(one.title, 'Lot 3 is safe to harvest today');
  assert.match(one.body, /export restriction/);
  const many = reminderText([
    { plot: 'A', crop: 'tomato' },
    { plot: 'B', crop: 'pepper' },
    { plot: 'C', crop: 'okra' },
  ]);
  assert.equal(many.title, '3 plots are safe to harvest today');
  assert.match(many.body, /A \(tomato\), B \(pepper\) and 1 more/);
});

test('local date and hour follow the farmer\'s time zone', () => {
  const t = new Date('2026-12-02T06:30:00Z');
  assert.deepEqual(localDateAndHour(t, 'Africa/Lagos'), { date: '2026-12-02', hour: 7 });
  assert.deepEqual(localDateAndHour(t, 'America/Los_Angeles'), { date: '2026-12-01', hour: 22 });
});
