import { docPlainText } from './model';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseClipboard, parseHtml, parsePlainText } from './clipboard';
import { docToHtml } from './html';
import { docText } from './model';
import { show } from './testutil';

const fixture = (name: string) => readFileSync(join(__dirname, '__fixtures__', name), 'utf8');

describe('clipboard: plain text', () => {
  it('preserves Unicode subscripts and superscripts exactly', () => {
    const samples = ['H₂SO₄', 'Ca(OH)₂', '10⁻³', 'x² + y² = z²', 'SO₄²⁻', '2H₂ + O₂ → 2H₂O', 'λ = h/p', 'E = hc/λ', 'Ca²⁺'];
    for (const s of samples) {
      const doc = parseClipboard({ text: s })!;
      expect(docText(doc)).toBe(s);
    }
  });

  it('keeps line breaks and blank lines', () => {
    expect(docText(parsePlainText('a\r\n\r\nb\n'))).toBe('a\n\nb');
  });
});

describe('clipboard: HTML', () => {
  it('detects <sub> and <sup>', () => {
    const doc = parseClipboard({ html: '<p>H<sub>2</sub>SO<sub>4</sub> and SO<sub>4</sub><sup>2−</sup></p>', text: 'H2SO4 and SO42−' })!;
    expect(show(doc)).toEqual(['H[2:sub]SO[4:sub] and SO[4:sub][2−:sup]']);
  });

  it('detects CSS vertical-align: sub / super', () => {
    const doc = parseHtml('<span>10</span><span style="vertical-align: super">-3</span> M, H<span style="vertical-align:sub">2</span>O');
    expect(show(doc)).toEqual(['10[-3:sup] M, H[2:sub]O']);
  });

  it('handles Google Docs (font-weight:normal wrapper, inline styles, <br> blank line)', () => {
    const doc = parseClipboard({ html: fixture('google-docs.html'), text: 'The molecular formula is H2SO4...' })!;
    expect(show(doc)).toEqual([
      'The molecular formula is H[2:sub]SO[4:sub], and the sulfate ion is SO[4:sub][2−:sup].',
      '',
      '[Bold:b] and [italic:i][ underlined:u][ red:color=#cc0000]',
    ]);
  });

  it('handles Microsoft Word HTML (comments, <o:p>, &nbsp; paragraphs)', () => {
    const doc = parseClipboard({ html: fixture('word.html'), text: '' })!;
    expect(show(doc)).toEqual([
      'Calcium hydroxide: Ca(OH)[2:sub]',
      'Concentration 10[-3:sup] mol/L and Ca[2+:sup] ions',
      '',
      '[x:b][2:sub,b]'.replace('[2:sub,b]', '[2:sup,b]') + '[ + y:b][2:sup,b][ = z:b][2:sup,b]',
    ]);
  });

  it('handles web pages copied from Chrome and strips scripts/images/links safely', () => {
    const doc = parseClipboard({ html: fixture('chrome-web.html'), text: 'x' })!;
    expect(show(doc)).toEqual([
      'Water is H[2:sub]O and the reaction is 2H[2:sub] + O[2:sub] → 2H[2:sub]O.',
      '• First [point:b]',
      '• Second point with E = hc/λ',
      'Plain [link:color=#1a0dab]',
    ]);
    expect(docText(doc)).not.toContain('alert');
  });

  it('reads KaTeX MathML (AI chat apps) without duplicating the visual layer', () => {
    const doc = parseHtml(fixture('katex.html'));
    expect(show(doc)).toEqual(['The energy is [E:i] = [mc:i][2:sup] and sulfate is SO[4:sub][2−:sup].']);
  });

  it('reads Wikipedia hidden MathML and LaTeX alt text', () => {
    const doc = parseHtml(fixture('wikipedia.html'));
    expect(show(doc)).toEqual(['The de Broglie wavelength is [λ:i] = [h:i]/[p:i] and x[2:sup]+y[1:sub].']);
  });

  it('collapses HTML whitespace but keeps <pre> and white-space: pre', () => {
    const doc = parseHtml('<p>  a \n  b  </p><pre>x  =  1\ny = 2</pre><div style="white-space: pre">  indented</div>');
    expect(show(doc)).toEqual(['a b', '[x  =  1:code]', '[y = 2:code]', '  indented']);
  });

  it('converts tables to tab-separated lines and lists to bullets', () => {
    const doc = parseHtml('<table><tr><th>Ion</th><th>Charge</th></tr><tr><td>Ca<sup>2+</sup></td><td>+2</td></tr></table><ol start="3"><li>a</li><li>b</li></ol>');
    expect(show(doc)).toEqual(['[Ion:b]\t[Charge:b]', 'Ca[2+:sup]\t+2', '3. a', '4. b']);
  });

  it('prefers plain text when HTML has no formatting', () => {
    const doc = parseClipboard({ html: '<span>line one</span><br><span>line   two</span>', text: 'line one\nline   two' })!;
    expect(docText(doc)).toBe('line one\nline   two');
  });

  it('never imports neutral body colours (dark-mode safe)', () => {
    const doc = parseHtml('<span style="color: rgb(0,0,0)">black</span> <span style="color:#fff">white</span>');
    expect(show(doc)).toEqual(['black white']);
  });

  it('round-trips through Glyph\'s own HTML losslessly', () => {
    const src = parseHtml('<p><b>H</b><sub>2</sub>O <span style="color:#cc0000">red</span></p><p style="text-align:center">c</p>');
    const html = docToHtml(src);
    expect(parseClipboard({ html, text: '' })).toEqual(src);
    // Without the embedded payload (e.g. after a trip through Google Docs) the formatting still survives.
    const external = docToHtml(src, { embed: false });
    expect(show(parseClipboard({ html: external, text: '' })!)).toEqual(show(src));
  });
});

describe('clipboard: Markdown + LaTeX from AI chat copy buttons', () => {
  it('converts display math like ChatGPT\'s \\[ ... \\]', () => {
    const doc = parseClipboard({ text: 'Recall:\n\\[\n1\\ nm = 10^{-9}\\ m\n\\]\nSo it is small.' })!;
    expect(show(doc)).toEqual(['Recall:', '1 nm = 10[−9:sup] m', 'So it is small.']);
  });

  it('converts inline math, fractions, Greek and chemistry', () => {
    const doc = parseClipboard({ text: 'Energy \\(E = \\frac{hc}{\\lambda}\\) and $x_1^2$ and \\(\\ce{SO4^2-}\\).' })!;
    expect(show(doc)).toEqual(['Energy E = {hc|λ} and x[1:sub][2:sup] and SO[4:sub][2−:sup].']);
  });

  it('stacks fractions in multi-line display math (stoichiometry)', () => {
    const text = '\\[\n8g\\ H_2\n\\times\\frac{1mol\\ H_2}{2.016g\\ H_2}\n\\times\\frac{2mol\\ H_2O}{2mol\\ H_2}\n\\times\\frac{18.02g\\ H_2O}{1mol\\ H_2O}\n\\]';
    const doc = parseClipboard({ text })!;
    expect(show(doc)).toEqual([
      '8g H[2:sub] ×{1mol H[2:sub]|2.016g H[2:sub]} ×{2mol H[2:sub]O|2mol H[2:sub]} ×{18.02g H[2:sub]O|1mol H[2:sub]O}',
    ]);
    // Copying it out writes the fractions as text.
    expect(docPlainText(doc)).toBe('8g H2 ×(1mol H2)/(2.016g H2) ×(2mol H2O)/(2mol H2) ×(18.02g H2O)/(1mol H2O)');
  });

  it('keeps nested fractions readable inside a stacked one', () => {
    expect(show(parseClipboard({ text: '$\\frac{\\frac{a}{b}}{c}$' })!)).toEqual(['{a/b|c}']);
  });

  it('leaves money amounts alone', () => {
    const doc = parseClipboard({ text: 'It costs $5 and $10 today.' })!;
    expect(show(doc)).toEqual(['It costs $5 and $10 today.']);
  });

  it('converts Markdown bold, headings and bullets', () => {
    const doc = parseClipboard({ text: '### Units\n- **nanometre**: $10^{-9}$ m\n- *micrometre*' }, { baseSize: 20 })!;
    expect(show(doc)).toEqual(['[Units:b,size=23]', '• [nanometre:b]: 10[−9:sup] m', '• [micrometre:i]']);
  });

  it('prefers the LaTeX source over HTML that only has raw delimiters', () => {
    const doc = parseClipboard({ html: '<p>\\[ x^{2} \\]</p>', text: '\\[ x^{2} \\]' })!;
    expect(show(doc)).toEqual(['x[2:sup]']);
  });

  it('can be turned off for "paste as plain text"', () => {
    const doc = parseClipboard({ text: '\\[ x^{2} \\]' }, { markup: false })!;
    expect(show(doc)).toEqual(['\\[ x^{2} \\]']);
  });
});
