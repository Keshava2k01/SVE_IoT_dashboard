import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import { Server } from 'socket.io';
import { config } from './config.js';
import { migrate, sql } from './db.js';
import { ensureAdmin } from './auth.js';
import { setIo } from './realtime.js';
import { mqttConnected, startIngest } from './mqtt/ingest.js';
import { authRoutes } from './routes/auth.js';
import { plantRoutes } from './routes/plant.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { HttpError, pgError } from './routes/util.js';
import { serveWeb } from './static.js';

async function main() {
  await waitForDb();
  await migrate();
  await ensureAdmin();

  const app = Fastify({ logger: { level: 'warn' } });
  await app.register(cors, { origin: true });
  await app.register(jwt, { secret: config.jwtSecret });

  app.setErrorHandler((err, _req, reply) => {
    const mapped = err instanceof HttpError ? err : pgError(err);
    if (mapped) return reply.code(mapped.statusCode).send({ error: mapped.message });
    if ((err as any).statusCode && (err as any).statusCode < 500) {
      return reply.code((err as any).statusCode).send({ error: err.message });
    }
    console.error(err);
    return reply.code(500).send({ error: 'Internal server error' });
  });

  app.get('/api/health', async () => ({ ok: true, mqtt: mqttConnected() }));
  await app.register(authRoutes, { prefix: '/api' });
  await app.register(plantRoutes, { prefix: '/api' });
  await app.register(dashboardRoutes, { prefix: '/api' });
  if (config.webDir) serveWeb(app, config.webDir);

  await app.listen({ port: config.port, host: '0.0.0.0' });
  setIo(new Server(app.server, { cors: { origin: '*' } }));
  startIngest();
  console.log(`[server] listening on :${config.port} (tz ${config.tz})${config.webDir ? `, serving dashboard from ${config.webDir}` : ''}`);
}

async function waitForDb() {
  for (let i = 1; ; i++) {
    try {
      await sql`SELECT 1`;
      return;
    } catch (err: any) {
      if (i >= 30) throw err;
      console.log(`[db] waiting for database (${err.code ?? err.message})...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
