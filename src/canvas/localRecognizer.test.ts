import { describe, expect, it } from 'vitest';
import type { FreedrawElement } from '../core/types';
import { groupIntoLines } from './localRecognizer';

const stroke = (id: string, x: number, y: number, w: number, h: number) =>
  ({ id, type: 'draw', x, y, width: w, height: h, angle: 0, strokeWidth: 2, points: [{ x: 0, y: 0 }, { x: w, y: h }] }) as unknown as FreedrawElement;

describe('groupIntoLines', () => {
  it('splits ink into lines top to bottom and keeps dots and subscripts with their line', () => {
    const lines = groupIntoLines([
      stroke('b1', 10, 120, 30, 50), // second line
      stroke('a1', 10, 0, 30, 50),
      stroke('a2', 50, 5, 30, 45),
      stroke('sub', 85, 40, 10, 18), // subscript hanging below the first line
      stroke('dot', 60, -12, 3, 3), // i-dot above the first line
      stroke('b2', 50, 125, 30, 45),
    ]);
    expect(lines.map((l) => l.map((s) => s.id).sort())).toEqual([['a1', 'a2', 'dot', 'sub'], ['b1', 'b2']]);
  });
});
