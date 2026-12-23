import { applyStyle, deleteSelected, duplicateSelected, groupSelected, lockElements, patchSelected, reorder, ungroupSelected } from '../core/actions';
import { PALETTE, PALETTE_TOKENS, cssColor } from '../core/colors';
import { isLinear } from '../core/elements';
import { getState, selectedElements, setState, shallowArrayEq, useApp } from '../core/store';
import { HIGHLIGHT_COLORS, HIGHLIGHT_WIDTHS } from '../core/shapes';
import type { FreedrawElement, GlyphElement, StyleDefaults } from '../core/types';
import { convertStrokes, setSmartWrite } from '../canvas/smartWrite';
import { MOD } from './Chrome';
import { I } from './icons';

const SHAPE_TOOLS = new Set(['rectangle', 'ellipse', 'arrow', 'line', 'draw']);

export function Swatches({ value, onPick, label }: { value: string | null; onPick: (c: string) => void; label: string }) {
  return (
    <div className="g-swatches" role="radiogroup" aria-label={label}>
      {PALETTE_TOKENS.map((t) => (
        <button
          key={t}
          className={`g-swatch${value === t ? ' on' : ''}`}
          style={{ ['--sw' as string]: cssColor(t) }}
          onClick={() => onPick(t)}
          role="radio"
          aria-checked={value === t}
          aria-label={PALETTE[t].label}
          data-tip={PALETTE[t].label}
        />
      ))}
      <label className={`g-swatch custom${value && !PALETTE_TOKENS.includes(value as never) ? ' on' : ''}`} data-tip="Custom colour">
        <input type="color" value={value && value.startsWith('#') ? value : '#3366ff'} onChange={(e) => onPick(e.target.value)} aria-label="Custom colour" />
      </label>
    </div>
  );
}

function Seg<T extends string | number>({ value, options, onPick, label }: { value: T; options: { v: T; label: string; icon: React.ReactNode }[]; onPick: (v: T) => void; label: string }) {
  return (
    <div className="g-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.v)} className={`g-btn sm${o.v === value ? ' on' : ''}`} onClick={() => onPick(o.v)} role="radio" aria-checked={o.v === value} data-tip={o.label} aria-label={o.label}>
          {o.icon}
        </button>
      ))}
    </div>
  );
}

const widthIcon = (w: number) => (
  <svg width="18" height="18" viewBox="0 0 24 24">
    <path d="M4 12h16" stroke="currentColor" strokeWidth={w} strokeLinecap="round" />
  </svg>
);
const dashIcon = (d?: string) => (
  <svg width="18" height="18" viewBox="0 0 24 24">
    <path d="M3 12h18" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeDasharray={d} />
  </svg>
);

function HighlighterPanel({ sel }: { sel: FreedrawElement[] }) {
  const color = useApp((s) => s.highlightColor);
  const width = useApp((s) => s.highlightWidth);
  const smart = useApp((s) => s.smartHighlight);
  const curColor = sel[0]?.strokeColor ?? color;
  const curWidth = sel[0]?.strokeWidth ?? width;
  const set = (patch: { strokeColor?: string; strokeWidth?: number }) => {
    // Remember the choice for the next stroke, and restyle any selected highlights.
    setState({ ...(patch.strokeColor ? { highlightColor: patch.strokeColor } : {}), ...(patch.strokeWidth ? { highlightWidth: patch.strokeWidth } : {}) });
    if (sel.length) patchSelected((e) => (e.type === 'draw' && e.highlight ? { ...e, ...patch } : e));
  };
  return (
    <aside className="g-ui g-panel scroll" aria-label="Highlighter">
      <section>
        <h4>Highlighter</h4>
        <div className="g-swatches" role="radiogroup" aria-label="Highlighter colour">
          {HIGHLIGHT_COLORS.map((c) => (
            <button
              key={c.v}
              className={`g-swatch${curColor === c.v ? ' on' : ''}`}
              style={{ ['--sw' as string]: c.v }}
              onClick={() => set({ strokeColor: c.v })}
              role="radio"
              aria-checked={curColor === c.v}
              aria-label={c.label}
              data-tip={c.label}
            />
          ))}
        </div>
      </section>
      <section>
        <h4>Thickness</h4>
        <Seg
          label="Highlighter thickness"
          value={curWidth}
          onPick={(v) => set({ strokeWidth: v })}
          options={HIGHLIGHT_WIDTHS.map((w, i) => ({ v: w, label: ['Thin', 'Medium', 'Wide'][i], icon: widthIcon(3 + i * 3) }))}
        />
      </section>
      <section>
        <h4>Smart Highlight</h4>
        <label className="g-toggle">
          <input type="checkbox" checked={smart} onChange={(e) => setState({ smartHighlight: e.target.checked })} />
          <span className="g-toggle-track" />
          <span>Snap neatly onto words</span>
        </label>
      </section>
      {sel.length > 0 && (
        <section>
          <h4>Actions</h4>
          <div className="g-seg tight">
            <button className="g-btn sm" onClick={duplicateSelected} data-tip={`Duplicate (${MOD}+D)`} aria-label="Duplicate"><I.duplicate /></button>
            <button className="g-btn sm" onClick={() => lockElements(getState().selectedIds)} data-tip={`Lock (${MOD}+⇧+L)`} aria-label="Lock"><I.lock /></button>
            <button className="g-btn sm danger" onClick={deleteSelected} data-tip="Delete (Del)" aria-label="Delete"><I.trash /></button>
          </div>
        </section>
      )}
    </aside>
  );
}

export function PropertiesPanel() {
  const tool = useApp((s) => s.tool);
  const editing = useApp((s) => !!s.editingId);
  const sel = useApp((s) => selectedElements(s), shallowArrayEq);
  const style = useApp((s) => s.style);
  const smartWrite = useApp((s) => s.smartWrite);
  const shapes = sel.filter((e) => e.type !== 'text' && e.type !== 'image') as Exclude<GlyphElement, { type: 'text' | 'image' }>[];
  const highlights = sel.filter((e): e is FreedrawElement => e.type === 'draw' && !!e.highlight);
  if (!editing && (tool === 'highlighter' || (sel.length > 0 && highlights.length === sel.length))) return <HighlighterPanel sel={highlights} />;
  const showShape = SHAPE_TOOLS.has(tool) || shapes.length > 0;
  const grouped = !!sel[0]?.groupId && sel.every((e) => e.groupId === sel[0].groupId);
  if (editing || (!showShape && sel.length === 0)) return null;

  const first = shapes[0];
  const cur: StyleDefaults = first
    ? { ...style, strokeColor: first.strokeColor, fillColor: first.fillColor, fillStyle: first.fillStyle, strokeWidth: first.strokeWidth, strokeStyle: first.strokeStyle, opacity: first.opacity, roundness: first.type === 'rectangle' ? first.roundness : style.roundness }
    : { ...style, opacity: sel[0]?.opacity ?? style.opacity };
  const kinds = new Set(shapes.map((s) => s.type));
  if (!sel.length) kinds.add(tool as never);
  const closed = kinds.has('rectangle') || kinds.has('ellipse');
  const linear = shapes.filter(isLinear);
  const showArrows = linear.length > 0 || tool === 'arrow' || tool === 'line';

  return (
    <aside className="g-ui g-panel scroll" aria-label="Style">
      {showShape && (
        <>
          <section>
            <h4>Colour</h4>
            <Swatches value={cur.strokeColor} onPick={(c) => applyStyle({ strokeColor: c })} label="Colour" />
          </section>
          {closed && (
            <section>
              <h4>Fill</h4>
              <Seg
                label="Fill style"
                value={cur.fillStyle}
                onPick={(v) => applyStyle({ fillStyle: v })}
                options={[
                  { v: 'none', label: 'No fill', icon: <span className="g-fill none" /> },
                  { v: 'tint', label: 'Tinted', icon: <span className="g-fill tint" style={{ ['--sw' as string]: cssColor(cur.fillColor) }} /> },
                  { v: 'solid', label: 'Solid', icon: <span className="g-fill solid" style={{ ['--sw' as string]: cssColor(cur.fillColor) }} /> },
                ]}
              />
              {cur.fillStyle !== 'none' && <Swatches value={cur.fillColor} onPick={(c) => applyStyle({ fillColor: c })} label="Fill colour" />}
            </section>
          )}
          <section>
            <h4>Thickness</h4>
            <Seg
              label="Thickness"
              value={cur.strokeWidth}
              onPick={(v) => applyStyle({ strokeWidth: v })}
              options={[
                { v: 1, label: 'Thin', icon: widthIcon(1.2) },
                { v: 2, label: 'Regular', icon: widthIcon(2.2) },
                { v: 4, label: 'Bold', icon: widthIcon(4) },
                { v: 7, label: 'Heavy', icon: widthIcon(6) },
              ]}
            />
          </section>
          {!(kinds.size === 1 && kinds.has('draw')) && (
          <section>
            <h4>Line style</h4>
            <Seg
              label="Line style"
              value={cur.strokeStyle}
              onPick={(v) => applyStyle({ strokeStyle: v })}
              options={[
                { v: 'solid', label: 'Solid', icon: dashIcon() },
                { v: 'dashed', label: 'Dashed', icon: dashIcon('5 4') },
                { v: 'dotted', label: 'Dotted', icon: dashIcon('0.1 4') },
              ]}
            />
          </section>
          )}
          {(kinds.has('rectangle') || tool === 'rectangle') && (
            <section>
              <h4>Corners</h4>
              <Seg
                label="Corners"
                value={cur.roundness}
                onPick={(v) => applyStyle({ roundness: v })}
                options={[
                  { v: 'sharp', label: 'Sharp', icon: <svg width="18" height="18" viewBox="0 0 24 24"><path d="M5 19V5h14" fill="none" stroke="currentColor" strokeWidth="2" /></svg> },
                  { v: 'round', label: 'Rounded', icon: <svg width="18" height="18" viewBox="0 0 24 24"><path d="M5 19v-8a6 6 0 016-6h8" fill="none" stroke="currentColor" strokeWidth="2" /></svg> },
                ]}
              />
            </section>
          )}
          {showArrows && linear.length > 0 && (
            <section>
              <h4>Arrowheads</h4>
              <div className="g-seg">
                <button
                  className={`g-btn sm${linear.every((l) => l.startArrow) ? ' on' : ''}`}
                  onClick={() => {
                    const on = !linear.every((l) => l.startArrow);
                    patchSelected((e) => (isLinear(e) ? { ...e, startArrow: on } : e));
                  }}
                  aria-label="Start arrowhead"
                  data-tip="Start arrowhead"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M20 12H4M9 7l-5 5 5 5" /></svg>
                </button>
                <button
                  className={`g-btn sm${linear.every((l) => l.endArrow) ? ' on' : ''}`}
                  onClick={() => {
                    const on = !linear.every((l) => l.endArrow);
                    patchSelected((e) => (isLinear(e) ? { ...e, endArrow: on } : e));
                  }}
                  aria-label="End arrowhead"
                  data-tip="End arrowhead"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 12h16M15 7l5 5-5 5" /></svg>
                </button>
              </div>
            </section>
          )}
        </>
      )}
      {(tool === 'draw' || (shapes.length > 0 && shapes.every((s) => s.type === 'draw'))) && (
        <section>
          <h4>Smart Write</h4>
          <label className="g-toggle">
            <input type="checkbox" checked={smartWrite} onChange={(e) => void setSmartWrite(e.target.checked)} />
            <span className="g-toggle-track" />
            <span>Turn handwriting into text</span>
          </label>
          {sel.length > 0 && shapes.length === sel.length && shapes.every((s) => s.type === 'draw') && (
            <button className="g-secondary sm" onClick={() => void convertStrokes(shapes as FreedrawElement[])}>
              Convert selection to text
            </button>
          )}
        </section>
      )}
      <section>
        <h4>
          See-through <span className="g-h4-val">{Math.round((1 - cur.opacity) * 100)}%</span>
        </h4>
        <input
          className="g-range"
          type="range"
          min={0}
          max={90}
          step={5}
          value={Math.round((1 - cur.opacity) * 100)}
          onChange={(e) => applyStyle({ opacity: 1 - Number(e.target.value) / 100 })}
          aria-label="See-through"
        />
      </section>
      {sel.length > 0 && (
        <section>
          <h4>Actions</h4>
          <div className="g-seg tight">
            <button className="g-btn sm" onClick={() => reorder('back')} data-tip={`Send to back (${MOD}+⇧+[)`} aria-label="Send to back"><I.back /></button>
            <button className="g-btn sm" onClick={() => reorder('front')} data-tip={`Bring to front (${MOD}+⇧+])`} aria-label="Bring to front"><I.front /></button>
            <span className="g-sep" />
            <button className="g-btn sm" onClick={duplicateSelected} data-tip={`Duplicate (${MOD}+D)`} aria-label="Duplicate"><I.duplicate /></button>
            {sel.length > 1 && !grouped && <button className="g-btn sm" onClick={groupSelected} data-tip={`Group: move as one (${MOD}+G)`} aria-label="Group"><I.group /></button>}
            {sel.some((e) => e.groupId) && <button className="g-btn sm" onClick={ungroupSelected} data-tip={`Ungroup (${MOD}+⇧+G)`} aria-label="Ungroup"><I.ungroup /></button>}
            <button className="g-btn sm" onClick={() => lockElements(getState().selectedIds)} data-tip={`Lock: can't be moved, edited or erased (${MOD}+⇧+L)`} aria-label="Lock"><I.lock /></button>
            <button className="g-btn sm danger" onClick={deleteSelected} data-tip="Delete (Del)" aria-label="Delete"><I.trash /></button>
          </div>
        </section>
      )}
    </aside>
  );
}
