import { describe, expect, it } from 'vitest';
import {
  FRAC_CHAR, normalizeParagraph, applyMarks, deleteRange, docFromText, docText, insertFragment, insertText, markState, marksAt, normalizeDoc,
  sliceDoc, splitParagraph, setAlign, toggleMarkPatch, type RichDoc,
} from './model';
import { show } from './testutil';

const sulfate: RichDoc = {
  paragraphs: [
    {
      runs: [
        { text: 'The molecular formula is H', marks: {} },
        { text: '2', marks: { va: 'sub' } },
        { text: 'SO', marks: {} },
        { text: '4', marks: { va: 'sub' } },
        { text: ', and the sulfate ion is SO', marks: {} },
        { text: '4', marks: { va: 'sub' } },
        { text: '2−', marks: { va: 'sup' } },
        { text: '.', marks: {} },
      ],
    },
  ],
};

describe('rich text model', () => {
  it('keeps sub/superscripts as independent runs', () => {
    expect(show(sulfate)).toEqual(['The molecular formula is H[2:sub]SO[4:sub], and the sulfate ion is SO[4:sub][2−:sup].']);
  });

  it('applies a mark to part of a run', () => {
    const doc = docFromText('H2O');
    const out = applyMarks(doc, { p: 0, o: 1 }, { p: 0, o: 2 }, { va: 'sub' });
    expect(show(out)).toEqual(['H[2:sub]O']);
  });

  it('merges adjacent runs with equal marks', () => {
    const doc = applyMarks(docFromText('abcd'), { p: 0, o: 1 }, { p: 0, o: 3 }, { b: true });
    const back = applyMarks(doc, { p: 0, o: 0 }, { p: 0, o: 4 }, { b: null });
    expect(back.paragraphs[0].runs).toHaveLength(1);
  });

  it('typing next to a subscript inherits it, typing at the start inherits the first run', () => {
    expect(marksAt(sulfate, { p: 0, o: 27 })).toEqual({ va: 'sub' });
    expect(marksAt(sulfate, { p: 0, o: 0 })).toEqual({});
  });

  it('inserts text without disturbing surrounding formatting', () => {
    const { doc } = insertText(sulfate, { p: 0, o: 0 }, 'Note: ', {});
    expect(show(doc)[0].startsWith('Note: The molecular formula is H[2:sub]')).toBe(true);
  });

  it('deletes across paragraphs and keeps formatting on both sides', () => {
    const doc: RichDoc = normalizeDoc({
      paragraphs: [
        { runs: [{ text: 'Ca', marks: {} }, { text: '2+', marks: { va: 'sup' } }] },
        { runs: [{ text: 'x', marks: {} }, { text: '2', marks: { va: 'sup' } }] },
      ],
    });
    const { doc: out, pos } = deleteRange(doc, { p: 0, o: 4 }, { p: 1, o: 1 });
    expect(show(out)).toEqual(['Ca[2+:sup][2:sup]'.replace('[2+:sup][2:sup]', '[2+2:sup]')]);
    expect(pos).toEqual({ p: 0, o: 4 });
  });

  it('slices and re-inserts a fragment losslessly (copy/paste inside a textbox)', () => {
    const frag = sliceDoc(sulfate, { p: 0, o: 25 }, { p: 0, o: 30 });
    expect(show(frag)).toEqual(['H[2:sub]SO[4:sub]']);
    const target = docFromText('Acid: ');
    const { doc, pos } = insertFragment(target, { p: 0, o: 6 }, frag);
    expect(show(doc)).toEqual(['Acid: H[2:sub]SO[4:sub]']);
    expect(pos).toEqual({ p: 0, o: 11 });
  });

  it('inserts a multi-paragraph fragment in the middle of a paragraph', () => {
    const frag = docFromText('one\ntwo');
    const { doc, pos } = insertFragment(docFromText('AB'), { p: 0, o: 1 }, frag);
    expect(docText(doc)).toBe('Aone\ntwoB');
    expect(pos).toEqual({ p: 1, o: 3 });
  });

  it('splits paragraphs on Enter keeping marks', () => {
    const doc = applyMarks(docFromText('bold'), { p: 0, o: 0 }, { p: 0, o: 4 }, { b: true });
    const { doc: out, pos } = splitParagraph(doc, { start: { p: 0, o: 2 }, end: { p: 0, o: 2 } });
    expect(show(out)).toEqual(['[bo:b]', '[ld:b]']);
    expect(pos).toEqual({ p: 1, o: 0 });
  });

  it('reports mark state and toggles', () => {
    const r = { start: { p: 0, o: 25 }, end: { p: 0, o: 27 } };
    expect(markState(sulfate, r).va).toBe('mixed');
    const allSub = { start: { p: 0, o: 26 }, end: { p: 0, o: 27 } };
    expect(markState(sulfate, allSub).va).toBe('sub');
    expect(toggleMarkPatch(sulfate, allSub, 'sub')).toEqual({ va: null });
    expect(toggleMarkPatch(sulfate, allSub, 'b')).toEqual({ b: true });
  });

  it('aligns paragraphs', () => {
    const doc = setAlign(docFromText('a\nb\nc'), 1, 2, 'center');
    expect(doc.paragraphs.map((p) => p.align)).toEqual([undefined, 'center', 'center']);
  });
});

describe('fractions', () => {
  const frac = { n: [{ text: '1', marks: {} }], d: [{ text: '2', marks: {} }] };
  it('stay one atom each and never swallow typed text', () => {
    const p = normalizeParagraph({ runs: [{ text: `${FRAC_CHAR}${FRAC_CHAR}ab`, marks: { frac } }] });
    expect(p.runs.map((r) => [r.text, !!r.marks.frac])).toEqual([[FRAC_CHAR, true], [FRAC_CHAR, true], ['ab', false]]);
  });
  it('drop orphan placeholders and are not inherited by the caret', () => {
    expect(normalizeParagraph({ runs: [{ text: `a${FRAC_CHAR}b`, marks: {} }] }).runs[0].text).toBe('ab');
    const doc = { paragraphs: [{ runs: [{ text: 'x', marks: {} }, { text: FRAC_CHAR, marks: { frac } }] }] };
    expect(marksAt(doc, { p: 0, o: 2 }).frac).toBeUndefined();
  });
});
