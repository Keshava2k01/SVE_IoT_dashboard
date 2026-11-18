import type postgres from 'postgres';
import { sql } from '../db.js';
import { config } from '../config.js';
import type { Role } from '../auth.js';
import { resolveWindow } from './window.js';
import { loadShifts } from './shifts.js';

/**
 * Count reset: removes setup/trial strokes from a press's current counting period.
 *
 * Counting period ("segment") = since the later of the current shift start and the
 * current run start (a changeover means a die change, which also needs trial strokes).
 *
 * Who may reset:
 *  - supervisor: within RESET_WINDOW_MINUTES of the press's first stroke in the segment
 *  - admin: any time during the segment
 */
export type ResetCheck = { ok: true } | { ok: false; reason: string };

export function canReset(opts: {
  role: Role;
  netStrokes: number;
  firstStrokeAt: Date | null;
  now?: Date;
  windowMinutes?: number;
}): ResetCheck {
  const now = opts.now ?? new Date();
  const windowMinutes = opts.windowMinutes ?? config.resetWindowMinutes;
  if (opts.role === 'viewer') return { ok: false, reason: 'Only supervisors and admins can reset counts' };
  if (opts.netStrokes <= 0 || !opts.firstStrokeAt) return { ok: false, reason: 'There are no strokes to reset' };
  if (opts.role === 'admin') return { ok: true };
  const until = opts.firstStrokeAt.getTime() + windowMinutes * 60_000;
  if (now.getTime() > until) {
    return { ok: false, reason: `Supervisors can reset only in the first ${windowMinutes} min after the press starts. Ask an admin.` };
  }
  return { ok: true };
}

/** Start of the shift running now (production day if shifts don't cover now). */
export async function currentShiftStart() {
  return resolveWindow({ range: 'current' }, await loadShifts()).from;
}

/**
 * Per press: segment start, first stroke in it, and the net strokes/parts a reset would remove.
 * `db` is the pool or a transaction, so the query runs on the right connection.
 */
export function segmentQuery(db: postgres.Sql<{ bigint: number }>, shiftStart: Date, pressId?: number) {
  return db`
    WITH seg AS (
      SELECT p.id AS press_id, p.active_run_id AS run_id,
             greatest(${shiftStart}::timestamptz, coalesce(r.started_at, '-infinity'::timestamptz)) AS seg_start
      FROM presses p
      LEFT JOIN production_runs r ON r.id = p.active_run_id
      ${pressId ? db`WHERE p.id = ${pressId}` : db``}
    )
    SELECT seg.press_id, seg.run_id, seg.seg_start,
           min(c.ts) FILTER (WHERE c.strokes > 0 AND c.reset_id IS NULL) AS first_ts,
           coalesce(sum(c.strokes), 0) AS strokes,
           coalesce(sum(c.parts), 0) AS parts
    FROM seg
    LEFT JOIN stroke_counts c ON c.press_id = seg.press_id AND c.ts >= seg.seg_start
    GROUP BY seg.press_id, seg.run_id, seg.seg_start`;
}

export class ResetError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}

/**
 * Cancels every stroke of the press's current segment up to now by inserting
 * compensating rows (one per minute bucket, same bucket, inside the segment so a
 * second reset never double-counts), and logs the reset.
 */
export async function resetPress(pressId: number, user: { username: string; role: Role }) {
  const shiftStart = await currentShiftStart();

  const result = await sql.begin(async (tx) => {
    const [press] = await tx`SELECT id FROM presses WHERE id = ${pressId} FOR UPDATE`;
    if (!press) throw new ResetError(404, 'Press not found');

    // Runs inside the transaction, after the press lock: consistent with concurrent resets.
    const [seg] = await segmentQuery(tx, shiftStart, pressId);
    const check = canReset({ role: user.role, netStrokes: seg.strokes, firstStrokeAt: seg.first_ts });
    if (!check.ok) throw new ResetError(user.role === 'viewer' ? 403 : seg.strokes > 0 ? 403 : 400, check.reason);

    const [log] = await tx`
      INSERT INTO count_resets (press_id, run_id, from_ts, to_ts, strokes, parts, reset_by, role)
      VALUES (${pressId}, ${seg.run_id}, ${seg.seg_start}, now(), ${seg.strokes}, ${seg.parts}, ${user.username}, ${user.role})
      RETURNING id, from_ts, to_ts`;

    await tx`
      INSERT INTO stroke_counts (ts, device_id, press_id, run_id, product_id, strokes, parts, reset_id)
      SELECT greatest(time_bucket(INTERVAL '1 minute', ts), ${seg.seg_start}::timestamptz),
             device_id, press_id, run_id, product_id, -sum(strokes), -sum(parts), ${log.id}
      FROM stroke_counts
      WHERE press_id = ${pressId} AND ts >= ${seg.seg_start} AND ts <= now()
      GROUP BY 1, device_id, press_id, run_id, product_id
      HAVING sum(strokes) <> 0 OR sum(parts) <> 0`;

    return { id: log.id as number, from: log.from_ts as Date, to: log.to_ts as Date, strokes: seg.strokes as number, parts: seg.parts as number };
  });

  await refreshAggregate(result.from);
  return result;
}

/**
 * Admin-only rollback of a reset (e.g. a supervisor reset by mistake): deletes that reset's
 * compensating rows so the original strokes count again. The log entry stays, marked undone.
 * Each reset only cancelled the net strokes at the time it ran, so undoing one never affects another.
 */
export async function undoReset(resetId: number, user: { username: string }) {
  const result = await sql.begin(async (tx) => {
    const [r] = await tx`SELECT id, press_id, from_ts, strokes, parts, undone_at FROM count_resets WHERE id = ${resetId} FOR UPDATE`;
    if (!r) throw new ResetError(404, 'Reset not found');
    if (r.undone_at) throw new ResetError(409, 'This reset has already been undone');
    // The time bound lets TimescaleDB skip chunks older than the reset.
    await tx`DELETE FROM stroke_counts WHERE reset_id = ${resetId} AND ts >= ${r.from_ts}::timestamptz - interval '1 minute'`;
    await tx`UPDATE count_resets SET undone_at = now(), undone_by = ${user.username} WHERE id = ${resetId}`;
    return { id: r.id as number, pressId: r.press_id as number, from: r.from_ts as Date, strokes: r.strokes as number, parts: r.parts as number };
  });
  await refreshAggregate(result.from);
  return result;
}

/**
 * Materialized 1-minute buckets don't see inserted/deleted rows until refreshed. Must run outside a
 * transaction. Refresh only complete minutes: materializing the current (still filling) minute would
 * freeze it and hide strokes arriving in the next minute or two. Buckets from the current minute on
 * are read live.
 */
async function refreshAggregate(fromTs: Date) {
  const from = new Date(fromTs.getTime() - 60_000);
  const to = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  if (to <= from) return;
  await sql`CALL refresh_continuous_aggregate('stroke_counts_1m', ${from}::timestamptz, ${to}::timestamptz)`;
}
