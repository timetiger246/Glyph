/**
 * Smart Write: converts freehand writing into text using the browser's
 * built-in Handwriting Recognition API (no keys, works offline).
 * https://developer.chrome.com/docs/web-platform/handwriting-recognition
 *
 * Availability: currently Chrome on ChromeOS (and some Android builds). In
 * other browsers the setting explains that it isn't available.
 *
 * Flow: while Smart Write is on, strokes drawn with the Draw tool are queued.
 * After a short pause they are recognised together and replaced, in place, by
 * a handwriting-font text box (one undo step brings the ink back).
 */
import { LINE_HEIGHT, createText, worldPoints } from '../core/elements';
import { commonBounds } from '../core/geometry';
import { getState, pushHistory, setState, snapshot, toast } from '../core/store';
import type { FreedrawElement } from '../core/types';
import { docFromText } from '../richtext/model';
import { formatScience } from '../richtext/science';
import { isLocalRecognizerSupported, recognizeLocally, warmUpLocalRecognizer } from './localRecognizer';

// Minimal typings for the (non-standard, Chromium-only) API.
interface HWStroke {
  addPoint(p: { x: number; y: number; t?: number }): void;
}
interface HWDrawing {
  addStroke(s: HWStroke): void;
  getPrediction(): Promise<{ text: string }[]>;
}
interface HWRecognizer {
  startDrawing(hints?: Record<string, unknown>): HWDrawing;
  finish?(): void;
}
interface HWNavigator {
  queryHandwritingRecognizer?: (c: { languages: string[] }) => Promise<unknown>;
  queryHandwritingRecognizerSupport?: (c: { languages: string[] }) => Promise<unknown>;
  createHandwritingRecognizer?: (c: { languages: string[] }) => Promise<HWRecognizer>;
}
declare const HandwritingStroke: { new (): HWStroke } | undefined;

const nav = () => navigator as unknown as HWNavigator;
const LANG = () => [(navigator.language || 'en').split('-')[0] || 'en'];

let supportCache: Promise<boolean> | null = null;

function isNativeSupported(): Promise<boolean> {
  supportCache ??= (async () => {
    const n = nav();
    if (!n.createHandwritingRecognizer || typeof HandwritingStroke === 'undefined') return false;
    try {
      const q = n.queryHandwritingRecognizer ?? n.queryHandwritingRecognizerSupport;
      if (!q) return true;
      const res = await q.call(n, { languages: LANG() });
      return !!res;
    } catch {
      return false;
    }
  })();
  return supportCache;
}

let recognizer: Promise<HWRecognizer | null> | null = null;
function getRecognizer() {
  recognizer ??= nav()
    .createHandwritingRecognizer!({ languages: LANG() })
    .catch(() => null);
  return recognizer;
}

// ---------------------------------------------------------------------------
// Queue and auto-convert
// ---------------------------------------------------------------------------

const PAUSE_MS = 1100;
let pending: string[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

/** Called by the canvas when a freehand stroke is finished. */
export function queueStroke(id: string) {
  if (!getState().smartWrite) return;
  pending.push(id);
  clearTimeout(timer);
  timer = setTimeout(() => void convertPending(), PAUSE_MS);
}

/** Called when the user starts another stroke, so we wait for them to finish the word. */
export function holdConversion() {
  clearTimeout(timer);
}

export function cancelPending() {
  clearTimeout(timer);
  pending = [];
}

export async function convertPending() {
  const ids = new Set(pending);
  pending = [];
  if (!ids.size) return;
  const strokes = getState().elements.filter((e): e is FreedrawElement => e.type === 'draw' && !e.highlight && ids.has(e.id));
  if (!strokes.length) return;
  await convertStrokes(strokes);
}

/** Smart Write works with the browser's recognizer when present, otherwise Glypha's own on-device model. */
export async function isSmartWriteSupported(): Promise<boolean> {
  return (await isNativeSupported()) || isLocalRecognizerSupported();
}

async function recognizeNatively(strokes: FreedrawElement[]): Promise<string | null> {
  const rec = await getRecognizer();
  if (!rec) return null;
  const drawing = rec.startDrawing({ recognitionType: 'text', inputType: 'mouse', alternatives: 1 });
  let t = 0;
  for (const s of strokes) {
    const stroke = new HandwritingStroke!();
    for (const p of worldPoints(s)) stroke.addPoint({ x: p.x, y: p.y, t: (t += 8) });
    drawing.addStroke(stroke);
    t += 120; // pen-up gap between strokes
  }
  try {
    const predictions = await drawing.getPrediction();
    return predictions?.[0]?.text?.trim() || null;
  } catch {
    return null;
  }
}

let busy = false;

/** Recognises strokes and replaces them with a text box. Returns the recognised text. */
export async function convertStrokes(strokes: FreedrawElement[]): Promise<string | null> {
  strokes = strokes.filter((s) => !s.locked);
  if (busy || !strokes.length) return null;
  busy = true;
  setState({ smartWriteBusy: true });
  let text: string | null = null;
  try {
    text = (await isNativeSupported()) ? await recognizeNatively(strokes) : await recognizeLocally(strokes);
  } finally {
    busy = false;
    setState({ smartWriteBusy: false });
  }
  if (!text) {
    toast('Couldn’t read that writing. Your ink is kept.');
    return null;
  }

  // Replace the ink with text of a similar size, in the same place.
  const ids = new Set(strokes.map((s) => s.id));
  const current = getState().elements.filter((e) => ids.has(e.id));
  if (!current.length) return null; // erased meanwhile
  if (current.some((e) => e.locked)) return null; // locked meanwhile: leave the ink alone
  const b = commonBounds(current)!;
  const lines = Math.max(1, text.split('\n').length);
  const fontSize = Math.round(Math.min(96, Math.max(14, (b.height / lines) * 0.72)));
  const style = getState().style;
  const doc = formatScience(docFromText(text, {}), undefined, { chemistry: true, scripts: true, symbols: true });
  const el = createText({ x: b.x, y: b.y + (b.height - fontSize * LINE_HEIGHT * lines) / 2 }, { ...style, fontSize }, doc, {
    fontFamily: 'hand',
    color: strokes[0].strokeColor,
  });
  const before = snapshot();
  setState((s) => ({
    elements: [...s.elements.filter((e) => !ids.has(e.id)), el],
    selectedIds: s.selectedIds.filter((id) => !ids.has(id)),
  }));
  pushHistory(before);
  return text;
}

/** Turns Smart Write on/off, explaining when the browser can't do it. */
export async function setSmartWrite(on: boolean) {
  if (!on) {
    cancelPending();
    setState({ smartWrite: false });
    return;
  }
  if (!(await isSmartWriteSupported())) {
    toast('Smart Write isn’t supported in this browser.', 5000);
    setState({ smartWrite: false });
    return;
  }
  setState({ smartWrite: true });
  toast('Smart Write is on: write with the Draw tool and pause to convert.');
  // Fetch the on-device model now so the first conversion is quick.
  if (!(await isNativeSupported())) void warmUpLocalRecognizer();
}
