/**
 * Edits the top and bottom of a stacked fraction. Opens when you click a
 * fraction while editing text (or double-click one), or insert a new one.
 * Changes show live in the fraction itself; Enter or clicking away finishes.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getState, setState, useApp } from '../core/store';
import type { TextElement } from '../core/types';
import { getActiveEditor } from '../canvas/textCommands';
import { domPointToPos } from '../richtext/dom';
import type { Frac, Run } from '../richtext/model';
import { formatScience, latexToDoc } from '../richtext/science';

/** Runs → the short form shown in the fields: H2O, x_1, mv^2. */
export function fracSideToText(runs: Run[]): string {
  let out = '';
  for (const r of runs) {
    const wrap = (t: string) => (t.length === 1 ? t : `{${t}}`);
    if (r.marks.va === 'sub') {
      // Chemistry digits after an element symbol come back by themselves (H2O), so keep them plain.
      out += /\d+$/.test(r.text) && /[A-Z][a-z]?\)?$/.test(out) && /^\d+$/.test(r.text) ? r.text : `_${wrap(r.text)}`;
    } else if (r.marks.va === 'sup') out += `^${wrap(r.text)}`;
    else out += r.text;
  }
  return out;
}

export function textToFracSide(text: string): Run[] {
  if (!text.trim()) return [];
  return formatScience(latexToDoc(text, {}, { linear: true })).paragraphs.flatMap((p) => p.runs).filter((r) => r.text);
}

function fracAt(el: TextElement | undefined, p: number, o: number): Frac | null {
  const par = el?.doc.paragraphs[p];
  if (!par) return null;
  let acc = 0;
  for (const r of par.runs) {
    if (acc === o && r.marks.frac) return r.marks.frac;
    acc += r.text.length;
  }
  return null;
}

/** The DOM node drawing the fraction at a model position. */
function hostFor(id: string, p: number, o: number): HTMLElement | null {
  const box = document.querySelector<HTMLElement>(`.g-text[data-id="${CSS.escape(id)}"]`);
  const para = box?.children[p];
  if (!box || !para) return null;
  for (const h of para.querySelectorAll<HTMLElement>('.m-frac')) {
    const pos = domPointToPos(box, h.parentNode!, Array.prototype.indexOf.call(h.parentNode!.childNodes, h));
    if (pos && pos.p === p && pos.o === o) return h;
  }
  return null;
}

/** Opens the editor for a fraction element in the DOM (from a click). */
export function openFraction(host: HTMLElement) {
  const box = host.closest<HTMLElement>('.g-text');
  if (!box?.dataset.id || !host.parentNode) return;
  const pos = domPointToPos(box, host.parentNode, Array.prototype.indexOf.call(host.parentNode.childNodes, host));
  if (pos) setState({ fracEdit: { id: box.dataset.id, p: pos.p, o: pos.o } });
}

/** The fraction drawn under a screen point inside a text box, if any. */
export function fractionAtPoint(id: string, x: number, y: number): HTMLElement | null {
  const box = document.querySelector<HTMLElement>(`.g-text[data-id="${CSS.escape(id)}"]`);
  for (const h of box?.querySelectorAll<HTMLElement>('.m-frac') ?? []) {
    const r = h.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return h;
  }
  return null;
}

export function FractionEditor() {
  const at = useApp((s) => s.fracEdit);
  const editingId = useApp((s) => s.editingId);
  useApp((s) => s.viewport); // follow pans and zooms
  if (!at || at.id !== editingId) return null;
  return <Card key={`${at.id}:${at.p}:${at.o}`} id={at.id} p={at.p} o={at.o} />;
}

function Card({ id, p, o }: { id: string; p: number; o: number }) {
  const el = useApp((s) => s.elements.find((e): e is TextElement => e.id === id && e.type === 'text'));
  const original = useRef(fracAt(el, p, o));
  const [num, setNum] = useState(() => fracSideToText(original.current?.n ?? []));
  const [den, setDen] = useState(() => fracSideToText(original.current?.d ?? []));
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const numRef = useRef<HTMLInputElement>(null);
  const denRef = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useLayoutEffect(() => {
    const h = hostFor(id, p, o);
    if (!h) return;
    const r = h.getBoundingClientRect();
    const next = { left: Math.round(r.left + r.width / 2), top: Math.round(r.bottom + 8) };
    setPos((cur) => (cur && cur.left === next.left && cur.top === next.top ? cur : next));
  });

  // Focus once the card is placed (a hidden input can't take focus).
  const placed = !!pos;
  useEffect(() => {
    if (!placed) return;
    numRef.current?.focus();
    numRef.current?.select();
  }, [placed]);

  const apply = (n: string, d: string) => getActiveEditor()?.setFraction({ p, o }, { n: textToFracSide(n), d: textToFracSide(d) });

  const close = (how: 'keep' | 'revert') => {
    if (done.current) return;
    done.current = true;
    const api = getActiveEditor();
    if (how === 'revert') api?.setFraction({ p, o }, original.current);
    else if (!num.trim() && !den.trim()) api?.setFraction({ p, o }, null);
    setState({ fracEdit: null });
    api?.focus();
  };

  if (!original.current) {
    queueMicrotask(() => getState().fracEdit && setState({ fracEdit: null }));
    return null;
  }

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>, which: 'n' | 'd') => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      if (which === 'n' && !den.trim()) denRef.current?.focus();
      else close('keep');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close('revert');
    } else if (e.key === 'Tab' || (e.key === 'ArrowDown' && which === 'n') || (e.key === 'ArrowUp' && which === 'd')) {
      e.preventDefault();
      (which === 'n' ? denRef : numRef).current?.focus();
    }
  };
  const onBlur = (e: React.FocusEvent) => {
    if (cardRef.current?.contains(e.relatedTarget as Node)) return;
    close('keep');
  };

  return (
    <div
      ref={cardRef}
      className="g-ui g-frac-edit"
      role="dialog"
      aria-label="Edit fraction"
      style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden' }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <input
        ref={numRef}
        value={num}
        aria-label="Top of the fraction"
        placeholder="top"
        spellCheck={false}
        onChange={(e) => {
          setNum(e.target.value);
          apply(e.target.value, den);
        }}
        onKeyDown={(e) => onKey(e, 'n')}
        onBlur={onBlur}
      />
      <span className="g-frac-edit-bar" />
      <input
        ref={denRef}
        value={den}
        aria-label="Bottom of the fraction"
        placeholder="bottom"
        spellCheck={false}
        onChange={(e) => {
          setDen(e.target.value);
          apply(num, e.target.value);
        }}
        onKeyDown={(e) => onKey(e, 'd')}
        onBlur={onBlur}
      />
      <p className="g-frac-edit-hint">
        H2O becomes H₂O · <b>_</b> subscript · <b>^</b> superscript · <kbd>Enter</kbd> done
      </p>
    </div>
  );
}
