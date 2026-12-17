import { LINE_HEIGHT, isLinear, worldPoints } from '../core/elements';
import { commonBounds, corners, rotatePoint, worldToScreen, center } from '../core/geometry';
import { useApp, shallowArrayEq, type AppState } from '../core/store';
import type { GlyphElement, Point, Viewport } from '../core/types';
import type { Handle } from './transform';

const HANDLE = 9;
const CURSORS: Record<Handle, string> = {
  n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize',
  ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize',
};

function selected(s: AppState): GlyphElement[] {
  if (!s.selectedIds.length) return [];
  const ids = new Set(s.selectedIds);
  return s.elements.filter((e) => ids.has(e.id));
}

function rotatedCursor(h: Handle, angle: number): string {
  const order: Handle[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
  const steps = Math.round(angle / (Math.PI / 4));
  const idx = (((order.indexOf(h) + steps) % 8) + 8) % 8;
  return CURSORS[order[idx]];
}

function poly(pts: Point[]) {
  return pts.map((p) => `${p.x},${p.y}`).join(' ');
}

function Handles({ box, angle, v, kinds, rotate }: { box: { x: number; y: number; width: number; height: number }; angle: number; v: Viewport; kinds: Handle[]; rotate: boolean }) {
  const c = center(box);
  const pos: Record<Handle, Point> = {
    nw: { x: box.x, y: box.y },
    n: { x: c.x, y: box.y },
    ne: { x: box.x + box.width, y: box.y },
    e: { x: box.x + box.width, y: c.y },
    se: { x: box.x + box.width, y: box.y + box.height },
    s: { x: c.x, y: box.y + box.height },
    sw: { x: box.x, y: box.y + box.height },
    w: { x: box.x, y: c.y },
  };
  const scr = (p: Point) => worldToScreen(rotatePoint(p, c, angle), v);
  const top = scr({ x: c.x, y: box.y });
  const rotOffset = 22;
  const rot = { x: top.x + Math.sin(angle) * rotOffset, y: top.y - Math.cos(angle) * rotOffset };
  const deg = (angle * 180) / Math.PI;
  return (
    <>
      {rotate && (
        <>
          <line x1={top.x} y1={top.y} x2={rot.x} y2={rot.y} className="g-sel-stem" />
          <circle cx={rot.x} cy={rot.y} r={5.5} className="g-handle g-rot" data-handle="rotate" data-cursor="grab" />
        </>
      )}
      {kinds.map((k) => {
        const p = scr(pos[k]);
        return (
          <rect
            key={k}
            x={p.x - HANDLE / 2}
            y={p.y - HANDLE / 2}
            width={HANDLE}
            height={HANDLE}
            rx={2}
            transform={`rotate(${deg} ${p.x} ${p.y})`}
            className="g-handle"
            data-handle={k}
            data-cursor={rotatedCursor(k, angle)}
          />
        );
      })}
    </>
  );
}

export function SelectionOverlay() {
  const v = useApp((s) => s.viewport);
  const sel = useApp(selected, shallowArrayEq);
  const editingId = useApp((s) => s.editingId);
  const marquee = useApp((s) => s.marquee);
  const caret = useApp((s) => s.caret);
  const fontSize = useApp((s) => s.style.fontSize);
  const tool = useApp((s) => s.tool);

  // Text gets a few pixels of breathing room so the frame and handles don't sit on the first and last letters.
  const framed = <T extends { type: string; x: number; y: number; width: number; height: number }>(el: T): T =>
    el.type === 'text' ? { ...el, x: el.x - 6 / v.zoom, y: el.y - 3 / v.zoom, width: el.width + 12 / v.zoom, height: el.height + 6 / v.zoom } : el;
  const outlines = sel.map((el) => {
    if (isLinear(el)) return null;
    const pts = corners(framed(el)).map((p) => worldToScreen(p, v));
    return <polygon key={el.id} points={poly(pts)} className={sel.length > 1 ? 'g-sel-outline faint' : 'g-sel-outline'} />;
  });

  let handles: React.ReactNode = null;
  if (tool === 'select' && !editingId && sel.length === 1) {
    const el = sel[0];
    if (isLinear(el)) {
      const pts = worldPoints(el).map((p) => worldToScreen(p, v));
      handles = (
        <>
          <polyline points={poly(pts)} className="g-sel-line" />
          {[0, pts.length - 1].map((i) => (
            <circle key={i} cx={pts[i].x} cy={pts[i].y} r={6} className="g-handle" data-handle={`pt-${i}`} data-cursor="crosshair" />
          ))}
        </>
      );
    } else {
      const small = el.width * v.zoom < 24 || el.height * v.zoom < 24;
      const kinds: Handle[] =
        el.type === 'text'
          ? ['nw', 'ne', 'se', 'sw', 'e', 'w']
          : small
            ? ['nw', 'ne', 'se', 'sw']
            : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
      handles = <Handles box={framed(el)} angle={el.angle} v={v} kinds={kinds} rotate />;
    }
  } else if (tool === 'select' && !editingId && sel.length > 1) {
    const b = commonBounds(sel)!;
    const pad = 4 / v.zoom;
    const box = { x: b.x - pad, y: b.y - pad, width: b.width + pad * 2, height: b.height + pad * 2 };
    const pts = corners({ ...box, angle: 0 }).map((p) => worldToScreen(p, v));
    handles = (
      <>
        <polygon points={poly(pts)} className="g-sel-group" />
        <Handles box={box} angle={0} v={v} kinds={['nw', 'ne', 'se', 'sw']} rotate />
      </>
    );
  }

  let marqueeRect: React.ReactNode = null;
  if (marquee) {
    const a = worldToScreen({ x: marquee.x, y: marquee.y }, v);
    marqueeRect = <rect x={a.x} y={a.y} width={marquee.width * v.zoom} height={marquee.height * v.zoom} className="g-marquee" />;
  }

  let caretLine: React.ReactNode = null;
  if (caret && !editingId) {
    const h = fontSize * LINE_HEIGHT * v.zoom;
    const p = worldToScreen(caret, v);
    caretLine = <line x1={p.x + 1} y1={p.y - h / 2} x2={p.x + 1} y2={p.y + h / 2} className="g-caret" />;
  }

  return (
    <svg className="g-overlay">
      {editingId ? null : outlines}
      {handles}
      {marqueeRect}
      {caretLine}
    </svg>
  );
}
