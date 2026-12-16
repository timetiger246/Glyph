/**
 * Bridges the rich-text model and the DOM.
 *
 * DOM layout (canonical form):
 *   <div.g-text>                      the text box (contenteditable while editing)
 *     <div.gp data-align="center">    one per paragraph
 *       <span data-m='{"va":"sub"}'>  one per run, marks encoded as JSON
 *         text node | <br> (empty paragraph placeholder)
 *
 * The same rendering is used for display, editing and PNG export, so what you
 * see while editing is exactly what gets saved and exported.
 */
import { cssColor } from '../core/colors';
import { FRAC_CHAR, cleanMarks, fracText, normalizeDoc, withoutFrac, type Align, type Marks, type Paragraph, type Pos, type Range, type RichDoc, type Run } from './model';

const PARA_CLASS = 'gp';
const rendered = new WeakMap<HTMLElement, Paragraph>();

export function applyRunStyle(span: HTMLElement, m: Marks) {
  const s = span.style;
  if (m.b) s.fontWeight = '700';
  if (m.i) s.fontStyle = 'italic';
  const deco = [m.u && 'underline', m.s && 'line-through'].filter(Boolean).join(' ');
  if (deco) s.textDecorationLine = deco;
  if (m.code) span.classList.add('m-code');
  if (m.color) s.color = cssColor(m.color);
  if (m.va) {
    span.classList.add(m.va === 'sub' ? 'm-sub' : 'm-sup');
    if (m.size) s.fontSize = `${Math.round(m.size * 0.7 * 100) / 100}px`;
  } else if (m.size) s.fontSize = `${m.size}px`;
}

const FRAC_CSS = `
:host { display: inline-block; vertical-align: middle; text-indent: 0; margin: 0 0.15em; }
.f { display: inline-flex; flex-direction: column; align-items: stretch; text-align: center; font-size: 0.88em; line-height: 1.2; padding: 0.1em 0.14em; }
.n { padding: 0 0.12em 0.04em; white-space: pre; }
.d { padding: 0.06em 0.12em 0; border-top: max(1px, 0.075em) solid currentColor; white-space: pre; }
.n:empty, .d:empty { min-width: 0.8em; min-height: 1.1em; }
.n:empty { box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 30%, transparent); border-radius: 2px; margin-bottom: 0.08em; }
.d:empty::after { content: ''; display: block; height: 1.1em; box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 30%, transparent); border-radius: 2px; margin-top: 0.08em; }
.m-sub, .m-sup { font-size: 0.7em; line-height: 0; }
.m-sub { vertical-align: -0.28em; }
.m-sup { vertical-align: 0.52em; }
.m-code { font-family: ui-monospace, monospace; font-size: 0.92em; }
`;

function renderInline(runs: Run[], into: HTMLElement) {
  for (const r of runs) {
    const s = document.createElement('span');
    applyRunStyle(s, r.marks);
    s.textContent = r.text;
    into.appendChild(s);
  }
}

/**
 * A fraction is one placeholder character in the editable text, drawn as a
 * stacked fraction in a shadow root. The shadow content is invisible to
 * selection maths (Range.toString), so caret positions stay one per fraction.
 */
function renderFrac(span: HTMLSpanElement, r: Run) {
  const f = r.marks.frac!;
  span.classList.add('m-frac');
  span.contentEditable = 'false';
  span.textContent = FRAC_CHAR;
  span.setAttribute('aria-label', fracText(f));
  const root = span.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = FRAC_CSS;
  const box = document.createElement('span');
  box.className = 'f';
  const n = document.createElement('span');
  n.className = 'n';
  const d = document.createElement('span');
  d.className = 'd';
  renderInline(f.n, n);
  renderInline(f.d, d);
  box.append(n, d);
  root.append(style, box);
}

function renderRun(r: Run): HTMLSpanElement {
  const span = document.createElement('span');
  const marks = cleanMarks(r.marks);
  if (marks.frac && r.text === FRAC_CHAR) {
    span.dataset.m = JSON.stringify(marks);
    applyRunStyle(span, withoutFrac(marks));
    renderFrac(span, { text: r.text, marks });
    return span;
  }
  if (Object.keys(marks).length) {
    span.dataset.m = JSON.stringify(marks);
    applyRunStyle(span, marks);
  }
  if (r.text) span.textContent = r.text;
  else span.appendChild(document.createElement('br'));
  return span;
}

function renderParagraph(p: Paragraph): HTMLDivElement {
  const div = document.createElement('div');
  div.className = PARA_CLASS;
  if (p.align && p.align !== 'left') div.dataset.align = p.align;
  const runs = p.runs.filter((r) => r.text);
  if (runs.length === 0) div.appendChild(renderRun(p.runs[0] ?? { text: '', marks: {} }));
  else for (const r of runs) div.appendChild(renderRun(r));
  rendered.set(div, p);
  return div;
}

/**
 * Renders a document into a container, reusing paragraph nodes whose model
 * object is unchanged (keeps spellcheck/caret stable while typing).
 */
export function renderDoc(container: HTMLElement, doc: RichDoc) {
  const existing = Array.from(container.childNodes);
  const ps = doc.paragraphs;
  for (let i = 0; i < ps.length; i++) {
    const node = existing[i];
    if (node instanceof HTMLElement && rendered.get(node) === ps[i] && node.classList.contains(PARA_CLASS)) continue;
    const div = renderParagraph(ps[i]);
    if (node) container.replaceChild(div, node);
    else container.appendChild(div);
  }
  for (let i = ps.length; i < existing.length; i++) existing[i].remove();
}

function marksOf(node: Node, stop: Node): Marks {
  for (let n: Node | null = node.parentNode; n && n !== stop; n = n.parentNode) {
    if (n instanceof HTMLElement && n.dataset.m) {
      try {
        return cleanMarks(JSON.parse(n.dataset.m) as Marks);
      } catch {
        return {};
      }
    }
  }
  return {};
}

function paragraphFromNode(node: Node): Paragraph {
  const runs: Run[] = [];
  let align: Align | undefined;
  if (node instanceof HTMLElement) {
    const a = node.dataset.align;
    if (a === 'center' || a === 'right') align = a;
  }
  if (node.nodeType === 3) {
    runs.push({ text: node.textContent ?? '', marks: {} });
  } else {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      const text = (t.textContent ?? '').replace(/\n/g, '');
      runs.push({ text, marks: marksOf(t, node) });
    }
    // Keep the marks of an empty formatted paragraph (<span data-m><br></span>).
    if (!runs.some((r) => r.text) && node instanceof HTMLElement) {
      const span = node.querySelector<HTMLElement>('[data-m]');
      if (span?.dataset.m) {
        try {
          runs.unshift({ text: '', marks: cleanMarks(JSON.parse(span.dataset.m) as Marks) });
        } catch {
          /* ignore malformed marks */
        }
      }
    }
  }
  return { align, runs };
}

/** Reads the model back from (possibly browser-modified) DOM. */
export function domToDoc(container: HTMLElement): RichDoc {
  const paragraphs: Paragraph[] = [];
  let stray: Node[] = [];
  const flushStray = () => {
    if (!stray.length) return;
    const runs = stray.flatMap((n) => paragraphFromNode(n).runs);
    paragraphs.push({ runs });
    stray = [];
  };
  for (const child of Array.from(container.childNodes)) {
    const isBlock = child instanceof HTMLElement && (child.classList.contains(PARA_CLASS) || child.tagName === 'DIV' || child.tagName === 'P');
    if (isBlock) {
      flushStray();
      paragraphs.push(paragraphFromNode(child));
    } else if (child instanceof HTMLBRElement) {
      flushStray();
    } else stray.push(child);
  }
  flushStray();
  return normalizeDoc({ paragraphs });
}

/** True if the DOM is in canonical form (no browser-inserted wrappers, fonts, stray text...). */
export function isCanonical(container: HTMLElement): boolean {
  for (const p of Array.from(container.childNodes)) {
    if (!(p instanceof HTMLDivElement) || !p.classList.contains(PARA_CLASS)) return false;
    if (p.childNodes.length === 0) return false;
    for (const s of Array.from(p.childNodes)) {
      if (!(s instanceof HTMLSpanElement)) return false;
      if (s.childNodes.length !== 1) return false;
      const c = s.firstChild!;
      if (c.nodeType === 3) {
        if (!c.textContent) return false;
      } else if (!(c instanceof HTMLBRElement) || p.childNodes.length !== 1) return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Selection mapping
// ---------------------------------------------------------------------------

function paragraphIndexOf(container: HTMLElement, node: Node): { index: number; para: Node } | null {
  let n: Node | null = node;
  while (n && n.parentNode !== container) n = n.parentNode;
  if (!n) return null;
  return { index: Array.prototype.indexOf.call(container.childNodes, n), para: n };
}

export function domPointToPos(container: HTMLElement, node: Node, offset: number): Pos | null {
  if (node === container) {
    const count = container.childNodes.length;
    if (offset >= count) {
      const last = container.lastChild;
      return last ? { p: count - 1, o: (last.textContent ?? '').length } : { p: 0, o: 0 };
    }
    return { p: offset, o: 0 };
  }
  if (!container.contains(node)) return null;
  const info = paragraphIndexOf(container, node);
  if (!info) return null;
  const r = document.createRange();
  r.setStart(info.para, 0);
  try {
    r.setEnd(node, offset);
  } catch {
    return { p: info.index, o: 0 };
  }
  return { p: info.index, o: r.toString().length };
}

export function readSelection(container: HTMLElement): Range | null {
  const sel = container.ownerDocument.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.anchorNode || !sel.focusNode) return null;
  if (!container.contains(sel.anchorNode) || !container.contains(sel.focusNode)) return null;
  const a = domPointToPos(container, sel.anchorNode, sel.anchorOffset);
  const f = domPointToPos(container, sel.focusNode, sel.focusOffset);
  if (!a || !f) return null;
  // Keep direction: start = anchor, end = focus (callers order it when needed).
  return { start: a, end: f };
}

export function posToDomPoint(container: HTMLElement, pos: Pos): { node: Node; offset: number } {
  const para = container.childNodes[Math.min(pos.p, container.childNodes.length - 1)];
  if (!para) return { node: container, offset: 0 };
  const walker = document.createTreeWalker(para, NodeFilter.SHOW_TEXT);
  let acc = 0;
  let last: Text | null = null;
  let after: { node: Node; offset: number } | null = null;
  for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
    const host = t.parentElement;
    if (host?.classList.contains('m-frac') && host.parentNode) {
      // Never put the caret inside a fraction (it isn't editable): use the gap beside it.
      const i = Array.prototype.indexOf.call(host.parentNode.childNodes, host);
      if (pos.o <= acc) return { node: host.parentNode, offset: i };
      if (pos.o <= acc + 1) return { node: host.parentNode, offset: i + 1 };
      acc += 1;
      last = null;
      after = { node: host.parentNode, offset: i + 1 };
      continue;
    }
    const len = t.data.length;
    // Prefer the end of the previous run at boundaries, so typed text inherits the
    // formatting of the character before the caret.
    if (pos.o <= acc + len) return { node: t, offset: Math.max(0, pos.o - acc) };
    acc += len;
    last = t;
  }
  if (last) return { node: last, offset: last.data.length };
  if (after) return after;
  const span = para.firstChild ?? para;
  return { node: span, offset: 0 };
}

export function writeSelection(container: HTMLElement, range: Range) {
  const sel = container.ownerDocument.getSelection();
  if (!sel) return;
  const a = posToDomPoint(container, range.start);
  const f = posToDomPoint(container, range.end);
  try {
    sel.setBaseAndExtent(a.node, a.offset, f.node, f.offset);
  } catch {
    /* node vanished; ignore */
  }
}

export function staticRangeToRange(container: HTMLElement, r: StaticRange): Range | null {
  const s = domPointToPos(container, r.startContainer, r.startOffset);
  const e = domPointToPos(container, r.endContainer, r.endOffset);
  return s && e ? { start: s, end: e } : null;
}
