/**
 * Live collaboration state for the UI: who is here, the connection, the code.
 * Kept apart from the session logic so the canvas and actions can read it
 * without pulling in the network code.
 */
import { useRef, useSyncExternalStore } from 'react';
import type { Point, Tool } from '../core/types';

export interface Peer {
  clientId: number;
  name: string;
  color: string;
  /** Started this live session. */
  host: boolean;
  tool: Tool;
  /** Pointer in world coordinates, or null when it's off the canvas. */
  cursor: Point | null;
  selection: string[];
  editing: string | null;
  /** What they can see (for Follow): centre and zoom, plus the visible width and height in board units (newer clients). */
  view: { x: number; y: number; zoom: number; w?: number; h?: number } | null;
  /** clientId of the person they are following, if any. */
  follows: number | null;
}

export interface Me {
  name: string;
  color: string;
}

export type CollabStatus = 'off' | 'connecting' | 'connected' | 'offline';

export interface CollabState {
  status: CollabStatus;
  code: string | null;
  host: boolean;
  peers: Peer[];
  me: Me;
  /** clientId of the person whose view we follow. */
  following: number | null;
  /** Joining by code: in progress, and the last error to show. */
  joining: boolean;
  joinError: string | null;
  /** Code to prefill in the share dialog (from an invite link). */
  pendingJoin: string | null;
}

export const PEER_COLORS = ['#e5484d', '#f76b15', '#d6a100', '#30a46c', '#12a594', '#0090ff', '#6e56cf', '#d6409f'];

const ADJECTIVES = ['Curious', 'Clever', 'Quiet', 'Bright', 'Brave', 'Calm', 'Swift', 'Witty', 'Sunny', 'Lucky', 'Bold', 'Keen'];
const ANIMALS = ['Otter', 'Fox', 'Owl', 'Panda', 'Koala', 'Falcon', 'Lynx', 'Heron', 'Badger', 'Gecko', 'Moose', 'Robin'];

const ME_KEY = 'glyph:collab:me:v1';

function pick<T>(xs: T[]): T {
  return xs[Math.floor(Math.random() * xs.length)];
}

export const validColor = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

function loadMe(): Me {
  try {
    const raw = JSON.parse(localStorage.getItem(ME_KEY) ?? 'null');
    if (raw && typeof raw.name === 'string' && raw.name.trim() && validColor(raw.color)) return { name: raw.name.slice(0, 32), color: raw.color };
  } catch {
    /* new identity below */
  }
  return { name: `${pick(ADJECTIVES)} ${pick(ANIMALS)}`, color: pick(PEER_COLORS) };
}

let state: CollabState = {
  status: 'off',
  code: null,
  host: false,
  peers: [],
  me: typeof localStorage === 'undefined' ? { name: 'Guest', color: PEER_COLORS[0] } : loadMe(),
  following: null,
  joining: false,
  joinError: null,
  pendingJoin: null,
};
const listeners = new Set<() => void>();

export function getCollab(): CollabState {
  return state;
}

export function setCollab(patch: Partial<CollabState>) {
  let changed = false;
  for (const k in patch) if ((patch as Record<string, unknown>)[k] !== (state as unknown as Record<string, unknown>)[k]) changed = true;
  if (!changed) return;
  state = { ...state, ...patch };
  if (patch.me) {
    try {
      localStorage.setItem(ME_KEY, JSON.stringify(state.me));
    } catch {
      /* not critical */
    }
  }
  listeners.forEach((l) => l());
}

export function subscribeCollab(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useCollab<T>(selector: (s: CollabState) => T, eq: (a: T, b: T) => boolean = Object.is): T {
  const last = useRef<{ value: T } | null>(null);
  const get = () => {
    const next = selector(state);
    if (last.current && eq(last.current.value, next)) return last.current.value;
    last.current = { value: next };
    return next;
  };
  return useSyncExternalStore(subscribeCollab, get, get);
}

/** Someone else is typing in this text box right now. */
export function peerEditing(id: string): Peer | undefined {
  return state.peers.find((p) => p.editing === id);
}
