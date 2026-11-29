import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consume } from './limits.js';

const limit = { max: 3, windowMs: 1000 };

test('allows calls up to the limit, then refuses', () => {
  let stored = null;
  for (let i = 1; i <= 3; i++) {
    const r = consume(stored, 100, limit);
    assert.equal(r.allowed, true, `call ${i}`);
    stored = r.next;
  }
  const over = consume(stored, 200, limit);
  assert.equal(over.allowed, false);
  assert.equal(over.retryAfterMs, 900, 'waits until the window started at 100 ends at 1100');
});

test('a new window starts once the old one has passed', () => {
  const r = consume({ start: 0, count: 3 }, 1000, limit);
  assert.equal(r.allowed, true);
  assert.deepEqual(r.next, { start: 1000, count: 1 });
});

test('a missing or corrupt stored window counts as fresh', () => {
  assert.equal(consume(undefined, 5, limit).allowed, true);
  assert.equal(consume({ start: 'x' }, 5, limit).next.count, 1);
});
