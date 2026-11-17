import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sql } from '../db.js';
import { checkPassword, hashPassword, requireRole } from '../auth.js';
import { config } from '../config.js';
import { parse } from './util.js';

export async function authRoutes(app: FastifyInstance) {
  app.get('/config', async () => ({ publicDashboard: config.publicDashboard, tz: config.tz }));

  app.post('/auth/login', async (req, reply) => {
    const body = parse(z.object({ username: z.string().min(1), password: z.string().min(1) }), req.body);
    const [u] = await sql`SELECT id, username, role, password_hash FROM users WHERE username = ${body.username}`;
    if (!u || !(await checkPassword(body.password, u.password_hash))) {
      return reply.code(401).send({ error: 'Wrong username or password' });
    }
    const user = { id: u.id, username: u.username, role: u.role };
    return { token: app.jwt.sign(user, { expiresIn: '30d' }), user };
  });

  app.get('/auth/me', { preHandler: requireRole('viewer') }, async (req) => req.user);

  app.post('/auth/password', { preHandler: requireRole('viewer') }, async (req, reply) => {
    const body = parse(z.object({ current: z.string(), next: z.string().min(6) }), req.body);
    const [u] = await sql`SELECT password_hash FROM users WHERE id = ${req.user.id}`;
    if (!u || !(await checkPassword(body.current, u.password_hash))) {
      return reply.code(400).send({ error: 'Current password is wrong' });
    }
    await sql`UPDATE users SET password_hash = ${await hashPassword(body.next)} WHERE id = ${req.user.id}`;
    return { ok: true };
  });

  // ---- user management (admin) ----
  const userBody = z.object({
    username: z.string().trim().min(2).max(40),
    password: z.string().min(6).optional(),
    role: z.enum(['admin', 'supervisor', 'viewer']),
  });

  app.get('/users', { preHandler: requireRole('admin') }, async () =>
    sql`SELECT id, username, role, created_at FROM users ORDER BY username`,
  );

  app.post('/users', { preHandler: requireRole('admin') }, async (req, reply) => {
    const b = parse(userBody, req.body);
    if (!b.password) return reply.code(400).send({ error: 'Password is required' });
    const [u] = await sql`INSERT INTO users (username, password_hash, role)
      VALUES (${b.username}, ${await hashPassword(b.password)}, ${b.role}) RETURNING id, username, role`;
    return u;
  });

  app.put<{ Params: { id: string } }>('/users/:id', { preHandler: requireRole('admin') }, async (req) => {
    const b = parse(userBody, req.body);
    const id = Number(req.params.id);
    await sql`UPDATE users SET username = ${b.username}, role = ${b.role} WHERE id = ${id}`;
    if (b.password) await sql`UPDATE users SET password_hash = ${await hashPassword(b.password)} WHERE id = ${id}`;
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/users/:id', { preHandler: requireRole('admin') }, async (req, reply) => {
    const id = Number(req.params.id);
    if (id === req.user.id) return reply.code(400).send({ error: 'You cannot delete yourself' });
    await sql`DELETE FROM users WHERE id = ${id}`;
    return { ok: true };
  });
}
