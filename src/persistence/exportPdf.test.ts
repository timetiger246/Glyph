import { describe, expect, it } from 'vitest';
import { buildPdf } from './exportPdf';

const fakeJpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
const page = (w: number, h: number) => ({ width: w, height: h, image: { jpeg: fakeJpeg, pxW: 10, pxH: 20, x: 5, y: 6, w: 7, h: 8 } });

function bytes(b: Blob): Promise<Uint8Array> {
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.readAsArrayBuffer(b);
  });
}

describe('PDF export', () => {
  it('writes a valid cross-reference table for every object', async () => {
    const data = await bytes(buildPdf([page(595.28, 841.89), page(595.28, 841.89)], 'Bio (notes)'));
    const text = new TextDecoder('latin1').decode(data);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 2');
    expect(text).toContain('/Title (Bio \\(notes\\))');
    const startxref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe('xref');
    const entries = [...text.slice(startxref).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
    expect(entries.length).toBe(3 + 2 * 3);
    entries.forEach((off, i) => expect(text.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
  });
});
