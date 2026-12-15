/**
 * Clipboard parsing: turns clipboard `text/html` / `text/plain` into a RichDoc.
 *
 * Safety: the HTML is parsed with DOMParser into an inert document (scripts do
 * not run, nothing is attached to the page) and only text + a whitelist of
 * formatting marks are extracted. No HTML from the clipboard is ever inserted
 * into the live DOM, so the result is sanitized by construction.
 *
 * Sources handled: browsers (Chrome/Firefox/Safari with inline computed
 * styles), Google Docs, Microsoft Word, Wikipedia (MathML + LaTeX alt text),
 * KaTeX / MathJax (AI chat apps), code editors (white-space: pre), PDFs
 * (usually plain text only) and Glyph itself.
 */
import { isMeaningfulColor, parseCssColor, toHex } from '../core/colors';
import { applyPatch, cleanMarks, docFromText, normalizeDoc, type Align, type Marks, type Paragraph, type RichDoc, type Run } from './model';
import { hasLatex, looksLikeMarkdown, markdownToDoc } from './markdown';
import { latexToDoc } from './science';

export interface ClipboardInput {
  html?: string | null;
  text?: string | null;
}

export interface ParseOptions {
  /** Base font size, used to size headings relative to body text. */
  baseSize?: number;
  /** Convert Markdown/LaTeX in plain text (AI chat copy buttons). Default true; false for "paste as plain text". */
  markup?: boolean;
}

const GLYPH_RICH_ATTR = 'data-glyph-rich';

const SKIP_TAGS = new Set([
  'script', 'style', 'head', 'title', 'meta', 'link', 'noscript', 'template', 'iframe', 'object', 'embed',
  'svg', 'canvas', 'video', 'audio', 'input', 'select', 'textarea', 'button', 'annotation', 'annotation-xml',
  'xml', 'map', 'source', 'track', 'picture',
]);

const BLOCK_TAGS = new Set([
  'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'section', 'article',
  'header', 'footer', 'main', 'nav', 'aside', 'figure', 'figcaption', 'address', 'table', 'thead', 'tbody',
  'tfoot', 'tr', 'dl', 'dt', 'dd', 'hr', 'details', 'summary', 'center', 'form', 'fieldset', 'body', 'html',
]);

interface Ctx {
  marks: Marks;
  pre: boolean;
  align?: Align;
  list?: { ordered: boolean; index: number; depth: number };
}

/** Accumulates paragraphs while walking the DOM. */
class Builder {
  paragraphs: Paragraph[] = [];
  cur: Run[] = [];
  curAlign: Align | undefined;
  pendingPrefix: string | null = null;
  /** True when the last emitted character was whitespace (for collapsing). */
  private lastSpace = true;
  /** A paragraph made only of &nbsp; is an intentional blank line (Word, Outlook). */
  private forced = false;

  private curText() {
    return this.cur.map((r) => r.text).join('');
  }

  text(raw: string, ctx: Ctx) {
    let s = raw.replace(/\uFEFF/g, '');
    if (s.includes('\u00A0')) this.forced = true;
    if (!ctx.pre) {
      s = s.replace(/[\t\n\r\f ]+/g, ' ');
      if (this.lastSpace) s = s.replace(/^ /, '');
      if (!s) return;
      s = s.replace(/\u00A0/g, ' ');
      this.push(s, ctx);
      this.lastSpace = / $/.test(s);
      return;
    }
    const lines = s.replace(/\r\n?/g, '\n').split('\n');
    lines.forEach((line, idx) => {
      if (idx > 0) this.lineBreak();
      if (line) this.push(line.replace(/\u00A0/g, ' '), ctx);
    });
    this.lastSpace = false;
  }

  private push(s: string, ctx: Ctx) {
    if (this.pendingPrefix !== null && this.curText() === '') {
      this.cur.push({ text: this.pendingPrefix, marks: {} });
      this.pendingPrefix = null;
    }
    if (ctx.align && ctx.align !== 'left') this.curAlign = ctx.align;
    this.cur.push({ text: s, marks: ctx.marks });
  }

  /** Inserts raw text that is not subject to whitespace collapsing (e.g. table tabs). */
  literal(s: string) {
    this.cur.push({ text: s, marks: {} });
    this.lastSpace = true;
  }

  hasContent() {
    return this.forced || this.curText().trim() !== '';
  }

  private finish() {
    // Trim trailing collapsible spaces.
    const runs = this.cur.map((r) => ({ ...r }));
    for (let i = runs.length - 1; i >= 0; i--) {
      const t = runs[i].text.replace(/ +$/, '');
      if (t === runs[i].text) break;
      runs[i].text = t;
      if (t) break;
    }
    this.paragraphs.push({ align: this.curAlign, runs });
    this.cur = [];
    this.curAlign = undefined;
    this.lastSpace = true;
    this.forced = false;
  }

  /** Paragraph boundary from a block element: only breaks if there is something to break. */
  boundary() {
    if (this.hasContent()) this.finish();
    else {
      this.cur = this.cur.filter((r) => r.text.trim() !== '');
      this.lastSpace = true;
    }
  }

  /** Hard line break (<br>, newline in pre): always starts a new paragraph. */
  lineBreak() {
    this.finish();
  }

  done(): RichDoc {
    if (this.hasContent()) this.finish();
    const ps = this.paragraphs;
    // Drop leading/trailing empty paragraphs.
    const isEmpty = (p: Paragraph) => p.runs.every((r) => r.text.trim() === '');
    let a = 0;
    let b = ps.length;
    while (a < b && isEmpty(ps[a])) a++;
    while (b > a && isEmpty(ps[b - 1])) b--;
    return normalizeDoc({ paragraphs: ps.slice(a, b) });
  }
}

// ---------------------------------------------------------------------------
// Style parsing
// ---------------------------------------------------------------------------

function parseStyle(style: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!style) return map;
  for (const decl of style.split(';')) {
    const idx = decl.indexOf(':');
    if (idx < 0) continue;
    const k = decl.slice(0, idx).trim().toLowerCase();
    const v = decl.slice(idx + 1).trim().toLowerCase().replace(/\s*!important$/, '');
    if (k) map.set(k, v);
  }
  return map;
}

function isHidden(el: Element, st: Map<string, string>): boolean {
  if (el.hasAttribute('hidden')) return true;
  if (st.get('display') === 'none') return true;
  if (st.get('visibility') === 'hidden') return true;
  if (el.getAttribute('aria-hidden') === 'true') return true;
  if (st.get('mso-hide') === 'all') return true;
  return false;
}

function marksFromElement(el: Element, st: Map<string, string>, inherited: Marks, opts: Required<ParseOptions>): Marks {
  const tag = el.localName.toLowerCase();
  const patch: Record<string, unknown> = {};
  switch (tag) {
    case 'b':
    case 'strong':
    case 'th':
    case 'dt':
      patch.b = true;
      break;
    case 'i':
    case 'em':
    case 'cite':
    case 'dfn':
    case 'var':
    case 'address':
      patch.i = true;
      break;
    case 'u':
    case 'ins':
      patch.u = true;
      break;
    case 's':
    case 'strike':
    case 'del':
      patch.s = true;
      break;
    case 'sub':
      patch.va = 'sub';
      break;
    case 'sup':
      patch.va = 'sup';
      break;
    case 'code':
    case 'kbd':
    case 'samp':
    case 'tt':
    case 'pre':
      patch.code = true;
      break;
    case 'h1':
      patch.b = true;
      patch.size = Math.round(opts.baseSize * 1.5);
      break;
    case 'h2':
      patch.b = true;
      patch.size = Math.round(opts.baseSize * 1.3);
      break;
    case 'h3':
      patch.b = true;
      patch.size = Math.round(opts.baseSize * 1.15);
      break;
    case 'h4':
    case 'h5':
    case 'h6':
      patch.b = true;
      break;
    case 'font': {
      const c = el.getAttribute('color');
      const rgba = c ? parseCssColor(c) : null;
      if (rgba && isMeaningfulColor(rgba)) patch.color = toHex(rgba);
      break;
    }
  }

  const fw = st.get('font-weight');
  if (fw) {
    const n = parseInt(fw, 10);
    if (fw === 'bold' || fw === 'bolder' || (!Number.isNaN(n) && n >= 600)) patch.b = true;
    else if (fw === 'normal' || fw === 'lighter' || (!Number.isNaN(n) && n < 600)) patch.b = null;
  }
  const fs = st.get('font-style');
  if (fs) {
    if (fs.startsWith('italic') || fs.startsWith('oblique')) patch.i = true;
    else if (fs === 'normal') patch.i = null;
  }
  const td = `${st.get('text-decoration') ?? ''} ${st.get('text-decoration-line') ?? ''}`;
  if (td.includes('underline')) patch.u = true;
  if (td.includes('line-through')) patch.s = true;
  const va = st.get('vertical-align');
  if (va) {
    if (va === 'sub') patch.va = 'sub';
    else if (va === 'super') patch.va = 'sup';
    else if (/^-\d/.test(va)) patch.va = 'sub'; // e.g. vertical-align: -0.25em
    else if (/^\d*\.?\d+(em|ex|px|pt|%)$/.test(va) && parseFloat(va) > 0) patch.va = 'sup';
  }
  const ff = st.get('font-family');
  if (ff && /mono|courier|consolas|menlo|monaco|source code/.test(ff)) patch.code = true;
  const color = st.get('color');
  if (color) {
    const rgba = parseCssColor(color);
    if (rgba) patch.color = isMeaningfulColor(rgba) ? toHex(rgba) : null;
  }
  return applyPatch(inherited, patch as never);
}

function alignFrom(el: Element, st: Map<string, string>): Align | undefined {
  const a = st.get('text-align') ?? el.getAttribute('align')?.toLowerCase();
  if (a === 'center') return 'center';
  if (a === 'right' || a === 'end') return 'right';
  if (a === 'left' || a === 'start' || a === 'justify') return 'left';
  return undefined;
}

// ---------------------------------------------------------------------------
// MathML
// ---------------------------------------------------------------------------

const SPACED_OPERATORS = new Set(['=', '+', '−', '-', '→', '⟶', '⇌', '←', '↔', '×', '≈', '≤', '≥', '<', '>', '±', '≠', '⇒', '≡', '∝']);

function walkMath(node: Node, b: Builder, ctx: Ctx, first = true): void {
  if (node.nodeType === 3) {
    const t = node.textContent ?? '';
    if (t.trim()) b.text(t.trim(), ctx);
    return;
  }
  if (node.nodeType !== 1) return;
  const el = node as Element;
  const tag = el.localName.toLowerCase();
  const kids = Array.from(el.children);
  const sub = (m: Marks): Ctx => ({ ...ctx, marks: cleanMarks({ ...m, va: 'sub' }) });
  const sup = (m: Marks): Ctx => ({ ...ctx, marks: cleanMarks({ ...m, va: 'sup' }) });
  switch (tag) {
    case 'annotation':
    case 'annotation-xml':
      return;
    case 'semantics':
      if (kids[0]) walkMath(kids[0], b, ctx, first);
      return;
    case 'msub':
      if (kids[0]) walkMath(kids[0], b, ctx, first);
      if (kids[1]) walkMath(kids[1], b, sub(ctx.marks), false);
      return;
    case 'msup':
      if (kids[0]) walkMath(kids[0], b, ctx, first);
      if (kids[1]) walkMath(kids[1], b, sup(ctx.marks), false);
      return;
    case 'msubsup':
      if (kids[0]) walkMath(kids[0], b, ctx, first);
      if (kids[1]) walkMath(kids[1], b, sub(ctx.marks), false);
      if (kids[2]) walkMath(kids[2], b, sup(ctx.marks), false);
      return;
    case 'mmultiscripts': {
      // base, then (sub, sup) pairs; <mprescripts/> pairs come before the base visually.
      const pre = kids.findIndex((k) => k.localName === 'mprescripts');
      const post = pre >= 0 ? kids.slice(1, pre) : kids.slice(1);
      const prePairs = pre >= 0 ? kids.slice(pre + 1) : [];
      for (let i = 0; i < prePairs.length; i += 2) {
        if (prePairs[i] && prePairs[i].localName !== 'none') walkMath(prePairs[i], b, sub(ctx.marks), false);
        if (prePairs[i + 1] && prePairs[i + 1].localName !== 'none') walkMath(prePairs[i + 1], b, sup(ctx.marks), false);
      }
      if (kids[0]) walkMath(kids[0], b, ctx, first);
      for (let i = 0; i < post.length; i += 2) {
        if (post[i] && post[i].localName !== 'none') walkMath(post[i], b, sub(ctx.marks), false);
        if (post[i + 1] && post[i + 1].localName !== 'none') walkMath(post[i + 1], b, sup(ctx.marks), false);
      }
      return;
    }
    case 'mfrac': {
      const wrap = (k: Element | undefined) => {
        if (!k) return;
        const long = (k.textContent ?? '').trim().length > 1 && k.children.length > 1;
        if (long) b.text('(', ctx);
        walkMath(k, b, ctx, false);
        if (long) b.text(')', ctx);
      };
      wrap(kids[0]);
      b.text('/', ctx);
      wrap(kids[1]);
      return;
    }
    case 'msqrt':
      b.text('√(', ctx);
      kids.forEach((k) => walkMath(k, b, ctx, false));
      b.text(')', ctx);
      return;
    case 'mroot':
      if (kids[1]) walkMath(kids[1], b, sup(ctx.marks), false);
      b.text('√(', ctx);
      if (kids[0]) walkMath(kids[0], b, ctx, false);
      b.text(')', ctx);
      return;
    case 'mover':
    case 'munder':
    case 'munderover':
      // Accents/limits: keep the base, show limits as scripts.
      if (kids[0]) walkMath(kids[0], b, ctx, first);
      if (tag !== 'mover' && kids[1]) walkMath(kids[1], b, sub(ctx.marks), false);
      if (tag === 'mover' && kids[1] && !/^[̀-ͯ^~¯→˙.]$/.test((kids[1].textContent ?? '').trim()))
        walkMath(kids[1], b, sup(ctx.marks), false);
      if (tag === 'munderover' && kids[2]) walkMath(kids[2], b, sup(ctx.marks), false);
      return;
    case 'mspace':
      b.text(' ', { ...ctx, pre: true });
      return;
    case 'mi': {
      const t = (el.textContent ?? '').trim();
      const variant = el.getAttribute('mathvariant');
      const italic = t.length === 1 && /[A-Za-zα-ωΑ-Ω]/.test(t) && variant !== 'normal';
      b.text(t, italic ? { ...ctx, marks: cleanMarks({ ...ctx.marks, i: true }) } : ctx);
      return;
    }
    case 'mo': {
      const t = (el.textContent ?? '').trim();
      const spaced = SPACED_OPERATORS.has(t) && !ctx.marks.va && !first;
      b.text(spaced ? ` ${t} ` : t, { ...ctx, pre: spaced });
      return;
    }
    case 'mn':
    case 'mtext':
    case 'ms': {
      const t = el.textContent ?? '';
      b.text(tag === 'mtext' ? t : t.trim(), { ...ctx, pre: tag === 'mtext' });
      return;
    }
    default:
      kids.forEach((k, idx) => walkMath(k, b, ctx, first && idx === 0));
  }
}

// ---------------------------------------------------------------------------
// HTML walking
// ---------------------------------------------------------------------------

function walk(node: Node, b: Builder, ctx: Ctx, opts: Required<ParseOptions>): void {
  if (node.nodeType === 3) {
    b.text(node.textContent ?? '', ctx);
    return;
  }
  if (node.nodeType !== 1) return; // comments, processing instructions
  const el = node as Element;
  const tag = el.localName.toLowerCase();
  if (SKIP_TAGS.has(tag)) return;
  const st = parseStyle(el.getAttribute('style'));
  const cls = (el.getAttribute('class') ?? '').toLowerCase();

  // Math containers first: they often hold hidden MathML alongside a visual rendering.
  if (cls.includes('mwe-math-element')) {
    const math = el.querySelector('math');
    if (math) return walkMath(math, b, ctx);
    const img = el.querySelector('img');
    const alt = img?.getAttribute('alt');
    if (alt) return appendDoc(b, latexToDoc(alt, ctx.marks), ctx);
    return;
  }
  if (/(^|\s)katex(\s|$)/.test(cls) || tag === 'mjx-container') {
    const math = el.querySelector('math');
    if (math) return walkMath(math, b, ctx);
  }
  if (tag === 'math') return walkMath(el, b, ctx);
  if (isHidden(el, st)) return;

  if (tag === 'img') {
    const alt = el.getAttribute('alt') ?? '';
    // Equation images (Wikipedia/MediaWiki, many LMSes) carry LaTeX in their alt text.
    if (/\\[a-z]+|[\^_]\{/.test(alt)) appendDoc(b, latexToDoc(alt, ctx.marks), ctx);
    return;
  }
  if (tag === 'br') {
    b.lineBreak();
    return;
  }

  const isBlock = BLOCK_TAGS.has(tag) || /^(block|flex|grid|list-item|table|table-row)$/.test(st.get('display') ?? '');
  const ws = st.get('white-space');
  const next: Ctx = {
    marks: marksFromElement(el, st, ctx.marks, opts),
    pre: tag === 'pre' || tag === 'xmp' || tag === 'listing' || (ws ? /^(pre|pre-wrap|pre-line|break-spaces)$/.test(ws) : ctx.pre),
    align: alignFrom(el, st) ?? ctx.align,
    list: ctx.list,
  };

  if (tag === 'ul' || tag === 'ol') {
    const start = parseInt(el.getAttribute('start') ?? '1', 10);
    next.list = { ordered: tag === 'ol', index: Number.isNaN(start) ? 1 : start, depth: (ctx.list?.depth ?? -1) + 1 };
  }
  if (tag === 'tr') {
    b.boundary();
    let first = true;
    for (const cell of Array.from(el.children)) {
      if (!first) b.literal('\t');
      first = false;
      walk(cell, b, next, opts);
    }
    b.boundary();
    return;
  }
  if (tag === 'td' || tag === 'th') {
    // Cell content stays on one line.
    for (const child of Array.from(el.childNodes)) walkInline(child, b, next, opts);
    return;
  }

  if (isBlock) b.boundary();
  if (tag === 'li' && ctx.list) {
    const indent = '    '.repeat(ctx.list.depth);
    const marker = ctx.list.ordered ? `${ctx.list.index++}. ` : '• ';
    b.pendingPrefix = indent + marker;
  }
  if (tag === 'hr') {
    b.boundary();
    return;
  }
  for (const child of Array.from(el.childNodes)) walk(child, b, next, opts);
  if (isBlock) b.boundary();
}

/** Walks a subtree treating block elements as inline (used inside table cells). */
function walkInline(node: Node, b: Builder, ctx: Ctx, opts: Required<ParseOptions>) {
  if (node.nodeType === 1) {
    const el = node as Element;
    const tag = el.localName.toLowerCase();
    if (tag === 'br') {
      b.text(' ', ctx);
      return;
    }
    if (BLOCK_TAGS.has(tag)) {
      const st = parseStyle(el.getAttribute('style'));
      if (isHidden(el, st) || SKIP_TAGS.has(tag)) return;
      const next = { ...ctx, marks: marksFromElement(el, st, ctx.marks, opts) };
      for (const child of Array.from(el.childNodes)) walkInline(child, b, next, opts);
      b.text(' ', ctx);
      return;
    }
  }
  walk(node, b, ctx, opts);
}

function appendDoc(b: Builder, doc: RichDoc, ctx: Ctx) {
  doc.paragraphs.forEach((p, idx) => {
    if (idx > 0) b.lineBreak();
    for (const r of p.runs) if (r.text) b.text(r.text, { ...ctx, marks: r.marks, pre: true });
  });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Extracts a Glyph rich-text payload embedded by Glyph's own copy, if present. */
export function extractGlyphRich(html: string): RichDoc | null {
  const m = new RegExp(`${GLYPH_RICH_ATTR}="([^"]+)"`).exec(html);
  if (!m) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(m[1]));
    if (parsed && Array.isArray(parsed.paragraphs)) return normalizeDoc(parsed as RichDoc);
  } catch {
    /* fall through to regular parsing */
  }
  return null;
}

export function parseHtml(html: string, options: ParseOptions = {}): RichDoc {
  const opts: Required<ParseOptions> = { baseSize: options.baseSize ?? 20, markup: options.markup !== false };
  const own = extractGlyphRich(html);
  if (own) return own;
  const dom = new DOMParser().parseFromString(html, 'text/html');
  const b = new Builder();
  const root = dom.body ?? dom.documentElement;
  walk(root, b, { marks: {}, pre: false }, opts);
  return b.done();
}

export function parsePlainText(text: string): RichDoc {
  // Keep Unicode exactly as given (no NFKC: that would flatten ₂ into 2).
  const clean = text.replace(/\uFEFF/g, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  return docFromText(clean);
}

export function docHasFormatting(doc: RichDoc): boolean {
  return doc.paragraphs.some((p) => (p.align && p.align !== 'left') || p.runs.some((r) => Object.keys(r.marks).length > 0));
}

/**
 * Chooses the best representation of clipboard data.
 * HTML wins when it carries formatting (sub/sup, bold, ...); otherwise plain
 * text is used because it preserves line breaks and spacing more faithfully.
 */
export function parseClipboard(input: ClipboardInput, options: ParseOptions = {}): RichDoc | null {
  const html = input.html?.trim() ? input.html : null;
  const text = input.text ?? '';
  const markup = options.markup !== false;
  // AI chat copy buttons put Markdown with LaTeX (\[ ... \], $x^2$) on the clipboard;
  // that source is more faithful than any accompanying HTML, so convert it.
  if (markup && text.trim() && hasLatex(text) && !(html && extractGlyphRich(html))) return markdownToDoc(text, options);
  if (html) {
    const own = extractGlyphRich(html);
    if (own) return own;
    const doc = parseHtml(html, options);
    const hasText = doc.paragraphs.some((p) => p.runs.some((r) => r.text.trim()));
    if (hasText && (docHasFormatting(doc) || !text.trim())) return doc;
  }
  if (text.trim()) return markup && looksLikeMarkdown(text) ? markdownToDoc(text, options) : parsePlainText(text);
  return null;
}

export const GLYPH_RICH_ATTRIBUTE = GLYPH_RICH_ATTR;
