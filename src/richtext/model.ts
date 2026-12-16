/**
 * Glyph rich-text model.
 *
 * A document is a list of paragraphs; each paragraph is a list of runs; each
 * run is a string plus a set of marks (formatting). Subscripts, superscripts,
 * bold, colour, size and so on are marks, so they survive every operation that
 * works on the model (editing, copy/paste, save/load) without being flattened.
 *
 * Positions are { p, o }: paragraph index and character offset (UTF-16 code
 * units, matching DOM offsets) within that paragraph.
 *
 * Every function here is pure: it returns new objects and never mutates input.
 */

export type Script = 'sub' | 'sup';
export type Align = 'left' | 'center' | 'right';

export interface Marks {
  b?: true; // bold
  i?: true; // italic
  u?: true; // underline
  s?: true; // strikethrough
  code?: true; // monospace inline code
  va?: Script; // vertical alignment (subscript / superscript)
  color?: string; // palette token or CSS colour
  size?: number; // font size in world px; falls back to the element's size
  /** A stacked fraction. The run's text is a single FRAC_CHAR placeholder. */
  frac?: Frac;
}

export interface Frac {
  n: Run[];
  d: Run[];
}

/** Stands in for a fraction in paragraph text (one character, so caret maths stays simple). */
export const FRAC_CHAR = '\uFFFC';

export type MarkKey = keyof Marks;
export type BoolMarkKey = 'b' | 'i' | 'u' | 's' | 'code';
export const BOOL_MARKS: BoolMarkKey[] = ['b', 'i', 'u', 's', 'code'];

/** A patch of marks: a value sets the mark, null removes it. */
export type MarksPatch = { [K in MarkKey]?: Marks[K] | null };

export interface Run {
  text: string;
  marks: Marks;
}

export interface Paragraph {
  align?: Align;
  runs: Run[];
}

export interface RichDoc {
  paragraphs: Paragraph[];
}

export interface Pos {
  p: number;
  o: number;
}

export interface Range {
  start: Pos;
  end: Pos;
}

// ---------------------------------------------------------------------------
// Construction & comparison
// ---------------------------------------------------------------------------

export function emptyDoc(marks: Marks = {}): RichDoc {
  return { paragraphs: [{ runs: [{ text: '', marks: { ...marks } }] }] };
}

export function docFromText(text: string, marks: Marks = {}): RichDoc {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  return {
    paragraphs: lines.map((line) => ({ runs: [{ text: line, marks: { ...marks } }] })),
  };
}

export function marksEqual(a: Marks, b: Marks): boolean {
  return (
    !!a.b === !!b.b &&
    !!a.i === !!b.i &&
    !!a.u === !!b.u &&
    !!a.s === !!b.s &&
    !!a.code === !!b.code &&
    a.va === b.va &&
    a.color === b.color &&
    a.size === b.size &&
    // Fractions are atoms: two of them must never merge into one run.
    !a.frac &&
    !b.frac
  );
}

/** Returns a copy of marks without undefined/false entries. */
export function cleanMarks(m: Marks): Marks {
  const out: Marks = {};
  for (const k of BOOL_MARKS) if (m[k]) out[k] = true;
  if (m.va === 'sub' || m.va === 'sup') out.va = m.va;
  if (typeof m.color === 'string' && m.color) out.color = m.color;
  if (typeof m.size === 'number' && Number.isFinite(m.size) && m.size > 0) out.size = m.size;
  const f = m.frac as Frac | undefined;
  if (f && typeof f === 'object' && Array.isArray(f.n) && Array.isArray(f.d)) out.frac = { n: cleanInnerRuns(f.n), d: cleanInnerRuns(f.d) };
  return out;
}

/** Runs inside a fraction: plain formatted text, no nested fractions. */
function cleanInnerRuns(runs: unknown[]): Run[] {
  return runs
    .filter((r): r is Run => !!r && typeof (r as Run).text === 'string' && !!(r as Run).text)
    .map((r) => {
      const { frac: _f, ...marks } = cleanMarks((r.marks ?? {}) as Marks);
      return { text: r.text.replaceAll(FRAC_CHAR, ''), marks };
    });
}

export function withoutFrac(m: Marks): Marks {
  if (!m.frac) return m;
  const { frac: _f, ...rest } = m;
  return rest;
}

/** Plain-text form of a fraction, e.g. "(1 mol)/(2.016 g)". */
export function fracText(f: Frac): string {
  const wrap = (runs: Run[]) => {
    const t = runs.map((r) => r.text).join('').trim();
    return /^[\w.]+$/.test(t) ? t : `(${t})`;
  };
  return `${wrap(f.n)}/${wrap(f.d)}`;
}

export function applyPatch(m: Marks, patch: MarksPatch): Marks {
  const out: Record<string, unknown> = { ...m };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined) delete out[k];
    else out[k] = v;
  }
  return cleanMarks(out as Marks);
}

export function comparePos(a: Pos, b: Pos): number {
  return a.p !== b.p ? a.p - b.p : a.o - b.o;
}

export function orderRange(a: Pos, b: Pos): Range {
  return comparePos(a, b) <= 0 ? { start: a, end: b } : { start: b, end: a };
}

export function isCollapsed(r: Range): boolean {
  return comparePos(r.start, r.end) === 0;
}

// ---------------------------------------------------------------------------
// Inspection
// ---------------------------------------------------------------------------

export function paragraphText(p: Paragraph): string {
  return p.runs.map((r) => r.text).join('');
}

export function paragraphLength(p: Paragraph): number {
  let n = 0;
  for (const r of p.runs) n += r.text.length;
  return n;
}

export function docText(doc: RichDoc): string {
  return doc.paragraphs.map(paragraphText).join('\n');
}

/** Text for the outside world: fractions written out as (a)/(b). */
export function docPlainText(doc: RichDoc): string {
  return doc.paragraphs.map((p) => p.runs.map((r) => (r.marks.frac ? fracText(r.marks.frac) : r.text)).join('')).join('\n');
}

export function isDocEmpty(doc: RichDoc): boolean {
  return doc.paragraphs.every((p) => paragraphText(p).trim() === '');
}

export function docStart(): Pos {
  return { p: 0, o: 0 };
}

export function docEnd(doc: RichDoc): Pos {
  const p = doc.paragraphs.length - 1;
  return { p, o: paragraphLength(doc.paragraphs[p]) };
}

export function clampPos(doc: RichDoc, pos: Pos): Pos {
  const p = Math.max(0, Math.min(doc.paragraphs.length - 1, pos.p));
  const o = Math.max(0, Math.min(paragraphLength(doc.paragraphs[p]), pos.o));
  return { p, o };
}

/** Marks a newly typed character at `pos` should inherit. */
export function marksAt(doc: RichDoc, pos: Pos): Marks {
  const par = doc.paragraphs[pos.p];
  if (!par) return {};
  let acc = 0;
  let last: Marks = par.runs[0]?.marks ?? {};
  for (const r of par.runs) {
    if (pos.o > acc && pos.o <= acc + r.text.length) return { ...withoutFrac(r.marks) };
    acc += r.text.length;
    if (r.text.length) last = r.marks;
    if (pos.o === 0) return { ...withoutFrac(r.marks) };
  }
  return { ...withoutFrac(last) };
}

/** Calls fn for each (run fragment, marks) inside the range. */
function forEachInRange(doc: RichDoc, range: Range, fn: (marks: Marks, text: string) => void) {
  const { start, end } = range;
  for (let pi = start.p; pi <= end.p; pi++) {
    const par = doc.paragraphs[pi];
    if (!par) continue;
    const from = pi === start.p ? start.o : 0;
    const to = pi === end.p ? end.o : Infinity;
    let acc = 0;
    for (const r of par.runs) {
      const rs = acc;
      const re = acc + r.text.length;
      acc = re;
      const s = Math.max(rs, from);
      const e = Math.min(re, to);
      if (e > s) fn(r.marks, r.text.slice(s - rs, e - rs));
    }
  }
}

export interface MarkState {
  b: boolean;
  i: boolean;
  u: boolean;
  s: boolean;
  code: boolean;
  va: Script | null | 'mixed';
  color: string | null | 'mixed';
  size: number | null | 'mixed';
  align: Align | 'mixed';
}

/** Summarises formatting across a range (or at a caret). */
export function markState(doc: RichDoc, range: Range): MarkState {
  const all: Marks[] = [];
  if (isCollapsed(range)) all.push(marksAt(doc, range.start));
  else forEachInRange(doc, range, (m) => all.push(m));
  if (all.length === 0) all.push({});
  const common = <T,>(get: (m: Marks) => T | undefined): T | null | 'mixed' => {
    const first = get(all[0]) ?? null;
    for (const m of all) if ((get(m) ?? null) !== first) return 'mixed';
    return first;
  };
  const aligns = new Set<Align>();
  for (let pi = range.start.p; pi <= range.end.p; pi++) aligns.add(doc.paragraphs[pi]?.align ?? 'left');
  return {
    b: all.every((m) => !!m.b),
    i: all.every((m) => !!m.i),
    u: all.every((m) => !!m.u),
    s: all.every((m) => !!m.s),
    code: all.every((m) => !!m.code),
    va: common((m) => m.va),
    color: common((m) => m.color),
    size: common((m) => m.size),
    align: aligns.size === 1 ? [...aligns][0] : 'mixed',
  };
}

// ---------------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------------

export function normalizeParagraph(par: Paragraph): Paragraph {
  const runs: Run[] = [];
  let fallback: Marks | null = null;
  const push = (text: string, marks: Marks) => {
    if (!text) return;
    const prev = runs[runs.length - 1];
    if (prev && marksEqual(prev.marks, marks)) prev.text += text;
    else runs.push({ text, marks });
  };
  for (const r of par.runs) {
    const marks = cleanMarks(r.marks);
    if (!r.text) {
      fallback ??= withoutFrac(marks);
      continue;
    }
    if (!marks.frac) {
      // A placeholder without its fraction is meaningless: drop it.
      push(r.text.includes(FRAC_CHAR) ? r.text.replaceAll(FRAC_CHAR, '') : r.text, marks);
      continue;
    }
    // Each fraction is its own one-character run; other text typed into it loses the fraction.
    for (const part of r.text.split(/(\uFFFC)/)) {
      if (part === FRAC_CHAR) runs.push({ text: FRAC_CHAR, marks });
      else push(part, withoutFrac(marks));
    }
  }
  if (runs.length === 0) runs.push({ text: '', marks: fallback ?? {} });
  const out: Paragraph = { runs };
  if (par.align && par.align !== 'left') out.align = par.align;
  return out;
}

export function normalizeDoc(doc: RichDoc): RichDoc {
  const paragraphs = doc.paragraphs.length ? doc.paragraphs.map(normalizeParagraph) : emptyDoc().paragraphs;
  return { paragraphs };
}

// ---------------------------------------------------------------------------
// Structural edits
// ---------------------------------------------------------------------------

function splitRuns(runs: Run[], offset: number): [Run[], Run[]] {
  const left: Run[] = [];
  const right: Run[] = [];
  let acc = 0;
  for (const r of runs) {
    const rs = acc;
    const re = acc + r.text.length;
    acc = re;
    if (re <= offset) left.push(r);
    else if (rs >= offset) right.push(r);
    else {
      left.push({ text: r.text.slice(0, offset - rs), marks: r.marks });
      right.push({ text: r.text.slice(offset - rs), marks: r.marks });
    }
  }
  // Keep the formatting of an empty side so typing there continues it.
  if (left.length === 0 && runs[0]) left.push({ text: '', marks: runs[0].marks });
  if (right.length === 0 && runs.length) right.push({ text: '', marks: runs[runs.length - 1].marks });
  return [left, right];
}

export function sliceDoc(doc: RichDoc, start: Pos, end: Pos): RichDoc {
  const r = orderRange(start, end);
  const paragraphs: Paragraph[] = [];
  for (let pi = r.start.p; pi <= r.end.p; pi++) {
    const par = doc.paragraphs[pi];
    if (!par) continue;
    let runs = par.runs;
    if (pi === r.end.p) runs = splitRuns(runs, r.end.o)[0];
    if (pi === r.start.p) runs = splitRuns(runs, r.start.o)[1];
    paragraphs.push(normalizeParagraph({ align: par.align, runs }));
  }
  return { paragraphs: paragraphs.length ? paragraphs : emptyDoc().paragraphs };
}

export function deleteRange(doc: RichDoc, a: Pos, b: Pos): { doc: RichDoc; pos: Pos } {
  const { start, end } = orderRange(clampPos(doc, a), clampPos(doc, b));
  if (comparePos(start, end) === 0) return { doc, pos: start };
  const first = doc.paragraphs[start.p];
  const last = doc.paragraphs[end.p];
  const left = splitRuns(first.runs, start.o)[0];
  const right = splitRuns(last.runs, end.o)[1];
  const merged = normalizeParagraph({ align: first.align, runs: [...left, ...right] });
  const paragraphs = [...doc.paragraphs.slice(0, start.p), merged, ...doc.paragraphs.slice(end.p + 1)];
  return { doc: { paragraphs }, pos: start };
}

/** Inserts a fragment document at pos. Returns the new doc and the caret after the insertion. */
export function insertFragment(doc: RichDoc, at: Pos, frag: RichDoc): { doc: RichDoc; pos: Pos } {
  const pos = clampPos(doc, at);
  const par = doc.paragraphs[pos.p];
  const [left, right] = splitRuns(par.runs, pos.o);
  const fp = frag.paragraphs;
  if (fp.length === 0) return { doc, pos };
  const before = doc.paragraphs.slice(0, pos.p);
  const after = doc.paragraphs.slice(pos.p + 1);
  if (fp.length === 1) {
    const runs = [...left, ...fp[0].runs, ...right];
    const newPar = normalizeParagraph({ align: par.align, runs });
    const o = pos.o + paragraphLength(fp[0]);
    return { doc: { paragraphs: [...before, newPar, ...after] }, pos: { p: pos.p, o } };
  }
  const firstPar = normalizeParagraph({ align: par.align, runs: [...left, ...fp[0].runs] });
  const middle = fp.slice(1, -1).map(normalizeParagraph);
  const lastFrag = fp[fp.length - 1];
  const lastPar = normalizeParagraph({ align: lastFrag.align ?? par.align, runs: [...lastFrag.runs, ...right] });
  const paragraphs = [...before, firstPar, ...middle, lastPar, ...after];
  return { doc: { paragraphs }, pos: { p: pos.p + fp.length - 1, o: paragraphLength(lastFrag) } };
}

export function insertText(doc: RichDoc, at: Pos, text: string, marks?: Marks): { doc: RichDoc; pos: Pos } {
  const m = marks ?? marksAt(doc, at);
  return insertFragment(doc, at, docFromText(text, m));
}

/** Replaces the range with a fragment (typing over a selection, pasting). */
export function replaceRange(doc: RichDoc, range: Range, frag: RichDoc): { doc: RichDoc; pos: Pos } {
  const del = deleteRange(doc, range.start, range.end);
  return insertFragment(del.doc, del.pos, frag);
}

export function splitParagraph(doc: RichDoc, range: Range): { doc: RichDoc; pos: Pos } {
  const marks = marksAt(doc, range.start);
  const frag: RichDoc = { paragraphs: [{ runs: [{ text: '', marks }] }, { runs: [{ text: '', marks }] }] };
  return replaceRange(doc, range, frag);
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function applyMarks(doc: RichDoc, a: Pos, b: Pos, patch: MarksPatch): RichDoc {
  const { start, end } = orderRange(a, b);
  const paragraphs = doc.paragraphs.map((par, pi) => {
    if (pi < start.p || pi > end.p) return par;
    const from = pi === start.p ? start.o : 0;
    const to = pi === end.p ? end.o : paragraphLength(par);
    if (to <= from) return par;
    const [left, rest] = splitRuns(par.runs, from);
    const [mid, right] = splitRuns(rest, to - from);
    const styled = mid.map((r) => ({ text: r.text, marks: applyPatch(r.marks, patch) }));
    return normalizeParagraph({ align: par.align, runs: [...left, ...styled, ...right] });
  });
  return { paragraphs };
}

/** Applies a patch to the whole document. */
export function applyMarksAll(doc: RichDoc, patch: MarksPatch): RichDoc {
  return applyMarks(doc, docStart(), docEnd(doc), patch);
}

/** Toggle semantics: if every character already has the mark, remove it, otherwise set it. */
export function toggleMarkPatch(doc: RichDoc, range: Range, key: BoolMarkKey | Script): MarksPatch {
  const st = markState(doc, range);
  if (key === 'sub' || key === 'sup') return { va: st.va === key ? null : key };
  return { [key]: st[key] ? null : true } as MarksPatch;
}

export function setAlign(doc: RichDoc, fromP: number, toP: number, align: Align): RichDoc {
  const paragraphs = doc.paragraphs.map((par, pi) =>
    pi >= Math.min(fromP, toP) && pi <= Math.max(fromP, toP) ? normalizeParagraph({ ...par, align }) : par,
  );
  return { paragraphs };
}

/** Removes all formatting except colour-neutral text (used by "clear formatting"). */
export function clearFormatting(doc: RichDoc, a: Pos, b: Pos): RichDoc {
  return applyMarks(doc, a, b, { b: null, i: null, u: null, s: null, code: null, va: null, color: null, size: null });
}

/** Scales explicit per-run font sizes (used when a text box is scaled). */
export function scaleSizes(doc: RichDoc, factor: number): RichDoc {
  let changed = false;
  const paragraphs = doc.paragraphs.map((par) => ({
    ...par,
    runs: par.runs.map((r) => {
      if (!r.marks.size) return r;
      changed = true;
      return { text: r.text, marks: { ...r.marks, size: Math.max(1, Math.round(r.marks.size * factor * 100) / 100) } };
    }),
  }));
  return changed ? { paragraphs } : doc;
}

export function maxRunSize(doc: RichDoc): number | null {
  let max: number | null = null;
  for (const p of doc.paragraphs) for (const r of p.runs) if (r.marks.size && (max === null || r.marks.size > max)) max = r.marks.size;
  return max;
}
