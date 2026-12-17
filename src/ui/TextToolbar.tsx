import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cssColor } from '../core/colors';
import { commonBounds, elementBounds, worldToScreen } from '../core/geometry';
import { getState, selectedElements, shallowArrayEq, useApp } from '../core/store';
import type { TextElement } from '../core/types';
import {
  insertFraction, insertSymbol, runClearFormatting, runFormatScience, selectionMarkState, setFontFamily, setFontSize, setTextAlign,
  setTextColor, toggleMark,
} from '../canvas/textCommands';
import { MOD } from './Chrome';
import { I } from './icons';
import { Swatches } from './PropertiesPanel';

const SYMBOLS: { title: string; items: string[] }[] = [
  { title: 'Greek', items: [...'αβγδεζηθικλμνξπρστυφχψω', ...'ΓΔΘΛΞΠΣΦΨΩ'] },
  { title: 'Chemistry', items: ['→', '⇌', '⟶', '↑', '↓', '°', 'Δ', '·', '‡', '⁺', '⁻', '±', '≡', '℃', 'Å'] },
  { title: 'Math', items: ['×', '÷', '−', '±', '∓', '≈', '≠', '≤', '≥', '∞', '√', '∑', '∏', '∫', '∂', '∇', '∝', '∈', '∉', '⊂', '∪', '∩', '∀', '∃', '⇒', '⇔', 'ℏ', 'ℓ', '′', '″', '½', '⅓', '¼', '‰'] },
];

const SIZES = [12, 14, 16, 20, 24, 28, 36, 48, 64, 96];

const noBlur = (e: React.PointerEvent | React.MouseEvent) => e.preventDefault();

function Pop({ open, children }: { open: boolean; children: React.ReactNode }) {
  if (!open) return null;
  return (
    <div className="g-pop" onPointerDown={noBlur}>
      {children}
    </div>
  );
}

export function TextToolbar() {
  const editingId = useApp((s) => s.editingId);
  const sel = useApp((s) => selectedElements(s), shallowArrayEq);
  const v = useApp((s) => s.viewport);
  const editor = useApp((s) => s.editor);
  const moving = useApp((s) => s.moving);
  const [pop, setPop] = useState<null | 'color' | 'symbols' | 'size'>(null);
  const barRef = useRef<HTMLDivElement>(null);
  // Keep the whole bar on screen near the window edges.
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const half = bar.offsetWidth / 2;
    const want = parseFloat(bar.dataset.x ?? '0');
    bar.style.left = `${Math.max(half + 8, Math.min(window.innerWidth - half - 8, want))}px`;
  });

  const texts = sel.filter((e): e is TextElement => e.type === 'text');
  const show = editingId ? texts.length === 1 : texts.length > 0 && texts.length === sel.length;
  useEffect(() => setPop(null), [editingId, show]);
  if (!show) return null;

  const b = commonBounds(texts)!;
  const tl = worldToScreen({ x: b.x, y: b.y }, v);
  const br = worldToScreen({ x: b.x + b.width, y: b.y + b.height }, v);
  const left = (tl.x + br.x) / 2;
  // Leave room for the rotation handle when the box is selected but not being edited.
  const gap = editingId ? 12 : 40;
  // Prefer above the text, but not on top of other notes: if something sits where
  // the bar would go and there's a clear spot below, put it below instead.
  const BAR_H = 44;
  const BAR_HALF_W = 260;
  const ids = new Set(texts.map((t) => t.id));
  const covers = (y0: number, y1: number) =>
    getState().elements.some((el) => {
      if (ids.has(el.id)) return false;
      const eb = elementBounds(el);
      const a = worldToScreen({ x: eb.x, y: eb.y }, v);
      const z = worldToScreen({ x: eb.x + eb.width, y: eb.y + eb.height }, v);
      return a.x < left + BAR_HALF_W && z.x > left - BAR_HALF_W && a.y < y1 && z.y > y0;
    });
  const roomAbove = tl.y > 130;
  const roomBelow = br.y + gap + BAR_H < window.innerHeight - 70;
  const above = roomAbove && !(covers(tl.y - gap - BAR_H, tl.y - gap) && roomBelow && !covers(br.y + gap, br.y + gap + BAR_H));
  const top = above ? tl.y - gap : br.y + gap;

  const ms = editingId ? editor?.marks : selectionMarkState();
  const base = texts[0];
  const size = ms && typeof ms.size === 'number' ? ms.size : base.fontSize;
  const color = ms && typeof ms.color === 'string' ? ms.color : base.color;
  const align = ms?.align ?? 'left';

  const btn = (on: boolean | undefined, label: string, keys: string, onClick: () => void, content: React.ReactNode) => (
    <button className={`g-btn sm${on ? ' on' : ''}`} onPointerDown={noBlur} onClick={onClick} aria-label={label} aria-pressed={!!on} data-tip={keys ? `${label} (${keys})` : label}>
      {content}
    </button>
  );

  return (
    <div
      ref={barRef}
      data-x={left}
      className={`g-ui g-texttb${above ? ' above' : ' below'}${moving ? ' moving' : ''}`}
      style={{ left, top }}
      role="toolbar"
      aria-label="Text formatting"
      onPointerDown={(e) => {
        if (!(e.target as Element).closest('input, select')) e.preventDefault();
      }}
    >
      <select
        className="g-select"
        value={base.fontFamily}
        onChange={(e) => setFontFamily(e.target.value as TextElement['fontFamily'])}
        aria-label="Font"
      >
        <option value="hand">Hand</option>
        <option value="sans">Sans</option>
        <option value="serif">Serif</option>
        <option value="mono">Mono</option>
      </select>
      <div className="g-size">
        <button className="g-btn xs" onPointerDown={noBlur} onClick={() => setFontSize(Math.max(6, Math.round(size) - (size > 24 ? 4 : 2)))} aria-label="Smaller">
          <I.minus />
        </button>
        <button className="g-size-val" onPointerDown={noBlur} onClick={() => setPop(pop === 'size' ? null : 'size')} aria-label="Font size">
          {ms?.size === 'mixed' ? '–' : Math.round(size * 10) / 10}
        </button>
        <button className="g-btn xs" onPointerDown={noBlur} onClick={() => setFontSize(Math.round(size) + (size >= 24 ? 4 : 2))} aria-label="Larger">
          <I.plus />
        </button>
        <Pop open={pop === 'size'}>
          <div className="g-size-list">
            {SIZES.map((s) => (
              <button key={s} className={`g-menu-item${Math.round(size) === s ? ' on' : ''}`} onClick={() => (setFontSize(s), setPop(null))}>
                {s}
              </button>
            ))}
          </div>
        </Pop>
      </div>
      <span className="g-sep" />
      {btn(ms?.b, 'Bold', `${MOD}+B`, () => toggleMark('b'), <b className="g-glyph">B</b>)}
      {btn(ms?.i, 'Italic', `${MOD}+I`, () => toggleMark('i'), <i className="g-glyph serif">I</i>)}
      {btn(ms?.u, 'Underline', `${MOD}+U`, () => toggleMark('u'), <u className="g-glyph">U</u>)}
      {btn(ms?.s, 'Strikethrough', `${MOD}+⇧+X`, () => toggleMark('s'), <s className="g-glyph">S</s>)}
      <span className="g-sep" />
      {btn(ms?.va === 'sub', 'Subscript', `${MOD}+,`, () => toggleMark('sub'), <span className="g-glyph">x<sub>2</sub></span>)}
      {btn(ms?.va === 'sup', 'Superscript', `${MOD}+.`, () => toggleMark('sup'), <span className="g-glyph">x<sup>2</sup></span>)}
      <span className="g-sep" />
      <div className="g-rel">
        <button className="g-btn sm" onPointerDown={noBlur} onClick={() => setPop(pop === 'color' ? null : 'color')} aria-label="Text colour" data-tip="Text colour">
          <span className="g-color-dot" style={{ background: cssColor(color) }} />
        </button>
        <Pop open={pop === 'color'}>
          <Swatches value={color} onPick={(c) => setTextColor(c)} label="Text colour" />
        </Pop>
      </div>
      <div className="g-seg tight">
        {btn(align === 'left', 'Align left', '', () => setTextAlign('left'), <I.alignLeft />)}
        {btn(align === 'center', 'Align centre', '', () => setTextAlign('center'), <I.alignCenter />)}
        {btn(align === 'right', 'Align right', '', () => setTextAlign('right'), <I.alignRight />)}
      </div>
      <span className="g-sep" />
      {editingId && (
        <div className="g-rel">
          {btn(pop === 'symbols', 'Symbols', '', () => setPop(pop === 'symbols' ? null : 'symbols'), <I.omega />)}
          <Pop open={pop === 'symbols'}>
            <div className="g-symbols">
              {SYMBOLS.map((g) => (
                <div key={g.title}>
                  <h4>{g.title}</h4>
                  <div className="g-symbol-grid">
                    {g.items.map((s, i) => (
                      <button key={g.title + i} className="g-symbol" onClick={() => insertSymbol(s)}>
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Pop>
        </div>
      )}
      {editingId &&
        btn(
          false,
          'Fraction',
          `${MOD}+⇧+/`,
          insertFraction,
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
            <rect x="8" y="2.5" width="8" height="6.5" rx="1.2" />
            <path d="M5 12h14" />
            <rect x="8" y="15" width="8" height="6.5" rx="1.2" />
          </svg>,
        )}
      {btn(false, 'Format science: H2O → H₂O, x^2 → x², Ca2+ → Ca²⁺', `${MOD}+⇧+F`, runFormatScience, <I.flask />)}
      {btn(false, 'Clear formatting', `${MOD}+\\`, runClearFormatting, <I.eraseFormat />)}
    </div>
  );
}
