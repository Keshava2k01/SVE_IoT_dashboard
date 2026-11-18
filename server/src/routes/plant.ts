import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sql } from '../db.js';
import { requireRole, requireViewer } from '../auth.js';
import { emitConfig } from '../realtime.js';
import { publishCommand } from '../mqtt/ingest.js';
import { HttpError, parse } from './util.js';
import { resetPress, ResetError, undoReset } from '../services/reset.js';

const idParam = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Bad id');
  return n;
};

export async function plantRoutes(app: FastifyInstance) {
  // ---------------- presses ----------------
  const pressBody = z.object({
    name: z.string().trim().min(1).max(60),
    line: z.string().trim().max(60).nullish(),
    tonnage: z.coerce.number().int().positive().nullish(),
    sortOrder: z.coerce.number().int().default(0),
  });

  app.get('/presses', { preHandler: requireViewer }, async () =>
    sql`
      SELECT p.id, p.name, p.line, p.tonnage, p.sort_order AS "sortOrder",
             d.id AS "deviceId", r.product_id AS "productId"
      FROM presses p
      LEFT JOIN devices d ON d.press_id = p.id
      LEFT JOIN production_runs r ON r.id = p.active_run_id
      ORDER BY p.sort_order, p.name`,
  );

  app.post('/presses', { preHandler: requireRole('admin') }, async (req) => {
    const b = parse(pressBody, req.body);
    const [p] = await sql`INSERT INTO presses (name, line, tonnage, sort_order)
      VALUES (${b.name}, ${b.line ?? null}, ${b.tonnage ?? null}, ${b.sortOrder}) RETURNING id`;
    emitConfig('press');
    return p;
  });

  app.put<{ Params: { id: string } }>('/presses/:id', { preHandler: requireRole('admin') }, async (req) => {
    const b = parse(pressBody, req.body);
    await sql`UPDATE presses SET name = ${b.name}, line = ${b.line ?? null}, tonnage = ${b.tonnage ?? null},
      sort_order = ${b.sortOrder} WHERE id = ${idParam(req.params.id)}`;
    emitConfig('press');
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/presses/:id', { preHandler: requireRole('admin') }, async (req) => {
    const id = idParam(req.params.id);
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM production_runs WHERE press_id = ${id}`;
    if (n > 0) throw new HttpError(409, 'This press has production history and cannot be deleted');
    await sql`DELETE FROM presses WHERE id = ${id}`;
    emitConfig('press');
    return { ok: true };
  });

  /** Changeover: close the running product run and start a new one (or stop with productId null). */
  app.post<{ Params: { id: string } }>(
    '/presses/:id/changeover',
    { preHandler: requireRole('supervisor') },
    async (req) => {
      const pressId = idParam(req.params.id);
      const { productId } = parse(z.object({ productId: z.number().int().positive().nullable() }), req.body);
      await sql.begin(async (tx) => {
        const [press] = await tx`SELECT active_run_id FROM presses WHERE id = ${pressId} FOR UPDATE`;
        if (!press) throw new HttpError(404, 'Press not found');
        if (productId) {
          const [prod] = await tx`SELECT active FROM products WHERE id = ${productId}`;
          if (!prod) throw new HttpError(404, 'Product not found');
          if (!prod.active) throw new HttpError(400, 'Product is archived');
        }
        if (press.active_run_id) await tx`UPDATE production_runs SET ended_at = now() WHERE id = ${press.active_run_id}`;
        let runId: number | null = null;
        if (productId) {
          const [run] = await tx`INSERT INTO production_runs (press_id, product_id, started_by)
            VALUES (${pressId}, ${productId}, ${req.user.username}) RETURNING id`;
          runId = run.id;
        }
        await tx`UPDATE presses SET active_run_id = ${runId} WHERE id = ${pressId}`;
      });
      emitConfig('changeover');
      return { ok: true };
    },
  );

  /**
   * Count reset: cancels setup/trial strokes of the current shift or run so far.
   * Supervisors within RESET_WINDOW_MINUTES of the first stroke, admins any time.
   */
  app.post<{ Params: { id: string } }>('/presses/:id/reset', { preHandler: requireRole('supervisor') }, async (req) => {
    try {
      const r = await resetPress(idParam(req.params.id), req.user);
      emitConfig('reset');
      return r;
    } catch (e) {
      if (e instanceof ResetError) throw new HttpError(e.statusCode, e.message);
      throw e;
    }
  });

  /** Roll back a count reset (admins only): the strokes it removed count again. */
  app.post<{ Params: { id: string } }>('/resets/:id/undo', { preHandler: requireRole('admin') }, async (req) => {
    try {
      const r = await undoReset(idParam(req.params.id), req.user);
      emitConfig('reset-undo');
      return r;
    } catch (e) {
      if (e instanceof ResetError) throw new HttpError(e.statusCode, e.message);
      throw e;
    }
  });

  /** Detail for one press in a window: runs, 5-minute production series and count resets. */
  app.get<{ Params: { id: string }; Querystring: { from: string; to: string } }>(
    '/presses/:id/detail',
    { preHandler: requireViewer },
    async (req) => {
      const id = idParam(req.params.id);
      const from = new Date(req.query.from);
      const to = new Date(req.query.to);
      if (isNaN(+from) || isNaN(+to)) throw new HttpError(400, 'from/to required');
      const [runs, series, resets] = await Promise.all([
        sql`
          SELECT r.id, r.started_at AS "startedAt", r.ended_at AS "endedAt", r.started_by AS "startedBy",
                 pr.part_no AS "partNo", pr.name AS "productName",
                 coalesce(s.strokes, 0) AS strokes, coalesce(s.parts, 0) AS parts
          FROM production_runs r
          JOIN products pr ON pr.id = r.product_id
          LEFT JOIN LATERAL (
            SELECT sum(strokes) AS strokes, sum(parts) AS parts FROM stroke_counts
            WHERE run_id = r.id AND ts >= ${from} AND ts < ${to}
          ) s ON true
          WHERE r.press_id = ${id} AND r.started_at < ${to} AND coalesce(r.ended_at, now()) > ${from}
          ORDER BY r.started_at DESC`,
        sql`
          SELECT time_bucket(INTERVAL '5 minutes', bucket) AS t, sum(strokes) AS strokes, sum(parts) AS parts
          FROM stroke_counts_1m
          WHERE press_id = ${id} AND bucket >= ${from} AND bucket < ${to}
          GROUP BY t ORDER BY t`,
        sql`
          SELECT id, from_ts AS "from", to_ts AS "to", strokes, parts, reset_by AS "resetBy", role,
                 undone_at AS "undoneAt", undone_by AS "undoneBy"
          FROM count_resets
          WHERE press_id = ${id} AND to_ts >= ${from} AND to_ts < ${to}
          ORDER BY to_ts DESC`,
      ]);
      return { runs, series, resets };
    },
  );

  // ---------------- products ----------------
  const productBody = z.object({
    partNo: z.string().trim().min(1).max(60),
    name: z.string().trim().min(1).max(120),
    customer: z.string().trim().max(120).nullish(),
    partsPerStroke: z.coerce.number().int().min(1).max(1000),
    targetPerHour: z.coerce.number().int().min(0).max(1_000_000),
    /** Max die speed (strokes/min) for OEE. Optional, but OEE is blank for presses running a part without it. */
    maxSpm: z.coerce.number().positive().max(2000).nullish(),
    active: z.boolean().default(true),
  });

  app.get('/products', { preHandler: requireViewer }, async () =>
    sql`SELECT id, part_no AS "partNo", name, customer, parts_per_stroke AS "partsPerStroke",
               target_per_hour AS "targetPerHour", max_spm AS "maxSpm", active
        FROM products ORDER BY active DESC, part_no`,
  );

  app.post('/products', { preHandler: requireRole('admin') }, async (req) => {
    const b = parse(productBody, req.body);
    const [p] = await sql`INSERT INTO products (part_no, name, customer, parts_per_stroke, target_per_hour, max_spm, active)
      VALUES (${b.partNo}, ${b.name}, ${b.customer ?? null}, ${b.partsPerStroke}, ${b.targetPerHour}, ${b.maxSpm ?? null}, ${b.active})
      RETURNING id`;
    emitConfig('product');
    return p;
  });

  app.put<{ Params: { id: string } }>('/products/:id', { preHandler: requireRole('admin') }, async (req) => {
    const b = parse(productBody, req.body);
    await sql`UPDATE products SET part_no = ${b.partNo}, name = ${b.name}, customer = ${b.customer ?? null},
      parts_per_stroke = ${b.partsPerStroke}, target_per_hour = ${b.targetPerHour}, max_spm = ${b.maxSpm ?? null},
      active = ${b.active}
      WHERE id = ${idParam(req.params.id)}`;
    emitConfig('product');
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/products/:id', { preHandler: requireRole('admin') }, async (req) => {
    const id = idParam(req.params.id);
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM production_runs WHERE product_id = ${id}`;
    if (n > 0) throw new HttpError(409, 'This product has production history. Archive it instead.');
    await sql`DELETE FROM products WHERE id = ${id}`;
    emitConfig('product');
    return { ok: true };
  });

  // ---------------- press-specific max speeds (OEE overrides) ----------------
  const rateBody = z.object({
    pressId: z.coerce.number().int().positive(),
    productId: z.coerce.number().int().positive(),
    maxSpm: z.coerce.number().positive().max(2000),
  });

  app.get('/rates', { preHandler: requireViewer }, async () =>
    sql`SELECT o.id, o.press_id AS "pressId", p.name AS "pressName", o.product_id AS "productId",
               pr.part_no AS "partNo", pr.name AS "productName", o.max_spm AS "maxSpm", pr.max_spm AS "productMaxSpm"
        FROM press_product_rates o
        JOIN presses p ON p.id = o.press_id
        JOIN products pr ON pr.id = o.product_id
        ORDER BY p.sort_order, p.name, pr.part_no`,
  );

  app.post('/rates', { preHandler: requireRole('admin') }, async (req) => {
    const b = parse(rateBody, req.body);
    const [r] = await sql`INSERT INTO press_product_rates (press_id, product_id, max_spm)
      VALUES (${b.pressId}, ${b.productId}, ${b.maxSpm}) RETURNING id`;
    emitConfig('rate');
    return r;
  });

  app.put<{ Params: { id: string } }>('/rates/:id', { preHandler: requireRole('admin') }, async (req) => {
    const b = parse(rateBody, req.body);
    await sql`UPDATE press_product_rates SET press_id = ${b.pressId}, product_id = ${b.productId}, max_spm = ${b.maxSpm}
      WHERE id = ${idParam(req.params.id)}`;
    emitConfig('rate');
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/rates/:id', { preHandler: requireRole('admin') }, async (req) => {
    await sql`DELETE FROM press_product_rates WHERE id = ${idParam(req.params.id)}`;
    emitConfig('rate');
    return { ok: true };
  });

  // ---------------- devices ----------------
  app.get('/devices', { preHandler: requireViewer }, async () =>
    sql`SELECT d.id, d.name, d.press_id AS "pressId", p.name AS "pressName", d.fw, d.ip, d.rssi,
               d.uptime_s AS "uptimeS", d.online, d.last_seen AS "lastSeen", d.first_seen AS "firstSeen",
               d.last_cum AS "lastCum"
        FROM devices d LEFT JOIN presses p ON p.id = d.press_id
        ORDER BY (d.press_id IS NOT NULL), d.first_seen DESC`,
  );

  /** Rename and/or assign a device to a press. A press has one device: the old one is unassigned. */
  app.put<{ Params: { id: string } }>('/devices/:id', { preHandler: requireRole('admin') }, async (req) => {
    const b = parse(z.object({ name: z.string().trim().max(60).nullish(), pressId: z.number().int().positive().nullable() }), req.body);
    await sql.begin(async (tx) => {
      if (b.pressId) await tx`UPDATE devices SET press_id = NULL WHERE press_id = ${b.pressId} AND id <> ${req.params.id}`;
      const r = await tx`UPDATE devices SET name = ${b.name ?? null}, press_id = ${b.pressId} WHERE id = ${req.params.id} RETURNING id`;
      if (!r.length) throw new HttpError(404, 'Device not found');
    });
    emitConfig('device');
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/devices/:id', { preHandler: requireRole('admin') }, async (req) => {
    await sql`DELETE FROM devices WHERE id = ${req.params.id}`;
    emitConfig('device');
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/devices/:id/command', { preHandler: requireRole('admin') }, async (req) => {
    const b = parse(
      z.discriminatedUnion('cmd', [
        z.object({ cmd: z.literal('identify') }),
        z.object({ cmd: z.literal('reset_counter') }),
        z.object({ cmd: z.literal('reboot') }),
        z.object({ cmd: z.literal('ota'), url: z.string().url() }),
      ]),
      req.body,
    );
    const [d] = await sql`SELECT id FROM devices WHERE id = ${req.params.id}`;
    if (!d) throw new HttpError(404, 'Device not found');
    try {
      publishCommand(req.params.id, b);
    } catch (e: any) {
      throw new HttpError(503, e.message);
    }
    return { ok: true };
  });

  // ---------------- shifts ----------------
  const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'use HH:MM');
  const shiftBody = z.object({
    name: z.string().trim().min(1).max(20),
    startTime: hhmm,
    endTime: hhmm,
    sortOrder: z.coerce.number().int().default(0),
  });

  app.get('/shifts', { preHandler: requireViewer }, async () =>
    sql`SELECT id, name, to_char(start_time, 'HH24:MI') AS "startTime", to_char(end_time, 'HH24:MI') AS "endTime",
               sort_order AS "sortOrder" FROM shifts ORDER BY sort_order, start_time`,
  );

  app.post('/shifts', { preHandler: requireRole('admin') }, async (req) => {
    const b = parse(shiftBody, req.body);
    const [s] = await sql`INSERT INTO shifts (name, start_time, end_time, sort_order)
      VALUES (${b.name}, ${b.startTime}, ${b.endTime}, ${b.sortOrder}) RETURNING id`;
    emitConfig('shift');
    return s;
  });

  app.put<{ Params: { id: string } }>('/shifts/:id', { preHandler: requireRole('admin') }, async (req) => {
    const b = parse(shiftBody, req.body);
    await sql`UPDATE shifts SET name = ${b.name}, start_time = ${b.startTime}, end_time = ${b.endTime},
      sort_order = ${b.sortOrder} WHERE id = ${idParam(req.params.id)}`;
    emitConfig('shift');
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/shifts/:id', { preHandler: requireRole('admin') }, async (req) => {
    await sql`DELETE FROM shifts WHERE id = ${idParam(req.params.id)}`;
    emitConfig('shift');
    return { ok: true };
  });
}
