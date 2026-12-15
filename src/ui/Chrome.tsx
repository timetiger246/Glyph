/**
 * Floating application chrome: top bar, tool dock, zoom controls, toasts,
 * the empty-canvas hint.
 */
import { useEffect, useRef, useState } from 'react';
import { resetView, resetZoom, setTool, unlockAll, zoomBy, zoomToFit } from '../core/actions';
import { canRedo, canUndo, getState, redo, resetState, setState, undo, useApp, clearHistory, snapshot, pushHistory } from '../core/store';
import type { Tool } from '../core/types';
import { exportProjectFile, openProjectPicker } from '../persistence/files';
import { setSmartWrite } from '../canvas/smartWrite';
import { I } from './icons';
import { LogoMark } from './Logo';
import { setTheme } from './theme';
import { keysFor, useBindings } from './keybindings';

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? '⌘' : 'Ctrl';

function Tip({ label, keys }: { label: string; keys?: string }) {
  return (
    <span className="g-tip" role="tooltip">
      {label}
      {keys && <kbd>{keys}</kbd>}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Tool dock
// ---------------------------------------------------------------------------

const TOOLS: { tool: Tool; label: string; key: string; icon: () => React.ReactElement }[] = [
  { tool: 'select', label: 'Select', key: 'V', icon: I.select },
  { tool: 'hand', label: 'Pan', key: 'H', icon: I.hand },
  { tool: 'text', label: 'Text', key: 'T', icon: I.text },
  { tool: 'rectangle', label: 'Rectangle', key: 'R', icon: I.rectangle },
  { tool: 'ellipse', label: 'Ellipse', key: 'O', icon: I.ellipse },
  { tool: 'arrow', label: 'Arrow', key: 'A', icon: I.arrow },
  { tool: 'line', label: 'Line', key: 'L', icon: I.line },
  { tool: 'draw', label: 'Draw', key: 'P', icon: I.draw },
  { tool: 'eraser', label: 'Eraser', key: 'E', icon: I.eraser },
];

export function ToolDock() {
  const tool = useApp((s) => s.tool);
  const locked = useApp((s) => s.toolLocked);
  useBindings();
  return (
    <div className="g-ui g-dock" role="toolbar" aria-label="Tools">
      {TOOLS.map((t, i) => [
        i === 2 && <span className="g-sep" key="sep" />,
        <button
          key={t.tool}
          className={`g-btn${tool === t.tool ? ' on' : ''}`}
          onClick={() => setTool(t.tool)}
          aria-label={t.label}
          aria-pressed={tool === t.tool}
          data-tool={t.tool}
        >
          <t.icon />
          <Tip label={t.label} keys={keysFor(`tool.${t.tool}`)} />
        </button>,
      ])}
      <span className="g-sep" />
      <button className={`g-btn lock${locked ? ' on' : ''}`} onClick={() => setState({ toolLocked: !locked })} aria-label="Keep tool active" aria-pressed={locked}>
        <I.pin />
        <Tip label={locked ? 'Tool stays active' : 'Keep tool active after drawing'} keys={keysFor('tool.keep')} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Top bar
// ---------------------------------------------------------------------------

function TitleInput() {
  const title = useApp((s) => s.title);
  const [draft, setDraft] = useState(title);
  useEffect(() => setDraft(title), [title]);
  return (
    <input
      className="g-title"
      value={draft}
      aria-label="Project title"
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => setState({ title: draft.trim() || 'Untitled' })}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur();
      }}
      style={{ width: `${Math.max(6, Math.min(32, draft.length + 1))}ch` }}
    />
  );
}

function MainMenu({ onClose }: { onClose: () => void }) {
  const grid = useApp((s) => s.grid);
  const wheelZooms = useApp((s) => s.wheelZooms);
  const smartWrite = useApp((s) => s.smartWrite);
  const anyLocked = useApp((s) => s.elements.some((e) => e.locked));
  const theme = useApp((s) => s.theme);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !(e.target as Element).closest('.g-menu-btn')) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  const item = (icon: React.ReactNode, label: string, action: () => void, keys?: string) => (
    <button
      className="g-menu-item"
      role="menuitem"
      onClick={() => {
        onClose();
        action();
      }}
    >
      {icon}
      <span>{label}</span>
      {keys && <kbd>{keys}</kbd>}
    </button>
  );
  return (
    <div className="g-menu" ref={ref} role="menu">
      {item(<I.plusDoc />, 'New canvas', () => {
        const s = getState();
        if (s.elements.length && !window.confirm('Start a new canvas? Export first if you want to keep this one.')) return;
        const before = snapshot();
        resetState({ theme: s.theme, wheelZooms: s.wheelZooms, hintDismissed: true, viewport: { x: window.innerWidth / 2, y: window.innerHeight / 2, zoom: 1 } });
        clearHistory();
        pushHistory(before);
      })}
      {item(<I.upload />, 'Open project…', openProjectPicker, `${MOD}+O`)}
      {item(<I.download />, 'Save project file', exportProjectFile, `${MOD}+S`)}
      {item(<I.image />, 'Export image…', () => setState({ dialog: 'export' }), `${MOD}+⇧+E`)}
      <div className="g-menu-sep" />
      {item(<I.grid />, grid ? 'Hide grid' : 'Show grid', () => setState({ grid: !grid }), `${MOD}+'`)}
      {item(<I.mouse />, wheelZooms ? 'Mouse wheel: zoom' : 'Mouse wheel: scroll', () => setState({ wheelZooms: !wheelZooms }))}
      {item(<I.draw />, smartWrite ? 'Smart Write: on' : 'Smart Write: off', () => void setSmartWrite(!smartWrite))}
      {anyLocked && item(<I.lock open />, 'Unlock everything', unlockAll)}
      {item(theme === 'dark' ? <I.sun /> : <I.moon />, theme === 'dark' ? 'Light mode' : 'Dark mode', () => setTheme(theme === 'dark' ? 'light' : 'dark'), keysFor('view.theme'))}
      {item(<I.keyboard />, 'Keyboard shortcuts & keybinds', () => setState({ dialog: 'shortcuts' }), keysFor('view.shortcuts'))}
    </div>
  );
}

export function TopBar() {
  const theme = useApp((s) => s.theme);
  const [menu, setMenu] = useState(false);
  return (
    <>
      <div className="g-ui g-topbar left">
        <button className={`g-btn g-menu-btn${menu ? ' on' : ''}`} onClick={() => setMenu((m) => !m)} aria-label="Menu" aria-expanded={menu}>
          <I.menu />
        </button>
        <span className="g-brand">
          <LogoMark size={20} />
        </span>
        <TitleInput />
        {menu && <MainMenu onClose={() => setMenu(false)} />}
      </div>
      <div className="g-ui g-topbar right">
        <div className="g-theme-switch" role="radiogroup" aria-label="Theme">
          {(['light', 'dark'] as const).map((t) => (
            <button
              key={t}
              className={`g-btn sm${theme === t ? ' on' : ''}`}
              role="radio"
              aria-checked={theme === t}
              aria-label={t === 'light' ? 'Light mode' : 'Dark mode'}
              onClick={(e) => {
                if (theme === t) return;
                const r = e.currentTarget.getBoundingClientRect();
                setTheme(t, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
              }}
            >
              {t === 'light' ? <I.sun /> : <I.moon />}
              <Tip label={t === 'light' ? 'Light mode' : 'Dark mode'} keys={keysFor('view.theme')} />
            </button>
          ))}
        </div>
        <span className="g-sep" />
        <button className="g-btn" onClick={() => setState({ dialog: 'shortcuts' })} aria-label="Keyboard shortcuts">
          <I.keyboard />
          <Tip label="Shortcuts & keybinds" keys={keysFor('view.shortcuts')} />
        </button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Undo / redo (bottom left, next to zoom)
// ---------------------------------------------------------------------------

export function HistoryControls() {
  useApp((s) => s.historyVersion);
  useBindings();
  return (
    <div className="g-ui g-history">
      <button className="g-btn sm" onClick={undo} disabled={!canUndo()} aria-label="Undo">
        <I.undo />
        <Tip label="Undo" keys={keysFor('edit.undo')} />
      </button>
      <button className="g-btn sm" onClick={redo} disabled={!canRedo()} aria-label="Redo">
        <I.redo />
        <Tip label="Redo" keys={keysFor('edit.redo')} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Zoom controls
// ---------------------------------------------------------------------------

export function ZoomControls() {
  const zoom = useApp((s) => s.viewport.zoom);
  return (
    <div className="g-ui g-zoom">
      <button className="g-btn sm" onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom out">
        <I.minus />
        <Tip label="Zoom out" keys={`${MOD}+−`} />
      </button>
      <button className="g-zoom-pct" onClick={resetZoom} onDoubleClick={resetView} aria-label="Reset zoom">
        {Math.round(zoom * 100)}%
        <Tip label="Reset to 100% (double-click: back to centre)" keys={`${MOD}+0`} />
      </button>
      <button className="g-btn sm" onClick={() => zoomBy(1.25)} aria-label="Zoom in">
        <I.plus />
        <Tip label="Zoom in" keys={`${MOD}++`} />
      </button>
      <span className="g-sep" />
      <button className="g-btn sm" onClick={() => zoomToFit()} aria-label="Zoom to fit">
        <I.fit />
        <Tip label="Fit everything" keys="⇧+1" />
      </button>
      <button className="g-btn sm g-home" onClick={resetView} aria-label="Return to centre">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <circle cx="12" cy="12" r="3" />
          <path d="M12 3v3M12 18v3M3 12h3M18 12h3" />
        </svg>
        <Tip label="Back to centre" keys="⇧+0" />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Toast & hints
// ---------------------------------------------------------------------------

export function Toasts() {
  const t = useApp((s) => s.toast);
  if (!t) return null;
  return (
    <div className="g-ui g-toast" key={t.id} role="status">
      {t.text}
    </div>
  );
}

export function EmptyHint() {
  const show = useApp((s) => s.elements.length === 0 && !s.editingId && !s.hintDismissed);
  if (!show) return null;
  return (
    <div className="g-hint" aria-hidden>
      <div className="g-hint-mark">
        <LogoMark size={40} />
      </div>
      <p className="g-hint-title">Click anywhere and start typing.</p>
      <p className="g-hint-sub">
        Paste from anywhere with <kbd>{MOD}+V</kbd>; subscripts, superscripts and formatting come with it.
        <br />
        Scroll or <kbd>Space</kbd>+drag to move · <kbd>?</kbd> for shortcuts
      </p>
    </div>
  );
}
