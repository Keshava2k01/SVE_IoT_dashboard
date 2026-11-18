import type { FastifyInstance } from 'fastify';
import { DateTime } from 'luxon';
import { sql } from '../db.js';
import { config } from '../config.js';
import { requireViewer } from '../auth.js';
import { resolveWindow, type WindowQuery } from '../services/window.js';
import { buildSummary } from '../services/summary.js';
import { loadShifts } from '../services/shifts.js';
import { csvCell } from './util.js';

export async function dashboardRoutes(app: FastifyInstance) {
  app.get<{ Querystring: WindowQuery }>('/dashboard/summary', { preHandler: requireViewer }, async (req) => {
    const shifts = await loadShifts();
    const win = resolveWindow(req.query, shifts);
    // Reset availability always refers to the shift running now, whatever range is being viewed.
    return buildSummary(win, resolveWindow({ range: 'current' }, shifts).from);
  });

  /** One row per production run inside the window: what each press made. Opens in Excel. */
  app.get<{ Querystring: WindowQuery }>('/reports/production.csv', { preHandler: requireViewer }, async (req, reply) => {
    const win = resolveWindow(req.query, await loadShifts());
    const rows = await sql`
      SELECT p.name AS press, pr.part_no, pr.name AS product, r.started_at, r.ended_at, r.started_by,
             coalesce(sum(c.strokes), 0) AS strokes, coalesce(sum(c.parts), 0) AS parts,
             round(pr.target_per_hour * extract(epoch FROM (
               least(coalesce(r.ended_at, now()), ${win.to}::timestamptz, now()) - greatest(r.started_at, ${win.from}::timestamptz)
             )) / 3600.0) AS target,
             round(coalesce(o.max_spm, pr.max_spm) * pr.parts_per_stroke * 60 * extract(epoch FROM (
               least(coalesce(r.ended_at, now()), ${win.to}::timestamptz, now()) - greatest(r.started_at, ${win.from}::timestamptz)
             )) / 3600.0) AS max_parts,
             (SELECT coalesce(sum(x.strokes), 0) FROM count_resets x
              WHERE x.run_id = r.id AND x.undone_at IS NULL AND x.to_ts >= ${win.from} AND x.to_ts < ${win.to}) AS reset_strokes
      FROM production_runs r
      JOIN presses p ON p.id = r.press_id
      JOIN products pr ON pr.id = r.product_id
      LEFT JOIN press_product_rates o ON o.press_id = r.press_id AND o.product_id = r.product_id
      LEFT JOIN stroke_counts c ON c.run_id = r.id AND c.ts >= ${win.from} AND c.ts < ${win.to}
      WHERE r.started_at < least(${win.to}::timestamptz, now()) AND coalesce(r.ended_at, now()) > ${win.from}::timestamptz
      GROUP BY p.name, p.sort_order, pr.part_no, pr.name, pr.target_per_hour, pr.max_spm, pr.parts_per_stroke, o.max_spm, r.id
      ORDER BY p.sort_order, p.name, r.started_at`;

    const fmt = (d: Date | null) => (d ? DateTime.fromJSDate(d).setZone(config.tz).toFormat('yyyy-LL-dd HH:mm') : '');
    // Run OEE covers only the run's own time; the dashboard's press OEE also counts time with no part selected.
    const header = ['Press', 'Part No', 'Product', 'Run start', 'Run end', 'Started by', 'Strokes', 'Parts', 'Target', 'Achievement %', 'Max parts', 'Run OEE %', 'Strokes reset (setup)'];
    const lines = [header.join(',')];
    for (const r of rows) {
      const ach = r.target > 0 ? ((r.parts / r.target) * 100).toFixed(1) : '';
      const oee = r.max_parts > 0 ? ((r.parts / r.max_parts) * 100).toFixed(1) : '';
      lines.push(
        [r.press, r.part_no, r.product, fmt(r.started_at), fmt(r.ended_at) || 'running', r.started_by, r.strokes, r.parts, r.target, ach, r.max_parts ?? '', oee, r.reset_strokes]
          .map(csvCell)
          .join(','),
      );
    }
    const stamp = DateTime.fromJSDate(win.from).setZone(config.tz).toFormat('yyyy-LL-dd_HHmm');
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="sve-production-${stamp}.csv"`);
    return '﻿' + lines.join('\r\n');
  });
}
