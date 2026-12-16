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

export type Dialog = null | 'export' | 'shortcuts' | 'settings';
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
  smartHighlight: false,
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
  themeSystem: false,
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
}

const past: Snapshot[] = [];
const future: Snapshot[] = [];
const MAX_HISTORY = 200;

/** Records `before` as an undo step if elements changed since. */
export function pushHistory(before: Snapshot) {
  if (before.elements === state.elements) return;
  past.push(before);
  if (past.length > MAX_HISTORY) past.shift();
  future.length = 0;
  setState((s) => ({ historyVersion: s.historyVersion + 1 }));
}

export function snapshot(): Snapshot {
  return { elements: state.elements, selectedIds: state.selectedIds };
}

/** Applies a change to elements and records it as one undo step. */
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

function restore(s: Snapshot) {
  const ids = new Set(s.elements.map((e) => e.id));
  setState((st) => ({
    elements: s.elements,
    selectedIds: s.selectedIds.filter((id) => ids.has(id)),
    editingId: null,
    historyVersion: st.historyVersion + 1,
  }));
}

export function undo() {
  const prev = past.pop();
  if (!prev) return;
  future.push(snapshot());
  restore(prev);
}

export function redo() {
  const next = future.pop();
  if (!next) return;
  past.push(snapshot());
  restore(next);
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
