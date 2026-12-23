import { emptyDoc, isDocEmpty, type RichDoc } from '../richtext/model';
import { commonBounds, elementBounds } from './geometry';
import { createText, duplicateElements, LINE_HEIGHT, newId } from './elements';
import {
  getElement, getState, pushHistory, selectedElements, setState, snapshot, toast, updateElements, type AppState,
} from './store';
import type { GlyphElement, Point, StyleDefaults, TextElement, Tool, Viewport } from './types';
import { peerEditing } from '../collab/state';

// ---------------------------------------------------------------------------
// Tools & selection
// ---------------------------------------------------------------------------

export function setTool(tool: Tool) {
  if (getState().editingId) endEditing();
  setState({ tool, caret: null, ...(tool !== 'select' ? { selectedIds: [] } : {}) });
}

export function select(ids: string[]) {
  setState({ selectedIds: ids, caret: null });
}

export function clearSelection() {
  setState({ selectedIds: [] });
}

export function selectAll() {
  setState((s) => ({ selectedIds: s.elements.filter((e) => !e.locked).map((e) => e.id), tool: 'select', caret: null }));
}

// ---------------------------------------------------------------------------
// Locking: locked objects can't be selected, moved, edited or erased.
// ---------------------------------------------------------------------------

export function lockElements(ids: string[]) {
  const set = new Set(ids);
  if (!set.size) return;
  if (getState().editingId && set.has(getState().editingId!)) endEditing();
  updateElements((els) => els.map((e) => (set.has(e.id) ? { ...e, locked: true } : e)), { selectedIds: [] });
  toast(set.size > 1 ? `Locked ${set.size} objects. Right-click one to unlock.` : 'Locked. Right-click it to unlock.');
}

export function unlockElements(ids: string[]) {
  const set = new Set(ids);
  updateElements((els) => els.map((e) => (set.has(e.id) && e.locked ? { ...e, locked: false } : e)), { selectedIds: ids, tool: 'select' });
}

export function unlockAll() {
  const ids = getState().elements.filter((e) => e.locked).map((e) => e.id);
  if (ids.length) unlockElements(ids);
}

/** Ctrl+Shift+L: lock the selection. */
export function toggleLockSelected() {
  const s = getState();
  if (s.selectedIds.length) lockElements(s.selectedIds);
}

// ---------------------------------------------------------------------------
// Text editing lifecycle
// ---------------------------------------------------------------------------

export type CaretRequest = 'end' | 'all' | { clientX: number; clientY: number };

let editStart: { snapshot: ReturnType<typeof snapshot>; caret: CaretRequest } | null = null;

/** How the editor should place the caret when it mounts. */
export function takeCaretRequest(): CaretRequest {
  return editStart?.caret ?? 'end';
}

export function startEditing(id: string, caret: CaretRequest = 'end', before?: ReturnType<typeof snapshot>) {
  const s = getState();
  // Live boards: one person types in a text box at a time.
  const typing = peerEditing(id);
  if (typing) {
    toast(`${typing.name} is typing in this box right now.`);
    return;
  }
  if (s.editingId && s.editingId !== id) endEditing();
  editStart = { snapshot: before ?? snapshot(), caret };
  setState({ editingId: id, selectedIds: [id], caret: null, tool: s.toolLocked ? s.tool : 'select' });
}

export function endEditing(opts: { select?: boolean } = {}) {
  const s = getState();
  const id = s.editingId;
  if (!id) return;
  const el = getElement(id);
  const before = editStart?.snapshot;
  editStart = null;
  if (el && el.type === 'text' && isDocEmpty(el.doc)) {
    setState({ elements: s.elements.filter((e) => e.id !== id), editingId: null, selectedIds: [], editor: null });
  } else {
    setState({ editingId: null, selectedIds: opts.select ? [id] : [], editor: null });
  }
  if (before) pushHistory(before);
}

/** Creates a text box at a world point and starts editing it. */
export function createTextAt(world: Point, doc: RichDoc = emptyDoc(), extra: Partial<TextElement> = {}, caret: CaretRequest = 'end') {
  const s = getState();
  const before = snapshot();
  if (s.editingId) endEditing();
  const lineH = s.style.fontSize * LINE_HEIGHT;
  const el = createText({ x: world.x, y: world.y - lineH / 2 }, s.style, doc, extra);
  setState({ elements: [...getState().elements, el] });
  startEditing(el.id, caret, before);
  return el;
}

/** Adds a finished text element (e.g. from paste) without entering edit mode. */
export function addTextElement(world: Point, doc: RichDoc, extra: Partial<TextElement> = {}) {
  const s = getState();
  const el = createText(world, s.style, doc, extra);
  updateElements((els) => [...els, el], { selectedIds: [el.id], caret: null, tool: 'select', hintDismissed: true });
  return el;
}

// ---------------------------------------------------------------------------
// Element operations
// ---------------------------------------------------------------------------

export function deleteSelected() {
  const s = getState();
  const ids = new Set(s.elements.filter((e) => s.selectedIds.includes(e.id) && !e.locked).map((e) => e.id));
  if (!ids.size) return;
  updateElements((els) => els.filter((e) => !ids.has(e.id)), { selectedIds: [] });
}

export function duplicateSelected() {
  const sel = selectedElements();
  if (!sel.length) return;
  const copies = duplicateElements(sel, 16, 16);
  updateElements((els) => [...els, ...copies], { selectedIds: copies.map((c) => c.id) });
}

/** Groups the selection (merging any groups inside it) so it moves as one. */
export function groupSelected() {
  const s = getState();
  const ids = new Set(s.selectedIds);
  if (ids.size < 2) return;
  const gid = newId();
  updateElements((els) => els.map((e) => (ids.has(e.id) ? { ...e, groupId: gid } : e)));
  toast('Grouped. Click any part to pick up the whole group.');
}

export function ungroupSelected() {
  const s = getState();
  const ids = new Set(s.selectedIds);
  if (!s.elements.some((e) => ids.has(e.id) && e.groupId)) return;
  updateElements((els) => els.map((e) => (ids.has(e.id) && e.groupId ? (({ groupId: _g, ...rest }) => rest as GlyphElement)(e) : e)));
}

export function insertElements(els: GlyphElement[]) {
  updateElements((cur) => [...cur, ...els], { selectedIds: els.map((e) => e.id), tool: 'select', caret: null });
}

export type LayerMove = 'forward' | 'backward' | 'front' | 'back';

export function reorder(move: LayerMove) {
  const s = getState();
  const ids = new Set(s.selectedIds);
  if (!ids.size) return;
  updateElements((els) => {
    const sel = els.filter((e) => ids.has(e.id));
    const rest = els.filter((e) => !ids.has(e.id));
    if (move === 'front') return [...rest, ...sel];
    if (move === 'back') return [...sel, ...rest];
    const out = [...els];
    if (move === 'forward') {
      for (let i = out.length - 2; i >= 0; i--) {
        if (ids.has(out[i].id) && !ids.has(out[i + 1].id)) [out[i], out[i + 1]] = [out[i + 1], out[i]];
      }
    } else {
      for (let i = 1; i < out.length; i++) {
        if (ids.has(out[i].id) && !ids.has(out[i - 1].id)) [out[i], out[i - 1]] = [out[i - 1], out[i]];
      }
    }
    return out;
  });
}

export function nudgeSelected(dx: number, dy: number) {
  const ids = new Set(getState().selectedIds);
  if (!ids.size) return;
  updateElements((els) => els.map((e) => (ids.has(e.id) ? { ...e, x: e.x + dx, y: e.y + dy } : e)));
}

/** Applies a style change to the selection (if any) and to the defaults for new elements. */
export function applyStyle(patch: Partial<StyleDefaults>) {
  const s = getState();
  setState({ style: { ...s.style, ...patch } });
  const ids = new Set(s.selectedIds);
  if (!ids.size) return;
  updateElements((els) =>
    els.map((e) => {
      if (!ids.has(e.id)) return e;
      const next: Record<string, unknown> = { ...e };
      if (e.type === 'text' || e.type === 'image') {
        if (patch.opacity !== undefined) next.opacity = patch.opacity;
        return next as unknown as GlyphElement;
      }
      for (const k of ['strokeColor', 'fillColor', 'fillStyle', 'strokeWidth', 'strokeStyle', 'opacity'] as const) {
        if (patch[k] !== undefined) next[k] = patch[k];
      }
      if (patch.roundness && e.type === 'rectangle') next.roundness = patch.roundness;
      return next as unknown as GlyphElement;
    }),
  );
}

export function patchSelected(fn: (e: GlyphElement) => GlyphElement) {
  const ids = new Set(getState().selectedIds);
  updateElements((els) => els.map((e) => (ids.has(e.id) ? fn(e) : e)));
}

// ---------------------------------------------------------------------------
// Viewport
// ---------------------------------------------------------------------------

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 16;

export function clampZoom(z: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

let movingTimer: ReturnType<typeof setTimeout> | undefined;
/** Marks the canvas as moving for a short while (lets the browser promote layers). */
export function markMoving() {
  if (!getState().moving) setState({ moving: true });
  clearTimeout(movingTimer);
  movingTimer = setTimeout(() => setState({ moving: false }), 160);
}

export function setViewport(v: Viewport) {
  setState({ viewport: v });
  markMoving();
}

/** Zooms keeping the given screen point fixed. */
export function zoomAt(screen: Point, nextZoom: number, from: Viewport = getState().viewport): Viewport {
  const z = clampZoom(nextZoom);
  const wx = (screen.x - from.x) / from.zoom;
  const wy = (screen.y - from.y) / from.zoom;
  return { zoom: z, x: screen.x - wx * z, y: screen.y - wy * z };
}

let anim: number | null = null;
export function animateViewport(target: Viewport, ms = 220) {
  if (anim) cancelAnimationFrame(anim);
  const from = getState().viewport;
  const t0 = performance.now();
  const ease = (t: number) => 1 - Math.pow(1 - t, 3);
  const step = (now: number) => {
    const t = Math.min(1, (now - t0) / ms);
    const k = ease(t);
    // Interpolate zoom logarithmically so it feels uniform.
    const zoom = Math.exp(Math.log(from.zoom) + (Math.log(target.zoom) - Math.log(from.zoom)) * k);
    // Interpolate the world point at the screen centre for a stable path.
    setViewport({ zoom, x: from.x + (target.x - from.x) * k, y: from.y + (target.y - from.y) * k });
    anim = t < 1 ? requestAnimationFrame(step) : null;
  };
  anim = requestAnimationFrame(step);
}

export function stopViewportAnimation() {
  if (anim) cancelAnimationFrame(anim);
  anim = null;
}

export function viewportSize() {
  const el = document.querySelector('.g-canvas');
  return el ? { w: el.clientWidth, h: el.clientHeight } : { w: window.innerWidth, h: window.innerHeight };
}

export function zoomBy(factor: number) {
  const { w, h } = viewportSize();
  const v = getState().viewport;
  animateViewport(zoomAt({ x: w / 2, y: h / 2 }, v.zoom * factor, v));
}

export function resetZoom() {
  const { w, h } = viewportSize();
  const v = getState().viewport;
  animateViewport(zoomAt({ x: w / 2, y: h / 2 }, 1, v));
}

/** Returns to the origin at 100%. */
export function resetView() {
  const { w, h } = viewportSize();
  animateViewport({ zoom: 1, x: w / 2, y: h / 2 });
}

export function zoomToFit(els: GlyphElement[] = getState().elements) {
  const b = commonBounds(els);
  if (!b) return resetView();
  const { w, h } = viewportSize();
  const pad = 80;
  const zoom = clampZoom(Math.min((w - pad * 2) / Math.max(b.width, 1), (h - pad * 2) / Math.max(b.height, 1), 2));
  animateViewport({ zoom, x: w / 2 - (b.x + b.width / 2) * zoom, y: h / 2 - (b.y + b.height / 2) * zoom });
}

export function scrollIntoView(el: GlyphElement) {
  const b = elementBounds(el);
  const { w, h } = viewportSize();
  const v = getState().viewport;
  const sx = b.x * v.zoom + v.x;
  const sy = b.y * v.zoom + v.y;
  if (sx > 0 && sy > 0 && sx + b.width * v.zoom < w && sy + b.height * v.zoom < h) return;
  animateViewport({ ...v, x: w / 2 - (b.x + b.width / 2) * v.zoom, y: h / 2 - (b.y + b.height / 2) * v.zoom });
}

export function viewportCenterWorld(s: AppState = getState()): Point {
  const { w, h } = viewportSize();
  return { x: (w / 2 - s.viewport.x) / s.viewport.zoom, y: (h / 2 - s.viewport.y) / s.viewport.zoom };
}
