import { describe, expect, it } from 'vitest';
import { createShape, createText, DEFAULT_STYLE } from '../core/elements';
import { docFromText, applyMarks } from '../richtext/model';
import { resizeElement, rotateElement } from './transform';

describe('transforms', () => {
  it('resizes from a corner keeping the opposite corner fixed', () => {
    const r = { ...createShape('rectangle', { x: 0, y: 0 }, DEFAULT_STYLE), width: 100, height: 50 };
    const out = resizeElement(r, 'se', { x: 150, y: 80 }, false);
    expect(out).toMatchObject({ x: 0, y: 0, width: 150, height: 80 });
    const nw = resizeElement(r, 'nw', { x: -20, y: -10 }, false);
    expect(nw).toMatchObject({ x: -20, y: -10, width: 120, height: 60 });
  });

  it('scales text font sizes (and per-run sizes) from a corner, wraps from a side', () => {
    const doc = applyMarks(docFromText('H2O'), { p: 0, o: 1 }, { p: 0, o: 2 }, { va: 'sub', size: 10 });
    const t = { ...createText({ x: 0, y: 0 }, DEFAULT_STYLE, doc), width: 100, height: 28 };
    const big = resizeElement(t, 'se', { x: 200, y: 56 }, false);
    expect(big.type === 'text' && big.fontSize).toBe(40);
    expect(big.type === 'text' && big.doc.paragraphs[0].runs[1].marks).toEqual({ va: 'sub', size: 20 });
    const wrapped = resizeElement(t, 'e', { x: 60, y: 10 }, false);
    expect(wrapped).toMatchObject({ widthMode: 'fixed', width: 60 });
  });

  it('rotates around a pivot', () => {
    const r = { ...createShape('rectangle', { x: 0, y: 0 }, DEFAULT_STYLE), width: 10, height: 10 };
    const out = rotateElement(r, { x: 5, y: 5 }, Math.PI / 2);
    expect(out.angle).toBeCloseTo(Math.PI / 2);
    expect(out.x).toBeCloseTo(0);
  });
});
