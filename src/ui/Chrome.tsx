/**
 * Floating application chrome: top bar, tool dock, zoom controls, toasts,
 * the empty-canvas hint.
 */
import { useEffect, useRef, useState } from 'react';
import { resetView, resetZoom, setTool, unlockAll, zoomBy, zoomToFit } from '../core/actions';
import { canRedo, canUndo, redo, setState, undo, useApp } from '../core/store';
import type { Tool, Paper } from '../core/types';
import { exportAllBoards, exportProjectFile, openProjectPicker } from '../persistence/files';
import { backupDue, createBoard, daysSinceBackup, snoozeBackup, useBoards } from '../persistence/storage';
import { BoardsMenu } from './Boards';
import { I } from './icons';
import { LogoMark } from './Logo';
import { pickTheme } from './theme';
import { bindingsFor, keysFor, useBindings } from './keybindings';
import { ShareButton } from './Share';

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? '⌘' : 'Ctrl';

function Tip({ label, keys }: { label: string; keys?: string }) {
  return (
    // Hidden from screen readers: the button's aria-label already names it (and repeating
    // the name plus shortcut keys here made the spoken name differ from the visible one).
    <span className="g-tip" aria-hidden>
      {label}
      {keys && <kbd>{keys}</kbd>}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Tool dock
// ---------------------------------------------------------------------------

// Ranked by how much students use them: the most important on the left.
const TOOLS: { tool: Tool; label: string; icon: () => React.ReactElement; group?: true }[] = [
  { tool: 'select', label: 'Select', icon: I.select },
  { tool: 'draw', label: 'Draw', icon: I.draw, group: true },
  { tool: 'highlighter', label: 'Highlighter', icon: I.highlighter },
  { tool: 'text', label: 'Text', icon: I.text },
  { tool: 'eraser', label: 'Eraser', icon: I.eraser },
  { tool: 'arrow', label: 'Arrow', icon: I.arrow, group: true },
  { tool: 'rectangle', label: 'Rectangle', icon: I.rectangle },
  { tool: 'ellipse', label: 'Ellipse', icon: I.ellipse },
  { tool: 'line', label: 'Line', icon: I.line },
  { tool: 'hand', label: 'Pan (or Space+drag)', icon: I.hand, group: true },
];

/** The number key shown on a tool's icon (1–9), if it has one. */
function numberKey(id: string) {
  return bindingsFor(id).find((c) => /^\d$/.test(c));
}

export function ToolDock() {
  const tool = useApp((s) => s.tool);
  useBindings();
  const [tapped, setTapped] = useState<string | null>(null);
  const tapTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  return (
    <div className="g-ui g-dock" role="toolbar" aria-label="Tools">
      {TOOLS.map((t) => [
        t.group && <span className="g-sep" key={`sep-${t.tool}`} />,
        <button
          key={t.tool}
          className={`g-btn${tool === t.tool ? ' on' : ''}${tapped === t.tool ? ' tip-now' : ''}`}
          onClick={() => setTool(t.tool)}
          onPointerDown={(e) => {
            // Touchscreens can't hover: show the tool's name for a moment after a tap.
            if (e.pointerType === 'mouse') return;
            clearTimeout(tapTimer.current);
            setTapped(t.tool);
            tapTimer.current = setTimeout(() => setTapped(null), 1300);
          }}
          // The visible number badge is part of the name, so voice control ("click 2") and screen readers agree with what's shown.
          aria-label={numberKey(`tool.${t.tool}`) ? `${t.label} (${numberKey(`tool.${t.tool}`)})` : t.label}
          aria-pressed={tool === t.tool}
          data-tool={t.tool}
        >
          <t.icon />
          {numberKey(`tool.${t.tool}`) && <span className="g-num" aria-hidden>{numberKey(`tool.${t.tool}`)}</span>}
          <Tip label={t.label} keys={keysFor(`tool.${t.tool}`)} />
        </button>,
      ])}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Top bar
// ---------------------------------------------------------------------------

function BoardsButton() {
  const open = useApp((s) => s.boardsOpen);
  const n = useBoards().boards.length;
  return (
    <button className={`g-btn g-boards-btn${open ? ' on' : ''}`} onClick={() => setState({ boardsOpen: !open })} aria-label="Boards" aria-expanded={open}>
      <I.boards />
      {n > 1 && <span className="g-boards-count">{n}</span>}
      <Tip label="All boards" keys={keysFor('file.boards')} />
    </button>
  );
}

function TitleInput() {
  const title = useApp((s) => s.title);
  const [draft, setDraft] = useState(title);
  useEffect(() => setDraft(title), [title]);
  return (
    <input
      className="g-title"
      value={draft}
      aria-label="Project title"
      title="Click to rename this board"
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

const PAPERS: { v: Paper | 'blank'; label: string; icon: React.ReactNode }[] = [
  { v: 'blank', label: 'Blank', icon: <path d="M0 0" /> },
  { v: 'dots', label: 'Dots', icon: <g fill="currentColor" stroke="none">{[5, 10, 15].flatMap((x) => [5, 10, 15].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r={1.1} />))}</g> },
  { v: 'lined', label: 'Lined', icon: <path d="M2 6h16M2 10h16M2 14h16" /> },
  { v: 'graph', label: 'Graph', icon: <path d="M2 6h16M2 10h16M2 14h16M6 2v16M10 2v16M14 2v16" /> },
  { v: 'cornell', label: 'Cornell', icon: <path d="M2 6h16M7 6v12M7 10h11M7 14h11" /> },
];

/** Picks the board's paper. Blank simply hides the paper, so the grid shortcut keeps working. */
export function PaperPicker({ onPick }: { onPick?: () => void }) {
  const grid = useApp((s) => s.grid);
  const paper = useApp((s) => s.paper);
  const cur = grid ? paper : 'blank';
  return (
    <div className="g-paper-pick" role="radiogroup" aria-label="Paper">
      {PAPERS.map((p) => (
        <button
          key={p.v}
          className={cur === p.v ? 'on' : ''}
          role="radio"
          aria-checked={cur === p.v}
          aria-label={`${p.label} paper`}
          onClick={() => {
            setState(p.v === 'blank' ? { grid: false } : { grid: true, paper: p.v });
            onPick?.();
          }}
        >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round">
            {p.icon}
          </svg>
          {p.label}
        </button>
      ))}
    </div>
  );
}

function MainMenu({ onClose }: { onClose: () => void }) {
  const anyLocked = useApp((s) => s.elements.some((e) => e.locked));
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
      {item(<I.plusDoc />, 'New board', () => createBoard(), keysFor('file.newBoard'))}
      {item(<I.boards />, 'All boards…', () => setState({ boardsOpen: true }), keysFor('file.boards'))}
      {item(<I.upload />, 'Open project…', openProjectPicker, `${MOD}+O`)}
      {item(<I.download />, 'Save project file', exportProjectFile, `${MOD}+S`)}
      {item(<I.download />, 'Back up all boards', exportAllBoards)}
      {item(<I.image />, 'Export PNG or PDF…', () => setState({ dialog: 'export' }), `${MOD}+⇧+E`)}
      {item(<I.people />, 'Share or join a live board…', () => setState({ dialog: 'share' }))}
      <div className="g-menu-sep" />
      <div className="g-menu-label">Paper</div>
      <PaperPicker />
      {anyLocked && item(<I.lock open />, 'Unlock everything', unlockAll)}
      <div className="g-menu-sep" />
      {item(<I.settings />, 'Settings', () => setState({ dialog: 'settings' }), keysFor('view.settings'))}
      {item(<I.keyboard />, 'Keyboard shortcuts', () => setState({ dialog: 'shortcuts' }), keysFor('view.shortcuts'))}
      {item(<I.help />, 'About and privacy', () => window.open('/about.html', '_blank', 'noopener'))}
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
        <BoardsButton />
        {menu && <MainMenu onClose={() => setMenu(false)} />}
        <BoardsMenu />
      </div>
      <div className="g-ui g-topbar right">
        <ShareButton />
        <span className="g-sep" />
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
                pickTheme(t, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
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

/**
 * Boards only live in this browser: clearing browsing data or switching computers
 * loses them. After a week of real work without a backup, offer one, quietly.
 */
export function BackupNudge() {
  const boards = useBoards().boards;
  const busy = useApp((s) => !!s.dialog || !!s.editingId);
  const [due, setDue] = useState(false);
  useEffect(() => {
    const check = () => setDue(backupDue());
    check();
    const t = setInterval(check, 30 * 60 * 1000);
    return () => clearInterval(t);
  }, [boards.length]);
  if (!due || busy) return null;
  const days = daysSinceBackup();
  return (
    <div className="g-ui g-backup" role="status">
      <div className="g-backup-text">
        <I.download />
        <span>
          <b>Keep your notes safe</b>
          <br />
          {days === null
            ? 'Your boards are only saved in this browser. Download a backup in case it gets cleared.'
            : `Your last backup was ${days} days ago. Boards are only saved in this browser.`}
        </span>
      </div>
      <div className="g-backup-actions">
        <button className="g-secondary sm" onClick={() => { snoozeBackup(3); setDue(false); }}>
          Not now
        </button>
        <button className="g-primary sm" onClick={() => { exportAllBoards(); setDue(false); }}>
          Back up all boards
        </button>
      </div>
    </div>
  );
}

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
  // Only on a fresh, empty board while the Select tool is on: once a student
  // picks the pen or any other tool, the tips get out of the way.
  const show = useApp((s) => s.elements.length === 0 && !s.editingId && !s.hintDismissed && s.tool === 'select' && !s.dialog);
  useBindings();
  const clickToType = useApp((s) => s.clickToType);
  if (!show) return null;
  const draw = numberKey('tool.draw') ?? keysFor('tool.draw');
  // Phones and tablets have no keyboard shortcuts or right-click, so they get touch tips.
  const touch = typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;
  return (
    <div className="g-hint" aria-hidden>
      <div className="g-hint-mark">
        <LogoMark size={40} />
      </div>
      <p className="g-hint-title">Welcome to Glypha</p>
      {touch ? (
        <ol className="g-hint-steps">
          <li>
            <span className="g-hint-icon"><I.text /></span>
            <span><b>Type:</b> pick the <b>T</b> tool, then tap where the text should go</span>
          </li>
          <li>
            <span className="g-hint-icon"><I.draw /></span>
            <span><b>Write by hand:</b> pick the pen and write with your finger or stylus</span>
          </li>
          <li>
            <span className="g-hint-icon"><I.hand /></span>
            <span><b>Move around:</b> drag with two fingers, pinch to zoom</span>
          </li>
        </ol>
      ) : (
        <ol className="g-hint-steps">
          <li>
            <span className="g-hint-icon"><I.text /></span>
            <span>
              <b>Type:</b> {clickToType ? 'click anywhere and start typing' : 'double-click anywhere'}, or paste with <kbd>{MOD}+V</kbd>
            </span>
          </li>
          <li>
            <span className="g-hint-icon"><I.draw /></span>
            <span><b>Write by hand:</b> pick the pen{draw && <> or press <kbd>{draw}</kbd></>}</span>
          </li>
          <li>
            <span className="g-hint-icon"><I.select /></span>
            <span><b>More:</b> right-click anything, or press <kbd>?</kbd> for shortcuts</span>
          </li>
        </ol>
      )}
    </div>
  );
}

/** Shown while Smart Write's handwriting model downloads (first use only). */
export function SmartWriteProgress() {
  const p = useApp((s) => s.smartWriteProgress);
  if (p === null) return null;
  const mb = Math.round(p * 60);
  return (
    <div className="g-ui g-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)} aria-label="Getting Smart Write ready">
      <div className="g-progress-text">
        <I.draw />
        <span>
          <b>Getting Smart Write ready</b>
          <br />
          One-time download, {mb} of about 60 MB. You can keep working.
        </span>
      </div>
      <div className="g-progress-bar">
        <span style={{ width: `${Math.max(3, p * 100)}%` }} />
      </div>
    </div>
  );
}
