/**
 * Board list: every board is its own infinite canvas, saved in this browser.
 */
import { useEffect, useRef, useState } from 'react';
import { createBoard, deleteBoard, renameBoard, switchBoard, useBoards, type BoardInfo } from '../persistence/storage';
import { setState, useApp } from '../core/store';
import { I } from './icons';
import { exportAllBoards } from '../persistence/files';

function ago(ms: number) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  return d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : new Date(ms).toLocaleDateString();
}

function Row({ b, current, onDone }: { b: BoardInfo; current: boolean; onDone: () => void }) {
  const [mode, setMode] = useState<'view' | 'rename' | 'delete'>('view');
  const [draft, setDraft] = useState(b.title);
  if (mode === 'rename')
    return (
      <div className="g-board-row editing">
        <input
          autoFocus
          className="g-board-name-input"
          value={draft}
          aria-label="Board name"
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={() => {
            renameBoard(b.id, draft);
            setMode('view');
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              setDraft(b.title);
              setMode('view');
            }
          }}
        />
      </div>
    );
  if (mode === 'delete')
    return (
      <div className="g-board-row confirm" role="alert">
        <span className="g-board-q">Delete “{b.title}”? This can’t be undone.</span>
        <button className="g-secondary sm" onClick={() => setMode('view')}>Keep</button>
        <button className="g-danger-btn sm" onClick={() => {
            deleteBoard(b.id);
            setState({ boardsOpen: true }); // opening another board resets the screen; keep the list up
          }}>Delete</button>
      </div>
    );
  return (
    <div className={`g-board-row${current ? ' on' : ''}`}>
      <button
        className="g-board-open"
        onClick={() => {
          switchBoard(b.id);
          onDone();
        }}
        aria-current={current || undefined}
      >
        <span className="g-board-name">
          {b.title}
          {b.room && <span className="g-board-live" title="Live board" aria-label="Live" />}
        </span>
        <span className="g-board-meta">
          {b.count} {b.count === 1 ? 'object' : 'objects'} · {ago(b.updated)}
        </span>
      </button>
      <button className="g-btn sm" onClick={() => setMode('rename')} aria-label={`Rename ${b.title}`} data-tip="Rename">
        <I.pencil />
      </button>
      <button className="g-btn sm danger" onClick={() => setMode('delete')} aria-label={`Delete ${b.title}`} data-tip="Delete board">
        <I.trash />
      </button>
    </div>
  );
}

export function BoardsMenu() {
  const open = useApp((s) => s.boardsOpen);
  const { current, boards: saved } = useBoards();
  // The open board's row shows live values, even before the next autosave.
  const liveTitle = useApp((s) => s.title);
  const liveCount = useApp((s) => s.elements.length);
  const boards = saved.map((b) => (b.id === current ? { ...b, title: liveTitle, count: liveCount } : b));
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const close = () => setState({ boardsOpen: false });
  useEffect(() => {
    if (!open) return;
    setQuery('');
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !(e.target as Element).closest('.g-boards-btn')) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  if (!open) return null;
  const q = query.trim().toLowerCase();
  const list = [...boards].sort((a, b) => b.updated - a.updated).filter((b) => !q || b.title.toLowerCase().includes(q));
  return (
    <div className="g-menu g-boards" ref={ref} role="dialog" aria-label="Boards">
      <div className="g-boards-head">
        <span>Boards</span>
        <button
          className="g-primary sm"
          onClick={() => {
            createBoard();
            close();
          }}
        >
          <I.plus /> New board
        </button>
      </div>
      {boards.length > 5 && (
        <input className="g-boards-search" placeholder="Find a board…" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.stopPropagation()} aria-label="Find a board" />
      )}
      <div className="g-boards-list scroll">
        {list.map((b) => (
          <Row key={b.id} b={b} current={b.id === current} onDone={close} />
        ))}
        {!list.length && <p className="g-muted g-boards-empty">No board matches “{query}”.</p>}
      </div>
      <p className="g-boards-foot">
        Saved in this browser only.{' '}
        <button className="g-link" onClick={exportAllBoards}>
          Back up all boards
        </button>
      </p>
    </div>
  );
}
