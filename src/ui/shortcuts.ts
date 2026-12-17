/**
 * Global keyboard shortcuts and clipboard events (outside text editing).
 */
import {
  deleteSelected, duplicateSelected, endEditing, lockElements, nudgeSelected, reorder, resetView, resetZoom, selectAll, setTool,
  startEditing, toggleLockSelected, zoomBy, zoomToFit, groupSelected, ungroupSelected } from '../core/actions';
import { getState, redo, setState, undo } from '../core/store';
import { createBoard } from '../persistence/storage';
import type { Tool } from '../core/types';
import { copySelection, handleCanvasPaste } from '../canvas/appClipboard';
import { runClearFormatting, runFormatScience, toggleMark, insertFraction } from '../canvas/textCommands';
import { exportProjectFile, openProjectPicker } from '../persistence/files';
import { toggleTheme } from './theme';
import { actionForCombo, caretKeepsShortcut, comboFromEvent } from './keybindings';

function isFormField(t: EventTarget | null) {
  return t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

const tool = (t: Tool) => () => setTool(t);

/** What each rebindable action does (see keybindings.ts for names and default keys). */
export const COMMANDS: Record<string, () => void> = {
  'tool.select': tool('select'),
  'tool.hand': tool('hand'),
  'tool.text': tool('text'),
  'tool.rectangle': tool('rectangle'),
  'tool.ellipse': tool('ellipse'),
  'tool.arrow': tool('arrow'),
  'tool.line': tool('line'),
  'tool.draw': tool('draw'),
  'tool.highlighter': tool('highlighter'),
  'tool.eraser': tool('eraser'),
  'tool.keep': () => setState({ toolLocked: !getState().toolLocked }),
  'edit.undo': undo,
  'edit.redo': redo,
  'edit.selectAll': selectAll,
  'edit.duplicate': duplicateSelected,
  'edit.group': groupSelected,
  'edit.ungroup': ungroupSelected,
  'edit.lock': () => {
    const id = getState().editingId;
    if (id) {
      endEditing();
      lockElements([id]);
    } else toggleLockSelected();
  },
  'edit.forward': () => reorder('forward'),
  'edit.front': () => reorder('front'),
  'edit.backward': () => reorder('backward'),
  'edit.back': () => reorder('back'),
  'text.bold': () => toggleMark('b'),
  'text.italic': () => toggleMark('i'),
  'text.underline': () => toggleMark('u'),
  'text.strike': () => toggleMark('s'),
  'text.sub': () => toggleMark('sub'),
  'text.sup': () => toggleMark('sup'),
  'text.science': runFormatScience,
  'text.fraction': insertFraction,
  'text.clear': runClearFormatting,
  'view.zoomIn': () => zoomBy(1.25),
  'view.zoomOut': () => zoomBy(0.8),
  'view.zoomReset': resetZoom,
  'view.fit': () => zoomToFit(),
  'view.center': resetView,
  'view.grid': () => setState({ grid: !getState().grid }),
  'view.theme': () => toggleTheme(),
  'view.shortcuts': () => setState({ dialog: 'shortcuts' }),
  'view.settings': () => setState({ dialog: 'settings' }),
  'file.save': exportProjectFile,
  'file.open': openProjectPicker,
  'file.newBoard': () => createBoard(),
  'file.boards': () => setState({ boardsOpen: !getState().boardsOpen }),
  'file.export': () => setState({ dialog: 'export' }),
};

function onKeyDown(e: KeyboardEvent) {
  const s = getState();
  if (isFormField(e.target) || s.editingId) return; // the editor handles its own keys
  if (s.dialog || s.contextMenu) return;
  const sel = s.selectedIds.length > 0;
  const run = (fn: () => void) => {
    e.preventDefault();
    fn();
  };

  // Fixed keys first.
  if (e.key === 'Escape') {
    return run(() => {
      if (s.caret || sel) setState({ caret: null, selectedIds: [] });
      else if (s.tool !== 'select') setTool('select');
    });
  }
  // While the click-to-type caret is showing, plain letters belong to the new text box (handled by the canvas).
  // Digits and "?" stay shortcuts (see caretKeepsShortcut).
  if (s.caret && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey && !caretKeepsShortcut(e)) return;
  if (e.key === 'Delete' || e.key === 'Backspace') return sel ? run(deleteSelected) : undefined;
  if (e.key === 'Enter' && s.selectedIds.length === 1) {
    const el = s.elements.find((x) => x.id === s.selectedIds[0]);
    if (el?.type === 'text') return run(() => startEditing(el.id, 'end'));
  }
  if (e.key.startsWith('Arrow') && sel && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const step = e.shiftKey ? 10 : 1;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    return run(() => nudgeSelected(dx / s.viewport.zoom, dy / s.viewport.zoom));
  }

  const combo = comboFromEvent(e);
  if (!combo || e.repeat && !combo.startsWith('Mod')) return;
  const id = actionForCombo(combo, 'canvas');
  if (id && COMMANDS[id]) run(COMMANDS[id]);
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
