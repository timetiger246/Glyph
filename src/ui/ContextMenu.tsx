/**
 * Glyph's right-click menu. What it offers depends on what was clicked:
 * empty board, a selection, a locked object, or text being edited.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import {
  duplicateSelected, endEditing, lockElements, reorder, resetZoom, selectAll, startEditing, unlockAll, unlockElements, zoomToFit, deleteSelected, groupSelected, ungroupSelected } from '../core/actions';
import { getState, selectedElements, setState, useApp } from '../core/store';
import type { FreedrawElement } from '../core/types';
import { copySelectionToClipboard, pasteFromClipboard, setPointerWorld } from '../canvas/appClipboard';
import { convertStrokes } from '../canvas/smartWrite';
import { runClearFormatting, runFormatScience, toggleMark } from '../canvas/textCommands';
import { MOD } from './Chrome';
import { I } from './icons';
import { keysFor } from './keybindings';

type Item =
  | { sep: true }
  | { label: string; icon?: React.ReactNode; keys?: string; run: () => void; danger?: boolean; disabled?: boolean };

const SEP: Item = { sep: true };

function close() {
  setState({ contextMenu: null });
}

/** Paste where the menu was opened, not where the pointer ends up. */
function pasteHere() {
  const at = getState().contextMenu?.world;
  return () => {
    if (at) setPointerWorld(at);
    void pasteFromClipboard();
  };
}

/** Paste into the text box being edited, keeping its own rich-paste handling. */
async function pasteIntoEditor() {
  const editor = document.querySelector<HTMLElement>('.g-text.editing [contenteditable]') ?? document.querySelector<HTMLElement>('.g-text.editing');
  if (!editor) return;
  const dt = new DataTransfer();
  try {
    for (const item of await navigator.clipboard.read()) {
      if (item.types.includes('text/html') && !dt.getData('text/html')) dt.setData('text/html', await (await item.getType('text/html')).text());
      if (item.types.includes('text/plain') && !dt.getData('text/plain')) dt.setData('text/plain', await (await item.getType('text/plain')).text());
      const imageType = item.types.find((t) => /^image\/(?:png|jpeg|webp|gif)$/i.test(t));
      if (imageType && !dt.getData('text/plain') && !dt.getData('text/html')) dt.items.add(new File([await item.getType(imageType)], 'pasted-image', { type: imageType }));
    }
  } catch {
    return;
  }
  editor.focus();
  editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
}

function textItems(): Item[] {
  const hasSelection = !(window.getSelection()?.isCollapsed ?? true);
  return [
    { label: 'Cut', icon: <I.scissors />, keys: `${MOD}+X`, disabled: !hasSelection, run: () => document.execCommand('cut') },
    { label: 'Copy', icon: <I.copy />, keys: `${MOD}+C`, disabled: !hasSelection, run: () => document.execCommand('copy') },
    { label: 'Paste', icon: <I.clipboard />, keys: `${MOD}+V`, run: () => void pasteIntoEditor() },
    { label: 'Select all text', icon: <I.selectAll />, keys: `${MOD}+A`, run: () => document.execCommand('selectAll') },
    SEP,
    { label: 'Bold', keys: keysFor('text.bold'), icon: <b className="g-cm-glyph">B</b>, run: () => toggleMark('b') },
    { label: 'Italic', keys: keysFor('text.italic'), icon: <i className="g-cm-glyph">I</i>, run: () => toggleMark('i') },
    { label: 'Subscript', keys: keysFor('text.sub'), icon: <span className="g-cm-glyph">x<sub>2</sub></span>, run: () => toggleMark('sub') },
    { label: 'Superscript', keys: keysFor('text.sup'), icon: <span className="g-cm-glyph">x<sup>2</sup></span>, run: () => toggleMark('sup') },
    { label: 'Format as science', icon: <I.flask />, keys: keysFor('text.science'), run: runFormatScience },
    { label: 'Clear formatting', icon: <I.eraseFormat />, keys: keysFor('text.clear'), run: runClearFormatting },
    SEP,
    {
      label: 'Lock text box',
      icon: <I.lock />,
      keys: keysFor('edit.lock'),
      run: () => {
        const id = getState().editingId;
        if (!id) return;
        endEditing();
        lockElements([id]);
      },
    },
  ];
}

function lockedItems(id: string): Item[] {
  const others = getState().elements.filter((e) => e.locked).length > 1;
  return [
    { label: 'Unlock', icon: <I.lock open />, run: () => unlockElements([id]) },
    ...(others ? [{ label: 'Unlock everything', icon: <I.lock open />, run: unlockAll }] : []),
  ];
}

function selectionItems(): Item[] {
  const sel = selectedElements();
  const one = sel.length === 1 ? sel[0] : null;
  const strokes = sel.filter((e): e is FreedrawElement => e.type === 'draw' && !e.highlight);
  const gid = sel[0]?.groupId;
  return [
    { label: 'Cut', icon: <I.scissors />, keys: `${MOD}+X`, run: () => void copySelectionToClipboard(true) },
    { label: 'Copy', icon: <I.copy />, keys: `${MOD}+C`, run: () => void copySelectionToClipboard() },
    { label: 'Paste', icon: <I.clipboard />, keys: `${MOD}+V`, run: pasteHere() },
    { label: 'Duplicate', icon: <I.duplicate />, keys: keysFor('edit.duplicate'), run: duplicateSelected },
    SEP,
    ...(one?.type === 'text' ? [{ label: 'Edit text', icon: <I.pencil />, keys: 'Enter', run: () => startEditing(one.id, 'end') } as Item] : []),
    ...(strokes.length && strokes.length === sel.length
      ? [{ label: 'Convert to text', icon: <I.wand />, run: () => void convertStrokes(strokes) } as Item]
      : []),
    ...(sel.length > 1 && !(gid && sel.every((e) => e.groupId === gid)) ? [{ label: 'Group', icon: <I.group />, keys: keysFor('edit.group'), run: groupSelected } as Item] : []),
    ...(sel.some((e) => e.groupId) ? [{ label: 'Ungroup', icon: <I.ungroup />, keys: keysFor('edit.ungroup'), run: ungroupSelected } as Item] : []),
    { label: 'Bring to front', icon: <I.front />, keys: keysFor('edit.front'), run: () => reorder('front') },
    { label: 'Bring forward', icon: <I.forward />, keys: keysFor('edit.forward'), run: () => reorder('forward') },
    { label: 'Send backward', icon: <I.backward />, keys: keysFor('edit.backward'), run: () => reorder('backward') },
    { label: 'Send to back', icon: <I.back />, keys: keysFor('edit.back'), run: () => reorder('back') },
    SEP,
    { label: sel.length > 1 ? `Lock ${sel.length} objects` : 'Lock', icon: <I.lock />, keys: keysFor('edit.lock'), run: () => lockElements(sel.map((e) => e.id)) },
    { label: 'Zoom to selection', icon: <I.focus />, run: () => zoomToFit(sel) },
    SEP,
    { label: 'Delete', icon: <I.trash />, keys: 'Del', danger: true, run: deleteSelected },
  ];
}

function boardItems(): Item[] {
  const s = getState();
  const anyLocked = s.elements.some((e) => e.locked);
  return [
    { label: 'Paste', icon: <I.clipboard />, keys: `${MOD}+V`, run: pasteHere() },
    { label: 'Select all', icon: <I.selectAll />, keys: keysFor('edit.selectAll'), disabled: !s.elements.some((e) => !e.locked), run: selectAll },
    ...(anyLocked ? [{ label: 'Unlock everything', icon: <I.lock open />, run: unlockAll } as Item] : []),
    SEP,
    { label: 'Fit everything', icon: <I.fit />, keys: keysFor('view.fit'), disabled: !s.elements.length, run: () => zoomToFit() },
    { label: 'Zoom to 100%', icon: <I.focus />, keys: keysFor('view.zoomReset'), run: resetZoom },
    { label: s.grid ? 'Hide paper' : 'Show paper', icon: <I.grid />, keys: keysFor('view.grid'), run: () => setState({ grid: !s.grid }) },
    SEP,
    { label: 'Export PNG or PDF…', icon: <I.image />, keys: keysFor('file.export'), run: () => setState({ dialog: 'export' }) },
  ];
}

export function ContextMenu() {
  const menu = useApp((s) => s.contextMenu);
  if (!menu) return null;
  return <MenuBody key={`${menu.x},${menu.y}`} />;
}

function MenuBody() {
  const menu = getState().contextMenu!;
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y, ready: false });
  const [items] = useState<Item[]>(() =>
    menu.text ? textItems() : menu.lockedId ? lockedItems(menu.lockedId) : getState().selectedIds.length ? selectionItems() : boardItems(),
  );

  // Keep the menu on screen; flip it up/left near the edges.
  useLayoutEffect(() => {
    const el = ref.current!;
    // offsetWidth/Height ignore the entry animation's scale.
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const W = window.innerWidth;
    const H = window.innerHeight;
    let left = menu.x;
    let top = menu.y;
    if (left + w > W - 8) left = Math.max(8, menu.x - w - 2);
    if (top + h > H - 8) top = Math.max(8, H - 8 - h);
    setPos({ left, top, ready: true });
    if (!menu.text) el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [menu.x, menu.y]);

  useLayoutEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === 'ArrowDown' ? (i + 1) % buttons.length : (i - 1 + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }
    };
    const onBlur = () => close();
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('wheel', close, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('wheel', close);
    };
  }, []);

  // Drop separators that would sit at either end or next to each other.
  const shown = items.filter((it, i, arr) => !('sep' in it) || (i > 0 && i < arr.length - 1 && !('sep' in arr[i - 1])));

  return (
    <div
      ref={ref}
      className="g-ui g-cmenu"
      role="menu"
      style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden' }}
      onContextMenu={(e) => e.preventDefault()}
      // Keep focus (and the text selection) where it is while clicking items.
      onPointerDown={(e) => menu.text && e.preventDefault()}
    >
      {shown.map((it, i) =>
        'sep' in it ? (
          <div className="g-menu-sep" key={`sep${i}`} />
        ) : (
          <button
            key={it.label}
            className={`g-menu-item${it.danger ? ' danger' : ''}`}
            role="menuitem"
            disabled={it.disabled}
            tabIndex={menu.text ? -1 : 0}
            onClick={() => {
              close();
              it.run();
            }}
          >
            <span className="g-cm-icon">{it.icon}</span>
            <span>{it.label}</span>
            {it.keys && <kbd>{it.keys}</kbd>}
          </button>
        ),
      )}
    </div>
  );
}
