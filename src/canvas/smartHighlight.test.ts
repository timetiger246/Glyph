import { describe, expect, it } from 'vitest';
import { createFreedraw, DEFAULT_STYLE, withWorldPoints, worldPoints } from '../core/elements';
import type { FreedrawElement } from '../core/types';
import { joinBars } from './smartHighlight';

const bar = (x0: number, x1: number, y = 100, color = '#ffe14d', thick = 20): FreedrawElement =>
  withWorldPoints({ ...createFreedraw({ x: x0, y }, DEFAULT_STYLE), highlight: true, strokeColor: color, strokeWidth: thick }, [
    { x: x0, y },
    { x: x1, y },
  ]);
const span = (b: FreedrawElement) => worldPoints(b).map((p) => Math.round(p.x));

describe('joinBars', () => {
  it('joins a new bar with one a word gap away on the same line', () => {
    const old = bar(0, 80); // "cell"
    const fresh = bar(105, 220); // "membrane"
    const { bars, absorbed } = joinBars([fresh], [old, fresh]);
    expect(absorbed).toEqual([old.id]);
    expect(span(bars[0])).toEqual([0, 220]);
    expect(bars[0].id).toBe(fresh.id);
  });

  it('chains through several bars', () => {
    const a = bar(0, 50);
    const b = bar(70, 120);
    const fresh = bar(140, 200);
    const { bars, absorbed } = joinBars([fresh], [a, b, fresh]);
    expect(absorbed.sort()).toEqual([a.id, b.id].sort());
    expect(span(bars[0])).toEqual([0, 200]);
  });

  it('leaves bars alone when they are far apart, on another line or another colour', () => {
    const far = bar(0, 80);
    const below = bar(100, 180, 140);
    const green = bar(250, 300, 100, '#5ee35e');
    const fresh = bar(200, 240);
    expect(joinBars([fresh], [far, below, green, fresh]).absorbed).toEqual([]);
  });

  it('never joins a hand-drawn highlight stroke', () => {
    const wobbly = withWorldPoints(bar(0, 80), [{ x: 0, y: 100 }, { x: 40, y: 104 }, { x: 80, y: 100 }]);
    const fresh = bar(100, 160);
    expect(joinBars([fresh], [wobbly, fresh]).absorbed).toEqual([]);
  });
});
