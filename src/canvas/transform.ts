/**
 * Pure geometry for moving, resizing and rotating elements.
 */
import { withWorldPoints, worldPoints } from '../core/elements';
import { center, rotatePoint, type Box } from '../core/geometry';
import type { GlyphElement, Point } from '../core/types';
import { scaleSizes } from '../richtext/model';

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export function moveElement(el: GlyphElement, dx: number, dy: number): GlyphElement {
  return { ...el, x: el.x + dx, y: el.y + dy };
}

/** Resizes one element by dragging a handle to world point p. */
export function resizeElement(orig: GlyphElement, handle: Handle, p: Point, keepAspect: boolean): GlyphElement {
  const c = center(orig);
  const q = rotatePoint(p, c, -orig.angle);
  const lx = q.x - orig.x;
  const ly = q.y - orig.y;
  const w = orig.width;
  const h = orig.height;
  let x0 = 0;
  let y0 = 0;
  let x1 = w;
  let y1 = h;
  if (handle.includes('e')) x1 = Math.max(lx, 1);
  if (handle.includes('w')) x0 = Math.min(lx, w - 1);
  if (handle.includes('s')) y1 = Math.max(ly, 1);
  if (handle.includes('n')) y0 = Math.min(ly, h - 1);
  let nw = x1 - x0;
  let nh = y1 - y0;
  const corner = handle.length === 2;
  const isText = orig.type === 'text';
  if ((keepAspect || isText || orig.type === 'image') && corner && w > 0 && h > 0) {
    const s = Math.max(nw / w, nh / h);
    nw = w * s;
    nh = h * s;
    if (handle.includes('w')) x0 = w - nw;
    if (handle.includes('n')) y0 = h - nh;
  }
  const localCenter = { x: orig.x + x0 + nw / 2, y: orig.y + y0 + nh / 2 };
  const nc = rotatePoint(localCenter, c, orig.angle);
  const box = { x: nc.x - nw / 2, y: nc.y - nh / 2, width: nw, height: nh };

  if (orig.type === 'text') {
    if (corner) {
      const s = nw / Math.max(w, 1);
      return {
        ...orig,
        x: box.x,
        y: box.y,
        fontSize: Math.max(4, Math.round(orig.fontSize * s * 10) / 10),
        doc: scaleSizes(orig.doc, s),
        width: orig.widthMode === 'fixed' ? nw : orig.width * s,
        height: nh,
      };
    }
    // Side handles set a wrapping width; height follows the content.
    return { ...orig, x: box.x, y: handle === 'w' || handle === 'e' ? nc.y - h / 2 : orig.y, width: Math.max(nw, 20), widthMode: 'fixed' };
  }
  if (orig.type === 'draw' || orig.type === 'line' || orig.type === 'arrow') {
    const sx = w > 0 ? nw / w : 1;
    const sy = h > 0 ? nh / h : 1;
    return {
      ...orig,
      ...box,
      width: w > 0 ? nw : 0,
      height: h > 0 ? nh : 0,
      points: orig.points.map((pt) => ({ ...pt, x: pt.x * sx, y: pt.y * sy })),
    };
  }
  return { ...orig, ...box };
}

/** Uniformly scales a group of elements around an anchor point. */
export function scaleElement(orig: GlyphElement, anchor: Point, s: number): GlyphElement {
  const c = center(orig);
  const nc = { x: anchor.x + (c.x - anchor.x) * s, y: anchor.y + (c.y - anchor.y) * s };
  const nw = orig.width * s;
  const nh = orig.height * s;
  const base = { ...orig, x: nc.x - nw / 2, y: nc.y - nh / 2, width: nw, height: nh };
  if (orig.type === 'text') {
    return { ...(base as typeof orig), fontSize: Math.max(4, Math.round(orig.fontSize * s * 10) / 10), doc: scaleSizes(orig.doc, s) };
  }
  if (orig.type === 'draw' || orig.type === 'line' || orig.type === 'arrow') {
    return { ...(base as typeof orig), points: orig.points.map((pt) => ({ ...pt, x: pt.x * s, y: pt.y * s })) };
  }
  return base;
}

/** Computes the uniform scale for a group handle drag. */
export function groupScale(bounds: Box, handle: Handle, p: Point): { anchor: Point; s: number } {
  const anchor = {
    x: handle.includes('w') ? bounds.x + bounds.width : bounds.x,
    y: handle.includes('n') ? bounds.y + bounds.height : bounds.y,
  };
  const sx = Math.abs(p.x - anchor.x) / Math.max(bounds.width, 1);
  const sy = Math.abs(p.y - anchor.y) / Math.max(bounds.height, 1);
  const s = Math.max(0.05, Math.max(sx, sy));
  return { anchor, s };
}

/** Rotates an element around a pivot by delta radians. Lines bake rotation into points. */
export function rotateElement(orig: GlyphElement, pivot: Point, delta: number): GlyphElement {
  if (orig.type === 'line' || orig.type === 'arrow') {
    const pts = worldPoints(orig).map((pt) => rotatePoint(pt, pivot, delta));
    return withWorldPoints(orig, pts);
  }
  const c = center(orig);
  const nc = rotatePoint(c, pivot, delta);
  return { ...orig, x: nc.x - orig.width / 2, y: nc.y - orig.height / 2, angle: orig.angle + delta };
}
