/**
 * Smart Highlight: a rough highlighter swipe over typed text is replaced by
 * neat marker bars that cover exactly the words it touched, one bar per line.
 */
import { newId, withWorldPoints, worldPoints } from '../core/elements';
import { boxesIntersect, elementBounds } from '../core/geometry';
import type { FreedrawElement, GlyphElement, Point, TextElement } from '../core/types';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Word boxes of a rendered text element, in world units. Empty if it isn't on screen. */
export function wordBoxes(el: TextElement, zoom: number): Box[] {
  const node = document.querySelector<HTMLElement>(`.g-text[data-id="${CSS.escape(el.id)}"]`);
  if (!node) return [];
  const origin = node.getBoundingClientRect();
  const out: Box[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
    for (const m of t.data.matchAll(/\S+/g)) {
      range.setStart(t, m.index!);
      range.setEnd(t, m.index! + m[0].length);
      for (const r of range.getClientRects()) {
        if (!r.width || !r.height) continue;
        out.push({ x: el.x + (r.left - origin.left) / zoom, y: el.y + (r.top - origin.top) / zoom, width: r.width / zoom, height: r.height / zoom });
      }
    }
  }
  return out;
}

/** Stroke points with gaps filled in, so a fast swipe can't skip a short word. */
function densify(pts: Point[], step = 3): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    out.push(a);
    const b = pts[i + 1];
    if (!b) break;
    const n = Math.floor(Math.hypot(b.x - a.x, b.y - a.y) / step);
    for (let k = 1; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}

/** Groups word boxes into lines (words whose vertical centres are close). */
function lines(words: Box[]): Box[][] {
  const rows: Box[][] = [];
  for (const w of [...words].sort((a, b) => a.y + a.height / 2 - (b.y + b.height / 2) || a.x - b.x)) {
    const row = rows.find((r) => Math.abs(r[0].y + r[0].height / 2 - (w.y + w.height / 2)) < r[0].height / 2);
    if (row) row.push(w);
    else rows.push([w]);
  }
  return rows;
}

/**
 * Returns the neat replacement bars for a highlight stroke, or null to keep the
 * stroke as drawn (it didn't touch any upright text).
 */
export function snapHighlight(stroke: FreedrawElement, els: GlyphElement[], zoom: number, measure = wordBoxes): FreedrawElement[] | null {
  const b = elementBounds(stroke);
  const pad = stroke.strokeWidth / 2;
  const area = { x: b.x - pad, y: b.y - pad, width: b.width + pad * 2, height: b.height + pad * 2 };
  const texts = els.filter((e): e is TextElement => e.type === 'text' && !e.angle && boxesIntersect(elementBounds(e), area));
  if (!texts.length) return null;
  const pts = densify(worldPoints(stroke));
  const rows = texts.flatMap((t) => lines(measure(t, zoom)));
  const mid = (r: Box[]) => r.reduce((s, w) => s + w.y + w.height / 2, 0) / r.length;
  // Each point of the swipe belongs to the one line it is closest to, so a
  // swipe that wobbles near the next line doesn't also mark that line.
  const hits = new Map<Box[], Set<Box>>();
  for (const p of pts) {
    let best: Box[] | null = null;
    let bestD = Infinity;
    for (const r of rows) {
      const h = r[0].height;
      const d = Math.abs(p.y - mid(r));
      if (d <= h / 2 + Math.min(pad, h * 0.3) && d < bestD) {
        best = r;
        bestD = d;
      }
    }
    if (!best) continue;
    const w = best.find((w) => p.x >= w.x && p.x <= w.x + w.width);
    if (!w) continue;
    if (!hits.has(best)) hits.set(best, new Set());
    hits.get(best)!.add(w);
  }
  const bars: FreedrawElement[] = [];
  for (const [, set] of hits) {
    const hit = [...set];
    const left = Math.min(...hit.map((w) => w.x));
    const right = Math.max(...hit.map((w) => w.x + w.width));
    const h = Math.max(...hit.map((w) => w.height));
    const cy = hit.reduce((s, w) => s + w.y + w.height / 2, 0) / hit.length;
    const thick = h * 0.92;
    // Round caps add half the thickness at each end; inset so the bar hugs the words.
    const inset = Math.max(0, thick / 2 - Math.min(3, thick * 0.12));
    const x0 = Math.min(left + inset, (left + right) / 2);
    const x1 = Math.max(right - inset, x0);
    bars.push(withWorldPoints({ ...stroke, id: bars.length ? newId() : stroke.id, strokeWidth: thick }, [
      { x: x0, y: cy },
      { x: x1, y: cy },
    ]));
  }
  return bars.length ? bars : null;
}
