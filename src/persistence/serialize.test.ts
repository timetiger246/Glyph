import { describe, expect, it } from 'vitest';
import { createImage, createText, DEFAULT_STYLE } from '../core/elements';
import { parseClipboard } from '../richtext/clipboard';
import { parseProject, ProjectError, serializeProject } from './serialize';

const doc = parseClipboard({ html: '<p>H<sub>2</sub>SO<sub>4</sub> and <b>SO<sub>4</sub><sup>2−</sup></b></p><p style="text-align:center">10<sup>-3</sup></p>' })!;

describe('project serialization', () => {
  it('round-trips rich text without flattening it', () => {
    const el = createText({ x: 12.5, y: -40 }, DEFAULT_STYLE, doc, { widthMode: 'fixed', width: 300, angle: 0.3 });
    const json = serializeProject({
      title: 'Chem notes',
      elements: [el],
      appState: { viewport: { x: 1, y: 2, zoom: 1.5 }, grid: false, paper: 'graph', theme: 'dark', style: DEFAULT_STYLE },
    });
    const p = parseProject(json);
    expect(p.elements[0]).toEqual(el);
    expect(p.title).toBe('Chem notes');
    expect(p.appState.viewport).toEqual({ x: 1, y: 2, zoom: 1.5 });
    // Stable: save -> load -> save gives the same data.
    expect(JSON.parse(serializeProject({ title: p.title, elements: p.elements, appState: p.appState }))).toEqual(JSON.parse(json));
  });

  it('keeps locked objects locked and ignores junk lock values', () => {
    const p = parseProject(JSON.stringify({ type: 'glyph', version: 1, elements: [
      { type: 'rectangle', width: 10, height: 5, locked: true },
      { type: 'rectangle', width: 10, height: 5, locked: 'yes' },
    ] }));
    expect(p.elements[0].locked).toBe(true);
    expect(p.elements[1].locked).toBeUndefined();
  });

  it('drops malformed elements instead of failing the file', () => {
    const p = parseProject(JSON.stringify({ type: 'glyph', version: 1, elements: [{ type: 'nope' }, { type: 'line', points: [] }, { type: 'rectangle', x: 'a', width: 10, height: 5 }] }));
    expect(p.elements).toHaveLength(1);
    expect(p.elements[0]).toMatchObject({ type: 'rectangle', x: 0, width: 10 });
  });

  it('sanitizes marks on load', () => {
    const p = parseProject(JSON.stringify({ type: 'glyph', version: 1, elements: [{ type: 'text', doc: { paragraphs: [{ runs: [{ text: 'x', marks: { va: 'evil', b: true, onclick: 'x' } }] }] } }] }));
    expect(p.elements[0]).toMatchObject({ doc: { paragraphs: [{ runs: [{ text: 'x', marks: { b: true } }] }] } });
  });

  it('round-trips pasted images and rejects unsafe sources', () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const el = createImage({ x: 10, y: 20 }, png, 120, 80, 0.5);
    const p = parseProject(serializeProject({
      title: 'Images',
      elements: [
        el,
        { ...el, id: 'remote', src: 'https://example.com/a.png' },
        { ...el, id: 'svg', src: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
        { ...el, id: 'js', src: 'javascript:alert(1)' },
      ],
      appState: { viewport: { x: 0, y: 0, zoom: 1 }, grid: true, theme: 'light', style: DEFAULT_STYLE },
    }));
    expect(p.elements).toHaveLength(1);
    expect(p.elements[0]).toEqual(el);
  });

  it('rejects non-Glyph files with a clear message', () => {
    expect(() => parseProject('{"type":"excalidraw"}')).toThrow(ProjectError);
    expect(() => parseProject('not json')).toThrow('not valid JSON');
  });
});
