/**
 * Two-way binding between Glypha's elements array and a shared Yjs map.
 *
 * Each element is one map entry, `id -> { e: element, z: stacking key }`.
 * Whole elements are last-writer-wins, which matches how Glypha edits them
 * (every change makes a new immutable element). Stacking order is a
 * fractional key per element, so moving one element to the front writes one
 * entry and two people reordering at once can't duplicate anything.
 *
 * Elements from the network are validated exactly like an opened file, and
 * each Yjs entry maps to one element object, so unchanged elements keep
 * their identity and don't re-render.
 */
import * as Y from 'yjs';
import type { GlyphElement } from '../core/types';
import { validateElement } from '../persistence/serialize';

export interface Entry {
  e: GlyphElement;
  z: number;
}

/** Transaction origin for changes made on this device. */
export const LOCAL = Symbol('local');

/** Indices of a longest strictly increasing subsequence of the defined values. */
function longestIncreasing(values: (number | undefined)[]): Set<number> {
  const tails: number[] = []; // index into values
  const prev = new Array<number>(values.length).fill(-1);
  values.forEach((v, i) => {
    if (v === undefined) return;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (values[tails[mid]]! < v) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  });
  const keep = new Set<number>();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) keep.add(i);
  return keep;
}

/**
 * Stacking keys for `els` that keep as many existing keys as possible.
 * Returns the full list of keys, in order.
 */
export function assignZ(els: GlyphElement[], known: Map<string, number>): number[] {
  const current = els.map((e) => known.get(e.id));
  const keep = longestIncreasing(current);
  const z = current.map((v, i) => (keep.has(i) ? v! : NaN));
  let i = 0;
  while (i < z.length) {
    if (!Number.isNaN(z[i])) {
      i++;
      continue;
    }
    let j = i;
    while (j < z.length && Number.isNaN(z[j])) j++;
    const lo = i > 0 ? z[i - 1] : undefined;
    const hi = j < z.length ? z[j] : undefined;
    const n = j - i;
    for (let k = 0; k < n; k++) {
      if (lo === undefined && hi === undefined) z[i + k] = k;
      else if (lo === undefined) z[i + k] = hi! - (n - k);
      else if (hi === undefined) z[i + k] = lo + k + 1;
      else z[i + k] = lo + ((hi - lo) * (k + 1)) / (n + 1);
    }
    i = j;
  }
  // Ran out of room between two keys (after many inserts in one spot): renumber.
  for (let k = 1; k < z.length; k++) if (!(z[k] > z[k - 1])) return els.map((_, n) => n);
  return z;
}

export class ElementBinding {
  /** The elements array last known to match the shared map. */
  synced: GlyphElement[] = [];
  private z = new Map<string, number>();
  private cache = new WeakMap<object, GlyphElement>();
  /** Entries this device wrote. */
  private mine = new WeakSet<object>();
  /**
   * Text sizes measured here for text someone else wrote. Fonts render a
   * little differently on each computer, so these stay local: sharing them
   * would make two computers correct each other forever.
   */
  private localSize = new Map<string, { raw: object; el: GlyphElement }>();
  readonly map: Y.Map<Entry>;

  constructor(map: Y.Map<Entry>) {
    this.map = map;
  }

  /** Writes local changes since the last sync into the map. Returns how many entries were written. */
  push(next: GlyphElement[]): number {
    const prev = this.synced;
    if (prev === next) return 0;
    const nextIds = new Set(next.map((e) => e.id));
    const prevById = new Map(prev.map((e) => [e.id, e]));
    const zs = assignZ(next, this.z);
    let written = 0;
    this.map.doc!.transact(() => {
      for (const e of prev) {
        if (nextIds.has(e.id)) continue;
        this.map.delete(e.id);
        this.z.delete(e.id);
        this.localSize.delete(e.id);
        written++;
      }
      next.forEach((e, i) => {
        const before = prevById.get(e.id);
        if (before === e && this.z.get(e.id) === zs[i] && this.map.has(e.id)) return;
        const raw = this.map.get(e.id);
        if (before && raw && !this.mine.has(raw) && this.z.get(e.id) === zs[i] && onlySizeChanged(before, e)) {
          this.localSize.set(e.id, { raw, el: e });
          return;
        }
        this.localSize.delete(e.id);
        const entry: Entry = { e, z: zs[i] };
        this.map.set(e.id, entry);
        this.mine.add(entry);
        this.cache.set(entry, e);
        this.z.set(e.id, zs[i]);
        written++;
      });
    }, LOCAL);
    this.synced = next;
    return written;
  }

  /** Reads the whole board from the map, in stacking order. */
  pull(): GlyphElement[] {
    const prev = new Map(this.synced.map((e) => [e.id, e]));
    const items: { el: GlyphElement; z: number; id: string }[] = [];
    this.z.clear();
    this.map.forEach((raw, id) => {
      if (!raw || typeof raw !== 'object') return;
      const local = this.localSize.get(id);
      let el = local?.raw === raw ? local.el : this.cache.get(raw);
      if (local && local.raw !== raw) this.localSize.delete(id);
      if (!el) {
        const v = validateElement({ ...(raw.e as object), id });
        if (!v) return;
        // Keep identity when nothing really changed, so it doesn't re-render.
        const p = prev.get(id);
        el = p && sameElement(p, v) ? p : v;
        this.cache.set(raw, el);
      }
      const z = typeof raw.z === 'number' && Number.isFinite(raw.z) ? raw.z : 0;
      this.z.set(id, z);
      items.push({ el, z, id });
    });
    items.sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const out = items.map((i) => i.el);
    this.synced = out;
    return out;
  }

  /** Replaces the map with `els` (the host filling a new room). */
  seed(els: GlyphElement[]) {
    this.synced = [];
    this.z.clear();
    this.map.doc!.transact(() => {
      this.map.forEach((_, id) => this.map.delete(id));
    }, LOCAL);
    this.push(els);
  }
}

function onlySizeChanged(a: GlyphElement, b: GlyphElement): boolean {
  if (a.type !== 'text' || b.type !== 'text') return false;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof GlyphElement>) {
    if (k !== 'width' && k !== 'height' && a[k] !== b[k]) return false;
  }
  return true;
}

function sameElement(a: GlyphElement, b: GlyphElement): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
