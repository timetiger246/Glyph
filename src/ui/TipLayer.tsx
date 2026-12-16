/**
 * One tooltip style for every button: anything with data-tip="…" gets the
 * same styled tooltip as the toolbar, drawn in a fixed layer so panels that
 * scroll can't clip it.
 */
import { useEffect, useState } from 'react';

type Shown = { text: string; x: number; y: number; above: boolean } | null;

export function TipLayer() {
  const [tip, setTip] = useState<Shown>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: Element | null = null;
    const show = (el: Element) => {
      const r = el.getBoundingClientRect();
      const above = r.bottom + 40 > window.innerHeight;
      setTip({ text: el.getAttribute('data-tip') ?? '', x: r.left + r.width / 2, y: above ? r.top - 8 : r.bottom + 8, above });
    };
    const onOver = (e: PointerEvent) => {
      const el = (e.target as Element).closest?.('[data-tip]') ?? null;
      if (el === current) return;
      current = el;
      clearTimeout(timer);
      setTip(null);
      if (!el) return;
      // Touch: show right away for a moment, since there's no hover.
      if (e.pointerType !== 'mouse') {
        show(el);
        timer = setTimeout(() => setTip(null), 1300);
      } else timer = setTimeout(() => show(el), 150);
    };
    const hide = () => {
      clearTimeout(timer);
      current = null;
      setTip(null);
    };
    window.addEventListener('pointerover', onOver);
    const onDown = (e: PointerEvent) => e.pointerType === 'mouse' && hide();
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      window.removeEventListener('pointerover', onOver);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);
  if (!tip) return null;
  const [label, keys] = splitKeys(tip.text);
  return (
    <span
      className="g-tip g-tip-float"
      role="tooltip"
      style={{ left: tip.x, top: tip.y, transform: `translate(-50%, ${tip.above ? '-100%' : '0'})` }}
    >
      {label}
      {keys && <kbd>{keys}</kbd>}
    </span>
  );
}

/** "Duplicate (Ctrl+D)" → ["Duplicate", "Ctrl+D"]. */
function splitKeys(text: string): [string, string | null] {
  const m = /^(.*?)\s*\(([^()]*(?:Ctrl|⌘|Del|Shift|Alt|⇧|Enter|Esc)[^()]*)\)$/.exec(text);
  return m ? [m[1], m[2]] : [text, null];
}
