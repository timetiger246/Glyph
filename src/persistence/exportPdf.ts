/**
 * PDF export with no dependencies.
 *
 * The board is rendered with the PNG exporter, then placed into a small
 * hand-written PDF as JPEG images. "Fit" makes one page the size of the
 * content; A4 and Letter scale the content to the page width and continue
 * onto as many pages as it needs, which is how long notes print best.
 */

export type PageSize = 'fit' | 'a4' | 'letter';

/** Page sizes in PDF points (1/72 inch). */
const PAGES: Record<Exclude<PageSize, 'fit'>, [number, number]> = { a4: [595.28, 841.89], letter: [612, 792] };
const MARGIN = 36;

interface PageImage {
  jpeg: Uint8Array;
  pxW: number;
  pxH: number;
  /** Where to draw it on the page, in points. */
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Page {
  width: number;
  height: number;
  image: PageImage;
}

function jpegBytes(canvas: HTMLCanvasElement): Uint8Array {
  const url = canvas.toDataURL('image/jpeg', 0.92);
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function slice(src: HTMLCanvasElement, y: number, h: number, fill: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = Math.max(1, h);
  const ctx = c.getContext('2d')!;
  // JPEG has no transparency: paint the page colour first.
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, y, src.width, h, 0, 0, src.width, h);
  return c;
}

/** Lays the rendered board out on pages. `pxPerPt` is the render scale in pixels per PDF point. */
export function layoutPages(canvas: HTMLCanvasElement, size: PageSize, fill: string, pxPerPt: number): Page[] {
  if (size === 'fit') {
    const w = canvas.width / pxPerPt;
    const h = canvas.height / pxPerPt;
    const image = { jpeg: jpegBytes(slice(canvas, 0, canvas.height, fill)), pxW: canvas.width, pxH: canvas.height, x: 0, y: 0, w, h };
    return [{ width: w, height: h, image }];
  }
  const [pw, ph] = PAGES[size];
  const contentW = pw - MARGIN * 2;
  const contentH = ph - MARGIN * 2;
  // Never enlarge small drawings past their natural size.
  const ptPerPx = Math.min(contentW / canvas.width, 1 / pxPerPt);
  const pxPerPage = Math.floor(contentH / ptPerPx);
  const pages: Page[] = [];
  for (let y = 0; y < canvas.height; y += pxPerPage) {
    const h = Math.min(pxPerPage, canvas.height - y);
    const part = slice(canvas, y, h, fill);
    const w = canvas.width * ptPerPx;
    const hPt = h * ptPerPx;
    pages.push({ width: pw, height: ph, image: { jpeg: jpegBytes(part), pxW: canvas.width, pxH: h, x: (pw - w) / 2, y: ph - MARGIN - hPt, w, h: hPt } });
  }
  return pages;
}

/** Builds a PDF file from laid-out pages. */
export function buildPdf(pages: Page[], title: string): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (b: Uint8Array | string) => {
    const bytes = typeof b === 'string' ? enc.encode(b) : b;
    chunks.push(bytes);
    length += bytes.length;
  };
  const obj = (n: number, body: () => void) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    body();
    push('\nendobj\n');
  };
  const pdfString = (s: string) => `(${s.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, '?')})`;
  const num = (v: number) => (Math.round(v * 100) / 100).toString();

  // 1 catalog, 2 page tree, 3 info, then 3 objects per page: page, content, image.
  const pageIds = pages.map((_, i) => 4 + i * 3);
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`));
  obj(3, () => push(`<< /Title ${pdfString(title)} /Producer (Glypha) >>`));
  pages.forEach((p, i) => {
    const id = pageIds[i];
    const im = p.image;
    obj(id, () =>
      push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(p.width)} ${num(p.height)}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`),
    );
    const content = `q ${num(im.w)} 0 0 ${num(im.h)} ${num(im.x)} ${num(im.y)} cm /Im0 Do Q`;
    obj(id + 1, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    obj(id + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${im.pxW} /Height ${im.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.length} >>\nstream\n`);
      push(im.jpeg);
      push('\nendstream');
    });
  });
  const xref = length;
  const count = 4 + pages.length * 3;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}
