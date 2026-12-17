/**
 * Tiny app store (no external state library). Components subscribe to a
 * selected slice and only re-render when that slice changes.
 *
 * Undo/redo snapshots the elements array. Elements are immutable, so
 * snapshots share structure and cost little.
 */
import { useSyncExternalStore, useRef } from 'react';
import type { MarkState } from '../richtext/model';
import type { Theme } from './colors';
import { DEFAULT_STYLE } from './elements';
import type { GlyphElement, Point, StyleDefaults, Tool, Viewport, Paper } from './types';

export interface Toast {
  id: number;
  text: string;
}

export type Dialog = null | 'export' | 'shortcuts' | 'settings' | 'share';
export type ThemeAnimation = 'auto' | 'circle' | 'fade' | 'none';

export interface EditorInfo {
  /** Formatting at the current selection inside the text editor. */
  marks: MarkState;
  collapsed: boolean;
}

export interface AppState {
  elements: GlyphElement[];
  selectedIds: string[];
  editingId: string | null;
  tool: Tool;
  toolLocked: boolean;
  /** Highlighter strokes over text snap to neat bars on the words. */
  smartHighlight: boolean;
  /** Select tool: a click on empty board puts a caret there so typing starts a text box. Off by default. */
  clickToType: boolean;
  viewport: Viewport;
  style: StyleDefaults;
  theme: Theme;
  grid: boolean;
  /** The board list popover is open. */
  boardsOpen: boolean;
  /** The fraction being edited: text box id and the fraction's position in it. */
  fracEdit: { id: string; p: number; o: number } | null;
  paper: Paper;
  wheelZooms: boolean;
  /** The welcome hint is shown until the first click on the canvas, then never again. */
  hintDismissed: boolean;
  /** Smart Write: convert handwriting drawn with the Draw tool into text. */
  smartWrite: boolean;
  /** Follow the operating system's light/dark setting. */
  themeSystem: boolean;
  themeAnimation: ThemeAnimation;
  /** Highlighter colour and width (kept apart from the pen's). */
  highlightColor: string;
  highlightWidth: number;
  smartWriteBusy: boolean;
  /** 0..1 while Smart Write's model downloads, otherwise null. */
  smartWriteProgress: number | null;
  /** Open right-click menu, in screen coordinates. */
  contextMenu: { x: number; y: number; world: Point; lockedId?: string; text?: boolean } | null;
  /** Click-to-type point (world coordinates). */
  caret: Point | null;
  title: string;
  toast: Toast | null;
  dialog: Dialog;
  /** Marquee rectangle in world coordinates. */
  marquee: { x: number; y: number; width: number; height: number } | null;
  erasing: string[];
  editor: EditorInfo | null;
  /** True while the user pans/zooms; used to promote layers for smoothness. */
  moving: boolean;
  /** Bumped whenever history changes so undo/redo buttons update. */
  historyVersion: number;
}

export const initialState: AppState = {
  elements: [],
  selectedIds: [],
  editingId: null,
  tool: 'select',
  toolLocked: false,
  smartHighlight: true,
  clickToType: false,
  viewport: { x: 0, y: 0, zoom: 1 },
  style: DEFAULT_STYLE,
  theme: 'light',
  grid: true,
  boardsOpen: false,
  fracEdit: null,
  paper: 'dots',
  wheelZooms: true,
  hintDismissed: false,
  smartWrite: false,
  themeSystem: true,
  themeAnimation: 'auto',
  highlightColor: '#ffd400',
  highlightWidth: 18,
  smartWriteBusy: false,
  smartWriteProgress: null,
  contextMenu: null,
  caret: null,
  title: 'Untitled',
  toast: null,
  dialog: null,
  marquee: null,
  erasing: [],
  editor: null,
  moving: false,
  historyVersion: 0,
};

type Listener = () => void;

let state: AppState = initialState;
const listeners = new Set<Listener>();

export function getState(): AppState {
  return state;
}

export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  let changed = false;
  for (const k in p) {
    if ((p as Record<string, unknown>)[k] !== (state as unknown as Record<string, unknown>)[k]) {
      changed = true;
      break;
    }
  }
  if (!changed) return;
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}

export function subscribe(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Subscribe to a slice of state. `eq` defaults to Object.is. */
export function useApp<T>(selector: (s: AppState) => T, eq: (a: T, b: T) => boolean = Object.is): T {
  const last = useRef<{ value: T } | null>(null);
  const get = () => {
    const next = selector(state);
    if (last.current && eq(last.current.value, next)) return last.current.value;
    last.current = { value: next };
    return next;
  };
  return useSyncExternalStore(subscribe, get, get);
}

export function shallowArrayEq<T>(a: T[], b: T[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

interface Snapshot {
  elements: GlyphElement[];
  selectedIds: string[];
  /** External (collaborator) change count when the snapshot was taken. */
  epoch?: number;
}

/**
 * One undo step: the board went from `before` to `after`. `ids` lists the
 * elements this user changed; it is null when nobody else changed anything
 * during the step, so the whole snapshot can be restored exactly.
 */
interface Step {
  before: Snapshot;
  after: GlyphElement[];
  ids: Set<string> | null;
  /** The step changed stacking order. */
  order: boolean;
  /** Selection to restore when this step is redone. */
  afterSel?: string[];
}

const past: Step[] = [];
const future: Step[] = [];
const MAX_HISTORY = 200;

// Changes made by other people (live collaboration). Undo only reverts the
// elements this user touched, so it never wipes out a collaborator's work.
let externalEpoch = 0;
const externalLog: { epoch: number; ids: string[] }[] = [];
const MAX_EXTERNAL_LOG = 2000;

function byId(els: GlyphElement[]) {
  return new Map(els.map((e) => [e.id, e]));
}

/** Ids whose element differs between two boards (added, removed or changed). */
export function changedIds(a: GlyphElement[], b: GlyphElement[]): Set<string> {
  const out = new Set<string>();
  const am = byId(a);
  const bm = byId(b);
  for (const [id, el] of am) if (bm.get(id) !== el) out.add(id);
  for (const id of bm.keys()) if (!am.has(id)) out.add(id);
  return out;
}

function orderChanged(a: GlyphElement[], b: GlyphElement[]): boolean {
  const bIndex = new Map(b.map((e, i) => [e.id, i]));
  let last = -1;
  for (const e of a) {
    const i = bIndex.get(e.id);
    if (i === undefined) continue;
    if (i < last) return true;
    last = i;
  }
  return false;
}

/**
 * Applies the change `from` -> `to`, limited to `ids`, on top of `cur`.
 * Elements nobody touched in the step keep their current (possibly newer) state.
 */
export function rebaseStep(cur: GlyphElement[], from: GlyphElement[], to: GlyphElement[], ids: Set<string>, order: boolean): GlyphElement[] {
  const fromM = byId(from);
  const toM = byId(to);
  const curIds = new Set(cur.map((e) => e.id));
  const out: GlyphElement[] = [];
  for (const el of cur) {
    if (!ids.has(el.id)) out.push(el);
    else if (toM.has(el.id)) out.push(toM.get(el.id)!);
  }
  // Bring back elements the step deleted (unless a collaborator deleted them since).
  to.forEach((el, i) => {
    if (!ids.has(el.id) || curIds.has(el.id) || fromM.has(el.id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = out.findIndex((o) => o.id === to[j].id);
      if (k >= 0) {
        at = k + 1;
        break;
      }
    }
    out.splice(at, 0, el);
  });
  if (!order) return out;
  // Stacking changes: put shared elements back in `to`'s order, in the slots they occupy.
  const toIndex = new Map(to.map((e, i) => [e.id, i]));
  const slots: number[] = [];
  const movers: GlyphElement[] = [];
  out.forEach((e, i) => {
    if (toIndex.has(e.id)) {
      slots.push(i);
      movers.push(e);
    }
  });
  movers.sort((a, b) => toIndex.get(a.id)! - toIndex.get(b.id)!);
  slots.forEach((slot, k) => (out[slot] = movers[k]));
  return out;
}

function externalSince(epoch: number | undefined): Set<string> | null {
  if (epoch === undefined || epoch === externalEpoch) return null;
  const out = new Set<string>();
  for (const entry of externalLog) if (entry.epoch > epoch) entry.ids.forEach((id) => out.add(id));
  return out;
}

/** Records `before` as an undo step if elements changed since. */
export function pushHistory(before: Snapshot) {
  if (before.elements === state.elements) return;
  const after = state.elements;
  const external = externalSince(before.epoch);
  let ids: Set<string> | null = null;
  if (external) {
    ids = changedIds(before.elements, after);
    external.forEach((id) => ids!.delete(id));
  }
  const order = orderChanged(before.elements, after);
  if (ids && !ids.size && !order) return; // only collaborators changed things
  past.push({ before, after, ids, order });
  if (past.length > MAX_HISTORY) past.shift();
  future.length = 0;
  setState((s) => ({ historyVersion: s.historyVersion + 1 }));
}

export function snapshot(): Snapshot {
  return { elements: state.elements, selectedIds: state.selectedIds, epoch: externalEpoch };
}

/**
 * Applies elements that came from someone else (live collaboration). Not an
 * undo step of ours; selection and editing drop anything that was deleted.
 */
export function applyExternalElements(next: GlyphElement[], ids: Iterable<string>) {
  if (next === state.elements) return;
  externalEpoch++;
  externalLog.push({ epoch: externalEpoch, ids: [...ids] });
  if (externalLog.length > MAX_EXTERNAL_LOG) externalLog.splice(0, externalLog.length - MAX_EXTERNAL_LOG);
  const has = new Set(next.map((e) => e.id));
  const s = state;
  const selectedIds = s.selectedIds.every((id) => has.has(id)) ? s.selectedIds : s.selectedIds.filter((id) => has.has(id));
  const gone = s.editingId && !has.has(s.editingId);
  setState({ elements: next, selectedIds, ...(gone ? { editingId: null, editor: null } : {}) });
}

/** Applies elements as an undo step of ours (no history entry). */
function applyStep(step: Step, forward: boolean): GlyphElement[] {
  const from = forward ? step.before.elements : step.after;
  const to = forward ? step.after : step.before.elements;
  const cur = state.elements;
  if (!step.ids && cur === from) return to;
  return rebaseStep(cur, from, to, step.ids ?? changedIds(from, to), step.order);
}

/** Updates elements and records it as one undo step. */
export function updateElements(fn: (els: GlyphElement[]) => GlyphElement[], extra: Partial<AppState> = {}) {
  const before = snapshot();
  const next = fn(state.elements);
  setState({ elements: next, ...extra });
  pushHistory(before);
}

/** Changes elements without recording history (drags in progress, measurements). */
export function updateElementsSilently(fn: (els: GlyphElement[]) => GlyphElement[]) {
  const next = fn(state.elements);
  if (next !== state.elements) setState({ elements: next });
}

export function canUndo() {
  return past.length > 0;
}
export function canRedo() {
  return future.length > 0;
}

function restore(elements: GlyphElement[], selectedIds: string[]) {
  const ids = new Set(elements.map((e) => e.id));
  setState((st) => ({
    elements,
    selectedIds: selectedIds.filter((id) => ids.has(id)),
    editingId: null,
    historyVersion: st.historyVersion + 1,
  }));
}

export function undo() {
  const step = past.pop();
  if (!step) return;
  const cur = snapshot();
  const next = applyStep(step, false);
  // Redo goes from the board as it is after this undo back to how it was.
  future.push({ before: { elements: next, selectedIds: step.before.selectedIds }, after: cur.elements, ids: step.ids, order: step.order, afterSel: cur.selectedIds });
  restore(next, step.before.selectedIds);
}

export function redo() {
  const step = future.pop();
  if (!step) return;
  const cur = snapshot();
  const next = applyStep(step, true);
  past.push({ before: { elements: cur.elements, selectedIds: cur.selectedIds }, after: next, ids: step.ids, order: step.order });
  restore(next, step.afterSel ?? cur.selectedIds);
}

export function clearHistory() {
  past.length = 0;
  future.length = 0;
  setState((s) => ({ historyVersion: s.historyVersion + 1 }));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function patchElement<T extends GlyphElement>(id: string, patch: Partial<T>, record = true) {
  const fn = (els: GlyphElement[]) => els.map((e) => (e.id === id ? ({ ...e, ...patch } as GlyphElement) : e));
  if (record) updateElements(fn);
  else updateElementsSilently(fn);
}

export function getElement(id: string | null): GlyphElement | undefined {
  if (!id) return undefined;
  return state.elements.find((e) => e.id === id);
}

export function selectedElements(s: AppState = state): GlyphElement[] {
  if (!s.selectedIds.length) return [];
  const set = new Set(s.selectedIds);
  return s.elements.filter((e) => set.has(e.id));
}

let toastId = 0;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string, ms = 2200) {
  const id = ++toastId;
  setState({ toast: { id, text } });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (state.toast?.id === id) setState({ toast: null });
  }, ms);
}

/** Replaces the whole state (used for tests and project loading). */
export function resetState(next: Partial<AppState>) {
  state = { ...initialState, ...next };
  listeners.forEach((l) => l());
}
