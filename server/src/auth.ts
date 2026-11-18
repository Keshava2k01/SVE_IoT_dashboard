import type { FastifyReply, FastifyRequest } from 'fastify';
// Load the plugin's types so the augmentation below resolves in every TS project (incl. tests).
import type {} from '@fastify/jwt';
import bcrypt from 'bcryptjs';
import { sql } from './db.js';
import { config } from './config.js';

export type Role = 'viewer' | 'supervisor' | 'admin';
export type AuthUser = { id: number; username: string; role: Role };

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AuthUser;
    user: AuthUser;
  }
}

const rank: Record<Role, number> = { viewer: 1, supervisor: 2, admin: 3 };

/** preHandler: requires a valid token with at least `min` role. */
export function requireRole(min: Role) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      await req.jwtVerify();
    } catch {
      return reply.code(401).send({ error: 'Login required' });
    }
    if (rank[req.user.role] < rank[min]) return reply.code(403).send({ error: 'Not allowed for your role' });
  };
}

/** preHandler for read-only dashboard data: public when PUBLIC_DASHBOARD=true. */
export async function requireViewer(req: FastifyRequest, reply: FastifyReply) {
  if (config.publicDashboard) return;
  return requireRole('viewer')(req, reply);
}

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 10);
}

export async function checkPassword(pw: string, hash: string) {
  return bcrypt.compare(pw, hash);
}

/** Creates the first admin from ADMIN_USER / ADMIN_PASSWORD when the users table is empty. */
export async function ensureAdmin() {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM users`;
  if (n > 0) return;
  await sql`INSERT INTO users (username, password_hash, role)
            VALUES (${config.adminUser}, ${await hashPassword(config.adminPassword)}, 'admin')`;
  console.log(`[auth] created initial admin user "${config.adminUser}" (change the password in Settings)`);
}
