import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createShape, DEFAULT_STYLE } from '../core/elements';
import type { GlyphElement } from '../core/types';
import { assignZ, ElementBinding, type Entry } from './binding';
import { normalizeCode, formatCode, makeCode } from './protocol';

/** Two documents wired together like two browsers in one room. */
function pair() {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.on('update', (u: Uint8Array, origin: unknown) => origin !== 'net' && Y.applyUpdate(b, u, 'net'));
  b.on('update', (u: Uint8Array, origin: unknown) => origin !== 'net' && Y.applyUpdate(a, u, 'net'));
  return [new ElementBinding(a.getMap<Entry>('elements')), new ElementBinding(b.getMap<Entry>('elements'))];
}

const rect = (x: number): GlyphElement => createShape('rectangle', { x, y: 0 }, DEFAULT_STYLE);

describe('invite codes', () => {
  it('makes 8-character codes without look-alike characters', () => {
    for (let i = 0; i < 200; i++) {
      const c = makeCode();
      expect(c).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    }
  });
  it('accepts codes typed loosely and pasted invite links', () => {
    expect(normalizeCode('abcd-efgh')).toBe('ABCDEFGH');
    expect(normalizeCode(' ABCD EFGH ')).toBe('ABCDEFGH');
    expect(normalizeCode('https://glypha.app/#join=WXYZ-2345')).toBe('WXYZ2345');
    expect(normalizeCode('ABCD-EFG')).toBeNull();
    expect(normalizeCode('ABCD-EFG0')).toBeNull();
    expect(formatCode('ABCDEFGH')).toBe('ABCD-EFGH');
  });
});

describe('stacking keys', () => {
  it('keeps existing keys and fits new elements between them', () => {
    const els = [rect(0), rect(1), rect(2)];
    const known = new Map([
      [els[0].id, 0],
      [els[2].id, 1],
    ]);
    const z = assignZ(els, known);
    expect(z[0]).toBe(0);
    expect(z[2]).toBe(1);
    expect(z[1]).toBeGreaterThan(0);
    expect(z[1]).toBeLessThan(1);
  });
  it('moving one element to the back rewrites only that element', () => {
    const els = [rect(0), rect(1), rect(2), rect(3)];
    const known = new Map(els.map((e, i) => [e.id, i]));
    const moved = [els[3], els[0], els[1], els[2]];
    const z = assignZ(moved, known);
    expect(z.slice(1)).toEqual([0, 1, 2]);
    expect(z[0]).toBeLessThan(0);
  });
});

describe('element binding', () => {
  it('sends a board to another person and keeps element identity', () => {
    const [a, b] = pair();
    const els = [rect(0), rect(50)];
    a.seed(els);
    const got = b.pull();
    expect(got).toEqual(els);
    // Pulling again without changes gives the very same objects (no re-render).
    const again = b.pull();
    expect(again[0]).toBe(got[0]);
    // Our own elements come back as the same objects too.
    expect(a.pull()[1]).toBe(els[1]);
  });

  it('merges edits made at the same time by two people', () => {
    const [a, b] = pair();
    const r1 = rect(0);
    const r2 = rect(100);
    a.seed([r1, r2]);
    const bEls = b.pull();
    // A moves r1 while B recolours r2 and adds a new shape.
    a.push([{ ...r1, x: 40 }, r2]);
    const r3 = rect(200);
    b.push([bEls[0], { ...bEls[1], strokeColor: 'red' } as GlyphElement, r3]);
    const fromA = a.pull();
    const fromB = b.pull();
    expect(fromA.map((e) => e.id)).toEqual([r1.id, r2.id, r3.id]);
    expect(fromA).toEqual(fromB);
    expect(fromA[0].x).toBe(40);
    expect((fromA[1] as { strokeColor: string }).strokeColor).toBe('red');
  });

  it('syncs deletes and stacking order', () => {
    const [a, b] = pair();
    const els = [rect(0), rect(1), rect(2)];
    a.seed(els);
    b.pull();
    a.push([els[2], els[0]]); // delete the middle one, send the last to the back
    expect(b.pull().map((e) => e.id)).toEqual([els[2].id, els[0].id]);
  });

  it('drops malformed elements from the network', () => {
    const [a, b] = pair();
    a.map.set('bad', { e: { type: 'script', x: 1 } as unknown as GlyphElement, z: 0 });
    a.map.set('good', { e: rect(0), z: 1 });
    const got = b.pull();
    expect(got).toHaveLength(1);
    expect(got[0].id).toBe('good');
  });
});

describe('text sizes', () => {
  it('a size measured for someone else’s text stays local, so two computers never fight over it', async () => {
    const { createText } = await import('../core/elements');
    const { docFromText } = await import('../richtext/model');
    const [a, b] = pair();
    let writes = 0;
    b.map.doc!.on('update', (_u: Uint8Array, origin: unknown) => origin !== 'net' && writes++);
    const t = createText({ x: 0, y: 0 }, DEFAULT_STYLE, docFromText('hello'), { width: 100, height: 30 });
    a.seed([t]);
    const onB = b.pull();
    // B's fonts measure it 2px wider: kept on B, not sent.
    const measured = { ...onB[0], width: 102 } as GlyphElement;
    b.push([measured]);
    expect(writes).toBe(0);
    expect(b.pull()[0]).toBe(measured);
    // A's own measurement of its own text is shared.
    a.push([{ ...t, width: 101 } as GlyphElement]);
    expect(b.pull()[0].width).toBe(101);
    // Real edits by B are sent, size included.
    const edited = { ...b.pull()[0], x: 50, width: 103 } as GlyphElement;
    b.push([edited]);
    expect(writes).toBe(1);
    expect(a.pull()[0].x).toBe(50);
  });
});
