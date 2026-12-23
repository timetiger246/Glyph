import { memo, useLayoutEffect, useRef } from 'react';
import { cssColor } from '../core/colors';
import { HIGHLIGHT_ALPHA, dashArray, shapePaths } from '../core/shapes';
import { patchElement } from '../core/store';
import type { GlyphElement, ImageElement, TextElement } from '../core/types';
import { useTextEditor } from './useTextEditor';

export const FONT_CLASS: Record<TextElement['fontFamily'], string> = {
  hand: 'f-hand',
  sans: 'f-sans',
  serif: 'f-serif',
  mono: 'f-mono',
};

function rotation(angle: number) {
  return angle ? `rotate(${angle}rad)` : undefined;
}

const ShapeView = memo(function ShapeView({ el, fading }: { el: Exclude<GlyphElement, TextElement | ImageElement>; fading: boolean }) {
  const paths = shapePaths(el);
  if (!paths) return null;
  const stroke = cssColor(el.strokeColor);
  const fill = paths.closed && el.fillStyle !== 'none' ? cssColor(el.fillColor) : 'none';
  const dash = dashArray(el.strokeStyle, el.strokeWidth);
  return (
    <svg
      className="g-el g-shape"
      data-id={el.id}
      style={{
        left: el.x,
        top: el.y,
        width: Math.max(el.width, 1),
        height: Math.max(el.height, 1),
        transform: rotation(el.angle),
        opacity: fading ? el.opacity * 0.25 : el.opacity,
      }}
    >
      {paths.ink ? (
        <path d={paths.body} fill={stroke} fillOpacity={paths.highlight ? HIGHLIGHT_ALPHA : undefined} className={paths.highlight ? 'g-hl' : undefined} />
      ) : (
      <path
        d={paths.body}
        fill={fill}
        fillOpacity={el.fillStyle === 'tint' ? 0.16 : 1}
        stroke={stroke}
        strokeWidth={el.strokeWidth}
        strokeDasharray={dash}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      )}
      {paths.extras.map((d, i) => (
        <path key={i} d={d} fill="none" stroke={stroke} strokeWidth={el.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </svg>
  );
});

const TextView = memo(function TextView({ el, editing, fading }: { el: TextElement; editing: boolean; fading: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useTextEditor(ref, el, editing);

  // Keep the stored box size in sync with the rendered text (auto-resize).
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      const w = el.widthMode === 'fixed' ? el.width : Math.ceil(node.offsetWidth);
      const h = Math.ceil(node.offsetHeight);
      if (Math.abs(w - el.width) > 0.5 || Math.abs(h - el.height) > 0.5) patchElement<TextElement>(el.id, { width: w, height: h }, false);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    return () => ro.disconnect();
  }, [el.id, el.doc, el.fontSize, el.fontFamily, el.width, el.height, el.widthMode]);

  return (
    <div
      ref={ref}
      className={`g-el g-text ${FONT_CLASS[el.fontFamily]}${el.widthMode === 'fixed' ? ' fixed' : ''}${editing ? ' editing' : ''}`}
      data-id={el.id}
      contentEditable={editing}
      suppressContentEditableWarning
      spellCheck={editing}
      role={editing ? 'textbox' : undefined}
      aria-multiline={editing || undefined}
      style={{
        left: el.x,
        top: el.y,
        width: el.widthMode === 'fixed' ? el.width : undefined,
        fontSize: el.fontSize,
        color: cssColor(el.color),
        transform: rotation(el.angle),
        opacity: fading ? el.opacity * 0.25 : el.opacity,
      }}
    />
  );
});

const ImageView = memo(function ImageView({ el, fading }: { el: ImageElement; fading: boolean }) {
  return (
    <img
      className="g-el g-image"
      data-id={el.id}
      src={el.src}
      alt=""
      draggable={false}
      style={{
        left: el.x,
        top: el.y,
        width: Math.max(el.width, 1),
        height: Math.max(el.height, 1),
        transform: rotation(el.angle),
        opacity: fading ? el.opacity * 0.25 : el.opacity,
      }}
    />
  );
});

export const ElementView = memo(function ElementView({ el, editing, fading }: { el: GlyphElement; editing: boolean; fading: boolean }) {
  if (el.type === 'text') return <TextView el={el} editing={editing} fading={fading} />;
  if (el.type === 'image') return <ImageView el={el} fading={fading} />;
  return <ShapeView el={el} fading={fading} />;
});
