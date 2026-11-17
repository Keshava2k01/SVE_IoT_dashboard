import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { resolveWindow, type Shift } from '../src/services/window.js';

const shifts: Shift[] = [
  { id: 1, name: 'A', start_time: '06:00', end_time: '14:00', sort_order: 1 },
  { id: 2, name: 'B', start_time: '14:00', end_time: '22:00', sort_order: 2 },
  { id: 3, name: 'C', start_time: '22:00', end_time: '06:00', sort_order: 3 },
];
const ist = (iso: string) => DateTime.fromISO(iso, { zone: 'Asia/Kolkata' }).toJSDate();
const fmt = (d: Date) => DateTime.fromJSDate(d).setZone('Asia/Kolkata').toFormat('yyyy-LL-dd HH:mm');

test('current shift at 10:00 is A', () => {
  const w = resolveWindow({ range: 'current' }, shifts, ist('2026-11-17T10:00'));
  assert.equal(fmt(w.from), '2026-11-17 06:00');
  assert.equal(fmt(w.to), '2026-11-17 14:00');
  assert.ok(w.live);
});

test('night shift C crossing midnight, seen at 02:00', () => {
  const w = resolveWindow({ range: 'current' }, shifts, ist('2026-11-18T02:00'));
  assert.equal(fmt(w.from), '2026-11-17 22:00');
  assert.equal(fmt(w.to), '2026-11-18 06:00');
});

test('production day before 06:00 belongs to the previous day', () => {
  const w = resolveWindow({ range: 'today' }, shifts, ist('2026-11-18T03:00'));
  assert.equal(fmt(w.from), '2026-11-17 06:00');
  assert.equal(fmt(w.to), '2026-11-18 06:00');
});

test('shift B requested in the morning gives yesterday afternoon', () => {
  const w = resolveWindow({ range: 'shift:2' }, shifts, ist('2026-11-17T09:00'));
  assert.equal(fmt(w.from), '2026-11-16 14:00');
  assert.equal(w.live, false);
});
