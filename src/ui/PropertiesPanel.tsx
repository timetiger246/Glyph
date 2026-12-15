import { applyStyle, deleteSelected, duplicateSelected, patchSelected, reorder } from '../core/actions';
import { PALETTE, PALETTE_TOKENS, cssColor } from '../core/colors';
import { isLinear } from '../core/elements';
import { selectedElements, shallowArrayEq, useApp } from '../core/store';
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
          title={PALETTE[t].label}
        />
      ))}
      <label className={`g-swatch custom${value && !PALETTE_TOKENS.includes(value as never) ? ' on' : ''}`} title="Custom colour">
        <input type="color" value={value && value.startsWith('#') ? value : '#3366ff'} onChange={(e) => onPick(e.target.value)} aria-label="Custom colour" />
      </label>
    </div>
  );
}

function Seg<T extends string | number>({ value, options, onPick, label }: { value: T; options: { v: T; label: string; icon: React.ReactNode }[]; onPick: (v: T) => void; label: string }) {
  return (
    <div className="g-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.v)} className={`g-btn sm${o.v === value ? ' on' : ''}`} onClick={() => onPick(o.v)} role="radio" aria-checked={o.v === value} title={o.label} aria-label={o.label}>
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

export function PropertiesPanel() {
  const tool = useApp((s) => s.tool);
  const editing = useApp((s) => !!s.editingId);
  const sel = useApp((s) => selectedElements(s), shallowArrayEq);
  const style = useApp((s) => s.style);
  const smartWrite = useApp((s) => s.smartWrite);
  const shapes = sel.filter((e) => e.type !== 'text') as Exclude<GlyphElement, { type: 'text' }>[];
  const showShape = SHAPE_TOOLS.has(tool) || shapes.length > 0;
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
            <h4>Stroke</h4>
            <Swatches value={cur.strokeColor} onPick={(c) => applyStyle({ strokeColor: c })} label="Stroke colour" />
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
            <h4>Stroke width</h4>
            <Seg
              label="Stroke width"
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
            <h4>Stroke style</h4>
            <Seg
              label="Stroke style"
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
                  title="Start arrowhead"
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
                  title="End arrowhead"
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
            <span>Convert handwriting to text</span>
          </label>
          {sel.length > 0 && shapes.length === sel.length && shapes.every((s) => s.type === 'draw') && (
            <button className="g-secondary sm" onClick={() => void convertStrokes(shapes as FreedrawElement[])}>
              Convert selection to text
            </button>
          )}
        </section>
      )}
      <section>
        <h4>Opacity</h4>
        <input
          className="g-range"
          type="range"
          min={10}
          max={100}
          step={5}
          value={Math.round(cur.opacity * 100)}
          onChange={(e) => applyStyle({ opacity: Number(e.target.value) / 100 })}
          aria-label="Opacity"
        />
      </section>
      {sel.length > 0 && (
        <section>
          <h4>Layer</h4>
          <div className="g-seg">
            <button className="g-btn sm" onClick={() => reorder('back')} title={`Send to back (${MOD}+⇧+[)`} aria-label="Send to back"><I.back /></button>
            <button className="g-btn sm" onClick={() => reorder('backward')} title={`Send backward (${MOD}+[)`} aria-label="Send backward"><I.backward /></button>
            <button className="g-btn sm" onClick={() => reorder('forward')} title={`Bring forward (${MOD}+])`} aria-label="Bring forward"><I.forward /></button>
            <button className="g-btn sm" onClick={() => reorder('front')} title={`Bring to front (${MOD}+⇧+])`} aria-label="Bring to front"><I.front /></button>
          </div>
          <div className="g-seg">
            <button className="g-btn sm" onClick={duplicateSelected} title={`Duplicate (${MOD}+D)`} aria-label="Duplicate"><I.copy /></button>
            <button className="g-btn sm danger" onClick={deleteSelected} title="Delete (Del)" aria-label="Delete"><I.trash /></button>
          </div>
        </section>
      )}
    </aside>
  );
}
