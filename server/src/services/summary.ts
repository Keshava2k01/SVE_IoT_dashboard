import { sql } from '../db.js';
import { config } from '../config.js';
import type { TimeWindow } from './window.js';
import { computeOee } from './oee.js';
import { segmentQuery } from './reset.js';

export type PressStatus = 'running' | 'idle' | 'offline' | 'no-device';

const SPARK_MINUTES = 60;

/** Running = online and stroked recently; idle = online but quiet; offline = device silent. */
export function pressStatus(
  hasDevice: boolean,
  online: boolean,
  lastStrokeAt: Date | null,
  now = new Date(),
): PressStatus {
  if (!hasDevice) return 'no-device';
  if (!online) return 'offline';
  if (lastStrokeAt && now.getTime() - lastStrokeAt.getTime() < config.idleMinutes * 60_000) return 'running';
  return 'idle';
}

/** currentShiftStart: start of the shift running now (count resets always refer to it). */
export async function buildSummary(win: TimeWindow, currentShiftStart: Date) {
  const now = new Date();
  const sparkFrom = new Date(Math.floor(now.getTime() / 60_000) * 60_000 - (SPARK_MINUTES - 1) * 60_000);

  const [presses, totals, targets, recent, spark, productTotals, productTargets, hourly, unassigned, oeeRows, segments] =
    await Promise.all([
      sql`
        SELECT p.id, p.name, p.line, p.tonnage,
               r.id AS run_id, r.started_at AS run_started_at,
               pr.id AS product_id, pr.part_no, pr.name AS product_name,
               pr.parts_per_stroke, pr.target_per_hour, coalesce(o.max_spm, pr.max_spm) AS max_spm,
               d.id AS device_id, d.name AS device_name, d.online, d.last_seen, d.rssi, d.fw
        FROM presses p
        LEFT JOIN production_runs r ON r.id = p.active_run_id
        LEFT JOIN products pr ON pr.id = r.product_id
        LEFT JOIN press_product_rates o ON o.press_id = p.id AND o.product_id = pr.id
        LEFT JOIN devices d ON d.press_id = p.id
        ORDER BY p.sort_order, p.name`,
      sql`
        SELECT press_id, sum(strokes) AS strokes, sum(parts) AS parts
        FROM stroke_counts_1m
        WHERE bucket >= ${win.from} AND bucket < ${win.to} AND press_id IS NOT NULL
        GROUP BY press_id`,
      targetQuery(win, 'press'),
      sql`
        SELECT press_id, max(ts) AS last_ts,
               coalesce(sum(strokes) FILTER (WHERE ts > now() - interval '5 minutes'), 0) AS s5
        FROM stroke_counts
        -- real strokes only: reset correction rows (negative) don't change speed or last-stroke time
        WHERE ts > now() - interval '1 day' AND press_id IS NOT NULL AND reset_id IS NULL
        GROUP BY press_id`,
      sql`
        SELECT press_id, bucket, sum(strokes) AS strokes
        FROM stroke_counts_1m
        WHERE bucket >= ${sparkFrom} AND press_id IS NOT NULL
        GROUP BY press_id, bucket`,
      sql`
        SELECT c.product_id, pr.part_no, pr.name, pr.target_per_hour,
               sum(c.strokes) AS strokes, sum(c.parts) AS parts,
               array_agg(DISTINCT c.press_id) AS press_ids
        FROM stroke_counts_1m c
        JOIN products pr ON pr.id = c.product_id
        WHERE c.bucket >= ${win.from} AND c.bucket < ${win.to}
        GROUP BY c.product_id, pr.part_no, pr.name, pr.target_per_hour`,
      targetQuery(win, 'product'),
      sql`
        SELECT time_bucket(INTERVAL '1 hour', bucket, ${config.tz}) AS hour,
               press_id, product_id, sum(parts) AS parts, sum(strokes) AS strokes
        FROM stroke_counts_1m
        WHERE bucket >= ${win.from} AND bucket < ${win.to} AND press_id IS NOT NULL
        GROUP BY hour, press_id, product_id
        ORDER BY hour`,
      sql`SELECT count(*)::int AS n FROM devices WHERE press_id IS NULL`,
      oeeQuery(win),
      segmentQuery(sql, currentShiftStart),
    ]);

  const byPress = <T>(rows: readonly any[], f: (r: any) => T) => new Map<number, T>(rows.map((r) => [r.press_id, f(r)]));
  const totalMap = byPress(totals, (r) => ({ strokes: r.strokes as number, parts: r.parts as number }));
  const targetMap = byPress(targets, (r) => Number(r.target));
  const oeeMap = byPress(oeeRows, (r) => r);
  const segMap = byPress(segments, (r) => r);
  const recentMap = byPress(recent, (r) => ({ lastTs: r.last_ts as Date, s5: r.s5 as number }));
  const sparkMap = new Map<number, number[]>();
  for (const r of spark) {
    const arr = sparkMap.get(r.press_id) ?? new Array(SPARK_MINUTES).fill(0);
    const i = Math.round(((r.bucket as Date).getTime() - sparkFrom.getTime()) / 60_000);
    if (i >= 0 && i < SPARK_MINUTES) arr[i] += r.strokes;
    sparkMap.set(r.press_id, arr);
  }

  const pressOut = presses.map((p) => {
    const t = totalMap.get(p.id) ?? { strokes: 0, parts: 0 };
    const rec = recentMap.get(p.id);
    const status = pressStatus(!!p.device_id, !!p.online, rec?.lastTs ?? null, now);
    return {
      id: p.id as number,
      name: p.name as string,
      line: p.line as string | null,
      tonnage: p.tonnage as number | null,
      status,
      device: p.device_id
        ? { id: p.device_id, name: p.device_name, online: p.online, lastSeen: p.last_seen, rssi: p.rssi, fw: p.fw }
        : null,
      run: p.run_id ? { id: p.run_id as number, startedAt: p.run_started_at as Date } : null,
      product: p.product_id
        ? {
            id: p.product_id as number,
            partNo: p.part_no as string,
            name: p.product_name as string,
            partsPerStroke: p.parts_per_stroke as number,
            targetPerHour: p.target_per_hour as number,
            maxSpm: p.max_spm as number | null,
          }
        : null,
      strokes: t.strokes,
      parts: t.parts,
      target: Math.round(targetMap.get(p.id) ?? 0),
      spm: rec ? Math.round((rec.s5 / 5) * 10) / 10 : 0,
      lastStrokeAt: rec?.lastTs ?? null,
      spark: sparkMap.get(p.id) ?? new Array(SPARK_MINUTES).fill(0),
      oee: pressOee(oeeMap.get(p.id), t.parts),
      reset: resetInfo(segMap.get(p.id)),
    };
  });

  const pressNames = new Map(pressOut.map((p) => [p.id, p.name]));
  const prodTargetMap = new Map<number, number>(productTargets.map((r) => [r.product_id, Number(r.target)]));
  const productsOut = productTotals
    .map((r) => ({
      id: r.product_id as number,
      partNo: r.part_no as string,
      name: r.name as string,
      presses: (r.press_ids as (number | null)[]).filter((x): x is number => x !== null).map((id) => pressNames.get(id) ?? `#${id}`),
      strokes: r.strokes as number,
      parts: r.parts as number,
      target: Math.round(prodTargetMap.get(r.product_id) ?? 0),
    }))
    .sort((a, b) => b.parts - a.parts);

  const sum = (f: (p: (typeof pressOut)[number]) => number) => pressOut.reduce((a, p) => a + f(p), 0);
  const totalTarget = sum((p) => p.target);
  const totalParts = sum((p) => p.parts);
  // Plant OEE: all presses that have an OEE, weighted by their max possible output.
  // Only presses past the 5-minute warm-up (pct set); see services/oee.ts.
  const withOee = pressOut.filter((p) => p.oee.status === 'ok' && p.oee.pct !== null);
  const oeeMax = withOee.reduce((a, p) => a + (p.oee.maxParts ?? 0), 0);
  const oeeActual = withOee.reduce((a, p) => a + p.parts, 0);

  return {
    window: { from: win.from, to: win.to, label: win.label, live: win.live },
    generatedAt: now,
    idleMinutes: config.idleMinutes,
    resetWindowMinutes: config.resetWindowMinutes,
    kpis: {
      parts: totalParts,
      strokes: sum((p) => p.strokes),
      target: totalTarget,
      achievement: totalTarget > 0 ? Math.round((totalParts / totalTarget) * 1000) / 10 : null,
      oee: oeeMax > 0 ? Math.round((oeeActual / oeeMax) * 1000) / 10 : null,
      oeePresses: withOee.length,
      running: pressOut.filter((p) => p.status === 'running').length,
      idle: pressOut.filter((p) => p.status === 'idle').length,
      offline: pressOut.filter((p) => p.status === 'offline' || p.status === 'no-device').length,
      presses: pressOut.length,
      unassignedDevices: unassigned[0].n as number,
    },
    presses: pressOut,
    products: productsOut,
    hourly: hourly.map((r) => ({
      hour: r.hour as Date,
      pressId: r.press_id as number,
      productId: r.product_id as number | null,
      parts: r.parts as number,
      strokes: r.strokes as number,
    })),
  };
}

/**
 * What a count reset would remove right now for a press (current shift / run so far).
 * supervisorUntil: supervisors may reset until then; admins any time while strokes > 0.
 */
function resetInfo(r: any) {
  if (!r) return { since: null, firstStrokeAt: null, strokes: 0, parts: 0, supervisorUntil: null };
  const first = r.first_ts as Date | null;
  return {
    since: r.seg_start as Date,
    firstStrokeAt: first,
    strokes: r.strokes as number,
    parts: r.parts as number,
    supervisorUntil: first ? new Date(first.getTime() + config.resetWindowMinutes * 60_000) : null,
  };
}

type OeeRow = { window_hours: number; run_hours: number; run_max: number; missing_rate: boolean; has_runs: boolean; last_rate: number | null };

function pressOee(r: OeeRow | undefined, actualParts: number) {
  if (!r) return { status: 'no-runs' as const, pct: null, maxParts: null, ratePerHour: null, countedHours: null };
  const res = computeOee({
    windowHours: r.window_hours,
    runHours: r.run_hours,
    runMaxParts: r.run_max,
    missingRate: r.missing_rate,
    hasRuns: r.has_runs,
    lastRatePerHour: r.last_rate,
    actualParts,
  });
  return res.status === 'ok'
    ? { status: res.status, pct: res.pct, maxParts: res.maxParts, ratePerHour: res.ratePerHour, countedHours: res.countedHours }
    : { status: res.status, pct: null, maxParts: null, ratePerHour: null, countedHours: null };
}

/**
 * Inputs for OEE per press over the window (up to now). Max rate per run =
 * (press+product override, else product) max SPM x parts per stroke x 60 parts/hour.
 */
function oeeQuery(win: TimeWindow) {
  return sql`
    WITH w AS (
      SELECT ${win.from}::timestamptz AS f, greatest(${win.from}::timestamptz, least(${win.to}::timestamptz, now())) AS t
    ),
    rated AS (
      SELECT r.press_id, r.started_at, r.ended_at,
             coalesce(o.max_spm, pr.max_spm) * pr.parts_per_stroke * 60 AS rate
      FROM production_runs r
      JOIN products pr ON pr.id = r.product_id
      LEFT JOIN press_product_rates o ON o.press_id = r.press_id AND o.product_id = r.product_id
    ),
    in_win AS (
      SELECT rated.press_id, rated.rate,
             extract(epoch FROM least(coalesce(rated.ended_at, now()), w.t) - greatest(rated.started_at, w.f)) / 3600.0 AS hours
      FROM rated, w
      WHERE rated.started_at < w.t AND coalesce(rated.ended_at, now()) > w.f
    ),
    last_run AS (
      SELECT DISTINCT ON (rated.press_id) rated.press_id, rated.rate
      FROM rated, w
      WHERE rated.started_at < w.t
      ORDER BY rated.press_id, rated.started_at DESC
    ),
    -- A press only counts from its first-ever run (time before it was set up isn't lost time).
    first_run AS (
      SELECT press_id, min(started_at) AS first_at FROM production_runs GROUP BY press_id
    )
    SELECT p.id AS press_id,
           extract(epoch FROM greatest(w.t - greatest(w.f, coalesce(fr.first_at, w.f)), interval '0')) / 3600.0 AS window_hours,
           coalesce(sum(i.hours), 0) AS run_hours,
           coalesce(sum(i.hours * i.rate), 0) AS run_max,
           coalesce(bool_or(i.rate IS NULL), false) AS missing_rate,
           (lr.press_id IS NOT NULL) AS has_runs,
           lr.rate AS last_rate
    FROM presses p
    CROSS JOIN w
    LEFT JOIN in_win i ON i.press_id = p.id
    LEFT JOIN last_run lr ON lr.press_id = p.id
    LEFT JOIN first_run fr ON fr.press_id = p.id
    GROUP BY p.id, w.t, w.f, lr.press_id, lr.rate, fr.first_at`;
}

/** Expected parts in the window = target/hour × hours each run was active inside it (up to now). */
function targetQuery(win: TimeWindow, by: 'press' | 'product') {
  const key = by === 'press' ? sql`r.press_id` : sql`r.product_id`;
  return sql`
    SELECT ${key} AS ${sql(by + '_id')},
           sum(pr.target_per_hour * extract(epoch FROM (
             least(coalesce(r.ended_at, now()), ${win.to}::timestamptz, now()) - greatest(r.started_at, ${win.from}::timestamptz)
           )) / 3600.0) AS target
    FROM production_runs r
    JOIN products pr ON pr.id = r.product_id
    WHERE r.started_at < least(${win.to}::timestamptz, now())
      AND coalesce(r.ended_at, now()) > ${win.from}::timestamptz
    GROUP BY 1`;
}
