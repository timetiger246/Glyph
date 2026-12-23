import { emptyDoc, type RichDoc } from '../richtext/model';
import { boundsOfPoints } from './geometry';
import type { GlyphElement, ImageElement, LinearElement, FreedrawElement, Point, StyleDefaults, TextElement } from './types';

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID().slice(0, 13).replace('-', '');
  return Math.random().toString(36).slice(2, 14);
}

export const DEFAULT_STYLE: StyleDefaults = {
  strokeColor: 'ink',
  fillColor: 'blue',
  fillStyle: 'none',
  strokeWidth: 2,
  strokeStyle: 'solid',
  roundness: 'round',
  fontSize: 20,
  fontFamily: 'sans',
  textColor: 'ink',
  opacity: 1,
};

export const LINE_HEIGHT = 1.4;

export function createText(at: Point, style: StyleDefaults, doc: RichDoc = emptyDoc(), extra: Partial<TextElement> = {}): TextElement {
  return {
    id: newId(),
    type: 'text',
    x: at.x,
    y: at.y,
    width: 1,
    height: style.fontSize * LINE_HEIGHT,
    angle: 0,
    opacity: style.opacity,
    doc,
    fontSize: style.fontSize,
    fontFamily: style.fontFamily,
    color: style.textColor,
    widthMode: 'auto',
    ...extra,
  };
}

export function createImage(at: Point, src: string, width: number, height: number, opacity = 1): ImageElement {
  return {
    id: newId(),
    type: 'image',
    x: at.x,
    y: at.y,
    width,
    height,
    angle: 0,
    opacity,
    src,
  };
}

/** Fits a pasted image inside maxW x maxH world units without enlarging it. */
export function fitImageSize(width: number, height: number, maxW: number, maxH: number): { width: number; height: number } {
  const w = Math.max(width, 1);
  const h = Math.max(height, 1);
  const scale = Math.min(1, maxW / w, maxH / h);
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

export function createShape(type: 'rectangle' | 'ellipse', at: Point, style: StyleDefaults): GlyphElement {
  const base = {
    id: newId(),
    x: at.x,
    y: at.y,
    width: 0,
    height: 0,
    angle: 0,
    opacity: style.opacity,
    strokeColor: style.strokeColor,
    fillColor: style.fillColor,
    fillStyle: style.fillStyle,
    strokeWidth: style.strokeWidth,
    strokeStyle: style.strokeStyle,
  };
  return type === 'rectangle' ? { ...base, type, roundness: style.roundness } : { ...base, type };
}

export function createLinear(type: 'line' | 'arrow', at: Point, style: StyleDefaults): LinearElement {
  return {
    id: newId(),
    type,
    x: at.x,
    y: at.y,
    width: 0,
    height: 0,
    angle: 0,
    opacity: style.opacity,
    strokeColor: style.strokeColor,
    fillColor: style.fillColor,
    fillStyle: 'none',
    strokeWidth: style.strokeWidth,
    strokeStyle: style.strokeStyle,
    points: [{ x: 0, y: 0 }, { x: 0, y: 0 }],
    startArrow: false,
    endArrow: type === 'arrow',
  };
}

export function createFreedraw(at: Point, style: StyleDefaults): FreedrawElement {
  return {
    id: newId(),
    type: 'draw',
    x: at.x,
    y: at.y,
    width: 0,
    height: 0,
    angle: 0,
    opacity: style.opacity,
    strokeColor: style.strokeColor,
    fillColor: style.fillColor,
    fillStyle: 'none',
    strokeWidth: style.strokeWidth,
    strokeStyle: 'solid',
    points: [{ x: 0, y: 0 }],
  };
}

/** Sets points from world coordinates and re-normalises x/y/width/height. */
export function withWorldPoints<T extends LinearElement | FreedrawElement>(el: T, world: Point[]): T {
  const b = boundsOfPoints(world);
  return {
    ...el,
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    points: world.map((p) => ({ ...p, x: p.x - b.x, y: p.y - b.y })),
  };
}

export function worldPoints(el: LinearElement | FreedrawElement): Point[] {
  return el.points.map((p) => ({ ...p, x: el.x + p.x, y: el.y + p.y }));
}

export function duplicateElements(els: GlyphElement[], dx: number, dy: number): GlyphElement[] {
  return freshGroups(els.map((el) => ({ ...structuredClone(el), id: newId(), x: el.x + dx, y: el.y + dy })));
}

/** Gives copies their own group ids, so a duplicated group doesn't join the original. */
export function freshGroups<T extends GlyphElement>(els: T[]): T[] {
  const map = new Map<string, string>();
  return els.map((el) => {
    if (!el.groupId) return el;
    if (!map.has(el.groupId)) map.set(el.groupId, newId());
    return { ...el, groupId: map.get(el.groupId) };
  });
}

/** Adds every other member of any group touched by `ids`. Locked members stay out. */
export function withGroups(ids: string[], els: GlyphElement[]): string[] {
  const groups = new Set(els.filter((e) => e.groupId && ids.includes(e.id)).map((e) => e.groupId));
  if (!groups.size) return ids;
  const out = new Set(ids);
  for (const e of els) if (e.groupId && groups.has(e.groupId) && !e.locked) out.add(e.id);
  return [...out];
}

export function isLinear(el: GlyphElement): el is LinearElement {
  return el.type === 'line' || el.type === 'arrow';
}

export function hasStroke(el: GlyphElement): el is Exclude<GlyphElement, TextElement | ImageElement> {
  return el.type !== 'text' && el.type !== 'image';
}
