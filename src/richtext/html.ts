/**
 * Serialises rich text to clean, portable HTML for the system clipboard, so
 * text copied out of Glyph keeps sub/superscripts in Google Docs, Word, email...
 * A lossless JSON copy is embedded for pasting back into Glyph.
 */
import { resolveColor, type Theme } from '../core/colors';
import { GLYPH_RICH_ATTRIBUTE } from './clipboard';
import { docPlainText, type RichDoc, type Run } from './model';

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function runToHtml(r: Run, theme: Theme): string {
  if (!r.text) return '';
  if (r.marks.frac) {
    // Most apps have no fractions in pasted HTML: write it out as (a)/(b), keeping sub/superscripts.
    const { frac, ...marks } = r.marks;
    const side = (runs: Run[]) => {
      const inner = runs.map((x) => runToHtml(x, theme)).join('');
      return /^[\w.]+$/.test(runs.map((x) => x.text).join('')) ? inner : `(${inner})`;
    };
    return runToHtml({ text: '\u0000', marks }, theme).replace('\u0000', `${side(frac.n)}/${side(frac.d)}`);
  }
  let h = escapeHtml(r.text).replace(/\t/g, '&#9;').replace(/ {2}/g, ' &nbsp;');
  const m = r.marks;
  if (m.code) h = `<code>${h}</code>`;
  if (m.va === 'sub') h = `<sub>${h}</sub>`;
  if (m.va === 'sup') h = `<sup>${h}</sup>`;
  if (m.s) h = `<s>${h}</s>`;
  if (m.u) h = `<u>${h}</u>`;
  if (m.i) h = `<i>${h}</i>`;
  if (m.b) h = `<b>${h}</b>`;
  const styles: string[] = [];
  if (m.color) styles.push(`color:${resolveColor(m.color, theme)}`);
  if (m.size) styles.push(`font-size:${m.size}px`);
  if (styles.length) h = `<span style="${styles.join(';')}">${h}</span>`;
  return h;
}

export function docToHtml(doc: RichDoc, opts: { theme?: Theme; embed?: boolean } = {}): string {
  const theme = opts.theme ?? 'light';
  const body = doc.paragraphs
    .map((p) => {
      const inner = p.runs.map((r) => runToHtml(r, theme)).join('') || '<br>';
      const style = p.align && p.align !== 'left' ? ` style="text-align:${p.align}"` : '';
      return `<p${style}>${inner}</p>`;
    })
    .join('');
  const attr = opts.embed === false ? '' : ` ${GLYPH_RICH_ATTRIBUTE}="${encodeURIComponent(JSON.stringify(doc))}"`;
  return `<div${attr}>${body}</div>`;
}

export function docToPlain(doc: RichDoc): string {
  return docPlainText(doc);
}
