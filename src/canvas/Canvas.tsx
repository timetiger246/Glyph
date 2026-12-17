import { flushSync } from 'react-dom';
import { memo, useEffect, useRef, useState } from 'react';
import {
  clampZoom, clearSelection, createTextAt, markMoving, select, setViewport, startEditing, stopViewportAnimation, zoomAt,
  endEditing,
} from '../core/actions';
import { createFreedraw, createLinear, createShape, isLinear, withWorldPoints, worldPoints, freshGroups, withGroups } from '../core/elements';
import { joinBars, snapHighlight } from './smartHighlight';
import { fractionAtPoint, openFraction } from '../ui/FractionEditor';
import { boxContains, boxesIntersect, commonBounds, elementBounds, hitTest, screenToWorld, snapAngle, center, type Box } from '../core/geometry';
import { simplify } from '../core/shapes';
import {
  getState, pushHistory, setState, shallowArrayEq, snapshot, toast, updateElementsSilently, useApp,
} from '../core/store';
import type { GlyphElement, Point, Viewport, Paper } from '../core/types';
import { docFromText } from '../richtext/model';
import { caretKeepsShortcut, isDigitShortcut } from '../ui/keybindings';
import { setPointerWorld } from './appClipboard';
import { holdConversion, queueStroke } from './smartWrite';
import { ElementView } from './ElementView';
import { SelectionOverlay } from './SelectionOverlay';
import { Presence } from '../collab/Presence';
import { groupScale, moveElement, resizeElement, rotateElement, scaleElement, type Handle } from './transform';

type Drag =
  | { kind: 'pan'; sx: number; sy: number; vp: Viewport }
  | { kind: 'marquee'; origin: Point; additive: boolean; base: string[] }
  | { kind: 'move'; origin: Point; before: ReturnType<typeof snapshot>; originals: GlyphElement[] }
  | { kind: 'resize'; handle: Handle; before: ReturnType<typeof snapshot>; originals: GlyphElement[]; bounds: Box }
  | { kind: 'rotate'; before: ReturnType<typeof snapshot>; originals: GlyphElement[]; pivot: Point; start: number }
  | { kind: 'create'; id: string; origin: Point; before: ReturnType<typeof snapshot> }
  | { kind: 'draw'; id: string; points: Point[]; before: ReturnType<typeof snapshot> }
  | { kind: 'erase'; last: Point }
  | { kind: 'endpoint'; id: string; index: number; before: ReturnType<typeof snapshot> }
  | { kind: 'click-empty'; origin: Point; additive: boolean; base: string[] };

const DRAG_THRESHOLD = 3;
let digitTipShown = false;
let lastLockedHint = 0;

/** Starts editing a text box at the pointer; landing on a fraction opens the fraction's editor. */
function editTextAt(id: string, e: { clientX: number; clientY: number }) {
  const { clientX: x, clientY: y } = e;
  const onFraction = !!fractionAtPoint(id, x, y);
  startEditing(id, { clientX: x, clientY: y });
  if (onFraction)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const host = fractionAtPoint(id, x, y);
        if (host) openFraction(host);
      }),
    );
}

/** Moves a highlighter stroke just below the lowest text box it overlaps, so the words stay crisp on top. */
function behindText(els: GlyphElement[], hl: GlyphElement): GlyphElement[] {
  const b = elementBounds(hl);
  const i = els.findIndex((e) => e.type === 'text' && boxesIntersect(elementBounds(e), b));
  const at = els.indexOf(hl);
  if (i < 0 || i > at) return els;
  const out = els.filter((e) => e !== hl);
  out.splice(i, 0, hl);
  return out;
}

/** Topmost element under a world point. Locked objects are ignored unless asked for. */
export function hitElement(p: Point, zoom: number, els = getState().elements, includeLocked = false): GlyphElement | null {
  const tol = 6 / zoom;
  for (let i = els.length - 1; i >= 0; i--) if ((includeLocked || !els[i].locked) && hitTest(els[i], p, tol)) return els[i];
  return null;
}

// ---------------------------------------------------------------------------
// Element layer with viewport culling
// ---------------------------------------------------------------------------

function visibleWorldRect(v: Viewport, w: number, h: number, margin: number): Box {
  const mx = (w * margin) / v.zoom;
  const my = (h * margin) / v.zoom;
  return { x: -v.x / v.zoom - mx, y: -v.y / v.zoom - my, width: w / v.zoom + mx * 2, height: h / v.zoom + my * 2 };
}

const ElementsLayer = memo(function ElementsLayer({ size }: { size: { w: number; h: number } }) {
  const elements = useApp((s) => s.elements);
  const editingId = useApp((s) => s.editingId);
  const erasing = useApp((s) => s.erasing, shallowArrayEq);
  // Re-cull only when the view leaves the previously rendered area or zoom changes a lot.
  const cull = useApp(
    (s) => s.viewport,
    (a, b) => {
      const inner = visibleWorldRect(b, size.w, size.h, 0);
      const outer = visibleWorldRect(a, size.w, size.h, 0.5);
      return boxContains(outer, inner) && b.zoom / a.zoom < 1.6 && a.zoom / b.zoom < 1.6;
    },
  );
  const rect = visibleWorldRect(cull, size.w, size.h, 0.5);
  const erasingSet = new Set(erasing);
  return (
    <>
      {elements.map((el) => {
        const editing = el.id === editingId;
        if (!editing) {
          const b = elementBounds(el);
          const pad = 'strokeWidth' in el ? el.strokeWidth * 4 + 20 : 4;
          if (b.x - pad > rect.x + rect.width || b.y - pad > rect.y + rect.height || b.x + b.width + pad < rect.x || b.y + b.height + pad < rect.y) return null;
        }
        return <ElementView key={el.id} el={el} editing={editing} fading={erasingSet.has(el.id)} />;
      })}
    </>
  );
});

function World({ size }: { size: { w: number; h: number } }) {
  const v = useApp((s) => s.viewport);
  const moving = useApp((s) => s.moving);
  return (
    <div className={`g-world${moving ? ' moving' : ''}`} style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.zoom})` }}>
      <ElementsLayer size={size} />
    </div>
  );
}

/** On-screen spacing for a world step, doubled or halved so it stays comfortable at any zoom. */
function paperStep(base: number, zoom: number, min: number, max: number) {
  let step = base;
  while (step * zoom < min) step *= 2;
  while (step * zoom > max) step /= 2;
  return step * zoom;
}

export function paperStyle(paper: Paper, v: Viewport): React.CSSProperties {
  const pos = `${v.x}px ${v.y}px`;
  if (paper === 'graph') {
    const s = paperStep(20, v.zoom, 10, 40);
    const big = s * 5;
    return { backgroundSize: `${big}px ${big}px, ${big}px ${big}px, ${s}px ${s}px, ${s}px ${s}px`, backgroundPosition: `${pos}, ${pos}, ${pos}, ${pos}` };
  }
  if (paper === 'lined' || paper === 'cornell') {
    // Ruled at roughly text line height so typed notes sit on the lines.
    const s = paperStep(32, v.zoom, 12, 64);
    return { backgroundSize: `100% ${s}px`, backgroundPosition: pos };
  }
  const s = paperStep(24, v.zoom, 14, 56);
  return { backgroundSize: `${s}px ${s}px`, backgroundPosition: pos };
}

function Grid() {
  const v = useApp((s) => s.viewport);
  const grid = useApp((s) => s.grid);
  const paper = useApp((s) => s.paper);
  if (!grid) return null;
  return (
    <>
      <div className={`g-grid ${paper}`} style={paperStyle(paper, v)} data-paper={paper} />
      {paper === 'cornell' && (
        <>
          <div className="g-cornell-v" style={{ left: v.x - 1 }} />
          <div className="g-cornell-h" style={{ top: v.y - 1 }} />
          <span className="g-cornell-label" style={{ left: v.x - 12, top: v.y + 10, transform: 'translateX(-100%)' }}>Cues</span>
          <span className="g-cornell-label" style={{ left: v.x + 12, top: v.y + 10 }}>Notes</span>
          <span className="g-cornell-label" style={{ left: v.x + 12, top: v.y - 22 }}>Title</span>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Canvas
// ---------------------------------------------------------------------------

export function Canvas() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const tool = useApp((s) => s.tool);
  const spaceRef = useRef(false);
  const [spaceDown, setSpaceDown] = useState(false);
  const [panning, setPanning] = useState(false);

  useEffect(() => {
    const node = ref.current!;
    const ro = new ResizeObserver(() => setSize({ w: node.clientWidth, h: node.clientHeight }));
    ro.observe(node);
    // Start with the world origin in the middle of the screen for a fresh canvas.
    const s = getState();
    if (s.viewport.x === 0 && s.viewport.y === 0 && s.elements.length === 0) {
      setState({ viewport: { x: node.clientWidth / 2, y: node.clientHeight / 2, zoom: 1 } });
    }
    return () => ro.disconnect();
  }, []);

  // ---- pointer interaction ------------------------------------------------
  useEffect(() => {
    const node = ref.current!;
    let drag: Drag | null = null;
    let downAt: { x: number; y: number } | null = null;
    let moved = false;
    let pointerId: number | null = null;
    let activeType: string | null = null;
    // Touch: fingers currently on the screen, and the pinch they're doing.
    const touches = new Map<number, { x: number; y: number }>();
    let pinch: { d0: number; world: Point; vp: Viewport } | null = null;
    // Palm rejection: once a stylus has been used, fingers only move the board.
    let penSeen = false;

    const local = (e: { clientX: number; clientY: number }) => {
      const r = node.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const toWorld = (e: { clientX: number; clientY: number }) => screenToWorld(local(e), getState().viewport);

    const finishTool = () => {
      const s = getState();
      if (!s.toolLocked) setState({ tool: 'select' });
    };

    const releaseActive = () => {
      if (pointerId !== null && node.hasPointerCapture(pointerId)) node.releasePointerCapture(pointerId);
      pointerId = null;
      activeType = null;
    };

    /** Drops whatever the first finger started (a stroke, a box, a move) when a second finger lands. */
    const cancelDrag = () => {
      const d = drag;
      drag = null;
      downAt = null;
      if (drawFrame) cancelAnimationFrame(drawFrame);
      drawFrame = 0;
      if (d && 'before' in d) setState({ elements: d.before.elements, selectedIds: d.before.selectedIds });
      if (d?.kind === 'marquee') setState({ marquee: null });
      if (d?.kind === 'erase') setState({ erasing: [] });
      releaseActive();
    };

    const twoFingers = () => {
      const [a, b] = [...touches.values()];
      const r = node.getBoundingClientRect();
      return { mid: { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top }, dist: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
    };

    const startPinch = () => {
      const { mid, dist } = twoFingers();
      const vp = getState().viewport;
      pinch = { d0: dist, world: screenToWorld(mid, vp), vp };
      setPanning(true);
    };

    const movePinch = () => {
      if (!pinch) return;
      const { mid, dist } = twoFingers();
      const zoom = clampZoom((pinch.vp.zoom * dist) / pinch.d0);
      // Keep the point that started under the fingers under them: pinch zooms, dragging both fingers pans.
      setViewport({ zoom, x: mid.x - pinch.world.x * zoom, y: mid.y - pinch.world.y * zoom });
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.button !== 1) return;
      const target = e.target as Element;
      if (target.closest('.g-ui')) return; // floating UI
      if (e.pointerType === 'pen') penSeen = true;
      if (e.pointerType === 'touch') {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        // A hand resting on the screen while the pen or mouse is working is ignored.
        if (activeType && activeType !== 'touch') return;
        if (touches.size === 2) {
          stopViewportAnimation();
          cancelDrag();
          startPinch();
          return;
        }
        if (touches.size > 2 || pinch) return;
      } else if (activeType === 'touch') {
        // The pen takes over from a finger that was moving the board.
        drag = null;
        pinch = null;
        setPanning(false);
        releaseActive();
      } else if (pointerId !== null) return;
      stopViewportAnimation();
      if (!getState().hintDismissed) setState({ hintDismissed: true });
      const s = getState();
      const p = toWorld(e);
      downAt = local(e);
      moved = false;
      pointerId = e.pointerId;
      activeType = e.pointerType;
      node.setPointerCapture(e.pointerId);

      // Panning: middle button, space+drag, hand tool, or a finger once a pen has been used.
      if (e.button === 1 || spaceRef.current || s.tool === 'hand' || (e.pointerType === 'touch' && penSeen)) {
        e.preventDefault();
        drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vp: s.viewport };
        setPanning(true);
        return;
      }

      // Clicking outside the text being edited finishes editing.
      if (s.editingId) {
        endEditing();
        if (s.tool === 'text' || s.tool === 'select') {
          drag = null;
          downAt = null;
          return;
        }
      }

      const handle = target.closest<SVGElement>('[data-handle]')?.dataset.handle;
      if (handle && s.tool === 'select') {
        e.preventDefault();
        const sel = s.elements.filter((el) => s.selectedIds.includes(el.id));
        const before = snapshot();
        if (handle === 'rotate') {
          const b = commonBounds(sel)!;
          const pivot = sel.length === 1 ? center(sel[0]) : center(b);
          drag = { kind: 'rotate', before, originals: sel, pivot, start: Math.atan2(p.y - pivot.y, p.x - pivot.x) };
        } else if (handle.startsWith('pt-')) {
          drag = { kind: 'endpoint', id: sel[0].id, index: Number(handle.slice(3)), before };
        } else {
          drag = { kind: 'resize', handle: handle as Handle, before, originals: sel, bounds: commonBounds(sel)! };
        }
        return;
      }

      switch (s.tool) {
        case 'select': {
          const hit = hitElement(p, s.viewport.zoom);
          // Clicking inside the current selection box drags the whole selection.
          const selBounds = s.selectedIds.length > 1 ? commonBounds(s.elements.filter((el) => s.selectedIds.includes(el.id))) : null;
          const inSelection = selBounds && p.x >= selBounds.x && p.y >= selBounds.y && p.x <= selBounds.x + selBounds.width && p.y <= selBounds.y + selBounds.height;
          if (hit || inSelection) {
            let ids = s.selectedIds;
            const els = getState().elements;
            if (hit && e.shiftKey) {
              const group = withGroups([hit.id], els);
              ids = ids.includes(hit.id) ? ids.filter((id) => !group.includes(id)) : [...new Set([...ids, ...group])];
              select(ids);
            } else if (hit && !ids.includes(hit.id) && !inSelection) {
              // Clicking any part of a group picks up the whole group.
              ids = withGroups([hit.id], els);
              select(ids);
            }
            setState({ caret: null });
            const before = snapshot();
            let originals = getState().elements.filter((el) => ids.includes(el.id));
            if (e.altKey && originals.length) {
              // Alt-drag duplicates.
              const copies = freshGroups(originals.map((el) => ({ ...structuredClone(el), id: crypto.randomUUID().slice(0, 12) })));
              setState({ elements: [...getState().elements, ...copies], selectedIds: copies.map((c) => c.id) });
              originals = copies;
            }
            drag = { kind: 'move', origin: p, before, originals };
          } else {
            const locked = hitElement(p, s.viewport.zoom, s.elements, true);
            if (locked?.locked && Date.now() - lastLockedHint > 4000) {
              lastLockedHint = Date.now();
              toast('That’s locked. Right-click it to unlock.');
            }
            drag = { kind: 'click-empty', origin: p, additive: e.shiftKey, base: e.shiftKey ? s.selectedIds : [] };
            if (!e.shiftKey) setState({ selectedIds: [], caret: null });
          }
          return;
        }
        case 'text': {
          e.preventDefault();
          const hit = hitElement(p, s.viewport.zoom);
          if (hit?.type === 'text') editTextAt(hit.id, e);
          else createTextAt(p);
          drag = null;
          return;
        }
        case 'rectangle':
        case 'ellipse': {
          const before = snapshot();
          const el = createShape(s.tool, p, s.style);
          setState({ elements: [...s.elements, el], selectedIds: [] });
          drag = { kind: 'create', id: el.id, origin: p, before };
          return;
        }
        case 'line':
        case 'arrow': {
          const before = snapshot();
          const el = createLinear(s.tool, p, s.style);
          setState({ elements: [...s.elements, el], selectedIds: [] });
          drag = { kind: 'create', id: el.id, origin: p, before };
          return;
        }
        case 'highlighter':
        case 'draw': {
          const hl = s.tool === 'highlighter';
          if (!hl) holdConversion();
          const before = snapshot();
          const el = hl
            ? { ...createFreedraw(p, { ...s.style, opacity: 1 }), strokeColor: s.highlightColor, strokeWidth: s.highlightWidth, highlight: true }
            : createFreedraw(p, s.style);
          const first = e.pointerType === 'pen' ? { ...p, p: e.pressure || 0.5 } : p;
          setState({ elements: [...s.elements, { ...el, points: [{ x: 0, y: 0, ...(first.p !== undefined ? { p: first.p } : {}) }] }], selectedIds: [] });
          drag = { kind: 'draw', id: el.id, points: [first], before };
          return;
        }
        case 'eraser': {
          drag = { kind: 'erase', last: p };
          eraseAt(p, p);
          return;
        }
      }
    };

    // Freehand rendering is batched to one update per animation frame, however
    // many pointer samples arrive, so long strokes never fall behind the pen.
    let drawFrame = 0;
    const flushDraw = (d: Extract<Drag, { kind: 'draw' }>) => {
      drawFrame = 0;
      const pts = d.points.slice();
      updateElementsSilently((els) => els.map((el) => (el.id === d.id && el.type === 'draw' ? withWorldPoints(el, pts) : el)));
    };
    const scheduleDrawFlush = (d: Extract<Drag, { kind: 'draw' }>) => {
      if (!drawFrame) drawFrame = requestAnimationFrame(() => flushDraw(d));
    };

    const eraseAt = (a: Point, b: Point) => {
      const s = getState();
      const tol = 8 / s.viewport.zoom;
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / tol));
      const hits = new Set(s.erasing);
      for (let i = 0; i <= steps; i++) {
        const q = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps };
        for (const el of s.elements) if (!el.locked && !hits.has(el.id) && hitTest(el, q, tol)) hits.add(el.id);
      }
      if (hits.size !== s.erasing.length) setState({ erasing: [...hits] });
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch) {
        if (touches.size >= 2) movePinch();
        return;
      }
      if (pointerId !== null && e.pointerId !== pointerId) return; // a palm or a second pointer
      const s = getState();
      const p = toWorld(e);
      setPointerWorld(p);
      if (!drag) {
        updateHoverCursor(e, p);
        return;
      }
      const l = local(e);
      if (downAt && !moved && Math.hypot(l.x - downAt.x, l.y - downAt.y) > DRAG_THRESHOLD) moved = true;
      if (drag.kind === 'click-empty') {
        if (!moved) return;
        drag = { kind: 'marquee', origin: drag.origin, additive: drag.additive, base: drag.base };
      }
      switch (drag.kind) {
        case 'pan':
          setViewport({ ...drag.vp, x: drag.vp.x + e.clientX - drag.sx, y: drag.vp.y + e.clientY - drag.sy });
          return;
        case 'marquee': {
          const o = drag.origin;
          const box = { x: Math.min(o.x, p.x), y: Math.min(o.y, p.y), width: Math.abs(p.x - o.x), height: Math.abs(p.y - o.y) };
          const inside = withGroups(s.elements.filter((el) => !el.locked && boxContains(box, elementBounds(el))).map((el) => el.id), s.elements);
          const ids = drag.additive ? [...new Set([...drag.base, ...inside])] : inside;
          setState({ marquee: box, selectedIds: shallowArrayEq(ids, s.selectedIds) ? s.selectedIds : ids });
          return;
        }
        case 'move': {
          if (!moved) return;
          let dx = p.x - drag.origin.x;
          let dy = p.y - drag.origin.y;
          if (e.shiftKey) {
            if (Math.abs(dx) > Math.abs(dy)) dy = 0;
            else dx = 0;
          }
          const map = new Map(drag.originals.map((o) => [o.id, moveElement(o, dx, dy)]));
          updateElementsSilently((els) => els.map((el) => map.get(el.id) ?? el));
          return;
        }
        case 'resize': {
          const d = drag;
          let map: Map<string, GlyphElement>;
          if (d.originals.length === 1) {
            const r = resizeElement(d.originals[0], d.handle, p, e.shiftKey);
            map = new Map([[r.id, r]]);
          } else {
            const { anchor, s: k } = groupScale(d.bounds, d.handle, p);
            map = new Map(d.originals.map((o) => [o.id, scaleElement(o, anchor, k)]));
          }
          updateElementsSilently((els) => els.map((el) => map.get(el.id) ?? el));
          return;
        }
        case 'rotate': {
          const d = drag;
          let delta = Math.atan2(p.y - d.pivot.y, p.x - d.pivot.x) - d.start;
          if (e.shiftKey) {
            const step = Math.PI / 12;
            const total = (d.originals.length === 1 ? d.originals[0].angle : 0) + delta;
            delta = Math.round(total / step) * step - (d.originals.length === 1 ? d.originals[0].angle : 0);
          }
          const map = new Map(d.originals.map((o) => [o.id, rotateElement(o, d.pivot, delta)]));
          updateElementsSilently((els) => els.map((el) => map.get(el.id) ?? el));
          return;
        }
        case 'endpoint': {
          const d = drag;
          updateElementsSilently((els) =>
            els.map((el) => {
              if (el.id !== d.id || !isLinear(el)) return el;
              const pts = worldPoints(el);
              const other = pts[d.index === 0 ? 1 : 0];
              let q = p;
              if (e.shiftKey) {
                const sn = snapAngle(p.x - other.x, p.y - other.y);
                q = { x: other.x + sn.x, y: other.y + sn.y };
              }
              pts[d.index] = q;
              return withWorldPoints(el, pts);
            }),
          );
          return;
        }
        case 'create': {
          const d = drag;
          updateElementsSilently((els) =>
            els.map((el) => {
              if (el.id !== d.id) return el;
              if (isLinear(el)) {
                let end = p;
                if (e.shiftKey) {
                  const sn = snapAngle(p.x - d.origin.x, p.y - d.origin.y);
                  end = { x: d.origin.x + sn.x, y: d.origin.y + sn.y };
                }
                return withWorldPoints(el, [d.origin, end]);
              }
              let w = p.x - d.origin.x;
              let h = p.y - d.origin.y;
              if (e.shiftKey) {
                const m = Math.max(Math.abs(w), Math.abs(h));
                w = Math.sign(w || 1) * m;
                h = Math.sign(h || 1) * m;
              }
              if (e.altKey) {
                return { ...el, x: d.origin.x - Math.abs(w), y: d.origin.y - Math.abs(h), width: Math.abs(w) * 2, height: Math.abs(h) * 2 };
              }
              return { ...el, x: Math.min(d.origin.x, d.origin.x + w), y: Math.min(d.origin.y, d.origin.y + h), width: Math.abs(w), height: Math.abs(h) };
            }),
          );
          return;
        }
        case 'draw': {
          const d = drag;
          // Use every sample the browser recorded between frames (coalesced events),
          // not just one per pointermove, so fast strokes stay round and accurate.
          const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
          const samples = evs.length ? evs : [e];
          const minDist = 0.5 / s.viewport.zoom;
          for (const ev of samples) {
            const q = toWorld(ev);
            const last = d.points[d.points.length - 1];
            if (Math.hypot(q.x - last.x, q.y - last.y) < minDist) continue;
            d.points.push(ev.pointerType === 'pen' ? { ...q, p: ev.pressure || 0.5 } : q);
          }
          scheduleDrawFlush(d);
          return;
        }
        case 'erase':
          eraseAt(drag.last, p);
          drag.last = p;
          return;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') touches.delete(e.pointerId);
      if (pinch) {
        if (touches.size < 2) {
          pinch = null;
          setPanning(false);
        }
        return;
      }
      if (pointerId !== null && e.pointerId !== pointerId) return;
      releaseActive();
      const d = drag;
      drag = null;
      setPanning(false);
      if (!d) return;
      const s = getState();
      switch (d.kind) {
        case 'click-empty': {
          // A plain click on empty canvas just clears the selection. With "Click to type" on in
          // Settings, it also remembers where, so typing starts a text box there.
          if (!moved && !d.additive) {
            const onLocked = hitElement(d.origin, getState().viewport.zoom, getState().elements, true)?.locked;
            setState({ caret: onLocked || !getState().clickToType ? null : d.origin, selectedIds: [] });
          }
          break;
        }
        case 'marquee':
          setState({ marquee: null });
          break;
        case 'move':
        case 'resize':
        case 'rotate':
        case 'endpoint':
          pushHistory(d.before);
          break;
        case 'create': {
          const el = s.elements.find((x) => x.id === d.id);
          const tiny = !el || (isLinear(el) ? Math.hypot(el.width, el.height) < 4 : el.width < 4 && el.height < 4);
          if (tiny) {
            setState({ elements: s.elements.filter((x) => x.id !== d.id) });
          } else {
            setState({ selectedIds: [d.id] });
            pushHistory(d.before);
            finishTool();
          }
          break;
        }
        case 'draw': {
          if (drawFrame) cancelAnimationFrame(drawFrame);
          drawFrame = 0;
          const zoom = s.viewport.zoom;
          // Light simplification keeps files small without changing the visible stroke.
          const pts = d.points.length > 8 ? simplify(d.points, 0.15 / zoom) : d.points;
          updateElementsSilently((els) => {
            let next = els.map((el) => (el.id === d.id && el.type === 'draw' ? withWorldPoints(el, pts) : el));
            const done = next.find((el) => el.id === d.id);
            if (done?.type !== 'draw' || !done.highlight) return next;
            // Smart Highlight swaps the swipe for neat bars over the words it touched.
            const snapped = getState().smartHighlight && snapHighlight(done, next, zoom);
            let bars = snapped || [done];
            if (snapped) {
              // Bars that land a word gap away from an earlier bar on the same line join it into one.
              const joined = joinBars(snapped, next);
              bars = joined.bars;
              if (joined.absorbed.length) {
                const gone = new Set(joined.absorbed);
                next = next.filter((el) => !gone.has(el.id));
              }
            }
            const at = next.indexOf(done);
            next = [...next.slice(0, at), ...bars, ...next.slice(at + 1)];
            for (const bar of bars) next = behindText(next, bar);
            return next;
          });
          pushHistory(d.before);
          if (!getState().elements.find((el) => el.id === d.id && el.type === 'draw' && el.highlight)) queueStroke(d.id);
          break;
        }
        case 'erase': {
          if (s.erasing.length) {
            const before = snapshot();
            const ids = new Set(s.erasing);
            setState({ elements: s.elements.filter((el) => !ids.has(el.id)), erasing: [], selectedIds: [] });
            pushHistory(before);
          }
          break;
        }
      }
      void e;
    };

    const updateHoverCursor = (e: PointerEvent, p: Point) => {
      const s = getState();
      if (spaceRef.current || s.tool === 'hand') return;
      const t = e.target as Element;
      const handle = t.closest?.('[data-handle]') as HTMLElement | null;
      let cursor = '';
      if (s.tool === 'select') {
        if (handle) cursor = handle.dataset.cursor ?? 'pointer';
        else if (hitElement(p, s.viewport.zoom)) cursor = 'move';
      } else if (s.tool === 'text') cursor = 'text';
      node.style.cursor = cursor;
    };

    const onDoubleClick = (e: MouseEvent) => {
      const target = e.target as Element;
      if (target.closest('.g-ui') || target.closest('.g-text.editing')) return;
      const s = getState();
      if (s.tool !== 'select' && s.tool !== 'text') return;
      const p = toWorld(e);
      if (hitElement(p, s.viewport.zoom, s.elements, true)?.locked) return;
      const hit = hitElement(p, s.viewport.zoom);
      if (hit?.type === 'text') editTextAt(hit.id, e);
      else if (!hit || hit.type === 'rectangle' || hit.type === 'ellipse') createTextAt(p);
    };

    const onLeave = () => setPointerWorld(null);

    // Right-click: Glyph's own menu, aware of what's under the pointer.
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as Element;
      if (target.closest('.g-ui')) return;
      e.preventDefault();
      const s = getState();
      const r = node.getBoundingClientRect();
      const p = toWorld(e);
      setPointerWorld(p);
      if (s.editingId && target.closest('.g-text.editing')) {
        setState({ contextMenu: { x: e.clientX - r.left, y: e.clientY - r.top, world: p, text: true } });
        return;
      }
      if (s.editingId) endEditing();
      const hit = hitElement(p, s.viewport.zoom, getState().elements, true);
      if (hit?.locked) {
        setState({ selectedIds: [], caret: null, contextMenu: { x: e.clientX - r.left, y: e.clientY - r.top, world: p, lockedId: hit.id } });
        return;
      }
      const cur = getState().selectedIds;
      const selBounds = cur.length > 1 ? commonBounds(getState().elements.filter((el) => cur.includes(el.id))) : null;
      const inSelection = selBounds && p.x >= selBounds.x && p.y >= selBounds.y && p.x <= selBounds.x + selBounds.width && p.y <= selBounds.y + selBounds.height;
      if (hit && !cur.includes(hit.id) && !inSelection) select([hit.id]);
      else if (!hit && !inSelection) setState({ selectedIds: [], caret: null });
      setState({ contextMenu: { x: e.clientX - r.left, y: e.clientY - r.top, world: p } });
    };

    node.addEventListener('pointerdown', onPointerDown);
    node.addEventListener('pointermove', onPointerMove);
    node.addEventListener('pointerup', onPointerUp);
    node.addEventListener('pointercancel', onPointerUp);
    node.addEventListener('dblclick', onDoubleClick);
    node.addEventListener('pointerleave', onLeave);
    node.addEventListener('contextmenu', onContextMenu);
    return () => {
      node.removeEventListener('pointerdown', onPointerDown);
      node.removeEventListener('pointermove', onPointerMove);
      node.removeEventListener('pointerup', onPointerUp);
      node.removeEventListener('pointercancel', onPointerUp);
      node.removeEventListener('dblclick', onDoubleClick);
      node.removeEventListener('pointerleave', onLeave);
      node.removeEventListener('contextmenu', onContextMenu);
    };
  }, []);

  // ---- wheel / trackpad --------------------------------------------------
  useEffect(() => {
    const node = ref.current!;
    const onWheel = (e: WheelEvent) => {
      const target = e.target as Element;
      if (target.closest('.g-ui .scroll')) return;
      e.preventDefault();
      stopViewportAnimation();
      const s = getState();
      const r = node.getBoundingClientRect();
      const pt = { x: e.clientX - r.left, y: e.clientY - r.top };
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1;
      const dx = e.deltaX * scale;
      const dy = e.deltaY * scale;
      // Pinch-zoom on trackpads arrives as ctrl+wheel.
      if (e.ctrlKey || e.metaKey) {
        const f = Math.exp(-Math.max(-50, Math.min(50, dy)) * 0.01);
        setViewport(zoomAt(pt, s.viewport.zoom * f, s.viewport));
        return;
      }
      // Heuristic: discrete mouse wheels send large integer steps with no horizontal delta.
      const looksLikeMouse = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));
      if (s.wheelZooms && looksLikeMouse && !e.shiftKey) {
        const f = Math.exp(-Math.max(-120, Math.min(120, dy)) * 0.0016);
        setViewport(zoomAt(pt, clampZoom(s.viewport.zoom * f), s.viewport));
        return;
      }
      const panX = e.shiftKey && dx === 0 ? dy : dx;
      const panY = e.shiftKey && dx === 0 ? 0 : dy;
      setViewport({ ...s.viewport, x: s.viewport.x - panX, y: s.viewport.y - panY });
    };
    // Safari trackpad pinch.
    let gestureStart = 1;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gestureStart = getState().viewport.zoom;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const ge = e as Event & { scale: number; clientX: number; clientY: number };
      const r = node.getBoundingClientRect();
      setViewport(zoomAt({ x: ge.clientX - r.left, y: ge.clientY - r.top }, gestureStart * ge.scale));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    node.addEventListener('gesturestart', onGestureStart);
    node.addEventListener('gesturechange', onGestureChange);
    return () => {
      node.removeEventListener('wheel', onWheel);
      node.removeEventListener('gesturestart', onGestureStart);
      node.removeEventListener('gesturechange', onGestureChange);
    };
  }, []);

  // ---- space-to-pan and click-to-type ---------------------------------------
  useEffect(() => {
    const isTyping = (t: EventTarget | null) =>
      t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target) || getState().editingId || getState().contextMenu) return;
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        spaceRef.current = true;
        setSpaceDown(true);
        return;
      }
      if (e.code === 'Space' && spaceRef.current) e.preventDefault();
      // Click-to-type: after clicking empty canvas, any printable key starts a text box.
      const s = getState();
      if (s.caret && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1 && e.key !== ' ' && !e.isComposing && !caretKeepsShortcut(e)) {
        e.preventDefault();
        const at = s.caret;
        flushSync(() => {
          createTextAt(at, docFromText(e.key));
        });
        // A number key right after a click types the number. Say once how to use it as a tool key instead.
        if (isDigitShortcut(e) && !digitTipShown) {
          digitTipShown = true;
          toast('Typing a number. To switch tools with number keys, press Esc first.');
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceRef.current = false;
        setSpaceDown(false);
      }
    };
    const onBlur = () => {
      spaceRef.current = false;
      setSpaceDown(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    markMoving();
  }, [size]);

  const cursorClass = panning ? 'c-grabbing' : spaceDown || tool === 'hand' ? 'c-grab' : tool === 'text' ? 'c-text' : tool === 'select' ? '' : tool === 'eraser' ? 'c-eraser' : 'c-cross';

  return (
    <div ref={ref} className={`g-canvas ${cursorClass}`} tabIndex={-1} data-tool={tool}>
      <Grid />
      <World size={size} />
      <SelectionOverlay />
      <Presence />
    </div>
  );
}

export { clearSelection };
