/**
 * WebSocket connection to a collaboration room: keeps a Yjs document and the
 * presence (awareness) of everyone in the room in sync with the server, and
 * reconnects with backoff when the connection drops.
 */
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { CLOSE_BAD_CODE, CLOSE_FULL, CLOSE_NOT_FOUND, MSG_AWARENESS, MSG_ROOM, MSG_SYNC } from './protocol';

export type ConnectionStatus = 'connecting' | 'connected' | 'offline';

export interface ProviderHandlers {
  status?: (s: ConnectionStatus) => void;
  /** Sent by the server first on every connection: did this connection create the room? */
  room?: (created: boolean) => void;
  /** The server's copy has been merged into ours (every (re)connection). */
  synced?: () => void;
  /** The server refused us for good (unknown code, room full). */
  fatal?: (code: number) => void;
}

const FATAL = new Set([CLOSE_NOT_FOUND, CLOSE_FULL, CLOSE_BAD_CODE]);

export class CollabProvider {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);
  status: ConnectionStatus = 'connecting';
  private ws: WebSocket | null = null;
  private attempts = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;
  private wasSynced = false;
  private readonly url: string;
  private readonly code: string;
  private create: boolean;
  private readonly on: ProviderHandlers;

  constructor(url: string, code: string, create: boolean, on: ProviderHandlers = {}) {
    this.url = url;
    this.code = code;
    this.create = create;
    this.on = on;
    this.doc.on('update', this.onDocUpdate);
    this.awareness.on('update', this.onAwarenessUpdate);
    window.addEventListener('online', this.onOnline);
    this.connect();
  }

  private setStatus(s: ConnectionStatus) {
    if (s === this.status) return;
    this.status = s;
    this.on.status?.(s);
  }

  private send(msg: Uint8Array) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(msg as Uint8Array<ArrayBuffer>);
  }

  private connect() {
    if (this.destroyed) return;
    this.setStatus('connecting');
    const ws = new WebSocket(`${this.url}/${this.code}${this.create ? '?create=1' : ''}`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      this.attempts = 0;
      this.setStatus('connected');
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeSyncStep1(enc, this.doc);
      this.send(encoding.toUint8Array(enc));
      if (this.awareness.getLocalState() !== null) this.sendAwareness([this.doc.clientID]);
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      try {
        this.receive(new Uint8Array(ev.data as ArrayBuffer));
      } catch (err) {
        console.error('Glypha: bad collaboration message', err);
      }
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      // Everyone else's cursor goes away until we're back.
      const others = [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID);
      awarenessProtocol.removeAwarenessStates(this.awareness, others, this);
      if (this.destroyed) return;
      if (FATAL.has(ev.code)) {
        this.destroyed = true;
        this.setStatus('offline');
        this.on.fatal?.(ev.code);
        return;
      }
      this.setStatus('offline');
      const delay = Math.min(10_000, 400 * 2 ** this.attempts++) * (0.75 + Math.random() * 0.5);
      this.retry = setTimeout(() => this.connect(), delay);
    };
  }

  private receive(buf: Uint8Array) {
    const dec = decoding.createDecoder(buf);
    const type = decoding.readVarUint(dec);
    if (type === MSG_SYNC) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      const kind = syncProtocol.readSyncMessage(dec, enc, this.doc, this);
      if (encoding.length(enc) > 1) this.send(encoding.toUint8Array(enc));
      if (kind === syncProtocol.messageYjsSyncStep2) {
        // Once we've been in the room, a server restart may re-create it from our copy.
        this.create = true;
        this.wasSynced = true;
        this.on.synced?.();
      }
    } else if (type === MSG_AWARENESS) {
      awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(dec), this);
    } else if (type === MSG_ROOM) {
      this.on.room?.(decoding.readVarUint(dec) === 1);
    }
  }

  get synced() {
    return this.wasSynced;
  }

  private onDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this) return;
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_SYNC);
    syncProtocol.writeUpdate(enc, update);
    this.send(encoding.toUint8Array(enc));
  };

  private sendAwareness(clients: number[]) {
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_AWARENESS);
    encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(this.awareness, clients));
    this.send(encoding.toUint8Array(enc));
  }

  private onAwarenessUpdate = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
    if (origin === this) return;
    const mine = [...added, ...updated, ...removed].filter((id) => id === this.doc.clientID);
    if (mine.length) this.sendAwareness(mine);
  };

  private onOnline = () => {
    if (this.ws || this.destroyed) return;
    clearTimeout(this.retry);
    this.attempts = 0;
    this.connect();
  };

  destroy() {
    if (this.destroyed && !this.ws) {
      this.cleanup();
      return;
    }
    // Tell the room we've left before closing, so our cursor disappears at once.
    this.awareness.setLocalState(null);
    this.destroyed = true;
    clearTimeout(this.retry);
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.cleanup();
  }

  private cleaned = false;
  private cleanup() {
    if (this.cleaned) return;
    this.cleaned = true;
    window.removeEventListener('online', this.onOnline);
    this.doc.off('update', this.onDocUpdate);
    this.awareness.off('update', this.onAwarenessUpdate);
    this.awareness.destroy();
    this.doc.destroy();
  }
}
