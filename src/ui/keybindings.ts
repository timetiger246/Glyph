/**
 * Rebindable keyboard shortcuts.
 *
 * A combo is written like "Mod+Shift+L": modifiers in the order Mod, Alt,
 * Shift, then one key. Mod is Ctrl (or ⌘ on a Mac). Letters, digits and
 * punctuation are read from the physical key (event.code) so Shift doesn't
 * change them: "?" is "Shift+/".
 *
 * Bindings the person changed are saved in localStorage; everything else
 * follows the defaults below, so new shortcuts in later versions still appear.
 */

import { useSyncExternalStore } from 'react';

export type Scope = 'canvas' | 'text' | 'both';

export interface ActionDef {
  id: string;
  label: string;
  group: 'Tools' | 'Edit' | 'Text' | 'View' | 'File';
  defaults: string[];
  /** canvas: when not typing in a text box; text: while editing text; both: either. */
  scope: Scope;
}

export const ACTIONS: ActionDef[] = [
  { id: 'tool.select', label: 'Select', group: 'Tools', defaults: ['V', '1'], scope: 'canvas' },
  { id: 'tool.draw', label: 'Draw', group: 'Tools', defaults: ['P', '2'], scope: 'canvas' },
  { id: 'tool.highlighter', label: 'Highlighter', group: 'Tools', defaults: ['M', '3'], scope: 'canvas' },
  { id: 'tool.text', label: 'Text', group: 'Tools', defaults: ['T', '4'], scope: 'canvas' },
  { id: 'tool.eraser', label: 'Eraser', group: 'Tools', defaults: ['E', '5'], scope: 'canvas' },
  { id: 'tool.arrow', label: 'Arrow', group: 'Tools', defaults: ['A', '6'], scope: 'canvas' },
  { id: 'tool.rectangle', label: 'Rectangle', group: 'Tools', defaults: ['R', '7'], scope: 'canvas' },
  { id: 'tool.ellipse', label: 'Ellipse', group: 'Tools', defaults: ['O', '8'], scope: 'canvas' },
  { id: 'tool.line', label: 'Line', group: 'Tools', defaults: ['L', '9'], scope: 'canvas' },
  { id: 'tool.hand', label: 'Pan', group: 'Tools', defaults: ['H'], scope: 'canvas' },
  { id: 'tool.keep', label: 'Keep tool active', group: 'Tools', defaults: ['Q'], scope: 'canvas' },

  { id: 'edit.undo', label: 'Undo', group: 'Edit', defaults: ['Mod+Z'], scope: 'both' },
  { id: 'edit.redo', label: 'Redo', group: 'Edit', defaults: ['Mod+Shift+Z', 'Mod+Y'], scope: 'both' },
  { id: 'edit.selectAll', label: 'Select all', group: 'Edit', defaults: ['Mod+A'], scope: 'canvas' },
  { id: 'edit.duplicate', label: 'Duplicate', group: 'Edit', defaults: ['Mod+D'], scope: 'canvas' },
  { id: 'edit.group', label: 'Group selection', group: 'Edit', defaults: ['Mod+G'], scope: 'canvas' },
  { id: 'edit.ungroup', label: 'Ungroup', group: 'Edit', defaults: ['Mod+Shift+G'], scope: 'canvas' },
  { id: 'edit.lock', label: 'Lock selection', group: 'Edit', defaults: ['Mod+Shift+L'], scope: 'both' },
  { id: 'edit.forward', label: 'Bring forward', group: 'Edit', defaults: ['Mod+]'], scope: 'canvas' },
  { id: 'edit.front', label: 'Bring to front', group: 'Edit', defaults: ['Mod+Shift+]'], scope: 'canvas' },
  { id: 'edit.backward', label: 'Send backward', group: 'Edit', defaults: ['Mod+['], scope: 'canvas' },
  { id: 'edit.back', label: 'Send to back', group: 'Edit', defaults: ['Mod+Shift+['], scope: 'canvas' },

  { id: 'text.bold', label: 'Bold', group: 'Text', defaults: ['Mod+B'], scope: 'both' },
  { id: 'text.italic', label: 'Italic', group: 'Text', defaults: ['Mod+I'], scope: 'both' },
  { id: 'text.underline', label: 'Underline', group: 'Text', defaults: ['Mod+U'], scope: 'both' },
  { id: 'text.strike', label: 'Strikethrough', group: 'Text', defaults: ['Mod+Shift+X'], scope: 'both' },
  { id: 'text.sub', label: 'Subscript', group: 'Text', defaults: ['Mod+,'], scope: 'both' },
  { id: 'text.sup', label: 'Superscript', group: 'Text', defaults: ['Mod+.'], scope: 'both' },
  { id: 'text.fraction', label: 'Insert fraction', group: 'Text', defaults: ['Mod+Shift+/'], scope: 'text' },
  { id: 'text.science', label: 'Format science (H2O → H₂O)', group: 'Text', defaults: ['Mod+Shift+F'], scope: 'both' },
  { id: 'text.clear', label: 'Clear formatting', group: 'Text', defaults: ['Mod+\\'], scope: 'both' },

  { id: 'view.zoomIn', label: 'Zoom in', group: 'View', defaults: ['Mod+=', 'Mod+Shift+='], scope: 'canvas' },
  { id: 'view.zoomOut', label: 'Zoom out', group: 'View', defaults: ['Mod+-'], scope: 'canvas' },
  { id: 'view.zoomReset', label: 'Zoom to 100%', group: 'View', defaults: ['Mod+0'], scope: 'canvas' },
  { id: 'view.fit', label: 'Fit everything', group: 'View', defaults: ['Shift+1'], scope: 'canvas' },
  { id: 'view.center', label: 'Back to centre', group: 'View', defaults: ['Shift+0'], scope: 'canvas' },
  { id: 'view.grid', label: 'Show / hide paper', group: 'View', defaults: ["Mod+'"], scope: 'canvas' },
  { id: 'view.theme', label: 'Dark / light mode', group: 'View', defaults: ['Alt+Shift+D'], scope: 'both' },
  { id: 'view.shortcuts', label: 'Keyboard shortcuts', group: 'View', defaults: ['Shift+/'], scope: 'canvas' },
  { id: 'view.settings', label: 'Settings', group: 'View', defaults: [], scope: 'canvas' },

  { id: 'file.save', label: 'Save project file', group: 'File', defaults: ['Mod+S'], scope: 'both' },
  { id: 'file.newBoard', label: 'New board', group: 'File', defaults: ['Alt+N'], scope: 'canvas' },
  { id: 'file.boards', label: 'All boards', group: 'File', defaults: ['Alt+B'], scope: 'canvas' },
  { id: 'file.open', label: 'Open project', group: 'File', defaults: ['Mod+O'], scope: 'both' },
  { id: 'file.export', label: 'Export PNG or PDF', group: 'File', defaults: ['Mod+Shift+E'], scope: 'both' },
];

/** Shortcuts that can't be changed (shown read-only in the editor). */
export const FIXED: [string, string][] = [
  ['Copy / cut / paste', 'Mod+C / X / V'],
  ['Paste without formatting', 'Mod+Shift+V'],
  ['Delete selection', 'Delete or Backspace'],
  ['Edit selected text / finish editing', 'Enter / Esc'],
  ['Nudge selection', 'Arrow keys (Shift for 10)'],
  ['Pan', 'Space+drag or middle mouse'],
  ['Duplicate while dragging', 'Alt+drag'],
  ['More actions', 'Right-click'],
];

/** Keys that are reserved for the fixed shortcuts above. */
const RESERVED = new Set(['Mod+C', 'Mod+X', 'Mod+V', 'Mod+Shift+V', 'Escape', 'Enter', 'Tab', 'Delete', 'Backspace', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Shift+ArrowUp', 'Shift+ArrowDown', 'Shift+ArrowLeft', 'Shift+ArrowRight']);

const CODE_KEYS: Record<string, string> = {
  BracketLeft: '[', BracketRight: ']', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Quote: "'",
  Semicolon: ';', Minus: '-', Equal: '=', Backquote: '`', Space: 'Space', IntlBackslash: '\\',
  NumpadAdd: '=', NumpadSubtract: '-',
};

const SHIFTED: Record<string, string> = {
  '?': '/', '!': '1', ')': '0', '+': '=', '{': '[', '}': ']', '<': ',', '>': '.', '|': '\\', '"': "'", _: '-', '@': '2', '#': '3',
};

const isMacPlatform = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** The combo for a keyboard event, or null for a lone modifier press. */
export function comboFromEvent(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): string | null {
  if (['Control', 'Meta', 'Shift', 'Alt', 'AltGraph', 'CapsLock', 'OS'].includes(e.key)) return null;
  let key: string;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
  else if (/^Numpad\d$/.test(e.code)) key = e.code.slice(6);
  else if (CODE_KEYS[e.code]) key = CODE_KEYS[e.code];
  else if (e.key === ' ') key = 'Space';
  else if (e.key.length === 1) key = e.key.toUpperCase();
  else key = e.key; // F1, Delete, ArrowUp, Home...
  // Shifted symbols always mean Shift + their base key, even if the event
  // didn't report Shift (some synthetic events and keyboard layouts).
  const shifted = SHIFTED[e.key];
  if (shifted && key === e.key) key = shifted; // no usable code: fall back to the base key
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Mod');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey || (shifted && key === shifted)) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

export function isReserved(combo: string) {
  return RESERVED.has(combo);
}

/** "Mod+Shift+L" → "Ctrl+Shift+L" (or "⌘⇧L" on a Mac). */
export function formatCombo(combo: string, mac = isMacPlatform()): string {
  const parts = combo.split('+');
  // A trailing "+" key splits into an empty part: "Mod++".
  const key = combo.endsWith('++') ? '+' : parts[parts.length - 1];
  const mods = parts.slice(0, combo.endsWith('++') ? -2 : -1);
  const pretty: Record<string, string> = { Space: 'Space', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc' };
  const k = pretty[key] ?? key;
  // Shift+/ reads better as ?, Shift+1 as !, etc. only for the lone-Shift case.
  if (mods.length === 1 && mods[0] === 'Shift' && key === '/') return '?';
  if (mac) {
    const sym: Record<string, string> = { Mod: '⌘', Alt: '⌥', Shift: '⇧' };
    return mods.map((m) => sym[m] ?? m).join('') + k;
  }
  return [...mods.map((m) => (m === 'Mod' ? 'Ctrl' : m)), k].join('+');
}

// ---------------------------------------------------------------------------
// Current bindings
// ---------------------------------------------------------------------------

const STORE_KEY = 'glyph:keys:v1';
type Overrides = Record<string, string[]>;

function loadOverrides(): Overrides {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}');
    const out: Overrides = {};
    for (const a of ACTIONS) {
      const v = raw?.[a.id];
      if (Array.isArray(v) && v.every((x) => typeof x === 'string')) out[a.id] = v.slice(0, 4);
    }
    return out;
  } catch {
    return {};
  }
}

let overrides: Overrides = typeof localStorage !== 'undefined' ? loadOverrides() : {};
const listeners = new Set<() => void>();
let version = 0;

function commit(next: Overrides) {
  overrides = next;
  version++;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(overrides));
  } catch {
    /* storage full or disabled: bindings still apply for this session */
  }
  listeners.forEach((l) => l());
}

export function subscribeBindings(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function bindingsVersion() {
  return version;
}

export function bindingsFor(id: string): string[] {
  return overrides[id] ?? ACTIONS.find((a) => a.id === id)?.defaults ?? [];
}

/** First binding for an action, formatted for display (tooltips, menus). */
export function keysFor(id: string): string | undefined {
  const b = bindingsFor(id)[0];
  return b ? formatCombo(b) : undefined;
}

export function isCustomized(id: string) {
  return id in overrides;
}

const overlaps = (a: Scope, b: Scope) => a === 'both' || b === 'both' || a === b;

/** Which action (if any) a combo triggers in the given context. */
export function actionForCombo(combo: string, context: 'canvas' | 'text'): string | null {
  for (const a of ACTIONS) {
    if (!overlaps(a.scope, context)) continue;
    if (bindingsFor(a.id).includes(combo)) return a.id;
  }
  return null;
}

/**
 * Keys that still act as shortcuts while the click-to-type caret is showing.
 * Letters and digits start a text box (notes often begin with "6CO2" or "1."),
 * but "?" right after a click almost always means "show shortcuts" (the welcome
 * hint teaches exactly that), so it opens them instead of being typed.
 */
export function caretKeepsShortcut(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.key !== '?') return false;
  const combo = comboFromEvent(e);
  return !!combo && !!actionForCombo(combo, 'canvas');
}

/** True for a digit that is also a tool shortcut, so we can explain why it was typed instead. */
export function isDigitShortcut(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || !/^[0-9]$/.test(e.key)) return false;
  const combo = comboFromEvent(e);
  return !!combo && !!actionForCombo(combo, 'canvas');
}

/** Other actions that already use a combo where it would clash with `id`. */
export function conflictsFor(id: string, combo: string): ActionDef[] {
  const me = ACTIONS.find((a) => a.id === id)!;
  return ACTIONS.filter((a) => a.id !== id && overlaps(a.scope, me.scope) && bindingsFor(a.id).includes(combo));
}

function setBindings(next: Overrides, id: string, list: string[]) {
  const def = ACTIONS.find((a) => a.id === id)!;
  const same = list.length === def.defaults.length && list.every((c, i) => c === def.defaults[i]);
  if (same) delete next[id];
  else next[id] = list;
}

/**
 * Binds `combo` to `id` (replacing `replace` if given, otherwise adding it).
 * Clashing actions lose that combo. Returns the labels of actions it was taken from.
 */
export function assignCombo(id: string, combo: string, replace?: string): string[] {
  const next: Overrides = { ...overrides };
  const taken = conflictsFor(id, combo);
  for (const other of taken) setBindings(next, other.id, bindingsFor(other.id).filter((c) => c !== combo));
  const cur = bindingsFor(id).filter((c) => c !== combo);
  const i = replace ? cur.indexOf(replace) : -1;
  if (i >= 0) cur.splice(i, 1, combo);
  else cur.push(combo);
  setBindings(next, id, cur.slice(0, 4));
  commit(next);
  return taken.map((a) => a.label);
}

export function removeCombo(id: string, combo: string) {
  const next: Overrides = { ...overrides };
  setBindings(next, id, bindingsFor(id).filter((c) => c !== combo));
  commit(next);
}

export function resetAction(id: string) {
  const next: Overrides = { ...overrides };
  delete next[id];
  commit(next);
}

export function resetAllBindings() {
  commit({});
}

/** For tests. */
export function _setOverrides(o: Overrides) {
  commit(o);
}

/** Re-renders a component when bindings change. */
export function useBindings(): number {
  return useSyncExternalStore(subscribeBindings, bindingsVersion, bindingsVersion);
}
