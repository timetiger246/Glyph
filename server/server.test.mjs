// @vitest-environment node
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from 'node:http';
import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { attachCollab, flushRooms, resetRoomsForTests, shutdownCollab } from './collab.mjs';
import { loadConfig } from './config.mjs';
import { diskStore } from './roomStore.mjs';
import { clientIp, contentSecurityPolicy, originAllowed, securityHeaders, TokenBucket, WindowLimiter } from './security.mjs';

/** A minimal Glypha client: connects, syncs a Y.Doc, reports the close code. */
function client(port, code, { create = false, origin } = {}) {
  const doc = new Y.Doc();
  const ws = new WebSocket(`ws://127.0.0.1:${port}/collab/${code}${create ? '?create=1' : ''}`, origin ? { origin } : {});
  ws.binaryType = 'arraybuffer';
  let created = null;
  let synced = false;
  const closed = new Promise((resolve) => {
    ws.on('close', (c) => resolve(c));
    ws.on('unexpected-response', (_req, res) => resolve(res.statusCode));
    ws.on('error', () => {});
  });
  const ready = new Promise((resolve) => {
    ws.on('message', (data) => {
      const dec = decoding.createDecoder(new Uint8Array(data));
      const type = decoding.readVarUint(dec);
      if (type === 2) created = decoding.readVarUint(dec) === 1;
      if (type === 0) {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, 0);
        const kind = syncProtocol.readSyncMessage(dec, enc, doc, 'net');
        if (encoding.length(enc) > 1) ws.send(encoding.toUint8Array(enc));
        if (kind === syncProtocol.messageYjsSyncStep2) {
          synced = true;
          resolve();
        }
      }
    });
    ws.on('open', () => {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, 0);
      syncProtocol.writeSyncStep1(enc, doc);
      ws.send(encoding.toUint8Array(enc));
    });
  });
  doc.on('update', (u, origin) => {
    if (origin === 'net' || ws.readyState !== WebSocket.OPEN) return;
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, 0);
    syncProtocol.writeUpdate(enc, u);
    ws.send(encoding.toUint8Array(enc));
  });
  return { doc, ws, ready, closed, get created() { return created; }, get synced() { return synced; } };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 2000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return;
    await wait(10);
  }
  throw new Error('timed out');
}

let server;
let port;
let dataDir;
const clients = [];
const open = (...args) => {
  const c = client(port, ...args);
  clients.push(c);
  return c;
};

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'glypha-test-'));
  server = createServer((_req, res) => res.end());
  attachCollab(server, {
    log: false,
    store: await diskStore(dataDir),
    badCodesPerIp: 3,
    roomsPerIpPerHour: 1000,
    originAllowed: (req) => originAllowed(req, new Set(['https://glypha.example.com'])),
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});

afterEach(() => {
  clients.splice(0).forEach((c) => c.ws.terminate());
});

afterAll(async () => {
  await shutdownCollab();
  server.close();
  await rm(dataDir, { recursive: true, force: true });
});

describe('live collaboration server', () => {
  it('keeps a live board through a server restart', async () => {
    const host = open('AAAABBBB', { create: true });
    await host.ready;
    expect(host.created).toBe(true);
    host.doc.getMap('elements').set('e1', 'hello');
    await wait(50);
    await flushRooms();
    expect(await readdir(join(dataDir, 'rooms'))).toContain('AAAABBBB.ydoc');

    // Simulate a restart: everything in memory is gone.
    host.ws.terminate();
    resetRoomsForTests();

    // Someone opens the invite link afterwards (no create): the board is still there.
    const guest = open('AAAABBBB');
    await guest.ready;
    expect(guest.created).toBe(false);
    expect(guest.doc.getMap('elements').get('e1')).toBe('hello');
  });

  it('says a never-created code does not exist', async () => {
    const c = open('ZZZZ2222');
    expect(await c.closed).toBe(4404);
  });

  it('refuses live connections opened by other websites', async () => {
    expect(await open('CCCCDDDD', { create: true, origin: 'https://evil.example' }).closed).toBe(403);
    const ok = open('CCCCDDDD', { create: true, origin: 'https://glypha.example.com' });
    await ok.ready;
    expect(ok.synced).toBe(true);
  });

  it('deletes the saved copy when the host ends the session', async () => {
    const host = open('EEEEFFFF', { create: true });
    await host.ready;
    host.doc.getMap('elements').set('e', 1);
    await wait(50);
    await flushRooms();
    expect(await readdir(join(dataDir, 'rooms'))).toContain('EEEEFFFF.ydoc');
    host.doc.getMap('meta').set('ended', true);
    await wait(50);
    host.ws.close();
    await until(() => host.ws.readyState === WebSocket.CLOSED);
    await wait(50);
    await flushRooms();
    expect(await readdir(join(dataDir, 'rooms'))).not.toContain('EEEEFFFF.ydoc');
  });

  it('syncs edits between two people', async () => {
    const a = open('GGGGHHHH', { create: true });
    await a.ready;
    const b = open('GGGGHHHH');
    await b.ready;
    a.doc.getMap('elements').set('x', 42);
    await until(() => b.doc.getMap('elements').get('x') === 42);
  });
  it('slows down someone guessing codes', async () => {
    // Runs last: it uses up this IP's allowance. An earlier test used one wrong code; the limit is 3 per 10 minutes.
    for (const code of ['ZZZZ3333', 'ZZZZ4444']) expect(await open(code).closed).toBe(4404);
    expect(await open('ZZZZ5555').closed).toBe(4429);
  });
});

describe('room store', () => {
  it('removes boards nobody opened for a long time, and leftover temp files', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'glypha-store-'));
    const s = await diskStore(dir);
    await s.save('OLDROOM1', new Uint8Array([1]));
    await s.save('NEWROOM1', new Uint8Array([2]));
    await writeFile(join(dir, 'rooms', 'X.ydoc.1.tmp'), 'x');
    const old = new Date(Date.now() - 40 * 24 * 60 * 60_000);
    await utimes(join(dir, 'rooms', 'OLDROOM1.ydoc'), old, old);
    await utimes(join(dir, 'rooms', 'X.ydoc.1.tmp'), old, old);
    expect(await s.prune(30 * 24 * 60 * 60_000)).toBe(2);
    expect(await s.load('OLDROOM1')).toBeNull();
    expect(await s.load('NEWROOM1')).toEqual(new Uint8Array([2]));
    await expect(s.load('../etc')).rejects.toThrow();
    await rm(dir, { recursive: true, force: true });
  });
});

describe('security', () => {
  const req = (headers, remoteAddress = '10.0.0.9') => ({ headers, socket: { remoteAddress } });

  it('allows the site itself and listed origins, not others', () => {
    const allowed = new Set(['https://app.example.com']);
    expect(originAllowed(req({ origin: 'https://glypha.example.com', host: 'glypha.example.com' }), allowed)).toBe(true);
    expect(originAllowed(req({ origin: 'https://app.example.com', host: 'glypha.example.com' }), allowed)).toBe(true);
    expect(originAllowed(req({ origin: 'https://evil.example', host: 'glypha.example.com' }), allowed)).toBe(false);
    expect(originAllowed(req({ origin: 'null', host: 'glypha.example.com' }), allowed)).toBe(false);
  });

  it('only trusts X-Forwarded-For behind a proxy', () => {
    const r = req({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8' });
    expect(clientIp(r, false)).toBe('10.0.0.9');
    expect(clientIp(r, true)).toBe('5.6.7.8');
  });

  it('sends strict headers, and allows Google sign-in only when asked', () => {
    const base = loadConfig({ PUBLIC_URL: 'https://glypha.example.com' });
    const h = securityHeaders(base);
    expect(h['Strict-Transport-Security']).toContain('max-age=');
    expect(h['X-Frame-Options']).toBe('DENY');
    expect(h['Content-Security-Policy']).toContain("script-src 'self' 'wasm-unsafe-eval';");
    expect(h['Content-Security-Policy']).not.toContain('accounts.google.com');
    const google = contentSecurityPolicy(loadConfig({ AUTH_PROVIDER: 'google' }));
    expect(google).toContain('https://accounts.google.com/gsi/client');
    expect(google).toContain('frame-src https://accounts.google.com/gsi/');
    expect(securityHeaders(loadConfig({}))['Strict-Transport-Security']).toBeUndefined();
  });

  it('rejects bad settings instead of starting half-configured', () => {
    expect(() => loadConfig({ PUBLIC_URL: 'not a url' })).toThrow();
    expect(() => loadConfig({ ROOM_STORAGE: 'redis' })).toThrow();
    expect(loadConfig({ ALLOWED_ORIGINS: 'https://a.com/, https://b.com' }).allowedOrigins).toEqual(new Set(['https://a.com', 'https://b.com']));
  });

  it('rate limiters count and forget', () => {
    const w = new WindowLimiter(2, 1000);
    expect(w.take('ip', 0)).toBe(true);
    expect(w.take('ip', 10)).toBe(true);
    expect(w.ok('ip', 20)).toBe(false);
    expect(w.ok('ip', 1500)).toBe(true);
    const b = new TokenBucket(10, 2);
    const t = Date.now();
    expect(b.take(t)).toBe(true);
    expect(b.take(t)).toBe(true);
    expect(b.take(t)).toBe(false);
    expect(b.take(t + 200)).toBe(true);
  });
});
