/**
 * Scientific-notation helpers.
 *
 * `formatScience` is an explicit, on-demand command ("Format science"): it turns
 * plain-text notation such as H2SO4, Ca2+, SO42-, x^2, 10^-3, x_1 and -> into
 * properly structured subscripts/superscripts/symbols. Pasting never calls it,
 * so pasted text is kept exactly as the source had it.
 *
 * `latexToDoc` converts small LaTeX snippets (e.g. Wikipedia's math alt text)
 * into a rich-text fragment.
 */
import { cleanMarks, docFromText, normalizeParagraph, paragraphLength, type Marks, type Paragraph, type Pos, type RichDoc, type Run, type Script, FRAC_CHAR, normalizeDoc } from './model';

const ELEMENTS = new Set(
  (
    'H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr ' +
    'Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu ' +
    'Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr ' +
    'Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og'
  ).split(' '),
);
/** Elements that commonly appear alone with a subscript (H2, O2, N2...). */
const DIATOMIC = new Set(['H', 'O', 'N', 'F', 'Cl', 'Br', 'I', 'S', 'P']);

interface Ch {
  ch: string;
  marks: Marks;
}

type Op = { kind: 'va'; from: number; to: number; va: Script } | { kind: 'replace'; from: number; to: number; text: string };

export interface ScienceOptions {
  chemistry?: boolean; // H2O, Ca2+, SO42-
  scripts?: boolean; // x^2, x_1, 10^-3
  symbols?: boolean; // ->, <=>, >=, ...
}

const SYMBOLS: [RegExp, string][] = [
  [/<=>|<->|⇄/g, '⇌'],
  [/-->|->/g, '→'],
  [/<--|<-(?!>)/g, '←'],
  [/>=/g, '≥'],
  [/<=/g, '≤'],
  [/!=/g, '≠'],
  [/~=/g, '≈'],
  [/\+\/-|\+-(?=\d)/g, '±'],
];

function toMinus(s: string) {
  return s.replace(/-/g, '−');
}

/** Finds chemistry operations in a string. Exported for tests. */
export function chemistryOps(text: string): Op[] {
  const ops: Op[] = [];
  const re = /[A-Za-z0-9()[\]·]+(?:[+\-−](?![A-Za-z0-9(]))?/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const start = m.index;
    const tok = m[0];
    // Must be a word on its own (not part of a longer identifier).
    const before = text[start - 1];
    if (before && /[A-Za-z0-9_^]/.test(before)) continue;
    const parsed = parseFormula(tok);
    if (!parsed) continue;
    for (const op of parsed) ops.push({ ...op, from: op.from + start, to: op.to + start });
  }
  return ops;
}

function parseFormula(tok: string): Op[] | null {
  let i = 0;
  const ops: Op[] = [];
  // Leading coefficient (2H2O) stays full size.
  while (i < tok.length && /\d/.test(tok[i])) i++;
  if (i > 0 && !/[A-Z([]/.test(tok[i] ?? '')) return null;
  const elements: string[] = [];
  let lastDigitsStart = -1;
  let lastDigitsEnd = -1;
  let prevKind: 'start' | 'el' | 'close' | 'open' | 'dot' | 'digits' = 'start';
  while (i < tok.length) {
    const c = tok[i];
    if (/[A-Z]/.test(c)) {
      const two = tok.slice(i, i + 2);
      let sym = c;
      if (/^[A-Z][a-z]$/.test(two) && ELEMENTS.has(two)) sym = two;
      if (!ELEMENTS.has(sym)) return null;
      elements.push(sym);
      i += sym.length;
      prevKind = 'el';
    } else if (c === '(' || c === '[') {
      i++;
      prevKind = 'open';
    } else if (c === ')' || c === ']') {
      i++;
      prevKind = 'close';
    } else if (c === '·') {
      i++;
      while (i < tok.length && /\d/.test(tok[i])) i++; // hydrate coefficient, full size
      prevKind = 'dot';
    } else if (/\d/.test(c)) {
      if (prevKind !== 'el' && prevKind !== 'close') return null;
      const s = i;
      while (i < tok.length && /\d/.test(tok[i])) i++;
      ops.push({ kind: 'va', from: s, to: i, va: 'sub' });
      lastDigitsStart = s;
      lastDigitsEnd = i;
      prevKind = 'digits';
    } else if (/[+\-−]/.test(c) && i === tok.length - 1) {
      // Ionic charge at the end of the token.
      const chargeEnd = tok.length;
      if (prevKind === 'digits' && lastDigitsEnd === i) {
        const digits = tok.slice(lastDigitsStart, lastDigitsEnd);
        const monatomic = elements.length === 1;
        ops.pop(); // re-decide the trailing digits
        if (monatomic) {
          ops.push({ kind: 'va', from: lastDigitsStart, to: chargeEnd, va: 'sup' });
        } else if (digits.length >= 2) {
          ops.push({ kind: 'va', from: lastDigitsStart, to: lastDigitsEnd - 1, va: 'sub' });
          ops.push({ kind: 'va', from: lastDigitsEnd - 1, to: chargeEnd, va: 'sup' });
        } else {
          ops.push({ kind: 'va', from: lastDigitsStart, to: lastDigitsEnd, va: 'sub' });
          ops.push({ kind: 'va', from: i, to: chargeEnd, va: 'sup' });
        }
      } else if (prevKind === 'el' || prevKind === 'close') {
        ops.push({ kind: 'va', from: i, to: chargeEnd, va: 'sup' });
      } else return null;
      if (c === '-') ops.push({ kind: 'replace', from: i, to: i + 1, text: '−' });
      i++;
    } else return null;
  }
  if (elements.length === 0) return null;
  const hasCharge = ops.some((o) => o.kind === 'va' && o.va === 'sup');
  const hasSub = ops.some((o) => o.kind === 'va' && o.va === 'sub');
  if (!hasCharge && !hasSub) return null;
  // Avoid false positives such as "B12" or "U2": a lone element needs a charge or be a common diatomic.
  if (elements.length === 1 && !hasCharge && !DIATOMIC.has(elements[0])) return null;
  return ops;
}

/** Finds ^ / _ notation (x^2, 10^-3, x_{n+1}, Ca^2+). Exported for tests. */
export function scriptOps(text: string): Op[] {
  const ops: Op[] = [];
  const re = /([\^_])(?:\{([^{}]*)\}|([+\-−]?[0-9A-Za-zα-ωΑ-Ω.]+(?:[+\-−](?![0-9A-Za-z(]))?|[+\-−](?![0-9A-Za-z(])|\*))/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const va: Script = m[1] === '^' ? 'sup' : 'sub';
    const braced = m[2] !== undefined;
    const content = braced ? m[2] : m[3];
    if (!content) continue;
    const s = m.index;
    const e = s + m[0].length;
    const shown = va === 'sup' || /^[+\-−]/.test(content) ? toMinus(content) : content;
    // Replace the whole match with its content, then mark it.
    ops.push({ kind: 'replace', from: s, to: e, text: shown });
    ops.push({ kind: 'va', from: s, to: s + shown.length, va });
  }
  return ops;
}

function paragraphChars(par: Paragraph): Ch[] {
  const out: Ch[] = [];
  for (const r of par.runs) for (const ch of r.text) for (const unit of ch.split('')) out.push({ ch: unit, marks: r.marks });
  return out;
}

function charsToParagraph(chars: Ch[], align: Paragraph['align'], fallback: Marks): Paragraph {
  const runs: Run[] = chars.map((c) => ({ text: c.ch, marks: c.marks }));
  if (!runs.length) runs.push({ text: '', marks: fallback });
  return normalizeParagraph({ align, runs });
}

/**
 * Applies a list of ops to a char array. 'replace' ops run first (right to left),
 * then 'va' ops are applied in the coordinates *after* their own replace. To keep
 * that simple we process each match group (a replace followed by its va) together.
 */
function applyOpsToChars(chars: Ch[], groups: Op[][]): Ch[] {
  // Process groups right to left so earlier indices stay valid.
  const sorted = [...groups].sort((a, b) => Math.min(...b.map((o) => o.from)) - Math.min(...a.map((o) => o.from)));
  let out = chars;
  for (const group of sorted) {
    // Replacements in a group are applied right-to-left; va ranges are expressed post-replacement
    // for script ops (replace covers the whole match) and pre-replacement for chemistry (same length).
    for (const op of group) {
      if (op.kind === 'replace') {
        const marks = out[op.from]?.marks ?? {};
        const repl = [...op.text].map((ch) => ({ ch, marks }));
        out = [...out.slice(0, op.from), ...repl, ...out.slice(op.to)];
      }
    }
    for (const op of group) {
      if (op.kind === 'va') {
        out = out.map((c, idx) => (idx >= op.from && idx < op.to ? { ch: c.ch, marks: cleanMarks({ ...c.marks, va: op.va }) } : c));
      }
    }
  }
  return out;
}

function overlaps(a: Op[], b: Op[]) {
  const span = (g: Op[]) => [Math.min(...g.map((o) => o.from)), Math.max(...g.map((o) => o.to))];
  const [as, ae] = span(a);
  const [bs, be] = span(b);
  return as < be && bs < ae;
}

function groupScriptOps(ops: Op[]): Op[][] {
  const groups: Op[][] = [];
  for (let i = 0; i < ops.length; i += 2) groups.push([ops[i], ops[i + 1]]);
  return groups;
}

export function formatScienceParagraph(par: Paragraph, from = 0, to = Infinity, opts: ScienceOptions = {}): Paragraph {
  const { chemistry = true, scripts = true, symbols = true } = opts;
  let chars = paragraphChars(par);
  const fallback = par.runs[0]?.marks ?? {};
  const inRange = (s: number, e: number) => s >= from && e <= to;
  const untouched = (s: number, e: number) => chars.slice(s, e).every((c) => !c.marks.va && !c.marks.code);

  if (symbols) {
    // Symbol replacements change lengths, so do them first, one at a time, right to left.
    const text = chars.map((c) => c.ch).join('');
    const reps: Op[][] = [];
    for (const [re, sym] of SYMBOLS) {
      re.lastIndex = 0;
      for (let m = re.exec(text); m; m = re.exec(text)) {
        const s = m.index;
        const e = s + m[0].length;
        if (!inRange(s, e) || !untouched(s, e)) continue;
        const g: Op[] = [{ kind: 'replace', from: s, to: e, text: sym }];
        if (!reps.some((r) => overlaps(r, g))) reps.push(g);
      }
    }
    const shift = (n: number) => {
      let d = 0;
      for (const g of reps) {
        const op = g[0] as Extract<Op, { kind: 'replace' }>;
        if (op.to <= n) d += op.text.length - (op.to - op.from);
      }
      return n + d;
    };
    const newTo = to === Infinity ? Infinity : shift(to);
    const newFrom = shift(from);
    chars = applyOpsToChars(chars, reps);
    from = newFrom;
    to = newTo;
  }

  if (scripts) {
    const text = chars.map((c) => c.ch).join('');
    const groups = groupScriptOps(scriptOps(text)).filter((g) => {
      const s = g[0].from;
      const e = g[0].to;
      return inRange(s, e) && untouched(s, e);
    });
    let delta = 0;
    for (const g of groups) {
      const r = g[0] as Extract<Op, { kind: 'replace' }>;
      if (to !== Infinity && r.to <= to) delta += r.text.length - (r.to - r.from);
    }
    chars = applyOpsToChars(chars, groups);
    if (to !== Infinity) to += delta;
  }

  if (chemistry) {
    const text = chars.map((c) => c.ch).join('');
    const ops = chemistryOps(text).filter((o) => inRange(o.from, o.to) && untouched(o.from, o.to));
    // Chemistry replace ops (hyphen -> minus) never change length; apply as one group.
    if (ops.length) chars = applyOpsToChars(chars, [ops]);
  }

  return charsToParagraph(chars, par.align, fallback);
}

/** Formats scientific notation in a document, optionally restricted to a range. */
export function formatScience(doc: RichDoc, range?: { start: Pos; end: Pos }, opts?: ScienceOptions): RichDoc {
  const paragraphs = doc.paragraphs.map((par, pi) => {
    if (range && (pi < range.start.p || pi > range.end.p)) return par;
    const from = range && pi === range.start.p ? range.start.o : 0;
    const to = range && pi === range.end.p ? range.end.o : paragraphLength(par);
    if (to <= from) return par;
    return formatScienceParagraph(par, from, to, opts);
  });
  return { paragraphs };
}

// ---------------------------------------------------------------------------
// LaTeX (small subset)
// ---------------------------------------------------------------------------

const LATEX_SYMBOLS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ',
  vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ',
  tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠',
  approx: '≈', equiv: '≡', sim: '∼', propto: '∝', infty: '∞', partial: '∂', nabla: '∇', sum: '∑', prod: '∏',
  int: '∫', oint: '∮', to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', Leftarrow: '⇐',
  leftrightarrow: '↔', rightleftharpoons: '⇌', longrightarrow: '⟶', uparrow: '↑', downarrow: '↓', degree: '°',
  circ: '∘', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', cup: '∪', cap: '∩', forall: '∀', exists: '∃',
  hbar: 'ℏ', ell: 'ℓ', angle: '∠', perp: '⊥', parallel: '∥', ldots: '…', cdots: '⋯', dots: '…', prime: '′',
  langle: '⟨', rangle: '⟩', quad: ' ', qquad: '  ', ',': ' ', ';': ' ', ':': ' ', '!': '', ' ': ' ',
  '{': '{', '}': '}', '%': '%', '$': '$', '#': '#', '&': '&', '_': '_',
};

function readGroup(s: string, i: number): [string, number] {
  // Returns the content of a {group} (or single token) starting at i, and the index after it.
  while (s[i] === ' ') i++;
  if (s[i] === '{') {
    let depth = 0;
    for (let j = i; j < s.length; j++) {
      if (s[j] === '{') depth++;
      else if (s[j] === '}') {
        depth--;
        if (depth === 0) return [s.slice(i + 1, j), j + 1];
      }
    }
    return [s.slice(i + 1), s.length];
  }
  if (s[i] === '\\') {
    const m = /^\\([A-Za-z]+|.)/.exec(s.slice(i));
    if (m) return [m[0], i + m[0].length];
  }
  return [s[i] ?? '', i + 1];
}

function wrapIfLong(raw: string) {
  const x = raw.trim();
  return x.length > 1 && !/^[\w.]+$/.test(x) ? `(${x})` : x;
}

/** Converts LaTeX to plain text with ^{} / _{} markers preserved for formatScience. */
export function latexToMarkup(src: string, opts: { stackFractions?: boolean } = {}): { text: string; chem: boolean; fracs: [string, string][] } {
  let chem = false;
  const fracs: [string, string][] = [];
  let depth = 0;
  const conv = (s: string): string => {
    let out = '';
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (c === '\\') {
        const m = /^\\([A-Za-z]+|.)/.exec(s.slice(i));
        if (!m) {
          i++;
          continue;
        }
        const cmd = m[1];
        i += m[0].length;
        if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
          const [a, i1] = readGroup(s, i);
          const [b, i2] = readGroup(s, i1);
          i = i2;
          if (opts.stackFractions && depth === 0) {
            // Outermost fractions become real stacked fractions (a private-use marker for now).
            out += String.fromCharCode(FRAC_BASE + fracs.length);
            fracs.push([a, b]);
          } else {
            depth++;
            out += `${wrapIfLong(conv(a))}/${wrapIfLong(conv(b))}`;
            depth--;
          }
        } else if (cmd === 'sqrt') {
          const [a, i1] = readGroup(s, i);
          i = i1;
          out += `√${wrapIfLong(conv(a))}`;
        } else if (['mathrm', 'text', 'textrm', 'operatorname', 'mathbf', 'mathit', 'mathsf', 'boldsymbol', 'mbox', 'rm'].includes(cmd)) {
          if (cmd === 'rm') continue;
          const [a, i1] = readGroup(s, i);
          i = i1;
          out += conv(a);
        } else if (cmd === 'ce' || cmd === 'chem') {
          chem = true;
          const [a, i1] = readGroup(s, i);
          i = i1;
          // mhchem: ^2- is a whole charge.
          out += conv(a.replace(/\^([0-9]*[+\-−])/g, '^{$1}'));
        } else if (['displaystyle', 'textstyle', 'left', 'right', 'big', 'Big', 'bigl', 'bigr', 'limits', 'nolimits'].includes(cmd)) {
          // layout-only commands
        } else if (cmd in LATEX_SYMBOLS) {
          out += LATEX_SYMBOLS[cmd];
        } else {
          out += cmd; // unknown command: keep its name readable
        }
      } else if (c === '^' || c === '_') {
        const [g, i1] = readGroup(s, i + 1);
        i = i1;
        out += `${c}{${conv(g)}}`;
      } else if (c === '{' || c === '}') {
        i++;
      } else if (c === '~') {
        out += ' ';
        i++;
      } else {
        out += c;
        i++;
      }
    }
    return out;
  };
  const text = conv(src.trim().replace(/^\{\\displaystyle\s*/, '{').replace(/^\$+|\$+$/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
  return { text, chem, fracs };
}

const FRAC_BASE = 0xe000;

/** Converts LaTeX to rich text. Fractions are stacked unless `linear` is set. */
export function latexToDoc(src: string, marks: Marks = {}, opts: { linear?: boolean } = {}): RichDoc {
  const { text, chem, fracs } = latexToMarkup(src, { stackFractions: !opts.linear });
  const doc = formatScience(docFromText(text, marks), undefined, { chemistry: chem, scripts: true, symbols: chem });
  if (!fracs.length) return doc;
  const side = (s: string) => latexToDoc(s, {}, { linear: true }).paragraphs.flatMap((p) => p.runs);
  const built = fracs.map(([a, b]) => ({ n: side(a), d: side(b) }));
  const paragraphs = doc.paragraphs.map((p) => ({
    ...p,
    runs: p.runs.flatMap((r) =>
      r.text.split(/([\ue000-\uf8ff])/).filter(Boolean).map((part) => {
        const k = part.charCodeAt(0) - FRAC_BASE;
        return part.length === 1 && built[k] ? { text: FRAC_CHAR, marks: { ...r.marks, frac: built[k] } } : { text: part, marks: r.marks };
      }),
    ),
  }));
  return normalizeDoc({ paragraphs });
}
