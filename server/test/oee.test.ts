import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeOee } from '../src/services/oee.js';

// Product: 40 SPM max x 2 parts/stroke = 4800 parts/hour.
const RATE = 40 * 2 * 60;

test('running flat out for the whole window is 100%', () => {
  const r = computeOee({ windowHours: 2, runHours: 2, runMaxParts: 2 * RATE, missingRate: false, hasRuns: true, lastRatePerHour: RATE, actualParts: 2 * RATE });
  assert.equal(r.status, 'ok');
  assert.equal(r.status === 'ok' && r.pct, 100);
});

test('half speed for the whole window is 50%', () => {
  const r = computeOee({ windowHours: 2, runHours: 2, runMaxParts: 2 * RATE, missingRate: false, hasRuns: true, lastRatePerHour: RATE, actualParts: RATE });
  assert.equal(r.status === 'ok' && r.pct, 50);
});

test('time with no product selected still counts at the last product rate', () => {
  // 4 h shift, product set for only the last 2 h, ran flat out during those 2 h.
  const r = computeOee({ windowHours: 4, runHours: 2, runMaxParts: 2 * RATE, missingRate: false, hasRuns: true, lastRatePerHour: RATE, actualParts: 2 * RATE });
  assert.equal(r.status === 'ok' && r.maxParts, 4 * RATE);
  assert.equal(r.status === 'ok' && r.pct, 50);
});

test('no OEE in the first 5 minutes: one 5 s device report would read over 100%', () => {
  // 10 s after a press's first run: max = 40 SPM x 10 s ~ 6.7 parts, but the first report carried 8.
  const hours = 10 / 3600;
  const r = computeOee({ windowHours: hours, runHours: hours, runMaxParts: hours * 40 * 60, missingRate: false, hasRuns: true, lastRatePerHour: 40 * 60, actualParts: 8 });
  assert.equal(r.status, 'ok');
  assert.equal(r.status === 'ok' && r.pct, null);
});

test('OEE is reported from 5 minutes of counted time', () => {
  const hours = 5 / 60;
  const r = computeOee({ windowHours: hours, runHours: hours, runMaxParts: hours * RATE, missingRate: false, hasRuns: true, lastRatePerHour: RATE, actualParts: (hours * RATE) / 2 });
  assert.equal(r.status === 'ok' && r.pct, 50);
});

test('a product without a max speed makes OEE unavailable', () => {
  assert.equal(computeOee({ windowHours: 1, runHours: 1, runMaxParts: 0, missingRate: true, hasRuns: true, lastRatePerHour: null, actualParts: 10 }).status, 'missing-rate');
});

test('a press that never ran a product has no OEE', () => {
  assert.equal(computeOee({ windowHours: 1, runHours: 0, runMaxParts: 0, missingRate: false, hasRuns: false, lastRatePerHour: null, actualParts: 0 }).status, 'no-runs');
});
