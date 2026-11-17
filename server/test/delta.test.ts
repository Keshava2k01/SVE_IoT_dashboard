import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeDelta, parseCountPayload } from '../src/mqtt/delta.js';

test('first message only sets a baseline', () => {
  assert.deepEqual(computeDelta(null, 5230), { delta: 0, reset: false, baseline: true });
});

test('normal increase gives the difference', () => {
  assert.deepEqual(computeDelta(100, 112), { delta: 12, reset: false, baseline: false });
});

test('repeated total gives zero (duplicate or idle press)', () => {
  assert.equal(computeDelta(100, 100).delta, 0);
});

test('missed messages are caught up by the next total', () => {
  // 100 -> (lost 110, 120) -> 131
  assert.equal(computeDelta(100, 131).delta, 31);
});

test('counter reset counts the strokes since reset', () => {
  assert.deepEqual(computeDelta(5000, 7), { delta: 7, reset: true, baseline: false });
});

test('payload parsing rejects garbage', () => {
  assert.equal(parseCountPayload('not json'), null);
  assert.equal(parseCountPayload('{"cum":-1}'), null);
  assert.equal(parseCountPayload('{"cum":1.5}'), null);
  assert.deepEqual(parseCountPayload('{"cum":42,"seq":7}'), { cum: 42, seq: 7 });
});
