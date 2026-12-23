/**
 * Live collaboration sessions.
 *
 * A board becomes live when it has a room (an invite code). Whenever the open
 * board is live, this module keeps a connection to its room: local edits are
 * written to the shared document, other people's edits are applied to the
 * board, and everyone's cursor, tool, selection and view are shared.
 *
 * The board stays an ordinary local board too: it autosaves as usual, and
 * leaving (or the host ending the session) leaves everyone with a copy.
 */
import type * as Y from 'yjs';
import { animateViewport, clampZoom, setViewport, stopViewportAnimation, viewportSize, zoomToFit } from '../core/actions';
import { applyExternalElements, changedIds, getState, setState, subscribe, toast } from '../core/store';
import type { GlyphElement, Paper, Tool } from '../core/types';
import { createBoard, emptyBoardState, getBoards, setBoardRoom, subscribeBoards, switchBoard } from '../persistence/storage';
import type { ElementBinding, Entry } from './binding';
import type { CollabProvider } from './provider';
import { CLOSE_FULL, CLOSE_NOT_FOUND, collabUrl, formatCode, makeCode, normalizeCode } from './protocol';
import { getCollab, PEER_COLORS, setCollab, subscribeCollab, validColor, type Peer } from './state';

const TOOLS: Tool[] = ['select', 'hand', 'text', 'rectangle', 'ellipse', 'arrow', 'line', 'draw', 'highlighter', 'eraser'];
const PAPERS: Paper[] = ['dots', 'lined', 'graph', 'cornell'];

interface MetaValues {
  title: string;
  paper: Paper;
  grid: boolean;
}

interface Live {
  boardId: string;
  code: string;
  host: boolean;
  provider: CollabProvider;
  binding: ElementBinding;
  meta: Y.Map<unknown>;
  /** The server made a new room for us: fill it with our board. */
  created: boolean;
  bound: boolean;
  /** Board settings as last synced, so only real local changes are written. */
  metaSynced: MetaValues;
  flushTimer: ReturnType<typeof setTimeout> | undefined;
  flushDelay: number;
  remoteQueued: boolean;
  unsubStore?: () => void;
  observer?: (e: unknown, tr: Y.Transaction) => void;
}

let live: Live | null = null;

// Yjs and the connection code load on first use, so private boards don't pay for them.
let net: typeof import('./net') | null = null;
let netLoading: Promise<unknown> | null = null;
function loadNet(then: () => void) {
  netLoading ??= import('./net').then((m) => (net = m));
  netLoading.then(then, () => {
    netLoading = null;
    setCollab({ status: 'off', joining: false, joinError: 'Couldn’t load live sharing. Check your connection and try again.' });
  });
}

// ---------------------------------------------------------------------------
// Start / stop with the open board
// ---------------------------------------------------------------------------

function reconcile() {
  const { current, boards } = getBoards();
  const room = boards.find((b) => b.id === current)?.room;
  if (live && (!room || live.code !== room.code || live.boardId !== current)) stopLive();
  if (!live && room) startLive(current, room.code, room.host);
  else if (live && room && live.host !== room.host) {
    live.host = room.host;
    setCollab({ host: room.host });
  }
  if (!live && !room && getCollab().status !== 'off') setCollab({ status: 'off', code: null, host: false, peers: [], following: null });
}

function startLive(boardId: string, code: string, host: boolean) {
  if (!net) {
    setCollab({ status: 'connecting', code, host, peers: [] });
    loadNet(reconcile);
    return;
  }
  const { CollabProvider, ElementBinding } = net;
  const l = {} as Live;
  const provider = new CollabProvider(collabUrl(), code, true, {
    status: (s) => live === l && setCollab({ status: s }),
    room: (created) => (l.created = created),
    synced: () => live === l && onSynced(l),
    fatal: (reason) => {
      if (live !== l) return;
      toast(reason === CLOSE_FULL ? 'That live board is full right now.' : 'The live session for this board has ended.', 4000);
      setBoardRoom(boardId, undefined);
    },
  });
  Object.assign(l, {
    boardId,
    code,
    host,
    provider,
    binding: new ElementBinding(provider.doc.getMap<Entry>('elements')),
    meta: provider.doc.getMap('meta'),
    created: false,
    bound: false,
    metaSynced: metaFromState(),
    flushTimer: undefined,
    flushDelay: 40,
    remoteQueued: false,
  } satisfies Partial<Live>);
  live = l;
  provider.awareness.on('change', () => live === l && updatePeers(l));
  setCollab({ status: 'connecting', code, host, peers: [], following: null });
  publishPresence(true);
}

function stopLive() {
  const l = live;
  if (!l) return;
  if (l.bound) flush(l);
  clearTimeout(l.flushTimer);
  l.unsubStore?.();
  if (l.observer) {
    l.binding.map.unobserve(l.observer);
    l.meta.unobserve(l.observer);
  }
  live = null;
  l.provider.destroy();
  setCollab({ status: 'off', code: null, host: false, peers: [], following: null });
}

function onSynced(l: Live) {
  if (l.bound) return; // a reconnection: Yjs has already merged both sides
  if (l.created) {
    // A new room (or one the server forgot): it starts as our board.
    l.binding.seed(getState().elements);
    writeMeta(l, true);
  } else {
    if (l.meta.get('ended') === true) {
      toast('That live session has ended. You still have your copy of the board.', 4500);
      setBoardRoom(l.boardId, undefined);
      return;
    }
    applyRemote(l);
  }
  l.bound = true;
  l.observer = (_e, tr) => {
    if (tr.origin === net!.LOCAL || live !== l || l.remoteQueued) return;
    l.remoteQueued = true;
    queueMicrotask(() => {
      l.remoteQueued = false;
      if (live === l) applyRemote(l);
    });
  };
  l.binding.map.observe(l.observer);
  l.meta.observe(l.observer);
  l.unsubStore = subscribe(() => onStoreChange(l));
}

// ---------------------------------------------------------------------------
// Board <-> shared document
// ---------------------------------------------------------------------------

function metaFromState(): MetaValues {
  const s = getState();
  return { title: s.title, paper: s.paper, grid: s.grid };
}

function writeMeta(l: Live, all = false) {
  const now = metaFromState();
  const synced = l.metaSynced;
  l.provider.doc.transact(() => {
    (Object.keys(now) as (keyof MetaValues)[]).forEach((k) => {
      if (all || now[k] !== synced[k]) l.meta.set(k, now[k]);
    });
  }, net!.LOCAL);
  l.metaSynced = now;
}

/** Rough wire size of an element, to pace updates for big ink strokes. */
function approxSize(els: GlyphElement[], prev: GlyphElement[]): number {
  const before = new Set(prev);
  let n = 0;
  for (const e of els) {
    if (before.has(e)) continue;
    n += 160 + ('points' in e ? e.points.length * 28 : 0) + (e.type === 'text' ? JSON.stringify(e.doc).length : e.type === 'image' ? e.src.length : 0);
  }
  return n;
}

function flush(l: Live) {
  clearTimeout(l.flushTimer);
  l.flushTimer = undefined;
  const s = getState();
  const prev = l.binding.synced;
  if (s.elements !== prev) {
    const size = approxSize(s.elements, prev);
    l.binding.push(s.elements);
    // About 150 KB/s at most, so a long stroke being drawn doesn't flood the room.
    l.flushDelay = Math.min(400, Math.max(40, size / 150));
  }
  const m = l.metaSynced;
  if (s.title !== m.title || s.paper !== m.paper || s.grid !== m.grid) writeMeta(l);
}

function onStoreChange(l: Live) {
  const s = getState();
  const m = l.metaSynced;
  if ((s.elements !== l.binding.synced || s.title !== m.title || s.paper !== m.paper || s.grid !== m.grid) && !l.flushTimer) {
    l.flushTimer = setTimeout(() => live === l && flush(l), l.flushDelay);
  }
  publishPresence();
}

function applyRemote(l: Live) {
  // Our own pending edits go out first, so they aren't overwritten by an older copy.
  flush(l);
  const prev = getState().elements;
  const next = l.binding.pull();
  const ids = changedIds(prev, next);
  if (ids.size || prev.length !== next.length || prev.some((e, i) => e !== next[i])) applyExternalElements(next, ids);
  const title = l.meta.get('title');
  const paper = l.meta.get('paper');
  const grid = l.meta.get('grid');
  const patch: Partial<MetaValues> = {};
  if (typeof title === 'string' && title.trim()) patch.title = title.slice(0, 200);
  if (PAPERS.includes(paper as Paper)) patch.paper = paper as Paper;
  if (typeof grid === 'boolean') patch.grid = grid;
  setState(patch);
  l.metaSynced = metaFromState();
  if (l.meta.get('ended') === true && !l.host) {
    const by = l.meta.get('endedBy');
    toast(`${typeof by === 'string' && by ? by.slice(0, 32) : 'The host'} ended the live session. You keep a copy of the board.`, 5000);
    setBoardRoom(l.boardId, undefined);
  }
}

// ---------------------------------------------------------------------------
// Presence
// ---------------------------------------------------------------------------

let pointer: { x: number; y: number } | null = null;
let lastPresence: Record<string, unknown> = {};
let presenceTimer: ReturnType<typeof setTimeout> | undefined;
let lastSent = 0;

function canvasRect(): DOMRect | null {
  return document.querySelector('.g-canvas')?.getBoundingClientRect() ?? null;
}

function presence(): Record<string, unknown> {
  const s = getState();
  const me = getCollab().me;
  const r = canvasRect();
  const v = s.viewport;
  const w = r?.width ?? window.innerWidth;
  const h = r?.height ?? window.innerHeight;
  const cursor = pointer && r ? { x: round((pointer.x - r.left - v.x) / v.zoom), y: round((pointer.y - r.top - v.y) / v.zoom) } : null;
  return {
    user: { name: me.name, color: me.color, host: !!live?.host },
    tool: s.tool,
    cursor,
    sel: s.selectedIds.slice(0, 500),
    editing: s.editingId,
    follows: getCollab().following,
    // Centre, zoom, and how much of the board is visible (w, h in board units), so a
    // follower on a different-sized screen (a phone following a laptop) sees the same area.
    view: { x: round((w / 2 - v.x) / v.zoom), y: round((h / 2 - v.y) / v.zoom), zoom: Math.round(v.zoom * 1000) / 1000, w: round(w / v.zoom), h: round(h / v.zoom) },
  };
}

const round = (n: number) => Math.round(n * 10) / 10;

function sameShallow(a: Record<string, unknown>, b: Record<string, unknown>) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Shares our cursor, tool, selection and view, at most ~30 times a second. */
function publishPresence(now = false) {
  if (!live) return;
  const send = () => {
    presenceTimer = undefined;
    if (!live) return;
    const next = presence();
    if (sameShallow(next, lastPresence)) return;
    lastPresence = next;
    lastSent = performance.now();
    live.provider.awareness.setLocalState(next);
  };
  if (now) {
    clearTimeout(presenceTimer);
    lastPresence = {};
    return send();
  }
  if (presenceTimer) return;
  presenceTimer = setTimeout(send, Math.max(0, 33 - (performance.now() - lastSent)));
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function updatePeers(l: Live) {
  const mine = l.provider.doc.clientID;
  const peers: Peer[] = [];
  l.provider.awareness.getStates().forEach((raw, clientId) => {
    if (clientId === mine || !raw || typeof raw !== 'object') return;
    const r = raw as Record<string, unknown>;
    const user = (r.user ?? {}) as Record<string, unknown>;
    if (!user.name) return;
    const c = r.cursor as Record<string, unknown> | null;
    const v = r.view as Record<string, unknown> | null;
    peers.push({
      clientId,
      name: String(user.name).slice(0, 32) || 'Guest',
      color: validColor(user.color) ? user.color : PEER_COLORS[clientId % PEER_COLORS.length],
      host: user.host === true,
      tool: TOOLS.includes(r.tool as Tool) ? (r.tool as Tool) : 'select',
      cursor: c && num(c.x) && num(c.y) ? { x: c.x, y: c.y } : null,
      selection: Array.isArray(r.sel) ? r.sel.filter((x): x is string => typeof x === 'string').slice(0, 500) : [],
      editing: typeof r.editing === 'string' ? r.editing : null,
      view:
        v && num(v.x) && num(v.y) && num(v.zoom) && v.zoom > 0
          ? { x: v.x, y: v.y, zoom: v.zoom, ...(num(v.w) && num(v.h) && v.w > 0 && v.h > 0 ? { w: v.w, h: v.h } : {}) }
          : null,
      follows: num(r.follows) ? r.follows : null,
    });
  });
  peers.sort((a, b) => a.clientId - b.clientId);
  const { following } = getCollab();
  const followed = following === null ? null : peers.find((p) => p.clientId === following);
  if (following !== null && !followed) {
    setCollab({ peers, following: null });
    return;
  }
  // Two people following each other would chase each other's view (and, on different
  // screen sizes, zoom out forever). The one who joined later lets go.
  if (followed && followed.follows === mine && mine > followed.clientId) {
    setCollab({ peers, following: null });
    toast(`You and ${followed.name} were following each other, so you stopped following.`);
    return;
  }
  setCollab({ peers });
  if (followed?.view) {
    stopViewportAnimation();
    const next = viewportFor(followed.view);
    const cur = getState().viewport;
    if (Math.abs(cur.x - next.x) > 0.5 || Math.abs(cur.y - next.y) > 0.5 || cur.zoom !== next.zoom) setViewport(next);
  }
}

/**
 * Our viewport for showing someone else's view: same centre, and zoomed so the
 * whole area they can see fits on our screen (older clients only send their zoom).
 */
function viewportFor(view: NonNullable<Peer['view']>) {
  const { w, h } = viewportSize();
  const z = view.w && view.h ? Math.min(w / view.w, h / view.h) : view.zoom;
  const zoom = clampZoom(Math.round(z * 1000) / 1000);
  return { zoom, x: w / 2 - view.x * zoom, y: h / 2 - view.y * zoom };
}

/** Starts following someone's view, or stops if already following them. */
export function toggleFollow(clientId: number) {
  const { following, peers } = getCollab();
  if (following === clientId) return setCollab({ following: null });
  const p = peers.find((x) => x.clientId === clientId);
  if (!p) return;
  if (live && p.follows === live.provider.doc.clientID) return toast(`${p.name} is following you, so you can’t follow them back.`);
  setCollab({ following: clientId });
  if (p.view) animateViewport(viewportFor(p.view));
  toast(`Following ${p.name}. Scroll, drag or press Esc to stop.`);
}

// ---------------------------------------------------------------------------
// Public actions
// ---------------------------------------------------------------------------

/** Makes the open board live with a new invite code. */
export function startSharing(): string {
  const { current } = getBoards();
  const code = makeCode();
  setBoardRoom(current, { code, host: true });
  return code;
}

/** Leaves the live session. The host ends it for everyone; everyone keeps a copy. */
export function stopSharing() {
  const l = live;
  if (!l) return;
  if (l.host && l.bound) {
    l.provider.doc.transact(() => {
      l.meta.set('ended', true);
      l.meta.set('endedBy', getCollab().me.name);
    }, net!.LOCAL);
  }
  setBoardRoom(l.boardId, undefined);
  toast(l.host ? 'Live session ended. The board is private again.' : 'You left the live board. Your copy stays in your boards.', 3500);
}

export function setMyName(name: string) {
  const me = getCollab().me;
  setCollab({ me: { ...me, name: name.trim().slice(0, 32) || me.name } });
  publishPresence(true);
}

export function setMyColor(color: string) {
  if (!validColor(color)) return;
  setCollab({ me: { ...getCollab().me, color } });
  publishPresence(true);
}

let probe: CollabProvider | null = null;

/** Joins someone's live board by code or invite link. It opens as a new board. */
export function joinWithCode(input: string) {
  const code = normalizeCode(input);
  if (!code) {
    setCollab({ joinError: 'Codes are 8 letters and numbers, like ABCD-EFGH.' });
    return;
  }
  if (live?.code === code) {
    setCollab({ pendingJoin: null, joinError: null });
    setState({ dialog: null });
    toast('You’re already on this live board.');
    return;
  }
  if (!net) {
    setCollab({ joining: true, joinError: null });
    loadNet(() => joinWithCode(input));
    return;
  }
  const { CollabProvider, ElementBinding } = net;
  const existing = getBoards().boards.find((b) => b.room?.code === code);
  probe?.destroy();
  setCollab({ joining: true, joinError: null });
  let done = false;
  const finish = (error: string | null) => {
    if (done) return;
    done = true;
    clearTimeout(timeout);
    p.destroy();
    if (probe === p) probe = null;
    setCollab({ joining: false, joinError: error });
  };
  const p = new CollabProvider(collabUrl(), code, false, {
    synced: () => {
      if (done) return;
      const meta = p.doc.getMap('meta');
      if (meta.get('ended') === true) return finish('That live session has ended. Ask for a new code.');
      const els = new ElementBinding(p.doc.getMap<Entry>('elements')).pull();
      // Open where the host is looking, so the joiner lands on the action.
      let view: { x: number; y: number; zoom: number } | null = null;
      p.awareness.getStates().forEach((st) => {
        const s = st as Record<string, unknown>;
        const v = s?.view as Record<string, unknown> | undefined;
        if (v && num(v.x) && num(v.y) && num(v.zoom) && v.zoom > 0 && (!view || (s.user as Record<string, unknown>)?.host === true)) {
          view = { x: v.x, y: v.y, zoom: v.zoom };
        }
      });
      finish(null);
      setCollab({ pendingJoin: null });
      setState({ dialog: null });
      if (existing) {
        // Rejoining a board we already have: it takes the live copy when it connects.
        switchBoard(existing.id);
        return;
      }
      const base = emptyBoardState();
      const title = typeof meta.get('title') === 'string' ? String(meta.get('title')) : 'Shared board';
      const paper = PAPERS.includes(meta.get('paper') as Paper) ? (meta.get('paper') as Paper) : base.appState.paper;
      const grid = typeof meta.get('grid') === 'boolean' ? (meta.get('grid') as boolean) : true;
      createBoard({ ...base, title, elements: els, appState: { ...base.appState, paper, grid } }, { code, host: false });
      const v = view as { x: number; y: number; zoom: number } | null;
      if (v) {
        const { w, h } = viewportSize();
        setViewport({ zoom: v.zoom, x: w / 2 - v.x * v.zoom, y: h / 2 - v.y * v.zoom });
      } else if (els.length) zoomToFit(els);
      toast(`You joined “${title}”. Everyone here can see your cursor.`, 3500);
    },
    fatal: (reason) =>
      finish(reason === CLOSE_NOT_FOUND ? `No live board uses ${formatCode(code)}. Check the code, or ask for a new link.` : reason === CLOSE_FULL ? 'That board is full right now.' : 'That code didn’t work.'),
  });
  probe = p;
  const timeout = setTimeout(() => finish('Couldn’t reach the live server. Check your connection and try again.'), 12_000);
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

/** Reads an invite link (#join=CODE) and opens the join dialog for it. */
function readInviteLink() {
  const m = /[#&]join=([^&]+)/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  const code = normalizeCode(decodeURIComponent(m[1]));
  if (!code) return toast('That invite link looks incomplete.');
  if (live?.code === code) return;
  setCollab({ pendingJoin: code, joinError: null });
  setState({ dialog: 'share' });
}

let started = false;

/** Connects the open board if it's live, and keeps doing so as boards switch. */
export function startCollab(): () => void {
  if (started) return () => {};
  started = true;
  const unsubBoards = subscribeBoards(reconcile);
  // Tell others who we follow, so two people never end up following each other.
  let lastFollowing = getCollab().following;
  const unsubFollow = subscribeCollab(() => {
    const f = getCollab().following;
    if (f === lastFollowing) return;
    lastFollowing = f;
    publishPresence(true);
  });
  reconcile();
  readInviteLink();

  const onMove = (e: PointerEvent) => {
    pointer = { x: e.clientX, y: e.clientY };
    publishPresence();
  };
  const onOut = (e: PointerEvent) => {
    if (e.relatedTarget) return;
    pointer = null;
    publishPresence();
  };
  // Using the canvas yourself stops following someone.
  const stopFollowing = (e: Event) => {
    if (getCollab().following === null) return;
    if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
    if (!(e instanceof KeyboardEvent) && !(e.target as Element)?.closest?.('.g-canvas')) return;
    setCollab({ following: null });
  };
  const onHash = () => readInviteLink();
  // Leaving the page: our cursor disappears for everyone right away.
  const onLeave = () => live?.provider.awareness.setLocalState(null);
  const onBack = () => publishPresence(true);
  window.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerout', onOut);
  window.addEventListener('wheel', stopFollowing, { capture: true, passive: true });
  window.addEventListener('pointerdown', stopFollowing, true);
  window.addEventListener('keydown', stopFollowing, true);
  window.addEventListener('hashchange', onHash);
  window.addEventListener('pagehide', onLeave);
  window.addEventListener('pageshow', onBack);
  return () => {
    started = false;
    unsubBoards();
    unsubFollow();
    stopLive();
    window.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerout', onOut);
    window.removeEventListener('wheel', stopFollowing, true);
    window.removeEventListener('pointerdown', stopFollowing, true);
    window.removeEventListener('keydown', stopFollowing, true);
    window.removeEventListener('hashchange', onHash);
    window.removeEventListener('pagehide', onLeave);
    window.removeEventListener('pageshow', onBack);
  };
}

/** For the share dialog. */
export { formatCode, inviteLink } from './protocol';
