import type { PressSummary, Summary } from './types';

/**
 * OEE = actual parts / max possible parts x 100, where max possible parts =
 * max rate x all elapsed time in the window (stoppages count against OEE).
 *
 * The server sends max parts as of its last refresh. While the window is live,
 * max keeps growing at the press's current max rate, so OEE is recomputed on the
 * client every few seconds and on every stroke, without waiting for a refetch.
 */

/**
 * No OEE until a press has this much counted time (same rule as server/src/services/oee.ts).
 * Devices report every 5 s, so in the first seconds one report can exceed the tiny max.
 */
export const MIN_OEE_MINUTES = 5;

/** Common OEE bands: 85%+ is world class, under 60% needs attention. */
export const OEE_LOW = 60;

function liveHours(live: boolean, elapsedMs: number) {
  return live ? elapsedMs / 3_600_000 : 0;
}

/** Live max possible parts for a press, or null while OEE isn't available yet. */
function liveMax(p: PressSummary, live: boolean, elapsedMs: number): number | null {
  if (p.oee.status !== 'ok') return null;
  const extra = liveHours(live, elapsedMs);
  if (p.oee.countedHours + extra < MIN_OEE_MINUTES / 60) return null;
  const max = p.oee.maxParts + (p.oee.ratePerHour ? p.oee.ratePerHour * extra : 0);
  return max > 0 ? max : null;
}

export function pressOee(p: PressSummary, live: boolean, elapsedMs: number): number | null {
  const max = liveMax(p, live, elapsedMs);
  return max === null ? null : (p.parts / max) * 100;
}

/** Plant OEE: total parts / total max over the presses that have an OEE yet. */
export function plantOee(s: Summary, elapsedMs: number) {
  let actual = 0;
  let max = 0;
  let included = 0;
  let warming = 0;
  for (const p of s.presses) {
    const m = liveMax(p, s.window.live, elapsedMs);
    if (m === null) {
      if (p.oee.status === 'ok') warming++;
      continue;
    }
    actual += p.parts;
    max += m;
    included++;
  }
  return { pct: max > 0 ? (actual / max) * 100 : null, included, warming };
}

/** Why a press has no OEE (shown on hover). */
export function oeeHint(p: PressSummary): string {
  if (p.oee.status === 'missing-rate') return 'Set max speed for this part';
  if (p.oee.status === 'no-runs') return 'No part run yet';
  return `Calculating (needs ${MIN_OEE_MINUTES} min of production)`;
}

/** Over 100% after the warm-up means the configured max speed is lower than the press really runs. */
export const OVER_MAX_HINT = 'Above the maximum possible: the max strokes/min for this part is probably set too low';
