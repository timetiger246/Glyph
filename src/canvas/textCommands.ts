/**
 * Formatting commands used by the text toolbar and keyboard shortcuts.
 * While a text box is being edited they act on the text selection;
 * otherwise they act on every selected text box as a whole.
 */
import { patchSelected } from '../core/actions';
import { getState, setState } from '../core/store';
import type { FontFamily, GlyphElement, TextElement } from '../core/types';
import {
  applyMarksAll, clearFormatting, docEnd, docStart, markState, setAlign, type Align,
  type BoolMarkKey, type Frac, type MarkState, type MarksPatch, type RichDoc, type Script,
} from '../richtext/model';
import { formatScience } from '../richtext/science';

export interface EditorApi {
  applyPatch(patch: MarksPatch): void;
  toggle(key: BoolMarkKey | Script): void;
  setAlign(align: Align): void;
  insertText(text: string): void;
  transform(fn: (doc: RichDoc, range: { start: { p: number; o: number }; end: { p: number; o: number } } | null) => RichDoc): void;
  focus(): void;
  /** Replaces the fraction at `at` (null removes it). Rapid calls merge into one undo step. */
  setFraction(at: { p: number; o: number }, frac: Frac | null): void;
  /** Inserts an empty fraction at the caret and returns where it went. */
  insertFraction(): { p: number; o: number };
}

let active: EditorApi | null = null;
export function setActiveEditor(api: EditorApi | null) {
  active = api;
}
export function getActiveEditor() {
  return active;
}

function selectedTexts(): TextElement[] {
  const s = getState();
  const ids = new Set(s.selectedIds);
  return s.elements.filter((e): e is TextElement => e.type === 'text' && ids.has(e.id));
}

function mapSelectedText(fn: (el: TextElement) => TextElement) {
  patchSelected((e: GlyphElement) => (e.type === 'text' ? fn(e) : e));
}

const whole = (doc: RichDoc) => ({ start: docStart(), end: docEnd(doc) });

/** Inserts a new, empty fraction at the caret and opens its editor (only while typing). */
export function insertFraction() {
  if (!active) return;
  const at = active.insertFraction();
  const id = getState().editingId;
  if (id) setState({ fracEdit: { id, p: at.p, o: at.o } });
}

export function toggleMark(key: BoolMarkKey | Script) {
  if (active) return active.toggle(key);
  const texts = selectedTexts();
  if (!texts.length) return;
  // Decide once for the whole selection so mixed selections toggle consistently.
  const allOn = texts.every((t) => {
    const st = markState(t.doc, whole(t.doc));
    return key === 'sub' || key === 'sup' ? st.va === key : st[key];
  });
  const patch: MarksPatch = key === 'sub' || key === 'sup' ? { va: allOn ? null : key } : { [key]: allOn ? null : true };
  mapSelectedText((t) => ({ ...t, doc: applyMarksAll(t.doc, patch) }));
}

export function applyMarks(patch: MarksPatch) {
  if (active) return active.applyPatch(patch);
  mapSelectedText((t) => ({ ...t, doc: applyMarksAll(t.doc, patch) }));
}

/** Font size: inside the editor it applies to the selection; on whole boxes it sets the base size. */
export function setFontSize(size: number) {
  if (active) return active.applyPatch({ size });
  mapSelectedText((t) => ({ ...t, fontSize: size, doc: applyMarksAll(t.doc, { size: null }) }));
}

export function setTextColor(color: string) {
  if (active) return active.applyPatch({ color: color === 'ink' ? null : color });
  mapSelectedText((t) => ({ ...t, color, doc: applyMarksAll(t.doc, { color: null }) }));
}

export function setTextAlign(align: Align) {
  if (active) return active.setAlign(align);
  mapSelectedText((t) => ({ ...t, doc: setAlign(t.doc, 0, t.doc.paragraphs.length - 1, align) }));
}

export function setFontFamily(fontFamily: FontFamily) {
  mapSelectedText((t) => ({ ...t, fontFamily }));
  if (active) active.focus();
}

export function insertSymbol(sym: string) {
  if (active) active.insertText(sym);
}

export function runFormatScience() {
  if (active) return active.transform((doc, range) => formatScience(doc, range ?? undefined));
  mapSelectedText((t) => ({ ...t, doc: formatScience(t.doc) }));
}

export function runClearFormatting() {
  if (active) return active.transform((doc, range) => (range ? clearFormatting(doc, range.start, range.end) : clearFormatting(doc, docStart(), docEnd(doc))));
  mapSelectedText((t) => ({ ...t, doc: clearFormatting(t.doc, docStart(), docEnd(t.doc)) }));
}

/** Formatting state shown in the toolbar for non-editing selections. */
export function selectionMarkState(): MarkState | null {
  const texts = selectedTexts();
  if (!texts.length) return null;
  const states = texts.map((t) => markState(t.doc, whole(t.doc)));
  const first = states[0];
  if (states.length === 1) return first;
  const same = <K extends keyof MarkState>(k: K) => (states.every((s) => s[k] === first[k]) ? first[k] : 'mixed');
  return {
    b: states.every((s) => s.b),
    i: states.every((s) => s.i),
    u: states.every((s) => s.u),
    s: states.every((s) => s.s),
    code: states.every((s) => s.code),
    va: same('va') as MarkState['va'],
    color: same('color') as MarkState['color'],
    size: same('size') as MarkState['size'],
    align: same('align') as MarkState['align'],
  };
}
