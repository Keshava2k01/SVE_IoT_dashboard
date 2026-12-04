import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

async function isFile(p: string) {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

/**
 * Serves the built dashboard (web/dist) from this server, for installs without nginx
 * (e.g. Windows Server). Mirrors web/nginx.conf: hashed /assets/ are cached for 30 days,
 * index.html is never cached, and unknown non-API paths get index.html (single-page app).
 * Registered as the not-found handler, so every /api route still takes precedence.
 */
export function serveWeb(app: FastifyInstance, webDir: string) {
  const root = path.resolve(webDir);
  const index = path.join(root, 'index.html');

  app.setNotFoundHandler(async (req, reply) => {
    let urlPath: string;
    try {
      urlPath = decodeURIComponent((req.raw.url ?? '/').split('?')[0]);
    } catch {
      return reply.code(400).send({ error: 'Bad request' });
    }
    if ((req.method !== 'GET' && req.method !== 'HEAD') || urlPath.startsWith('/api/') || urlPath === '/api') {
      return reply.code(404).send({ error: 'Not found' });
    }

    let file = path.join(root, path.normalize(urlPath));
    // Never serve anything outside the web root (path traversal).
    if (file !== root && !file.startsWith(root + path.sep)) return reply.code(404).send({ error: 'Not found' });
    if (!(await isFile(file))) {
      // Missing hashed asset: a real 404, not the app page (avoids HTML served as JS).
      if (urlPath.startsWith('/assets/')) return reply.code(404).send({ error: 'Not found' });
      file = index;
    }

    const cache = urlPath.startsWith('/assets/') ? 'public, max-age=2592000, immutable' : 'no-cache';
    return reply
      .header('Cache-Control', cache)
      .type(TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream')
      .send(createReadStream(file));
  });
}
