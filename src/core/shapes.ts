/**
 * Shape geometry as SVG path data. The same strings drive the live SVG
 * rendering and PNG export (via Path2D), so both always match.
 */
import { getStroke } from 'perfect-freehand';
import type { FreedrawElement, GlyphElement, Point } from './types';

export function rectPath(w: number, h: number, round: boolean): string {
  if (!round) return `M0 0H${w}V${h}H0Z`;
  const r = Math.min(Math.abs(w), Math.abs(h)) * 0.18;
  const rr = Math.min(r, 32);
  return `M${rr} 0H${w - rr}Q${w} 0 ${w} ${rr}V${h - rr}Q${w} ${h} ${w - rr} ${h}H${rr}Q0 ${h} 0 ${h - rr}V${rr}Q0 0 ${rr} 0Z`;
}

export function ellipsePath(w: number, h: number): string {
  const rx = w / 2;
  const ry = h / 2;
  return `M0 ${ry}A${rx} ${ry} 0 1 0 ${w} ${ry}A${rx} ${ry} 0 1 0 0 ${ry}Z`;
}

export function polylinePath(pts: Point[]): string {
  if (!pts.length) return '';
  return pts.map((p, i) => `${i ? 'L' : 'M'}${round(p.x)} ${round(p.y)}`).join('');
}

/** Two short strokes forming an arrowhead at `tip`, pointing away from `from`. */
export function arrowheadPath(from: Point, tip: Point, strokeWidth: number): string {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const len = Math.hypot(tip.x - from.x, tip.y - from.y);
  const size = Math.min(10 + strokeWidth * 3, Math.max(len * 0.45, 4));
  const spread = Math.PI / 7.5;
  const a = { x: tip.x - size * Math.cos(angle - spread), y: tip.y - size * Math.sin(angle - spread) };
  const b = { x: tip.x - size * Math.cos(angle + spread), y: tip.y - size * Math.sin(angle + spread) };
  return `M${round(a.x)} ${round(a.y)}L${round(tip.x)} ${round(tip.y)}L${round(b.x)} ${round(b.y)}`;
}

/** Smooth freehand stroke through the midpoints of successive samples. */
export function freedrawPath(pts: Point[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M${round(pts[0].x)} ${round(pts[0].y)}l0.01 0`;
  if (pts.length === 2) return polylinePath(pts);
  let d = `M${round(pts[0].x)} ${round(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2;
    const my = (pts[i].y + pts[i + 1].y) / 2;
    d += `Q${round(pts[i].x)} ${round(pts[i].y)} ${round(mx)} ${round(my)}`;
  }
  const last = pts[pts.length - 1];
  return `${d}L${round(last.x)} ${round(last.y)}`;
}

function round(n: number) {
  return Math.round(n * 100) / 100;
}

/** Diameter of a freehand stroke for a given stroke-width setting. */
export function freedrawSize(strokeWidth: number): number {
  return strokeWidth * 1.6 + 2.2;
}

/** Full width of an ink stroke: pens scale their setting, highlighters use it as is. */
export function inkWidth(el: Pick<FreedrawElement, 'strokeWidth' | 'highlight'>): number {
  return el.highlight ? el.strokeWidth : freedrawSize(el.strokeWidth);
}

/** How see-through highlighter ink is. */
export const HIGHLIGHT_ALPHA = 0.42;

/** Classic highlighter inks: bright enough to read through in both themes. */
export const HIGHLIGHT_COLORS = [
  { v: '#ffd400', label: 'Yellow' },
  { v: '#5ee35e', label: 'Green' },
  { v: '#4cc3ff', label: 'Blue' },
  { v: '#ff6fb5', label: 'Pink' },
  { v: '#ff9f2e', label: 'Orange' },
  { v: '#b08cff', label: 'Purple' },
] as const;
export const HIGHLIGHT_WIDTHS = [12, 18, 28] as const;

/**
 * Freehand strokes are rendered as a filled outline (like ink): tapered ends,
 * width that follows pen pressure (or simulated pressure from speed with a
 * mouse/trackpad) and input smoothing, via perfect-freehand.
 */
export function freedrawOutline(el: Pick<FreedrawElement, 'points' | 'strokeWidth' | 'highlight'>, complete = true): string {
  const pts = el.points;
  if (!pts.length) return '';
  if (el.highlight) {
    // A marker: even width, no pressure, flat-ish ends.
    const outline = getStroke(
      pts.map((p) => [p.x, p.y, 0.5]),
      { size: el.strokeWidth, thinning: 0, smoothing: 0.5, streamline: 0.5, simulatePressure: false, start: { cap: true }, end: { cap: true }, last: complete },
    );
    return outlineToPath(outline);
  }
  const hasPressure = pts.some((p) => p.p !== undefined);
  const outline = getStroke(
    pts.map((p) => [p.x, p.y, p.p ?? 0.5]),
    {
      size: freedrawSize(el.strokeWidth),
      thinning: hasPressure ? 0.6 : 0.55,
      smoothing: 0.6,
      streamline: 0.45,
      simulatePressure: !hasPressure,
      easing: (t) => Math.sin((t * Math.PI) / 2),
      start: { taper: 0, cap: true },
      end: { taper: 0, cap: true },
      last: complete,
    },
  );
  return outlineToPath(outline);
}

/** Smooth closed path through outline points (quadratic curves through midpoints). */
function outlineToPath(points: number[][]): string {
  const len = points.length;
  if (len < 4) {
    if (!len) return '';
    const [x, y] = points[0];
    return `M${round(x)} ${round(y)}a0.8 0.8 0 1 0 0.01 0Z`;
  }
  let a = points[0];
  let b = points[1];
  const c = points[2];
  let d = `M${round(a[0])},${round(a[1])} Q${round(b[0])},${round(b[1])} ${round((b[0] + c[0]) / 2)},${round((b[1] + c[1]) / 2)} T`;
  for (let i = 2; i < len - 1; i++) {
    a = points[i];
    b = points[i + 1];
    d += `${round((a[0] + b[0]) / 2)},${round((a[1] + b[1]) / 2)} `;
  }
  return `${d}Z`;
}

export interface ShapePaths {
  body: string;
  /** Extra stroke-only paths (arrowheads). */
  extras: string[];
  closed: boolean;
  /** Body is an ink outline: fill it with the stroke colour, don't stroke it. */
  ink?: boolean;
  /** Highlighter ink: see-through, blends with what's under it. */
  highlight?: boolean;
}

export function shapePaths(el: GlyphElement): ShapePaths | null {
  switch (el.type) {
    case 'rectangle':
      return { body: rectPath(el.width, el.height, el.roundness === 'round'), extras: [], closed: true };
    case 'ellipse':
      return { body: ellipsePath(el.width, el.height), extras: [], closed: true };
    case 'line':
    case 'arrow': {
      const pts = el.points;
      const extras: string[] = [];
      if (pts.length >= 2) {
        if (el.endArrow) extras.push(arrowheadPath(pts[pts.length - 2], pts[pts.length - 1], el.strokeWidth));
        if (el.startArrow) extras.push(arrowheadPath(pts[1], pts[0], el.strokeWidth));
      }
      return { body: polylinePath(pts), extras, closed: false };
    }
    case 'draw':
      return { body: freedrawOutline(el), extras: [], closed: false, ink: true, highlight: !!el.highlight };
    default:
      return null;
  }
}

export function dashArray(style: string, width: number): string | undefined {
  if (style === 'dashed') return `${width * 4} ${width * 3}`;
  if (style === 'dotted') return `0 ${width * 2.2}`;
  return undefined;
}

/** Simplifies a freehand polyline (Ramer–Douglas–Peucker) to keep saved files small. */
export function simplify(points: Point[], epsilon: number): Point[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let maxD = 0;
    let idx = -1;
    const a = points[s];
    const b = points[e];
    for (let i = s + 1; i < e; i++) {
      const p = points[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const d = Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > epsilon && idx > 0) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return points.filter((_, i) => keep[i]);
}
