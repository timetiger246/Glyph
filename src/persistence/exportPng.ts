/**
 * PNG export.
 *
 * Shapes are drawn from the same SVG path data used on screen (Path2D).
 * Rich text is laid out by the browser in an off-screen copy of the text box
 * (identical CSS), then each text fragment is painted at the exact position
 * the browser chose, so sub/superscripts, wrapping and mixed fonts match.
 */
import { cssColor, paletteCssVars, resolveColor, type Theme } from '../core/colors';
import { commonBounds } from '../core/geometry';
import { HIGHLIGHT_ALPHA, dashArray, shapePaths } from '../core/shapes';
import type { GlyphElement, TextElement } from '../core/types';
import { renderDoc } from '../richtext/dom';
import { FONT_CLASS } from '../canvas/ElementView';

export const BACKGROUND: Record<Theme, string> = { light: '#fbfbfa', dark: '#141416' };

export interface ExportOptions {
  scale: number;
  background: boolean;
  theme: Theme;
  padding?: number;
}

function paintText(ctx: CanvasRenderingContext2D, el: TextElement, theme: Theme) {
  const host = document.createElement('div');
  host.className = 'g-export-host';
  host.setAttribute('style', `${paletteCssVars(theme)}position:fixed;left:-100000px;top:0;visibility:hidden;`);
  const box = document.createElement('div');
  box.className = `g-text ${FONT_CLASS[el.fontFamily]}${el.widthMode === 'fixed' ? ' fixed' : ''}`;
  box.style.position = 'relative';
  box.style.fontSize = `${el.fontSize}px`;
  box.style.color = cssColor(el.color);
  if (el.widthMode === 'fixed') box.style.width = `${el.width}px`;
  host.appendChild(box);
  document.body.appendChild(host);
  try {
    renderDoc(box, el.doc);
    const origin = box.getBoundingClientRect();
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const parent = node.parentElement!;
      const cs = getComputedStyle(parent);
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      ctx.fillStyle = cs.color;
      ctx.textBaseline = 'alphabetic';
      const fontPx = parseFloat(cs.fontSize);
      const deco = cs.textDecorationLine;
      const text = node.data;
      // Paint word-sized pieces; fall back to single characters if a piece wraps.
      const pieces = text.match(/\s+|[^\s]+/g) ?? [];
      let offset = 0;
      for (const piece of pieces) {
        const start = offset;
        offset += piece.length;
        const paint = (s: number, e: number) => {
          range.setStart(node, s);
          range.setEnd(node, e);
          const rects = range.getClientRects();
          if (rects.length !== 1) return false;
          const r = rects[0];
          const str = text.slice(s, e);
          const m = ctx.measureText(str);
          const ascent = m.fontBoundingBoxAscent ?? fontPx * 0.8;
          const descent = m.fontBoundingBoxDescent ?? fontPx * 0.2;
          const contentH = ascent + descent;
          const x = r.left - origin.left;
          // Centre the font's content box in the rect the browser produced.
          const y = r.top - origin.top + (r.height - contentH) / 2 + ascent;
          if (str.trim()) ctx.fillText(str, x, y);
          if (deco && deco !== 'none') {
            const t = Math.max(1, fontPx / 15);
            if (deco.includes('underline')) ctx.fillRect(x, y + fontPx * 0.12, r.width, t);
            if (deco.includes('line-through')) ctx.fillRect(x, y - fontPx * 0.3, r.width, t);
          }
          return true;
        };
        if (!paint(start, offset)) {
          for (let i = start; i < offset; i++) paint(i, i + 1);
        }
      }
    }
  } finally {
    host.remove();
  }
}

function paintShape(ctx: CanvasRenderingContext2D, el: Exclude<GlyphElement, TextElement>, theme: Theme) {
  const paths = shapePaths(el);
  if (!paths) return;
  const stroke = resolveColor(el.strokeColor, theme);
  const body = new Path2D(paths.body);
  if (paths.ink) {
    ctx.save();
    if (paths.highlight) {
      ctx.globalAlpha *= HIGHLIGHT_ALPHA;
      if (theme === 'light') ctx.globalCompositeOperation = 'multiply';
    }
    ctx.fillStyle = stroke;
    ctx.fill(body);
    ctx.restore();
    return;
  }
  if (paths.closed && el.fillStyle !== 'none') {
    ctx.save();
    ctx.globalAlpha *= el.fillStyle === 'tint' ? 0.16 : 1;
    ctx.fillStyle = resolveColor(el.fillColor, theme);
    ctx.fill(body);
    ctx.restore();
  }
  ctx.strokeStyle = stroke;
  ctx.lineWidth = el.strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const dash = dashArray(el.strokeStyle, el.strokeWidth);
  ctx.setLineDash(dash ? dash.split(' ').map(Number) : []);
  ctx.stroke(body);
  ctx.setLineDash([]);
  for (const d of paths.extras) ctx.stroke(new Path2D(d));
}

export async function renderElementsToCanvas(els: GlyphElement[], opts: ExportOptions): Promise<HTMLCanvasElement> {
  await document.fonts?.ready;
  const pad = opts.padding ?? 32;
  const b = commonBounds(els) ?? { x: 0, y: 0, width: 1, height: 1 };
  // Stroke widths extend beyond geometric bounds.
  const extra = Math.max(0, ...els.map((e) => ('strokeWidth' in e ? e.strokeWidth : 0)));
  const w = b.width + (pad + extra) * 2;
  const h = b.height + (pad + extra) * 2;
  const maxSide = 16384;
  const scale = Math.min(opts.scale, maxSide / w, maxSide / h);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w * scale));
  canvas.height = Math.max(1, Math.ceil(h * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  if (opts.background) {
    ctx.fillStyle = BACKGROUND[opts.theme];
    ctx.fillRect(0, 0, w, h);
  }
  ctx.translate(-b.x + pad + extra, -b.y + pad + extra);
  for (const el of els) {
    ctx.save();
    ctx.globalAlpha = el.opacity;
    ctx.translate(el.x + el.width / 2, el.y + el.height / 2);
    if (el.angle) ctx.rotate(el.angle);
    ctx.translate(-el.width / 2, -el.height / 2);
    if (el.type === 'text') paintText(ctx, el, opts.theme);
    else paintShape(ctx, el, opts.theme);
    ctx.restore();
  }
  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png'));
}
