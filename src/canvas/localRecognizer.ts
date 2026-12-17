/**
 * Client side of Glyph's on-device recognizer: splits ink into lines, renders
 * each line as a clean black-on-white image and asks the worker to read it.
 */
import { worldPoints } from '../core/elements';
import { boundsOfPoints, elementBounds, type Box } from '../core/geometry';
import { inkWidth } from '../core/shapes';
import { setState, toast } from '../core/store';
import type { FreedrawElement } from '../core/types';
import type { WorkerRequest, WorkerResponse } from './handwriting.worker';

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, { resolve: (r: WorkerResponse) => void; onProgress?: (l: number, t: number) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./handwriting.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
    const r = e.data;
    const w = waiting.get(r.id);
    if (!w) return;
    if (r.type === 'progress') return w.onProgress?.(r.loaded, r.total);
    waiting.delete(r.id);
    w.resolve(r);
  };
  return worker;
}

type Req = WorkerRequest extends infer R ? (R extends WorkerRequest ? Omit<R, 'id'> : never) : never;

function call(req: Req, transfer: Transferable[] = [], onProgress?: (l: number, t: number) => void): Promise<WorkerResponse> {
  const id = ++seq;
  return new Promise((resolve) => {
    waiting.set(id, { resolve, onProgress });
    getWorker().postMessage({ ...req, id }, transfer);
  });
}

export function isLocalRecognizerSupported(): boolean {
  return typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
}

let modelReady = false;
function progressToast(loaded: number, total: number) {
  if (modelReady || !total) return;
  setState({ smartWriteProgress: Math.min(1, loaded / total) });
}

/** Downloads/warms the model ahead of time (called when Smart Write is switched on). */
export async function warmUpLocalRecognizer(): Promise<boolean> {
  const r = await call({ type: 'load' }, [], progressToast);
  const wasDownloading = !modelReady;
  modelReady = r.type === 'ready';
  setState({ smartWriteProgress: null });
  if (r.type === 'error') {
    console.error('Glypha Smart Write:', r.message);
    // Turn the switch back off so it doesn't look on while nothing can be converted.
    setState({ smartWrite: false });
    toast('Smart Write couldn’t download its handwriting model (about 60 MB from huggingface.co). Check your connection, or ask whether your school network blocks that site, then turn it on again.', 7000);
  } else if (wasDownloading) toast('Smart Write is ready: write with the Draw tool and pause to convert.');
  return modelReady;
}

/** Groups strokes into text lines by vertical overlap. Exported for tests. */
export function groupIntoLines(strokes: FreedrawElement[]): FreedrawElement[][] {
  const items = strokes.map((s) => ({ s, b: elementBounds(s) }));
  const heights = items.map((i) => i.b.height).sort((x, y) => x - y);
  const median = heights[Math.floor(heights.length / 2)] ?? 0;
  // Letter-sized strokes define the lines; dots, accents and small scripts join afterwards.
  const isSmall = (b: Box) => b.height < median * 0.45;
  const big = items.filter((i) => !isSmall(i.b)).sort((x, y) => x.b.y + x.b.height / 2 - (y.b.y + y.b.height / 2));
  const small = items.filter((i) => isSmall(i.b));
  const lines: { box: Box; strokes: FreedrawElement[] }[] = [];
  const grow = (l: { box: Box }, b: Box) => {
    const x = Math.min(l.box.x, b.x);
    const y = Math.min(l.box.y, b.y);
    l.box = { x, y, width: Math.max(l.box.x + l.box.width, b.x + b.width) - x, height: Math.max(l.box.y + l.box.height, b.y + b.height) - y };
  };
  for (const it of big) {
    const cy = it.b.y + it.b.height / 2;
    const line = lines.find((l) => cy >= l.box.y && cy <= l.box.y + l.box.height);
    if (line) {
      line.strokes.push(it.s);
      grow(line, it.b);
    } else lines.push({ box: { ...it.b }, strokes: [it.s] });
  }
  for (const it of small) {
    const cy = it.b.y + it.b.height / 2;
    const dist = (l: { box: Box }) => Math.max(0, l.box.y - cy, cy - (l.box.y + l.box.height));
    const line = lines.reduce<(typeof lines)[number] | undefined>((best, l) => (!best || dist(l) < dist(best) ? l : best), undefined);
    if (line) line.strokes.push(it.s);
    else lines.push({ box: { ...it.b }, strokes: [it.s] });
  }
  return lines.sort((a, b) => a.box.y - b.box.y).map((l) => l.strokes);
}

/** Renders one line of ink as black strokes on white, the way the model was trained. */
function renderLine(strokes: FreedrawElement[]): { width: number; height: number; data: Uint8ClampedArray } {
  const all = strokes.flatMap((s) => worldPoints(s));
  const b = boundsOfPoints(all);
  const targetInk = 56;
  const scale = Math.min(targetInk / Math.max(b.height, 1), 1200 / Math.max(b.width, 1), 6);
  const pad = 20;
  const width = Math.max(32, Math.ceil(b.width * scale + pad * 2));
  const height = Math.max(32, Math.ceil(b.height * scale + pad * 2));
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#000';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    const pts = worldPoints(s);
    ctx.lineWidth = Math.min(6, Math.max(2.5, inkWidth(s) * scale * 0.6));
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = (p.x - b.x) * scale + pad;
      const y = (p.y - b.y) * scale + pad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    if (pts.length === 1) ctx.lineTo((pts[0].x - b.x) * scale + pad + 0.1, (pts[0].y - b.y) * scale + pad);
    ctx.stroke();
  }
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

/** Reads handwriting. Returns the text (lines joined with \n), or null on failure. */
export async function recognizeLocally(strokes: FreedrawElement[]): Promise<string | null> {
  const lines = groupIntoLines(strokes).map(renderLine);
  const r = await call({ type: 'recognize', lines }, lines.map((l) => l.data.buffer), progressToast);
  setState({ smartWriteProgress: null });
  if (r.type === 'error') {
    console.error('Glypha Smart Write:', r.message);
    return null;
  }
  if (r.type !== 'result') return null;
  modelReady = true;
  return r.texts.filter(Boolean).join('\n') || null;
}
