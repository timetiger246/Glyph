import { beforeEach, describe, expect, it } from 'vitest';
import { createShape, DEFAULT_STYLE } from './elements';
import {
  applyExternalElements, clearHistory, getState, pushHistory, redo, resetState, snapshot, undo, updateElements, updateElementsSilently,
} from './store';
import type { GlyphElement } from './types';

const rect = (x: number): GlyphElement => createShape('rectangle', { x, y: 0 }, DEFAULT_STYLE);
const xs = () => getState().elements.map((e) => e.x);

describe('undo with collaborators', () => {
  beforeEach(() => {
    resetState({ elements: [] });
    clearHistory();
  });

  it('undo alone restores the exact board (unchanged behaviour)', () => {
    const a = rect(0);
    updateElements((els) => [...els, a]);
    updateElements((els) => els.map((e) => ({ ...e, x: 10 })));
    undo();
    expect(xs()).toEqual([0]);
    undo();
    expect(getState().elements).toEqual([]);
    redo();
    redo();
    expect(xs()).toEqual([10]);
  });

  it('undo reverts only my change and keeps what someone else added since', () => {
    const mine = rect(0);
    updateElements((els) => [...els, mine]);
    const theirs = rect(500);
    applyExternalElements([...getState().elements, theirs], [theirs.id]);
    undo();
    expect(getState().elements.map((e) => e.id)).toEqual([theirs.id]);
    redo();
    expect(getState().elements.map((e) => e.id).sort()).toEqual([mine.id, theirs.id].sort());
  });

  it('a step that spans someone else’s edit does not undo their edit', () => {
    const a = rect(0);
    const b = rect(100);
    updateElements(() => [a, b]);
    // I start dragging a; they move b while my drag is still going.
    const before = snapshot();
    updateElementsSilently((els) => els.map((e) => (e.id === a.id ? { ...e, x: 50 } : e)));
    applyExternalElements(
      getState().elements.map((e) => (e.id === b.id ? { ...e, x: 900 } : e)),
      [b.id],
    );
    pushHistory(before);
    undo();
    expect(xs()).toEqual([0, 900]);
  });

  it('does not bring back something a collaborator deleted', () => {
    const a = rect(0);
    updateElements(() => [a]);
    updateElements((els) => els.map((e) => ({ ...e, x: 30 })));
    applyExternalElements([], [a.id]);
    undo();
    expect(getState().elements).toEqual([]);
  });
});
