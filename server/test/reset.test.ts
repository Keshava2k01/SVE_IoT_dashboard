import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canReset } from '../src/services/reset.js';

const start = new Date('2026-11-18T06:40:00+05:30');
const at = (min: number) => new Date(start.getTime() + min * 60_000);

test('supervisor can reset within the window after the first stroke', () => {
  assert.equal(canReset({ role: 'supervisor', netStrokes: 50, firstStrokeAt: start, now: at(29), windowMinutes: 30 }).ok, true);
});

test('supervisor is locked out after the window', () => {
  const r = canReset({ role: 'supervisor', netStrokes: 50, firstStrokeAt: start, now: at(31), windowMinutes: 30 });
  assert.equal(r.ok, false);
});

test('admin can reset any time in the period', () => {
  assert.equal(canReset({ role: 'admin', netStrokes: 50, firstStrokeAt: start, now: at(400), windowMinutes: 30 }).ok, true);
});

test('viewer can never reset', () => {
  assert.equal(canReset({ role: 'viewer', netStrokes: 50, firstStrokeAt: start, now: at(1), windowMinutes: 30 }).ok, false);
});

test('nothing to reset when there are no strokes (or all were already reset)', () => {
  assert.equal(canReset({ role: 'admin', netStrokes: 0, firstStrokeAt: start, now: at(1), windowMinutes: 30 }).ok, false);
  assert.equal(canReset({ role: 'admin', netStrokes: 0, firstStrokeAt: null, now: at(1), windowMinutes: 30 }).ok, false);
});
