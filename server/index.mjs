/**
 * Production server: serves the built app (dist/) and live collaboration from
 * one Node process, so a single deploy (a VPS, Docker, Render, Railway, Fly…)
 * is all it takes to put Glypha on your own domain.
 *
 *   npm run build && npm start      # PORT defaults to 8080
 *
 * Settings come from environment variables; see server/config.mjs and
 * docs/PRODUCTION.md.
 */
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, gzip, constants as zlib } from 'node:zlib';
import { attachCollab, roomCount, shutdownCollab } from './collab.mjs';
import { loadConfig } from './config.mjs';
import { handleLan } from './lan.mjs';
import { diskStore, memoryStore } from './roomStore.mjs';
import { clientIp, originAllowed, securityHeaders } from './security.mjs';

const config = loadConfig();
const root = fileURLToPath(new URL('../dist/', import.meta.url));
if (!existsSync(join(root, 'index.html'))) {
  console.error('Glypha: dist/index.html is missing. Run `npm run build` before `npm start`.');
  process.exit(1);
}
const started = Date.now();
const headers = securityHeaders(config);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.svg', '.json', '.webmanifest', '.wasm', '.txt', '.ttf']);
const MAX_COMPRESS_BYTES = 32 * 1024 * 1024;
const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

/** Resolves a URL path inside dist/, or null if it would leave it. */
function resolvePath(urlPath) {
  let p;
  try {
    p = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (p.includes('\0')) return null;
  const full = normalize(join(root, p));
  return full.startsWith(root) || full + sep === root ? full : null;
}

/**
 * Files are read once and kept with their compressed versions; dist/ never
 * changes while the server runs (a deploy restarts it).
 * @type {Map<string, { body: Buffer, br?: Buffer, gzip?: Buffer, etag: string }>}
 */
const cache = new Map();

/** @type {Map<string, Promise<{ body: Buffer, br?: Buffer, gzip?: Buffer, etag: string }>>} */
const pending = new Map();

function load(file) {
  const hit = cache.get(file);
  if (hit) return Promise.resolve(hit);
  let p = pending.get(file);
  if (!p) {
    p = readEntry(file).finally(() => pending.delete(file));
    pending.set(file, p);
  }
  return p;
}

async function readEntry(file) {
  const [body, s] = await Promise.all([readFile(file), stat(file)]);
  const entry = { body, etag: `"${s.size.toString(36)}-${Math.floor(s.mtimeMs).toString(36)}"` };
  if (COMPRESSIBLE.has(extname(file)) && body.length > 1024 && body.length < MAX_COMPRESS_BYTES) {
    // Async: compression runs on Node's thread pool, so a big file never blocks other requests.
    const quality = body.length > 1024 * 1024 ? 5 : 9;
    [entry.br, entry.gzip] = await Promise.all([
      brotliAsync(body, { params: { [zlib.BROTLI_PARAM_QUALITY]: quality, [zlib.BROTLI_PARAM_SIZE_HINT]: body.length } }),
      gzipAsync(body, { level: quality > 5 ? 9 : 6 }),
    ]);
  }
  cache.set(file, entry);
  return entry;
}

/** @param {import('node:http').ServerResponse} res @param {number} status @param {string} [text] */
function plain(res, status, text = '') {
  res.writeHead(status, { ...headers, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (url.pathname === '/healthz') {
      res.writeHead(200, { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, uptime: Math.round((Date.now() - started) / 1000), rooms: roomCount() }));
      return;
    }
    if (config.lanHelper && handleLan(req, res, () => ({ port: config.port, exposed: true }))) return;

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return plain(res, 405, 'Method not allowed');
    }
    let file = resolvePath(url.pathname);
    if (!file) return plain(res, 400, 'Bad request');

    let isFile = false;
    try {
      const s = await stat(file);
      if (s.isDirectory()) file = join(file, 'index.html');
      isFile = true;
    } catch {
      /* not found */
    }
    if (!isFile && !extname(url.pathname)) {
      // Clean addresses for the static pages: /privacy serves privacy.html.
      const page = resolvePath(`${url.pathname.replace(/\/+$/, '')}.html`);
      if (page && page !== join(root, '.html')) {
        try {
          if ((await stat(page)).isFile()) {
            file = page;
            isFile = true;
          }
        } catch {
          /* no such page */
        }
      }
    }
    if (!isFile) {
      // A missing script or image must be a real 404: answering with the app's
      // page would get cached as that file (by the browser and the offline app).
      if (url.pathname.startsWith('/assets/') || extname(url.pathname)) return plain(res, 404, 'Not found');
      file = join(root, 'index.html'); // other paths open the app
    }

    let entry;
    try {
      entry = await load(file);
    } catch {
      return plain(res, 404, 'Not found');
    }
    const hashed = file.includes(`${sep}assets${sep}`);
    /** @type {Record<string, string>} */
    const h = {
      ...headers,
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      ETag: entry.etag,
      Vary: 'Accept-Encoding',
    };
    if (req.headers['if-none-match'] === entry.etag) {
      res.writeHead(304, h);
      return res.end();
    }
    const accept = String(req.headers['accept-encoding'] ?? '');
    let body = entry.body;
    if (entry.br && /\bbr\b/.test(accept)) {
      body = entry.br;
      h['Content-Encoding'] = 'br';
    } else if (entry.gzip && /\bgzip\b/.test(accept)) {
      body = entry.gzip;
      h['Content-Encoding'] = 'gzip';
    }
    h['Content-Length'] = String(body.length);
    res.writeHead(200, h);
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (err) {
    console.error('[http] request failed:', err);
    if (!res.headersSent) plain(res, 500, 'Something went wrong');
    else res.destroy();
  }
});

// Guard against slow or stuck clients holding connections open.
server.headersTimeout = 20_000;
server.requestTimeout = 30_000;
server.keepAliveTimeout = 65_000; // longer than common load balancers' idle timeout

const store = config.rooms.storage === 'disk' ? await diskStore(config.rooms.dataDir) : memoryStore();
attachCollab(server, {
  store,
  maxRooms: config.rooms.maxRooms,
  maxPeers: config.rooms.maxPeers,
  maxRoomBytes: config.rooms.maxRoomBytes,
  maxMessageBytes: config.rooms.maxMessageBytes,
  roomTtlDays: config.rooms.ttlDays,
  connectionsPerIp: config.limits.connectionsPerIp,
  roomsPerIpPerHour: config.limits.roomsPerIpPerHour,
  badCodesPerIp: config.limits.badCodesPerIp,
  messagesPerSecond: config.limits.messagesPerSecond,
  originAllowed: (req) => originAllowed(req, config.allowedOrigins),
  clientIp: (req) => clientIp(req, config.trustProxy),
});

server.listen(config.port, config.host, () => {
  console.log(`  ➜  Glypha on http://localhost:${config.port}${config.publicUrl ? ` (public: ${config.publicUrl})` : ''}`);
  console.log(`  ➜  Live boards: ${config.rooms.storage === 'disk' ? `saved in ${config.rooms.dataDir}` : 'memory only (lost on restart)'}`);
  if (!config.publicUrl) console.log('  ➜  Tip: set PUBLIC_URL=https://your-domain in production (origin checks, HSTS).');
});

// ---------------------------------------------------------------------------
// Shutting down without losing live boards
// ---------------------------------------------------------------------------

let stopping = false;
async function shutdown(reason, code = 0) {
  if (stopping) return;
  stopping = true;
  console.log(`[server] ${reason}: saving live boards and stopping…`);
  const force = setTimeout(() => {
    console.error('[server] shutdown took too long; exiting');
    process.exit(code || 1);
  }, 10_000);
  force.unref();
  server.close();
  try {
    await shutdownCollab();
  } catch (err) {
    console.error('[server] could not save every live board:', err);
  }
  server.closeAllConnections?.();
  process.exit(code);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('uncaughtException', (err) => {
  console.error('[server] uncaught error:', err);
  void shutdown('crash', 1);
});
process.on('unhandledRejection', (err) => console.error('[server] unhandled promise rejection:', err));
