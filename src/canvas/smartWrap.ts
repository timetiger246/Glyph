/**
 * Smart wrapping for pasted text: short snippets keep their natural width,
 * long text gets a comfortable reading width (about 55–65 characters), and the
 * width is balanced so the last line isn't a lonely word. Measurement uses the
 * real text renderer, so it accounts for the font, bold runs, sub/superscripts.
 */
import type { FontFamily } from '../core/types';
import { renderDoc } from '../richtext/dom';
import type { RichDoc } from '../richtext/model';
import { FONT_CLASS } from './ElementView';

export type WrapResult = { widthMode: 'auto' } | { widthMode: 'fixed'; width: number };

export function smartWrap(doc: RichDoc, fontSize: number, fontFamily: FontFamily, maxScreenWidth: number): WrapResult {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;';
  const box = document.createElement('div');
  box.className = `g-text ${FONT_CLASS[fontFamily]}`;
  box.style.position = 'relative';
  box.style.fontSize = `${fontSize}px`;
  host.appendChild(box);
  document.body.appendChild(host);
  try {
    renderDoc(box, doc);
    const range = document.createRange();
    let longest = 0;
    for (const p of Array.from(box.children)) {
      range.selectNodeContents(p);
      longest = Math.max(longest, range.getBoundingClientRect().width);
    }
    // Comfortable measure: ~30 ems, but never wider than most of the screen.
    const comfortable = Math.min(fontSize * 30, Math.max(fontSize * 12, maxScreenWidth * 0.7));
    if (longest <= comfortable * 1.08) return { widthMode: 'auto' };
    // Balance: spread the longest paragraph evenly over the lines it needs.
    const lines = Math.ceil(longest / comfortable);
    let width = longest / lines + fontSize * 1.5;
    // Never narrower than the longest word.
    box.classList.add('fixed');
    box.style.width = 'min-content';
    width = Math.max(width, box.getBoundingClientRect().width);
    return { widthMode: 'fixed', width: Math.ceil(Math.min(width, comfortable * 1.15)) };
  } finally {
    host.remove();
  }
}
