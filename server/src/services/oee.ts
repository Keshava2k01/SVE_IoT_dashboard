/**
 * OEE = actual parts / max possible parts x 100
 *
 * Max possible parts = max rate x ALL elapsed time in the window, so stoppages,
 * idle and offline time lower OEE. Max rate (parts/hour) = max strokes/min x
 * parts per stroke x 60, taken from the press+product override if one exists,
 * otherwise the product's max speed.
 *
 * Time with no product selected still counts, at the rate of the last product
 * that ran on the press (the die is most likely still mounted). Time before the
 * press's first-ever run is excluded: it wasn't set up in the system yet.
 *
 * OEE is only reported once a press has MIN_OEE_MINUTES of counted time. Devices
 * report every 5 s, so in the first seconds of a shift or a first run a single
 * report can exceed the tiny max and show well over 100%.
 */
export const MIN_OEE_MINUTES = 5;
export const MIN_OEE_HOURS = MIN_OEE_MINUTES / 60;

export type OeeInput = {
  /** Elapsed hours of the window (up to now), from the press's first-ever run at the earliest. */
  windowHours: number;
  /** Hours covered by production runs inside the window. */
  runHours: number;
  /** Sum over runs of hours x max parts/hour. */
  runMaxParts: number;
  /** A run in the window has a product with no max speed set. */
  missingRate: boolean;
  /** The press has run at least one product, ever. */
  hasRuns: boolean;
  /** Max parts/hour of the latest product on the press (null if that product has no max speed). */
  lastRatePerHour: number | null;
  actualParts: number;
};

export type OeeResult =
  /** pct is null while countedHours < MIN_OEE_HOURS (too early to be meaningful). */
  | { status: 'ok'; maxParts: number; ratePerHour: number | null; countedHours: number; pct: number | null }
  | { status: 'missing-rate' | 'no-runs' };

export function computeOee(i: OeeInput): OeeResult {
  if (!i.hasRuns) return { status: 'no-runs' };
  if (i.missingRate || i.lastRatePerHour === null) return { status: 'missing-rate' };
  const gapHours = Math.max(0, i.windowHours - i.runHours);
  const maxParts = i.runMaxParts + gapHours * i.lastRatePerHour;
  const pct = i.windowHours >= MIN_OEE_HOURS && maxParts > 0 ? Math.round((i.actualParts / maxParts) * 1000) / 10 : null;
  return { status: 'ok', maxParts, ratePerHour: i.lastRatePerHour, countedHours: i.windowHours, pct };
}
