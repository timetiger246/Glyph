/**
 * Global keyboard shortcuts and clipboard events (outside text editing).
 */
import {
  deleteSelected, duplicateSelected, endEditing, nudgeSelected, reorder, resetView, resetZoom, selectAll, setTool,
  startEditing, toggleLockSelected, zoomBy, zoomToFit,
} from '../core/actions';
import { getState, redo, setState, undo } from '../core/store';
import type { Tool } from '../core/types';
import { copySelection, handleCanvasPaste } from '../canvas/appClipboard';
import { runClearFormatting, runFormatScience, toggleMark } from '../canvas/textCommands';
import { exportProjectFile, openProjectPicker } from '../persistence/files';
import { toggleTheme } from './theme';

const TOOL_KEYS: Record<string, Tool> = {
  v: 'select', '1': 'select', h: 'hand', t: 'text', '2': 'text', r: 'rectangle', '3': 'rectangle', o: 'ellipse', '4': 'ellipse',
  a: 'arrow', '5': 'arrow', l: 'line', '6': 'line', p: 'draw', '7': 'draw', e: 'eraser', '8': 'eraser',
};

function isFormField(t: EventTarget | null) {
  return t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

function onKeyDown(e: KeyboardEvent) {
  const s = getState();
  if (isFormField(e.target) || s.editingId) return; // editor handles its own keys
  if (s.dialog || s.contextMenu) return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  const sel = s.selectedIds.length > 0;
  const run = (fn: () => void) => {
    e.preventDefault();
    fn();
  };

  if (mod) {
    if (k === 'z' && !e.shiftKey) return run(undo);
    if ((k === 'z' && e.shiftKey) || k === 'y') return run(redo);
    if (k === 'a') return run(selectAll);
    if (k === 'l' && e.shiftKey) return run(toggleLockSelected);
    if (k === 'd') return run(duplicateSelected);
    if (k === 's') return run(exportProjectFile);
    if (k === 'o') return run(openProjectPicker);
    if (k === 'e' && e.shiftKey) return run(() => setState({ dialog: 'export' }));
    if (e.key === '0') return run(resetZoom);
    if (e.key === '=' || e.key === '+') return run(() => zoomBy(1.25));
    if (e.key === '-' || e.key === '_') return run(() => zoomBy(0.8));
    if (e.key === "'") return run(() => setState({ grid: !s.grid }));
    if (e.code === 'BracketRight') return run(() => reorder(e.shiftKey ? 'front' : 'forward'));
    if (e.code === 'BracketLeft') return run(() => reorder(e.shiftKey ? 'back' : 'backward'));
    // Formatting shortcuts also work on selected text boxes as a whole.
    if (sel && k === 'b') return run(() => toggleMark('b'));
    if (sel && k === 'i') return run(() => toggleMark('i'));
    if (sel && k === 'u') return run(() => toggleMark('u'));
    if (sel && e.key === '.') return run(() => toggleMark('sup'));
    if (sel && e.key === ',') return run(() => toggleMark('sub'));
    if (sel && e.shiftKey && k === 'f') return run(runFormatScience);
    if (sel && e.key === '\\') return run(runClearFormatting);
    return;
  }

  if (e.altKey && e.shiftKey && e.code === 'KeyD') return run(() => toggleTheme());
  if (e.key === 'Escape') {
    return run(() => {
      if (s.caret || sel) setState({ caret: null, selectedIds: [] });
      else if (s.tool !== 'select') setTool('select');
    });
  }
  // While the click-to-type caret is showing, letters belong to the new text box (handled by the canvas).
  if (s.caret && e.key.length === 1 && e.key !== ' ') return;
  if (e.key === 'Delete' || e.key === 'Backspace') return sel ? run(deleteSelected) : undefined;
  if (e.key === 'Enter' && s.selectedIds.length === 1) {
    const el = s.elements.find((x) => x.id === s.selectedIds[0]);
    if (el?.type === 'text') return run(() => startEditing(el.id, 'end'));
  }
  if (e.key.startsWith('Arrow') && sel) {
    const step = e.shiftKey ? 10 : 1;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    return run(() => nudgeSelected(dx / s.viewport.zoom, dy / s.viewport.zoom));
  }
  if (e.shiftKey && (e.key === '!' || e.code === 'Digit1')) return run(() => zoomToFit());
  if (e.shiftKey && (e.key === ')' || e.code === 'Digit0')) return run(resetView);
  if (e.key === '?') return run(() => setState({ dialog: 'shortcuts' }));
  if (k === 'q') return run(() => setState({ toolLocked: !s.toolLocked }));
  if (!e.altKey && !e.shiftKey && TOOL_KEYS[k]) return run(() => setTool(TOOL_KEYS[k]));
}

function onCopy(e: ClipboardEvent) {
  if (isFormField(e.target) || getState().editingId) return;
  copySelection(e);
}
function onCut(e: ClipboardEvent) {
  if (isFormField(e.target) || getState().editingId) return;
  copySelection(e, true);
}
function onPaste(e: ClipboardEvent) {
  const t = e.target;
  if (t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
  if (getState().editingId) {
    // The editor handles its own paste; if focus slipped, end editing and paste on the canvas.
    if (t instanceof HTMLElement && t.isContentEditable) return;
    endEditing();
  }
  if (getState().dialog) return;
  handleCanvasPaste(e);
}

export function installShortcuts(): () => void {
  window.addEventListener('keydown', onKeyDown);
  document.addEventListener('copy', onCopy);
  document.addEventListener('cut', onCut);
  document.addEventListener('paste', onPaste);
  return () => {
    window.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('copy', onCopy);
    document.removeEventListener('cut', onCut);
    document.removeEventListener('paste', onPaste);
  };
}
