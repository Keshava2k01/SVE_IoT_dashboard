import { DateTime } from 'luxon';
import { config } from '../config.js';

export type Shift = { id: number; name: string; start_time: string; end_time: string; sort_order: number };

export type TimeWindow = {
  from: Date;
  to: Date;
  label: string;
  /** true while the window includes "now" (live updates apply). */
  live: boolean;
};

function atTime(day: DateTime, hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  return day.set({ hour: h, minute: m, second: 0, millisecond: 0 });
}

/** Start/end of the most recent occurrence of a shift that has already started at `now`. */
export function shiftOccurrence(shift: Shift, now: DateTime): { start: DateTime; end: DateTime } {
  let start = atTime(now.startOf('day'), shift.start_time);
  if (start > now) start = start.minus({ days: 1 });
  let end = atTime(start.startOf('day'), shift.end_time);
  if (end <= start) end = end.plus({ days: 1 });
  return { start, end };
}

/** The shift running at `now`, or null when shifts don't cover it. */
export function currentShift(shifts: Shift[], now: DateTime) {
  for (const s of shifts) {
    const occ = shiftOccurrence(s, now);
    if (now >= occ.start && now < occ.end) return { shift: s, ...occ };
  }
  return null;
}

/**
 * Production day: starts at the first shift's start time (e.g. 06:00) and runs 24 h.
 * Before 06:00 you are still in the previous production day.
 */
export function productionDay(shifts: Shift[], now: DateTime) {
  const first = [...shifts].sort((a, b) => a.sort_order - b.sort_order)[0];
  const startTime = first?.start_time ?? '00:00';
  let start = atTime(now.startOf('day'), startTime);
  if (start > now) start = start.minus({ days: 1 });
  return { start, end: start.plus({ days: 1 }) };
}

export type WindowQuery = { range?: string; from?: string; to?: string };

/**
 * range = "current" (running shift), "today" (production day), "shift:<id>" (latest
 * occurrence of that shift), "yesterday", or "custom" with from/to ISO strings.
 */
export function resolveWindow(q: WindowQuery, shifts: Shift[], nowJs = new Date()): TimeWindow {
  const now = DateTime.fromJSDate(nowJs).setZone(config.tz);
  const range = q.range ?? 'current';
  const mk = (start: DateTime, end: DateTime, label: string): TimeWindow => ({
    from: start.toJSDate(),
    to: end.toJSDate(),
    label,
    live: end > now && start <= now,
  });

  if (range === 'custom' && q.from && q.to) {
    const from = DateTime.fromISO(q.from, { zone: config.tz });
    const to = DateTime.fromISO(q.to, { zone: config.tz });
    if (from.isValid && to.isValid && to > from) {
      return mk(from, to, `${from.toFormat('dd LLL HH:mm')} – ${to.toFormat('dd LLL HH:mm')}`);
    }
  }
  if (range.startsWith('shift:')) {
    const s = shifts.find((x) => String(x.id) === range.slice(6));
    if (s) {
      const occ = shiftOccurrence(s, now);
      return mk(occ.start, occ.end, `Shift ${s.name} · ${occ.start.toFormat('dd LLL')}`);
    }
  }
  if (range === 'yesterday') {
    const day = productionDay(shifts, now);
    const start = day.start.minus({ days: 1 });
    return mk(start, day.start, `Yesterday · ${start.toFormat('dd LLL')}`);
  }
  if (range === 'current') {
    const cur = currentShift(shifts, now);
    if (cur) return mk(cur.start, cur.end, `Shift ${cur.shift.name} · now`);
  }
  const day = productionDay(shifts, now);
  return mk(day.start, day.end, `Today · ${day.start.toFormat('dd LLL')}`);
}
