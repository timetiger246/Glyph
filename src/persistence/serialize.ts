/**
 * Glyph project format (JSON).
 *
 * {
 *   "type": "glyph",
 *   "version": 1,
 *   "title": "...",
 *   "elements": [...],          // rich text is stored structurally, never flattened
 *   "appState": { "viewport": {...}, "grid": true, "theme": "light", "style": {...} }
 * }
 *
 * Loading validates every element and drops anything malformed instead of
 * failing the whole file.
 */
import type { Theme } from '../core/colors';
import { DEFAULT_STYLE } from '../core/elements';
import type { GlyphElement, Point, StyleDefaults, Viewport, Paper } from '../core/types';
import { cleanMarks, normalizeDoc, type Paragraph, type RichDoc, type Run } from '../richtext/model';

export const FORMAT_TYPE = 'glyph';
export const FORMAT_VERSION = 1;

export interface ProjectAppState {
  viewport: Viewport;
  grid: boolean;
  paper?: Paper;
  theme: Theme;
  style: StyleDefaults;
}

export interface Project {
  type: typeof FORMAT_TYPE;
  version: number;
  title: string;
  elements: GlyphElement[];
  appState: ProjectAppState;
}

/** Only inline raster images are accepted, never remote URLs or SVG. */
export const IMAGE_DATA_URL = /^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/i;

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const oneOf = <T extends string>(v: unknown, opts: readonly T[], d: T): T => (opts.includes(v as T) ? (v as T) : d);

function validPoints(v: unknown): Point[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((p) => p && typeof p === 'object')
    .map((p) => (typeof p.p === 'number' && p.p >= 0 && p.p <= 1 ? { x: num(p.x), y: num(p.y), p: p.p } : { x: num(p.x), y: num(p.y) }));
}

export function validateDoc(v: unknown): RichDoc {
  const ps = (v as { paragraphs?: unknown })?.paragraphs;
  if (!Array.isArray(ps)) return normalizeDoc({ paragraphs: [] });
  const paragraphs: Paragraph[] = ps.map((p) => {
    const runs: Run[] = Array.isArray(p?.runs)
      ? p.runs.map((r: { text?: unknown; marks?: unknown }) => ({
          text: str(r?.text),
          marks: cleanMarks((r?.marks ?? {}) as never),
        }))
      : [];
    return { align: oneOf(p?.align, ['left', 'center', 'right'] as const, 'left'), runs };
  });
  return normalizeDoc({ paragraphs });
}

export function validateElement(raw: unknown): GlyphElement | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const base = {
    id: str(r.id) || Math.random().toString(36).slice(2, 12),
    x: num(r.x),
    y: num(r.y),
    width: Math.max(0, num(r.width)),
    height: Math.max(0, num(r.height)),
    angle: num(r.angle),
    opacity: Math.min(1, Math.max(0.05, num(r.opacity, 1))),
    ...(r.locked === true ? { locked: true } : {}),
    ...(typeof r.groupId === 'string' && r.groupId ? { groupId: r.groupId } : {}),
  };
  const shape = {
    strokeColor: str(r.strokeColor, 'ink'),
    fillColor: str(r.fillColor, 'blue'),
    fillStyle: oneOf(r.fillStyle, ['none', 'tint', 'solid'] as const, 'none'),
    strokeWidth: Math.max(0.5, num(r.strokeWidth, 2)),
    strokeStyle: oneOf(r.strokeStyle, ['solid', 'dashed', 'dotted'] as const, 'solid'),
  };
  switch (r.type) {
    case 'text':
      return {
        ...base,
        type: 'text',
        doc: validateDoc(r.doc),
        fontSize: Math.max(1, num(r.fontSize, 20)),
        fontFamily: oneOf(r.fontFamily, ['hand', 'sans', 'serif', 'mono'] as const, 'sans'),
        color: str(r.color, 'ink'),
        widthMode: oneOf(r.widthMode, ['auto', 'fixed'] as const, 'auto'),
      };
    case 'image': {
      const src = str(r.src);
      if (!IMAGE_DATA_URL.test(src)) return null;
      return { ...base, type: 'image', src };
    }
    case 'rectangle':
      return { ...base, ...shape, type: 'rectangle', roundness: oneOf(r.roundness, ['sharp', 'round'] as const, 'round') };
    case 'ellipse':
      return { ...base, ...shape, type: 'ellipse' };
    case 'line':
    case 'arrow': {
      const points = validPoints(r.points);
      if (points.length < 2) return null;
      return { ...base, ...shape, type: r.type, points, startArrow: !!r.startArrow, endArrow: r.endArrow === undefined ? r.type === 'arrow' : !!r.endArrow };
    }
    case 'draw': {
      const points = validPoints(r.points);
      if (!points.length) return null;
      return { ...base, ...shape, type: 'draw', points, ...(r.highlight === true ? { highlight: true } : {}) };
    }
    default:
      return null;
  }
}

export function validateElements(raw: unknown): GlyphElement[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: GlyphElement[] = [];
  for (const r of raw) {
    const el = validateElement(r);
    if (!el) continue;
    if (seen.has(el.id)) el.id = `${el.id}-${out.length}`;
    seen.add(el.id);
    out.push(el);
  }
  return out;
}

/** `compact` drops the indentation: about a third smaller, for browser storage where space is tight. */
export function serializeProject(p: Omit<Project, 'type' | 'version'>, compact = false): string {
  const project: Project = { type: FORMAT_TYPE, version: FORMAT_VERSION, ...p };
  return compact ? JSON.stringify(project) : JSON.stringify(project, null, 2);
}

export class ProjectError extends Error {}

export function parseProject(json: string): Project {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new ProjectError('This file is not valid JSON.');
  }
  const r = raw as Record<string, unknown>;
  if (!r || r.type !== FORMAT_TYPE) throw new ProjectError('This is not a Glypha project file.');
  if (num(r.version, 1) > FORMAT_VERSION) throw new ProjectError('This project was made with a newer version of Glypha.');
  const as = (r.appState ?? {}) as Record<string, unknown>;
  const vp = (as.viewport ?? {}) as Record<string, unknown>;
  const style = { ...DEFAULT_STYLE, ...((as.style ?? {}) as Partial<StyleDefaults>) };
  return {
    type: FORMAT_TYPE,
    version: FORMAT_VERSION,
    title: str(r.title, 'Untitled'),
    elements: validateElements(r.elements),
    appState: {
      viewport: { x: num(vp.x), y: num(vp.y), zoom: Math.min(16, Math.max(0.05, num(vp.zoom, 1))) },
      grid: as.grid === undefined ? true : !!as.grid,
      paper: oneOf(as.paper, ['dots', 'lined', 'graph', 'cornell'] as const, 'dots'),
      theme: oneOf(as.theme, ['light', 'dark'] as const, 'light'),
      style,
    },
  };
}
