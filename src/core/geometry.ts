import { inkWidth } from './shapes';
import type { GlyphElement, Point, Viewport } from './types';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function rotatePoint(p: Point, c: Point, angle: number): Point {
  if (!angle) return p;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

export function center(b: Box): Point {
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

export function corners(el: Box & { angle: number }): Point[] {
  const c = center(el);
  return [
    { x: el.x, y: el.y },
    { x: el.x + el.width, y: el.y },
    { x: el.x + el.width, y: el.y + el.height },
    { x: el.x, y: el.y + el.height },
  ].map((p) => rotatePoint(p, c, el.angle));
}

/** Axis-aligned world bounds of an element (accounting for rotation). */
export function elementBounds(el: GlyphElement): Box {
  if (el.type === 'line' || el.type === 'arrow' || el.type === 'draw') {
    if (el.angle) return boundsOfPoints(el.points.map((p) => rotatePoint({ x: el.x + p.x, y: el.y + p.y }, center(el), el.angle)));
    return { x: el.x, y: el.y, width: el.width, height: el.height };
  }
  if (!el.angle) return { x: el.x, y: el.y, width: el.width, height: el.height };
  return boundsOfPoints(corners(el));
}

export function boundsOfPoints(pts: Point[]): Box {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (minX === Infinity) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function unionBounds(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  return boundsOfPoints(boxes.flatMap((b) => [{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y + b.height }]));
}

export function commonBounds(els: GlyphElement[]): Box | null {
  return unionBounds(els.map(elementBounds));
}

export function boxContains(outer: Box, inner: Box): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
}

export function boxesIntersect(a: Box, b: Box): boolean {
  return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}

export function screenToWorld(p: Point, v: Viewport): Point {
  return { x: (p.x - v.x) / v.zoom, y: (p.y - v.y) / v.zoom };
}

export function worldToScreen(p: Point, v: Viewport): Point {
  return { x: p.x * v.zoom + v.x, y: p.y * v.zoom + v.y };
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Converts a world point into the element's local, unrotated frame (relative to x,y). */
export function toLocal(el: GlyphElement, p: Point): Point {
  const q = rotatePoint(p, center(el), -el.angle);
  return { x: q.x - el.x, y: q.y - el.y };
}

/**
 * Hit-tests a world point. `tol` is in world units.
 * Unfilled shapes are only hit near their outline, so you can click inside an
 * empty frame to start typing a label.
 */
export function hitTest(el: GlyphElement, p: Point, tol: number): boolean {
  const l = toLocal(el, p);
  switch (el.type) {
    case 'text':
    case 'image':
      return l.x >= -tol && l.y >= -tol && l.x <= el.width + tol && l.y <= el.height + tol;
    case 'rectangle': {
      const t = tol + el.strokeWidth / 2;
      const inside = l.x >= -t && l.y >= -t && l.x <= el.width + t && l.y <= el.height + t;
      if (!inside) return false;
      if (el.fillStyle !== 'none') return true;
      return l.x <= t || l.y <= t || l.x >= el.width - t || l.y >= el.height - t;
    }
    case 'ellipse': {
      const rx = el.width / 2;
      const ry = el.height / 2;
      if (rx < 1 || ry < 1) return Math.abs(l.x - rx) <= tol + rx && Math.abs(l.y - ry) <= tol + ry;
      const nx = (l.x - rx) / rx;
      const ny = (l.y - ry) / ry;
      const d = Math.sqrt(nx * nx + ny * ny);
      const t = (tol + el.strokeWidth / 2) / Math.min(rx, ry);
      if (el.fillStyle !== 'none') return d <= 1 + t;
      return Math.abs(d - 1) <= t;
    }
    case 'line':
    case 'arrow':
    case 'draw': {
      const t = tol + (el.type === 'draw' ? inkWidth(el) / 2 : el.strokeWidth / 2);
      const pts = el.points;
      if (pts.length === 1) return Math.hypot(l.x - pts[0].x, l.y - pts[0].y) <= t;
      for (let i = 1; i < pts.length; i++) if (distToSegment(l, pts[i - 1], pts[i]) <= t) return true;
      return false;
    }
  }
}

export function snapAngle(dx: number, dy: number, stepDeg = 15): Point {
  const len = Math.hypot(dx, dy);
  const step = (stepDeg * Math.PI) / 180;
  const a = Math.round(Math.atan2(dy, dx) / step) * step;
  return { x: Math.cos(a) * len, y: Math.sin(a) * len };
}

export function normalizeAngle(a: number): number {
  const t = Math.PI * 2;
  return ((a % t) + t) % t;
}
