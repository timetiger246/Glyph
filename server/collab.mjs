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
 * Rooms live in memory. An empty room is kept for EMPTY_ROOM_TTL so a refresh
 * or a short drop doesn't lose it, then it is removed. Everyone keeps their
 * own copy of the board in their browser either way.
 */
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';

export const MSG_SYNC = 0;
export const MSG_AWARENESS = 1;
export const MSG_ROOM = 2;

/** Close codes the client understands. */
export const CLOSE_NOT_FOUND = 4404;
export const CLOSE_FULL = 4429;
export const CLOSE_BAD_CODE = 4400;

/** Invite codes: 8 characters without look-alikes (no 0/O, 1/I/L). */
export const CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;

const MAX_ROOMS = 500;
const MAX_PEERS = 24;
const EMPTY_ROOM_TTL = 10 * 60_000;
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024;
const PING_EVERY = 30_000;

/**
 * @typedef {{
 *   code: string,
 *   doc: Y.Doc,
 *   awareness: awarenessProtocol.Awareness,
 *   conns: Map<import('ws').WebSocket, Set<number>>,
 *   timer: ReturnType<typeof setTimeout> | undefined,
 * }} Room
 */

/** @type {Map<string, Room>} */
const rooms = new Map();

/** For tests and logs. */
export function roomCount() {
  return rooms.size;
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

/** @param {string} code @returns {Room} */
function createRoom(code) {
  const doc = new Y.Doc({ gc: true });
  const awareness = new awarenessProtocol.Awareness(doc);
  awareness.setLocalState(null);
  /** @type {Room} */
  const room = { code, doc, awareness, conns: new Map(), timer: undefined };

  doc.on('update', (/** @type {Uint8Array} */ update, /** @type {unknown} */ origin) => {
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
function scheduleCleanup(room) {
  clearTimeout(room.timer);
  room.timer = setTimeout(() => {
    if (room.conns.size) return;
    rooms.delete(room.code);
    room.awareness.destroy();
    room.doc.destroy();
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
 * @param {import('ws').WebSocket} ws
 * @param {string} code
 * @param {boolean} create
 */
function onConnection(ws, code, create) {
  if (!CODE_RE.test(code)) return ws.close(CLOSE_BAD_CODE, 'bad code');
  let room = rooms.get(code);
  const created = !room;
  if (!room) {
    if (!create) return ws.close(CLOSE_NOT_FOUND, 'no such room');
    if (rooms.size >= MAX_ROOMS) return ws.close(CLOSE_FULL, 'server full');
    room = createRoom(code);
  }
  if (room.conns.size >= MAX_PEERS) return ws.close(CLOSE_FULL, 'room full');
  const r = room;
  clearTimeout(r.timer);
  r.conns.set(ws, new Set());
  ws.binaryType = 'arraybuffer';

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

  ws.on('message', (/** @type {ArrayBuffer | Buffer} */ data) => {
    try {
      const buf = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      const decoder = decoding.createDecoder(buf);
      const type = decoding.readVarUint(decoder);
      if (type === MSG_SYNC) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_SYNC);
        syncProtocol.readSyncMessage(decoder, encoder, r.doc, ws);
        if (encoding.length(encoder) > 1) send(ws, encoding.toUint8Array(encoder));
      } else if (type === MSG_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(r.awareness, decoding.readVarUint8Array(decoder), ws);
      }
    } catch (err) {
      console.warn('[collab] dropped a bad message:', /** @type {Error} */ (err).message);
      ws.close();
    }
  });

  ws.on('close', () => {
    clearInterval(ping);
    closeConn(r, ws);
  });
  ws.on('error', () => ws.close());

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

/**
 * Serves collaboration on `path` (default /collab) of an existing HTTP server,
 * alongside whatever else it serves (Vite's dev server, a static file server).
 *
 * @param {import('node:http').Server} httpServer
 * @param {{ path?: string, log?: boolean }} [opts]
 */
export function attachCollab(httpServer, opts = {}) {
  const base = opts.path ?? '/collab';
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith(`${base}/`)) return; // not ours (e.g. Vite's hot reload)
    const code = url.pathname.slice(base.length + 1).toUpperCase();
    const create = url.searchParams.get('create') === '1';
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, code, create));
  });
  if (opts.log !== false) console.log(`  ➜  Live collaboration on ${base}/<code>`);
  return wss;
}
