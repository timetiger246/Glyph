/**
 * Glypha's live collaboration relay.
 *
 * Each shared board is a "room" named by its invite code. The server keeps
 * one Yjs document per room so people who join late get the whole board, and
 * relays presence (cursors, tools, selections) between everyone in the room.
 *
 * Wire format (binary, lib0 encoding), the same framing as y-websocket:
 *   0  sync       y-protocols sync step 1 / step 2 / update
 *   1  awareness  y-protocols awareness update
 *   2  room       server -> client: varUint 1 if this connection created the room
 *
 * A client connects to /collab/<CODE>. Only a client that asks with ?create=1
 * may create a room; anyone else gets close code 4404 for an unknown code, so
 * a mistyped code never silently opens an empty board.
 *
 * Rooms live in memory while used. With a store (production uses the disk
 * store, see roomStore.mjs) each room is also saved shortly after every
 * change and loaded again after a restart, so deploys don't end live
 * sessions. An empty room stays in memory for EMPTY_ROOM_TTL, then is saved
 * and unloaded. When the host ends the session the saved copy is deleted.
 *
 * Abuse protection (all configurable, see config.mjs): which websites may
 * connect, open connections per IP, new rooms per IP per hour, wrong codes
 * per IP (so codes can't be guessed), messages per second per connection,
 * message size, room size, rooms per server and people per room.
 */
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { memoryStore } from './roomStore.mjs';
import { TokenBucket, WindowLimiter } from './security.mjs';

export const MSG_SYNC = 0;
export const MSG_AWARENESS = 1;
export const MSG_ROOM = 2;

/** Close codes the client understands. */
export const CLOSE_NOT_FOUND = 4404;
export const CLOSE_FULL = 4429;
export const CLOSE_BAD_CODE = 4400;
/** Standard codes: the client reconnects after these. */
const CLOSE_POLICY = 1008;
const CLOSE_RESTART = 1012;

/** Invite codes: 8 characters without look-alikes (no 0/O, 1/I/L). */
export const CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;

const EMPTY_ROOM_TTL = 10 * 60_000;
const PING_EVERY = 30_000;
/** Save a room this long after its last change… */
const SAVE_DELAY = 2_000;
/** …but at least this often while it keeps changing. */
const SAVE_MAX_WAIT = 15_000;

const DEFAULTS = {
  path: '/collab',
  log: true,
  maxRooms: 500,
  maxPeers: 24,
  maxRoomBytes: 64 * 1024 * 1024,
  maxMessageBytes: 16 * 1024 * 1024,
  connectionsPerIp: 64,
  roomsPerIpPerHour: 200,
  badCodesPerIp: 100,
  messagesPerSecond: 600,
  roomTtlDays: 30,
};

/**
 * @typedef {{
 *   code: string,
 *   doc: Y.Doc,
 *   awareness: awarenessProtocol.Awareness,
 *   conns: Map<import('ws').WebSocket, Set<number>>,
 *   timer: ReturnType<typeof setTimeout> | undefined,
 *   saveTimer: ReturnType<typeof setTimeout> | undefined,
 *   firstUnsaved: number,
 *   dirty: boolean,
 *   bytes: number,
 * }} Room
 */

/** @type {Map<string, Room>} */
const rooms = new Map();
/** Rooms being loaded from the store, so two people joining at once share one load. */
/** @type {Map<string, Promise<Room | null>>} */
const loading = new Map();
/** @type {import('./roomStore.mjs').RoomStore} */
let store = memoryStore();
let log = true;

/** For tests and logs. */
export function roomCount() {
  return rooms.size;
}

/** @param {...unknown} args */
function warn(...args) {
  if (log) console.warn('[collab]', ...args);
}

/** @param {import('ws').WebSocket} ws @param {Uint8Array} msg */
function send(ws, msg) {
  if (ws.readyState !== ws.OPEN) return;
  try {
    ws.send(msg, (err) => err && ws.close());
  } catch {
    ws.close();
  }
}

/** @param {Room} room */
const isEnded = (room) => room.doc.getMap('meta').get('ended') === true;

/** Writes a room to the store now (if it changed). */
async function saveRoom(/** @type {Room} */ room) {
  clearTimeout(room.saveTimer);
  room.saveTimer = undefined;
  if (!room.dirty) return;
  room.dirty = false;
  room.firstUnsaved = 0;
  try {
    if (isEnded(room)) {
      await store.remove(room.code);
      return;
    }
    const state = Y.encodeStateAsUpdate(room.doc);
    room.bytes = state.byteLength;
    await store.save(room.code, state);
  } catch (err) {
    room.dirty = true;
    warn(`could not save room ${room.code}:`, /** @type {Error} */ (err).message);
    scheduleSave(room);
  }
}

/** @param {Room} room */
function scheduleSave(room) {
  room.dirty = true;
  const now = Date.now();
  if (!room.firstUnsaved) room.firstUnsaved = now;
  clearTimeout(room.saveTimer);
  const wait = Math.max(0, Math.min(SAVE_DELAY, room.firstUnsaved + SAVE_MAX_WAIT - now));
  room.saveTimer = setTimeout(() => void saveRoom(room), wait);
  room.saveTimer.unref?.();
}

/** @param {string} code @param {Uint8Array | null} saved @returns {Room} */
function createRoom(code, saved) {
  const doc = new Y.Doc({ gc: true });
  if (saved) Y.applyUpdate(doc, saved);
  const awareness = new awarenessProtocol.Awareness(doc);
  awareness.setLocalState(null);
  /** @type {Room} */
  const room = { code, doc, awareness, conns: new Map(), timer: undefined, saveTimer: undefined, firstUnsaved: 0, dirty: false, bytes: saved?.byteLength ?? 0 };

  doc.on('update', (/** @type {Uint8Array} */ update, /** @type {unknown} */ origin) => {
    room.bytes += update.byteLength;
    scheduleSave(room);
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_SYNC);
    syncProtocol.writeUpdate(encoder, update);
    const msg = encoding.toUint8Array(encoder);
    room.conns.forEach((_, ws) => ws !== origin && send(ws, msg));
  });

  awareness.on('update', (/** @type {{added:number[],updated:number[],removed:number[]}} */ changes, /** @type {unknown} */ origin) => {
    const changed = [...changes.added, ...changes.updated, ...changes.removed];
    const ids = origin && room.conns.get(/** @type {import('ws').WebSocket} */ (origin));
    if (ids) {
      changes.added.forEach((id) => ids.add(id));
      changes.removed.forEach((id) => ids.delete(id));
    }
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_AWARENESS);
    encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(awareness, changed));
    const msg = encoding.toUint8Array(encoder);
    room.conns.forEach((_, ws) => send(ws, msg));
  });

  rooms.set(code, room);
  return room;
}

/** @param {Room} room */
async function unloadRoom(room) {
  rooms.delete(room.code);
  clearTimeout(room.timer);
  await saveRoom(room);
  room.awareness.destroy();
  room.doc.destroy();
}

/** @param {Room} room */
function scheduleCleanup(room) {
  clearTimeout(room.timer);
  // An ended session's copy is deleted as soon as everyone has left.
  if (isEnded(room)) void store.remove(room.code).catch(() => {});
  room.timer = setTimeout(() => {
    if (room.conns.size) return;
    void unloadRoom(room);
  }, EMPTY_ROOM_TTL);
  room.timer.unref?.();
}

/** @param {Room} room @param {import('ws').WebSocket} ws */
function closeConn(room, ws) {
  const ids = room.conns.get(ws);
  if (!ids) return;
  room.conns.delete(ws);
  awarenessProtocol.removeAwarenessStates(room.awareness, [...ids], null);
  if (!room.conns.size) scheduleCleanup(room);
}

/**
 * The client ids an awareness update talks about (it starts with a count,
 * then per entry: clientID, clock, JSON state).
 * @param {Uint8Array} update
 */
function awarenessClientIds(update) {
  const dec = decoding.createDecoder(update);
  const n = decoding.readVarUint(dec);
  const ids = [];
  for (let i = 0; i < n; i++) {
    ids.push(decoding.readVarUint(dec));
    decoding.readVarUint(dec);
    decoding.readVarString(dec);
  }
  return ids;
}

/**
 * Finds a room in memory or in the store.
 * @param {string} code
 * @returns {Promise<Room | null>}
 */
async function findRoom(code) {
  const live = rooms.get(code);
  if (live) return live;
  let p = loading.get(code);
  if (!p) {
    p = (async () => {
      const saved = await store.load(code);
      // Someone may have created it while we were reading.
      return rooms.get(code) ?? (saved ? createRoom(code, saved) : null);
    })().finally(() => loading.delete(code));
    loading.set(code, p);
  }
  return p;
}

/**
 * @param {import('ws').WebSocket} ws
 * @param {Room} r
 * @param {boolean} created
 * @param {typeof DEFAULTS} o
 */
function joinRoom(ws, r, created, o) {
  clearTimeout(r.timer);
  r.conns.set(ws, new Set());
  ws.binaryType = 'arraybuffer';
  const bucket = new TokenBucket(o.messagesPerSecond, o.messagesPerSecond * 2);

  let alive = true;
  ws.on('pong', () => (alive = true));
  const ping = setInterval(() => {
    if (!alive) return ws.terminate();
    alive = false;
    try {
      ws.ping();
    } catch {
      ws.terminate();
    }
  }, PING_EVERY);
  ping.unref?.();

  ws.on('message', (/** @type {ArrayBuffer | Buffer} */ data) => {
    if (!bucket.take()) {
      warn(`room ${r.code}: a connection sent too many messages; closing it`);
      return ws.close(CLOSE_POLICY, 'too many messages');
    }
    try {
      const buf = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      const decoder = decoding.createDecoder(buf);
      const type = decoding.readVarUint(decoder);
      if (type === MSG_SYNC) {
        if (r.bytes + buf.byteLength > o.maxRoomBytes) {
          warn(`room ${r.code} reached its size limit`);
          return ws.close(CLOSE_FULL, 'board too large');
        }
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_SYNC);
        syncProtocol.readSyncMessage(decoder, encoder, r.doc, ws);
        if (encoding.length(encoder) > 1) send(ws, encoding.toUint8Array(encoder));
      } else if (type === MSG_AWARENESS) {
        const update = decoding.readVarUint8Array(decoder);
        // A connection may only speak for its own cursor, never someone else's.
        const mine = r.conns.get(ws);
        const taken = awarenessClientIds(update).some((id) => !mine?.has(id) && [...r.conns.values()].some((ids) => ids !== mine && ids.has(id)));
        if (!taken) awarenessProtocol.applyAwarenessUpdate(r.awareness, update, ws);
      }
    } catch (err) {
      warn('dropped a bad message:', /** @type {Error} */ (err).message);
      ws.close();
    }
  });

  ws.on('close', () => {
    clearInterval(ping);
    closeConn(r, ws);
  });

  // Tell the client whether it created the room (then it fills it with its board).
  {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_ROOM);
    encoding.writeVarUint(encoder, created ? 1 : 0);
    send(ws, encoding.toUint8Array(encoder));
  }
  // Start syncing: ask for the client's state and send ours.
  {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_SYNC);
    syncProtocol.writeSyncStep1(encoder, r.doc);
    send(ws, encoding.toUint8Array(encoder));
  }
  const states = r.awareness.getStates();
  if (states.size) {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_AWARENESS);
    encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(r.awareness, [...states.keys()]));
    send(ws, encoding.toUint8Array(encoder));
  }
}

/** @type {Set<WebSocketServer>} */
const servers = new Set();

/**
 * Serves collaboration on `path` (default /collab) of an existing HTTP server,
 * alongside whatever else it serves (Vite's dev server, a static file server).
 *
 * @param {import('node:http').Server} httpServer
 * @param {Partial<typeof DEFAULTS> & {
 *   store?: import('./roomStore.mjs').RoomStore,
 *   originAllowed?: (req: import('node:http').IncomingMessage) => boolean,
 *   clientIp?: (req: import('node:http').IncomingMessage) => string,
 * }} [opts]
 */
export function attachCollab(httpServer, opts = {}) {
  const o = { ...DEFAULTS, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) };
  log = o.log !== false;
  if (opts.store) store = opts.store;
  const base = o.path;
  const originAllowed = opts.originAllowed ?? (() => true);
  const ipOf = opts.clientIp ?? ((req) => req.socket.remoteAddress ?? 'unknown');
  const wss = new WebSocketServer({ noServer: true, maxPayload: o.maxMessageBytes });
  servers.add(wss);

  /** @type {Map<string, number>} */
  const connsPerIp = new Map();
  const newRooms = new WindowLimiter(o.roomsPerIpPerHour, 60 * 60_000);
  const badCodes = new WindowLimiter(o.badCodesPerIp, 10 * 60_000);

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith(`${base}/`)) return; // not ours (e.g. Vite's hot reload)
    if (!originAllowed(req)) {
      warn(`refused a connection from ${req.headers.origin}`);
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    const code = url.pathname.slice(base.length + 1).toUpperCase();
    const create = url.searchParams.get('create') === '1';
    const ip = ipOf(req);

    wss.handleUpgrade(req, socket, head, async (ws) => {
      ws.on('error', () => ws.close());
      // Messages that arrive while the room loads are kept and handled once it's ready.
      /** @type {(ArrayBuffer | Buffer)[]} */
      const early = [];
      const hold = (/** @type {ArrayBuffer | Buffer} */ d) => early.push(d);
      ws.on('message', hold);
      const count = (connsPerIp.get(ip) ?? 0) + 1;
      connsPerIp.set(ip, count);
      ws.once('close', () => {
        const n = (connsPerIp.get(ip) ?? 1) - 1;
        if (n > 0) connsPerIp.set(ip, n);
        else connsPerIp.delete(ip);
      });
      if (count > o.connectionsPerIp) return ws.close(CLOSE_FULL, 'too many connections');
      if (!CODE_RE.test(code)) return ws.close(CLOSE_BAD_CODE, 'bad code');
      if (!badCodes.ok(ip)) return ws.close(CLOSE_FULL, 'too many wrong codes, try again later');

      let room;
      try {
        room = await findRoom(code);
      } catch (err) {
        warn(`could not load room ${code}:`, /** @type {Error} */ (err).message);
        return ws.close(1011, 'could not load board');
      }
      if (ws.readyState !== ws.OPEN) return;
      let created = false;
      if (!room) {
        if (!create) {
          badCodes.take(ip);
          return ws.close(CLOSE_NOT_FOUND, 'no such room');
        }
        if (rooms.size >= o.maxRooms) return ws.close(CLOSE_FULL, 'server full');
        if (!newRooms.take(ip)) return ws.close(CLOSE_FULL, 'too many new sessions, try again later');
        room = rooms.get(code);
        if (!room) {
          room = createRoom(code, null);
          created = true;
        }
      }
      if (room.conns.size >= o.maxPeers) return ws.close(CLOSE_FULL, 'room full');
      ws.off('message', hold);
      joinRoom(ws, room, created, o);
      for (const d of early) ws.emit('message', d, true);
    });
  });

  // Forget saved boards nobody has opened for a long time.
  if (o.roomTtlDays > 0) {
    const prune = () =>
      store
        .prune(o.roomTtlDays * 24 * 60 * 60_000)
        .then((n) => n && log && console.log(`[collab] removed ${n} saved board(s) unused for ${o.roomTtlDays} days`))
        .catch((err) => warn('prune failed:', err.message));
    void prune();
    const t = setInterval(prune, 60 * 60_000);
    t.unref?.();
    wss.on('close', () => clearInterval(t));
  }

  if (log) console.log(`  ➜  Live collaboration on ${base}/<code>`);
  return wss;
}

/**
 * For a clean shutdown (deploys, restarts): saves every room, then closes all
 * connections with "service restart" so browsers reconnect by themselves.
 */
export async function shutdownCollab() {
  await Promise.all([...rooms.values()].map((r) => saveRoom(r)));
  for (const wss of servers) {
    for (const ws of wss.clients) ws.close(CLOSE_RESTART, 'server restarting');
    wss.close();
  }
  servers.clear();
}

/** Saves every changed room now (for tests). */
export async function flushRooms() {
  await Promise.all([...rooms.values()].map((r) => saveRoom(r)));
}

/** Drops every room from memory without saving (for tests: simulates a crash/restart). */
export function resetRoomsForTests() {
  for (const r of rooms.values()) {
    clearTimeout(r.timer);
    clearTimeout(r.saveTimer);
    r.awareness.destroy();
    r.doc.destroy();
  }
  rooms.clear();
}
