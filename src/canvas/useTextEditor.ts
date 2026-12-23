/**
 * Turns a rendered text box into a rich-text editor.
 *
 * The model is the source of truth: every edit (typing, Enter, delete, paste,
 * formatting) is applied to the RichDoc and the DOM is re-rendered from it.
 * Only IME composition is left to the browser, and the DOM is read back once
 * composition ends. This keeps sub/superscripts and mixed formatting exact.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { endEditing, takeCaretRequest } from '../core/actions';
import { getState, patchElement, setState } from '../core/store';
import type { TextElement } from '../core/types';
import { parseClipboard, docHasFormatting } from '../richtext/clipboard';
import { domToDoc, isCanonical, readSelection, renderDoc, staticRangeToRange, writeSelection } from '../richtext/dom';
import { docToHtml } from '../richtext/html';
import {
  applyMarks, applyMarksAll, applyPatch, clampPos, comparePos, deleteRange, docEnd, docPlainText, insertText, isCollapsed,
  FRAC_CHAR, withoutFrac, markState, marksAt, orderRange, paragraphLength, replaceRange, setAlign, sliceDoc, splitParagraph, toggleMarkPatch,
  type Marks, type MarksPatch, type Pos, type Range, type RichDoc,
} from '../richtext/model';
import { imageBlobsFromClipboard, pasteImageBlobs } from './appClipboard';
import { setActiveEditor, type EditorApi } from './textCommands';
import { openFraction } from '../ui/FractionEditor';
import { actionForCombo, comboFromEvent } from '../ui/keybindings';
import { COMMANDS } from '../ui/shortcuts';

interface UndoEntry {
  doc: RichDoc;
  sel: Range;
}

/** Character-wise step backward/forward that respects surrogate pairs. */
function stepBack(doc: RichDoc, pos: Pos): Pos {
  if (pos.o > 0) {
    const text = doc.paragraphs[pos.p].runs.map((r) => r.text).join('');
    const code = text.charCodeAt(pos.o - 1);
    const back = code >= 0xdc00 && code <= 0xdfff && pos.o >= 2 ? 2 : 1;
    return { p: pos.p, o: pos.o - back };
  }
  if (pos.p > 0) return { p: pos.p - 1, o: paragraphLength(doc.paragraphs[pos.p - 1]) };
  return pos;
}
function stepForward(doc: RichDoc, pos: Pos): Pos {
  const len = paragraphLength(doc.paragraphs[pos.p]);
  if (pos.o < len) {
    const text = doc.paragraphs[pos.p].runs.map((r) => r.text).join('');
    const code = text.charCodeAt(pos.o);
    return { p: pos.p, o: pos.o + (code >= 0xd800 && code <= 0xdbff ? 2 : 1) };
  }
  if (pos.p < doc.paragraphs.length - 1) return { p: pos.p + 1, o: 0 };
  return pos;
}

export function useTextEditor(ref: React.RefObject<HTMLDivElement | null>, el: TextElement, editing: boolean) {
  const docRef = useRef(el.doc);
  const selRef = useRef<Range>({ start: { p: 0, o: 0 }, end: { p: 0, o: 0 } });
  const pending = useRef<Marks | null>(null);
  const undoStack = useRef<UndoEntry[]>([]);
  const redoStack = useRef<UndoEntry[]>([]);
  const lastPush = useRef(0);
  const composing = useRef(false);
  const plainPaste = useRef(false);
  const elRef = useRef(el);
  elRef.current = el;

  // Keep DOM in sync with external changes (toolbar on whole box, undo, load...).
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (el.doc !== docRef.current || !node.firstChild) {
      docRef.current = el.doc;
      renderDoc(node, el.doc);
      if (editing && node.contains(document.activeElement)) writeSelection(node, selRef.current);
    }
  }, [el.doc, editing, ref]);

  useEffect(() => {
    const node = ref.current;
    if (!editing || !node) return;

    const publish = () => {
      const range = orderRange(selRef.current.start, selRef.current.end);
      const ms = markState(docRef.current, range);
      if (pending.current && isCollapsed(range)) {
        const pm = pending.current;
        ms.b = !!pm.b;
        ms.i = !!pm.i;
        ms.u = !!pm.u;
        ms.s = !!pm.s;
        ms.code = !!pm.code;
        ms.va = pm.va ?? null;
        ms.color = pm.color ?? null;
        ms.size = pm.size ?? null;
      }
      setState({ editor: { marks: ms, collapsed: isCollapsed(range) } });
    };

    const pushUndo = (force = false) => {
      const now = Date.now();
      if (!force && now - lastPush.current < 800) return;
      lastPush.current = now;
      undoStack.current.push({ doc: docRef.current, sel: selRef.current });
      if (undoStack.current.length > 300) undoStack.current.shift();
      redoStack.current = [];
    };

    /** Commits a new doc + selection: model -> DOM -> store. */
    const commit = (doc: RichDoc, sel: Range, opts: { keepPending?: boolean } = {}) => {
      docRef.current = doc;
      selRef.current = { start: clampPos(doc, sel.start), end: clampPos(doc, sel.end) };
      if (!opts.keepPending) pending.current = null;
      renderDoc(node, doc);
      writeSelection(node, selRef.current);
      patchElement<TextElement>(elRef.current.id, { doc }, false);
      publish();
    };

    const currentRange = (): Range => {
      const live = readSelection(node);
      if (live) selRef.current = live;
      return orderRange(selRef.current.start, selRef.current.end);
    };

    const insertAtSelection = (text: string) => {
      const range = currentRange();
      const marks = pending.current ?? marksAt(docRef.current, range.start);
      pushUndo(!isCollapsed(range));
      const del = deleteRange(docRef.current, range.start, range.end);
      const res = insertText(del.doc, del.pos, text, marks);
      commit(res.doc, { start: res.pos, end: res.pos });
    };

    const insertFragment = (frag: RichDoc) => {
      const range = currentRange();
      pushUndo(true);
      const res = replaceRange(docRef.current, range, frag);
      commit(res.doc, { start: res.pos, end: res.pos });
      lastPush.current = 0;
    };

    const api: EditorApi = {
      applyPatch(patch: MarksPatch) {
        const range = currentRange();
        if (isCollapsed(range)) {
          pending.current = applyPatch(pending.current ?? marksAt(docRef.current, range.start), patch);
          publish();
          node.focus();
          writeSelection(node, range);
          return;
        }
        pushUndo(true);
        commit(applyMarks(docRef.current, range.start, range.end, patch), selRef.current);
        node.focus();
      },
      toggle(key) {
        const range = currentRange();
        if (isCollapsed(range)) {
          const base = pending.current ?? marksAt(docRef.current, range.start);
          const patch: MarksPatch = key === 'sub' || key === 'sup' ? { va: base.va === key ? null : key } : { [key]: base[key] ? null : true };
          pending.current = applyPatch(base, patch);
          publish();
          node.focus();
          writeSelection(node, range);
          return;
        }
        pushUndo(true);
        commit(applyMarks(docRef.current, range.start, range.end, toggleMarkPatch(docRef.current, range, key)), selRef.current);
        node.focus();
      },
      setAlign(align) {
        const range = currentRange();
        pushUndo(true);
        commit(setAlign(docRef.current, range.start.p, range.end.p, align), selRef.current, { keepPending: true });
        node.focus();
      },
      insertText(text) {
        node.focus();
        insertAtSelection(text);
        lastPush.current = 0;
      },
      transform(fn) {
        const range = currentRange();
        pushUndo(true);
        const r = isCollapsed(range) ? null : range;
        const next = fn(docRef.current, r);
        // Keep the caret sane even if lengths changed.
        commit(next, r ? { start: range.start, end: clampPos(next, range.end) } : { start: docEnd(next), end: docEnd(next) });
        node.focus();
      },
      focus() {
        node.focus();
        writeSelection(node, selRef.current);
      },
      setFraction(at, frac) {
        pushUndo();
        const doc = docRef.current;
        const next = frac
          ? replaceRange(doc, { start: at, end: { p: at.p, o: at.o + 1 } }, { paragraphs: [{ runs: [{ text: FRAC_CHAR, marks: { ...withoutFrac(marksAt(doc, { p: at.p, o: at.o + 1 })), frac } }] }] }).doc
          : deleteRange(doc, at, { p: at.p, o: at.o + 1 }).doc;
        const after = { p: at.p, o: frac ? at.o + 1 : at.o };
        docRef.current = next;
        selRef.current = { start: after, end: after };
        renderDoc(node, next);
        patchElement<TextElement>(elRef.current.id, { doc: next }, false);
      },
      insertFraction() {
        const range = currentRange();
        pushUndo(true);
        const marks = withoutFrac(pending.current ?? marksAt(docRef.current, range.start));
        const del = deleteRange(docRef.current, range.start, range.end);
        const res = replaceRange(del.doc, { start: del.pos, end: del.pos }, { paragraphs: [{ runs: [{ text: FRAC_CHAR, marks: { ...marks, frac: { n: [], d: [] } } }] }] });
        commit(res.doc, { start: res.pos, end: res.pos });
        return del.pos;
      },
    };
    setActiveEditor(api);

    // ---- mount: focus and place caret --------------------------------------
    node.focus({ preventScroll: true });
    const req = takeCaretRequest();
    const doc0 = docRef.current;
    if (req === 'all') selRef.current = { start: { p: 0, o: 0 }, end: docEnd(doc0) };
    else if (req === 'end') selRef.current = { start: docEnd(doc0), end: docEnd(doc0) };
    else {
      const d = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
      let placed = false;
      if (d.caretPositionFromPoint) {
        const cp = d.caretPositionFromPoint(req.clientX, req.clientY);
        if (cp && node.contains(cp.offsetNode)) {
          document.getSelection()?.collapse(cp.offsetNode, cp.offset);
          placed = true;
        }
      } else if (document.caretRangeFromPoint) {
        const cr = document.caretRangeFromPoint(req.clientX, req.clientY);
        if (cr && node.contains(cr.startContainer)) {
          document.getSelection()?.collapse(cr.startContainer, cr.startOffset);
          placed = true;
        }
      }
      const live = placed ? readSelection(node) : null;
      selRef.current = live ?? { start: docEnd(doc0), end: docEnd(doc0) };
    }
    writeSelection(node, selRef.current);
    publish();
    undoStack.current = [];
    redoStack.current = [];

    // ---- events -------------------------------------------------------------
    const onSelectionChange = () => {
      const live = readSelection(node);
      if (!live) return;
      const prev = selRef.current;
      if (comparePos(prev.start, live.start) !== 0 || comparePos(prev.end, live.end) !== 0) pending.current = null;
      selRef.current = live;
      publish();
    };

    const onBeforeInput = (e: InputEvent) => {
      if (composing.current || e.inputType === 'insertCompositionText') return;
      const t = e.inputType;
      const range = currentRange();
      const doc = docRef.current;
      switch (t) {
        case 'insertText':
        case 'insertReplacementText': {
          e.preventDefault();
          const text = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
          if (!text) return;
          if (t === 'insertReplacementText') {
            const target = e.getTargetRanges?.()[0];
            const r = target ? staticRangeToRange(node, target) : null;
            if (r) selRef.current = r;
          }
          insertAtSelection(text);
          return;
        }
        case 'insertParagraph':
        case 'insertLineBreak': {
          e.preventDefault();
          pushUndo(true);
          const res = splitParagraph(doc, range);
          commit(res.doc, { start: res.pos, end: res.pos }, { keepPending: true });
          return;
        }
        case 'insertFromPaste':
        case 'insertFromDrop':
        case 'insertFromYank':
        case 'insertFromPasteAsQuotation': {
          // Paste is handled in the paste event; drops are parsed here.
          e.preventDefault();
          if (t === 'insertFromDrop' && e.dataTransfer) {
            const frag = parseClipboard({ html: e.dataTransfer.getData('text/html'), text: e.dataTransfer.getData('text/plain') });
            if (frag) insertFragment(frag);
          }
          return;
        }
        case 'historyUndo':
        case 'historyRedo':
          e.preventDefault();
          (t === 'historyUndo' ? undo : redo)();
          return;
        case 'formatBold':
          e.preventDefault();
          return api.toggle('b');
        case 'formatItalic':
          e.preventDefault();
          return api.toggle('i');
        case 'formatUnderline':
          e.preventDefault();
          return api.toggle('u');
        case 'formatStrikeThrough':
          e.preventDefault();
          return api.toggle('s');
        case 'formatSuperscript':
          e.preventDefault();
          return api.toggle('sup');
        case 'formatSubscript':
          e.preventDefault();
          return api.toggle('sub');
        default:
          break;
      }
      if (t.startsWith('delete')) {
        e.preventDefault();
        let r = range;
        if (isCollapsed(range)) {
          const target = e.getTargetRanges?.()[0];
          const mapped = target ? staticRangeToRange(node, target) : null;
          if (mapped && !isCollapsed(orderRange(mapped.start, mapped.end))) r = orderRange(mapped.start, mapped.end);
          else if (t.includes('Backward')) r = { start: stepBack(doc, range.start), end: range.start };
          else r = { start: range.start, end: stepForward(doc, range.start) };
        }
        if (comparePos(r.start, r.end) === 0) return;
        pushUndo(!isCollapsed(range) || r.start.p !== r.end.p);
        const res = deleteRange(doc, r.start, r.end);
        commit(res.doc, { start: res.pos, end: res.pos });
        return;
      }
      // Anything else (lists, indent, font commands...) would break the canonical DOM.
      e.preventDefault();
    };

    const syncFromDom = () => {
      const doc = domToDoc(node);
      const sel = readSelection(node) ?? selRef.current;
      docRef.current = doc;
      selRef.current = sel;
      if (!isCanonical(node)) {
        node.replaceChildren();
        renderDoc(node, doc);
        writeSelection(node, sel);
      }
      patchElement<TextElement>(elRef.current.id, { doc }, false);
      publish();
    };

    const onInput = () => {
      if (composing.current) return;
      syncFromDom();
    };
    const onCompositionStart = () => {
      pushUndo(true);
      composing.current = true;
    };
    const onCompositionEnd = () => {
      composing.current = false;
      syncFromDom();
    };

    const undo = () => {
      const entry = undoStack.current.pop();
      if (!entry) return;
      redoStack.current.push({ doc: docRef.current, sel: selRef.current });
      commit(entry.doc, entry.sel);
      lastPush.current = 0;
    };
    const redo = () => {
      const entry = redoStack.current.pop();
      if (!entry) return;
      undoStack.current.push({ doc: docRef.current, sel: selRef.current });
      commit(entry.doc, entry.sel);
      lastPush.current = 0;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      e.stopPropagation(); // keep canvas shortcuts away from typing
      if (e.isComposing) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (e.key === 'Escape') {
        e.preventDefault();
        endEditing({ select: true });
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        insertAtSelection('\t');
        return;
      }
      if (mod && e.shiftKey && k === 'v') {
        plainPaste.current = true; // the paste event follows
        return;
      }
      const combo = comboFromEvent(e);
      const id = combo ? actionForCombo(combo, 'text') : null;
      if (!id) return;
      const handled = (() => {
        switch (id) {
          case 'edit.undo': return undo(), true;
          case 'edit.redo': return redo(), true;
          case 'text.bold': return api.toggle('b'), true;
          case 'text.italic': return api.toggle('i'), true;
          case 'text.underline': return api.toggle('u'), true;
          case 'text.strike': return api.toggle('s'), true;
          case 'text.sub': return api.toggle('sub'), true;
          case 'text.sup': return api.toggle('sup'), true;
          case 'text.clear':
            api.transform((doc, r) =>
              r
                ? applyMarks(doc, r.start, r.end, { b: null, i: null, u: null, s: null, code: null, va: null, color: null, size: null })
                : applyMarksAll(doc, {}),
            );
            return true;
          default: {
            const run = COMMANDS[id];
            if (!run) return false;
            run();
            return true;
          }
        }
      })();
      if (handled) e.preventDefault();
    };

    const onPaste = (e: ClipboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const cd = e.clipboardData;
      if (!cd) return;
      const asPlain = plainPaste.current;
      plainPaste.current = false;
      const html = cd.getData('text/html');
      const text = cd.getData('text/plain');
      const frag = parseClipboard({ html: asPlain ? null : html, text }, { baseSize: elRef.current.fontSize, markup: !asPlain });
      if (!frag) {
        // A screenshot or copied image ends text editing and lands on the canvas.
        const images = imageBlobsFromClipboard(cd);
        if (images.length) {
          endEditing();
          void pasteImageBlobs(images);
        }
        return;
      }
      const range = currentRange();
      // Unformatted text takes on the formatting at the caret, like a word processor.
      const caretMarks = pending.current ?? marksAt(docRef.current, range.start);
      const finalFrag = docHasFormatting(frag) ? frag : applyMarksAll(frag, caretMarks as MarksPatch);
      insertFragment(finalFrag);
    };

    const writeClipboard = (e: ClipboardEvent, cut: boolean) => {
      const range = currentRange();
      if (isCollapsed(range)) return;
      e.preventDefault();
      e.stopPropagation();
      const frag = sliceDoc(docRef.current, range.start, range.end);
      e.clipboardData?.setData('text/plain', docPlainText(frag));
      e.clipboardData?.setData('text/html', docToHtml(frag, { theme: 'light' }));
      if (cut) {
        pushUndo(true);
        const res = deleteRange(docRef.current, range.start, range.end);
        commit(res.doc, { start: res.pos, end: res.pos });
      }
    };
    const onCopy = (e: ClipboardEvent) => writeClipboard(e, false);
    const onCut = (e: ClipboardEvent) => writeClipboard(e, true);
    const stop = (e: Event) => e.stopPropagation();

    document.addEventListener('selectionchange', onSelectionChange);
    node.addEventListener('beforeinput', onBeforeInput);
    node.addEventListener('input', onInput);
    node.addEventListener('compositionstart', onCompositionStart);
    node.addEventListener('compositionend', onCompositionEnd);
    node.addEventListener('keydown', onKeyDown);
    node.addEventListener('paste', onPaste);
    node.addEventListener('copy', onCopy);
    node.addEventListener('cut', onCut);
    node.addEventListener('pointerdown', stop);
    // Clicking a fraction opens its editor (the fraction itself isn't typeable).
    const onFracDown = (e: PointerEvent) => {
      const host = e.composedPath().find((n): n is HTMLElement => n instanceof HTMLElement && n.classList.contains('m-frac'));
      if (!host) return;
      e.preventDefault();
      openFraction(host);
    };
    node.addEventListener('pointerdown', onFracDown);
    return () => {
      node.removeEventListener('pointerdown', onFracDown);
      if (getState().fracEdit) setState({ fracEdit: null });
      document.removeEventListener('selectionchange', onSelectionChange);
      node.removeEventListener('beforeinput', onBeforeInput);
      node.removeEventListener('input', onInput);
      node.removeEventListener('compositionstart', onCompositionStart);
      node.removeEventListener('compositionend', onCompositionEnd);
      node.removeEventListener('keydown', onKeyDown);
      node.removeEventListener('paste', onPaste);
      node.removeEventListener('copy', onCopy);
      node.removeEventListener('cut', onCut);
      node.removeEventListener('pointerdown', stop);
      setActiveEditor(null);
      if (getState().editor) setState({ editor: null });
      node.blur();
      window.getSelection()?.removeAllRanges();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, el.id]);
}
