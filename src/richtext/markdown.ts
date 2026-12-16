/**
 * Converts the Markdown + LaTeX that AI chat apps put on the clipboard (e.g.
 * ChatGPT's copy button) into rich text:
 *
 *   \[ 1\ nm = 10^{-9}\ m \]   ->  1 nm = 10⁻⁹ m   (display math on its own line)
 *   \( x^2 \), $x_1$, $$...$$  ->  inline / display math
 *   **bold**, *italic*, `code`, # headings, - bullets, 1. lists
 *
 * Dollar signs are only treated as math when the content looks like math, so
 * "costs $5 and $10" stays as written.
 */
import { normalizeDoc, type Marks, type Paragraph, type RichDoc, type Run } from './model';
import { latexToDoc } from './science';

const MATH_RE = /\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|\\\(([\s\S]+?)\\\)|\$([^\s$](?:[^$\n]*?[^\s$])?)\$(?!\d)/g;

function looksLikeMath(s: string): boolean {
  return /[\\^_{}=]/.test(s) || /^[A-Za-z]$/.test(s.trim());
}

/** True when text contains LaTeX math delimiters worth converting. */
export function hasLatex(text: string): boolean {
  MATH_RE.lastIndex = 0;
  for (let m = MATH_RE.exec(text); m; m = MATH_RE.exec(text)) {
    const inline$ = m[4];
    if (inline$ === undefined || looksLikeMath(inline$)) return true;
  }
  return false;
}

export function looksLikeMarkdown(text: string): boolean {
  return hasLatex(text) || /\*\*[^*\n]+\*\*/.test(text) || /^#{1,6} \S/m.test(text);
}

class DocBuilder {
  paragraphs: Paragraph[] = [];
  cur: Run[] = [];
  push(text: string, marks: Marks = {}) {
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      if (i > 0) this.newline();
      if (line) this.cur.push({ text: line, marks });
    });
  }
  newline() {
    this.paragraphs.push({ runs: this.cur });
    this.cur = [];
  }
  atLineStart() {
    return this.cur.every((r) => !r.text);
  }
  appendDoc(doc: RichDoc) {
    doc.paragraphs.forEach((p, i) => {
      if (i > 0) this.newline();
      this.cur.push(...p.runs);
    });
  }
  done(): RichDoc {
    if (this.cur.length || !this.paragraphs.length) this.newline();
    // Trim leading/trailing blank lines.
    const ps = this.paragraphs;
    const blank = (p: Paragraph) => p.runs.every((r) => !r.text.trim());
    while (ps.length > 1 && blank(ps[0])) ps.shift();
    while (ps.length > 1 && blank(ps[ps.length - 1])) ps.pop();
    return normalizeDoc({ paragraphs: ps });
  }
}

/** Inline Markdown in one line: **bold**, __bold__, *italic*, _italic_, `code`. */
function inlineMarkdown(b: DocBuilder, line: string, base: Marks) {
  const re = /\*\*(.+?)\*\*|__(.+?)__|`([^`]+)`|(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])|(?<![\w_])_(?!\s)([^_\n]+?)(?<!\s)_(?![\w_])/g;
  let last = 0;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m.index > last) b.push(line.slice(last, m.index), base);
    if (m[1] ?? m[2]) b.push((m[1] ?? m[2])!, { ...base, b: true });
    else if (m[3]) b.push(m[3], { ...base, code: true });
    else b.push((m[4] ?? m[5])!, { ...base, i: true });
    last = m.index + m[0].length;
  }
  if (last < line.length) b.push(line.slice(last), base);
}

/** Block-level Markdown for a text segment (headings, bullets, rules). */
function textSegment(b: DocBuilder, text: string, baseSize: number) {
  const lines = text.split('\n');
  lines.forEach((raw, i) => {
    if (i > 0) b.newline();
    let line = raw;
    let marks: Marks = {};
    if (b.atLineStart()) {
      const h = /^(#{1,6})\s+(.*)$/.exec(line);
      if (h) {
        const level = h[1].length;
        marks = { b: true, ...(level <= 3 ? { size: Math.round(baseSize * [1.5, 1.3, 1.15][level - 1]) } : {}) };
        line = h[2];
      } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
        line = '';
      } else {
        const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(line);
        if (bullet) line = `${bullet[1]}• ${bullet[2]}`;
      }
    }
    inlineMarkdown(b, line, marks);
  });
}

export function markdownToDoc(text: string, opts: { baseSize?: number } = {}): RichDoc {
  const baseSize = opts.baseSize ?? 20;
  const src = text.replace(/﻿/g, '').replace(/\r\n?/g, '\n');
  const b = new DocBuilder();
  let last = 0;
  MATH_RE.lastIndex = 0;
  for (let m = MATH_RE.exec(src); m; m = MATH_RE.exec(src)) {
    const display = m[1] ?? m[2];
    const inline = m[3] ?? m[4];
    if (m[4] !== undefined && !looksLikeMath(m[4])) continue; // "$5 and $10"
    if (m.index > last) textSegment(b, src.slice(last, m.index), baseSize);
    last = m.index + m[0].length;
    if (display !== undefined) {
      // Display math gets its own line(s), like in the chat app.
      if (!b.atLineStart()) b.newline();
      // Inside \[ … \] a newline is just a space in LaTeX; only \\ starts a new line.
      const lines = display.trim().split(/\\\\/).map((l) => l.replace(/\s*\n\s*/g, ' ')).filter((l) => l.trim());
      lines.forEach((l, i) => {
        if (i > 0) b.newline();
        b.appendDoc(latexToDoc(l.replace(/&/g, '')));
      });
      // Swallow the newline right after a display block so we don't add a blank line.
      if (src[last] === '\n') last++;
      b.newline();
    } else if (inline !== undefined) {
      b.appendDoc(latexToDoc(inline));
    }
  }
  if (last < src.length) textSegment(b, src.slice(last), baseSize);
  return b.done();
}

