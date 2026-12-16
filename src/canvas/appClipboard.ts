/**
 * Canvas-level clipboard (when no text box is being edited).
 *
 *  - Copying Glyph objects writes: a JSON payload (for Glyph), readable HTML
 *    of any text (keeps sub/superscripts in Docs/Word), and plain text.
 *  - Pasting Glyph objects duplicates them.
 *  - Pasting external text/HTML creates a new rich text box.
 */
import { addTextElement, deleteSelected, insertElements, viewportCenterWorld } from '../core/actions';
import { LINE_HEIGHT, freshGroups, newId } from '../core/elements';
import { commonBounds } from '../core/geometry';
import { getState, selectedElements, toast } from '../core/store';
import type { GlyphElement, Point, TextElement } from '../core/types';
import { validateElements } from '../persistence/serialize';
import { parseClipboard } from '../richtext/clipboard';
import { docToHtml, escapeHtml } from '../richtext/html';
import { docPlainText } from '../richtext/model';
import { smartWrap } from './smartWrap';

const ELEMENTS_ATTR = 'data-glyph-elements';
const MIME = 'web application/x-glyph+json';

interface Payload {
  type: 'glyph/clipboard';
  elements: GlyphElement[];
}

let memory: { payload: Payload; plain: string } | null = null;
/** Last pointer position over the canvas in world coordinates (for paste placement). */
let pointerWorld: Point | null = null;

export function setPointerWorld(p: Point | null) {
  pointerWorld = p;
}

function payloadFor(els: GlyphElement[]): Payload {
  return { type: 'glyph/clipboard', elements: structuredClone(els) };
}

function plainFor(els: GlyphElement[]): string {
  const texts = els.filter((e): e is TextElement => e.type === 'text');
  if (texts.length) return texts.map((t) => docPlainText(t.doc)).join('\n\n');
  return JSON.stringify(payloadFor(els));
}

function htmlFor(els: GlyphElement[], payload: Payload): string {
  const texts = els.filter((e): e is TextElement => e.type === 'text');
  const body = texts.map((t) => docToHtml(t.doc, { theme: 'light', embed: false })).join('');
  return `<div ${ELEMENTS_ATTR}="${escapeHtml(encodeURIComponent(JSON.stringify(payload)))}">${body}</div>`;
}

export function copySelection(e: ClipboardEvent, cut = false): boolean {
  const els = selectedElements();
  if (!els.length) return false;
  const payload = payloadFor(els);
  const plain = plainFor(els);
  memory = { payload, plain };
  e.clipboardData?.setData('text/plain', plain);
  e.clipboardData?.setData('text/html', htmlFor(els, payload));
  try {
    e.clipboardData?.setData(MIME, JSON.stringify(payload));
  } catch {
    /* custom types are optional */
  }
  e.preventDefault();
  if (cut) deleteSelected();
  return true;
}

function readPayload(html: string, text: string, custom: string): Payload | null {
  const tryParse = (s: string) => {
    try {
      const p = JSON.parse(s);
      if (p?.type === 'glyph/clipboard' && Array.isArray(p.elements)) return p as Payload;
    } catch {
      /* not ours */
    }
    return null;
  };
  if (custom) {
    const p = tryParse(custom);
    if (p) return p;
  }
  const m = new RegExp(`${ELEMENTS_ATTR}="([^"]+)"`).exec(html);
  if (m) {
    const raw = m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const p = tryParse(decodeURIComponent(raw));
    if (p) return p;
  }
  if (text.startsWith('{"type":"glyph/clipboard"')) return tryParse(text);
  if (memory && text && text === memory.plain && !html) return memory.payload;
  return null;
}

function pastePoint(): Point {
  const s = getState();
  if (s.caret) return s.caret;
  return pointerWorld ?? viewportCenterWorld();
}

function pasteElements(payload: Payload) {
  const els = validateElements(payload.elements);
  if (!els.length) return;
  const b = commonBounds(els)!;
  const at = pastePoint();
  // Paste centred on the pointer (or the click-to-type point).
  const dx = at.x - (b.x + b.width / 2);
  const dy = at.y - (b.y + b.height / 2);
  const copies = freshGroups(els.map((el) => ({ ...el, id: newId(), x: el.x + dx, y: el.y + dy })));
  insertElements(copies);
}

export function pasteExternal(html: string, text: string) {
  const s = getState();
  const doc = parseClipboard({ html, text }, { baseSize: s.style.fontSize });
  if (!doc) return false;
  const at = pastePoint();
  const lineH = s.style.fontSize * LINE_HEIGHT;
  const origin = s.caret ? { x: at.x, y: at.y - lineH / 2 } : at;
  // Pasted text is an annotation: handwriting-style font and smart wrapping.
  const fontFamily = 'hand' as const;
  const screenW = (document.querySelector('.g-canvas')?.clientWidth ?? window.innerWidth) / s.viewport.zoom;
  const wrap = smartWrap(doc, s.style.fontSize, fontFamily, screenW);
  addTextElement(origin, doc, { fontFamily, ...wrap });
  return true;
}

export function handleCanvasPaste(e: ClipboardEvent) {
  const cd = e.clipboardData;
  if (!cd) return;
  e.preventDefault();
  const html = cd.getData('text/html');
  const text = cd.getData('text/plain');
  let custom = '';
  try {
    custom = cd.getData(MIME);
  } catch {
    /* ignore */
  }
  if (pasteData(html, text, custom)) return;
  if (cd.files?.length) toast('Images can’t be pasted yet. Paste text instead.');
}

function pasteData(html: string, text: string, custom = ''): boolean {
  const payload = readPayload(html, text, custom);
  if (payload) {
    pasteElements(payload);
    return true;
  }
  return pasteExternal(html, text);
}

/** Copy (or cut) the selection without a clipboard event, e.g. from the right-click menu. */
export async function copySelectionToClipboard(cut = false): Promise<void> {
  const els = selectedElements();
  if (!els.length) return;
  const payload = payloadFor(els);
  const plain = plainFor(els);
  memory = { payload, plain };
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob([plain], { type: 'text/plain' }),
        'text/html': new Blob([htmlFor(els, payload)], { type: 'text/html' }),
      }),
    ]);
  } catch {
    // Without clipboard permission the copy still works inside Glyph.
  }
  if (cut) deleteSelected();
}

/** Paste from the system clipboard without a paste event (right-click menu). */
export async function pasteFromClipboard(): Promise<void> {
  let html = '';
  let text = '';
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      if (!html && item.types.includes('text/html')) html = await (await item.getType('text/html')).text();
      if (!text && item.types.includes('text/plain')) text = await (await item.getType('text/plain')).text();
    }
  } catch {
    if (memory) return pasteElements(memory.payload);
    toast(`Your browser blocked reading the clipboard. Press ${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'}+V instead.`, 3500);
    return;
  }
  if (!pasteData(html, text)) toast('Nothing to paste.');
}
