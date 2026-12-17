/**
 * Automatic saving and session restoration (localStorage).
 */
import { useSyncExternalStore } from 'react';
import { clearHistory, getState, resetState, setState, subscribe, toast, type AppState } from '../core/store';
import { parseProject, serializeProject, type Project } from './serialize';

/** The single board saved by versions before multiple boards; moved into the board list on first load. */
const LEGACY_KEY = 'glyph:project:v1';
const PREFS_KEY = 'glyph:prefs:v1';
const INDEX_KEY = 'glyph:boards:v1';
const boardKey = (id: string) => `glyph:board:${id}`;
const BACKUP_KEY = 'glyph:backup:v1';

// ---------------------------------------------------------------------------
// Board list
// ---------------------------------------------------------------------------

export interface BoardInfo {
  id: string;
  title: string;
  /** Last edit, ms since epoch. */
  updated: number;
  count: number;
  /** A live board: its invite code, and whether this browser started the session. */
  room?: BoardRoom;
}

export interface BoardRoom {
  code: string;
  host: boolean;
}

interface BoardIndex {
  current: string;
  boards: BoardInfo[];
}

let index: BoardIndex = { current: '', boards: [] };
const boardListeners = new Set<() => void>();

function setIndex(next: BoardIndex) {
  index = next;
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(index));
  } catch {
    /* the board itself reports quota problems */
  }
  boardListeners.forEach((l) => l());
}

export function getBoards(): BoardIndex {
  return index;
}

export function subscribeBoards(l: () => void): () => void {
  boardListeners.add(l);
  return () => boardListeners.delete(l);
}

// ---------------------------------------------------------------------------
// Backups: boards live only in this browser, so students get a gentle nudge
// to download a copy of all of them now and then.
// ---------------------------------------------------------------------------

interface BackupMeta {
  /** When "Back up all boards" last ran. */
  last?: number;
  /** "Not now" hides the nudge until this time. */
  snoozedUntil?: number;
  /** When this browser first used Glypha (so a new student isn't nagged on day one). */
  firstSeen: number;
}

const DAY = 24 * 60 * 60 * 1000;
/** How long between backups before the nudge appears. */
export const BACKUP_EVERY_DAYS = 7;
/** Not worth nagging about a board with a couple of scribbles. */
const BACKUP_MIN_OBJECTS = 15;

function readBackupMeta(): BackupMeta {
  try {
    const m = JSON.parse(localStorage.getItem(BACKUP_KEY) ?? 'null');
    if (m && typeof m.firstSeen === 'number') return m;
  } catch {
    /* fall through */
  }
  const fresh = { firstSeen: Date.now() };
  writeBackupMeta(fresh);
  return fresh;
}

function writeBackupMeta(m: BackupMeta) {
  try {
    localStorage.setItem(BACKUP_KEY, JSON.stringify(m));
  } catch {
    /* ignore */
  }
}

export function markBackedUp(now = Date.now()) {
  writeBackupMeta({ ...readBackupMeta(), last: now, snoozedUntil: undefined });
}

export function snoozeBackup(days = 3, now = Date.now()) {
  writeBackupMeta({ ...readBackupMeta(), snoozedUntil: now + days * DAY });
}

/** True when there's enough work on this browser and no backup for a week. */
export function backupDue(now = Date.now()): boolean {
  const m = readBackupMeta();
  if (m.snoozedUntil && now < m.snoozedUntil) return false;
  const objects = index.boards.reduce((n, b) => n + b.count, 0);
  if (objects < BACKUP_MIN_OBJECTS) return false;
  return now - (m.last ?? m.firstSeen) > BACKUP_EVERY_DAYS * DAY;
}

/** Days since the last backup, or null if there never was one. */
export function daysSinceBackup(now = Date.now()): number | null {
  const m = readBackupMeta();
  return m.last ? Math.floor((now - m.last) / DAY) : null;
}

export const BACKUP_TYPE = 'glypha-backup';

/** Every board in this browser as one file (the current board is saved first). */
export function allBoardsBackup(): string {
  saveNow();
  const boards: unknown[] = [];
  for (const b of index.boards) {
    const raw = localStorage.getItem(boardKey(b.id));
    if (!raw) continue;
    try {
      boards.push(JSON.parse(raw));
    } catch {
      /* skip a damaged board rather than lose the rest */
    }
  }
  return JSON.stringify({ type: BACKUP_TYPE, version: 1, saved: new Date().toISOString(), boards }, null, 2);
}

/** Marks a board as live (shared with a code) or, with undefined, as a private board again. */
export function setBoardRoom(id: string, room: BoardRoom | undefined) {
  setIndex({
    ...index,
    boards: index.boards.map((b) => {
      if (b.id !== id) return b;
      const { room: _old, ...rest } = b;
      return room ? { ...rest, room } : rest;
    }),
  });
}

/** Re-renders when the board list changes. */
export function useBoards(): BoardIndex {
  return useSyncExternalStore((l) => (boardListeners.add(l), () => boardListeners.delete(l)), getBoards);
}

const newBoardId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function readIndex(): BoardIndex {
  try {
    const raw = JSON.parse(localStorage.getItem(INDEX_KEY) ?? 'null');
    if (raw && Array.isArray(raw.boards)) {
      const boards: BoardInfo[] = raw.boards
        .filter((b: BoardInfo) => b && typeof b.id === 'string')
        .map((b: BoardInfo) => ({
          id: b.id,
          title: String(b.title ?? 'Untitled'),
          updated: Number(b.updated) || 0,
          count: Number(b.count) || 0,
          ...(b.room && typeof b.room.code === 'string' ? { room: { code: b.room.code, host: !!b.room.host } } : {}),
        }));
      if (boards.length) return { current: boards.some((b) => b.id === raw.current) ? raw.current : boards[0].id, boards };
    }
  } catch {
    /* fall through to a fresh list */
  }
  // First run, or upgrading from a single-board version.
  const id = newBoardId();
  const legacy = localStorage.getItem(LEGACY_KEY);
  let title = 'Untitled';
  let count = 0;
  if (legacy) {
    try {
      localStorage.setItem(boardKey(id), legacy);
      const p = parseProject(legacy);
      title = p.title;
      count = p.elements.length;
      localStorage.removeItem(LEGACY_KEY);
    } catch {
      /* keep the legacy copy if it can't be moved */
    }
  }
  return { current: id, boards: [{ id, title, updated: Date.now(), count }] };
}

export function emptyBoardState(title = 'Untitled') {
  const s = getState();
  return {
    type: 'glyph',
    version: 1,
    title,
    elements: [],
    appState: { viewport: { x: window.innerWidth / 2, y: window.innerHeight / 2, zoom: 1 }, grid: true, paper: s.paper, theme: s.theme, style: s.style },
  } as Project;
}

function readBoard(id: string): Project {
  const raw = localStorage.getItem(boardKey(id));
  return raw ? parseProject(raw) : emptyBoardState(index.boards.find((b) => b.id === id)?.title);
}

function openBoard(id: string, project: Project, boards = index.boards) {
  setIndex({ current: id, boards });
  loadProjectIntoState(project);
  lastSaved = null;
  saveNow();
}

/** Saves the open board, then opens another one. */
export function switchBoard(id: string) {
  if (id === index.current || !index.boards.some((b) => b.id === id)) return;
  let project: Project;
  try {
    project = readBoard(id);
  } catch (err) {
    console.error('Glypha: could not open board', err);
    toast('That board could not be opened.', 4000);
    return;
  }
  saveNow();
  openBoard(id, project);
}

/** A starting name for a new board, like "Notes 17 Dec", so the list isn't a column of "Untitled". */
export function datedBoardTitle(now = new Date()) {
  return `Notes ${now.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
}

/** Creates a board (empty, or from an opened project file), switches to it and returns its id. */
export function createBoard(project?: Project, room?: BoardRoom): string {
  saveNow();
  const p = project ?? emptyBoardState(datedBoardTitle());
  const id = newBoardId();
  openBoard(id, p, [{ id, title: p.title, updated: Date.now(), count: p.elements.length, ...(room ? { room } : {}) }, ...index.boards]);
  return id;
}

export function renameBoard(id: string, title: string) {
  const t = title.trim() || 'Untitled';
  if (id === index.current) {
    setState({ title: t });
    saveNow();
    return;
  }
  try {
    const raw = localStorage.getItem(boardKey(id));
    if (raw) localStorage.setItem(boardKey(id), serializeProject({ ...parseProject(raw), title: t }));
  } catch {
    /* the list still shows the new name */
  }
  setIndex({ ...index, boards: index.boards.map((b) => (b.id === id ? { ...b, title: t } : b)) });
}

/** Deletes a board. Deleting the open one opens the most recently edited other board (or a fresh one). */
export function deleteBoard(id: string) {
  const rest = index.boards.filter((b) => b.id !== id);
  localStorage.removeItem(boardKey(id));
  if (id !== index.current) return setIndex({ ...index, boards: rest });
  clearTimeout(timer);
  index = { current: '', boards: rest };
  if (!rest.length) return createBoard();
  const next = [...rest].sort((x, y) => y.updated - x.updated)[0];
  let project: Project;
  try {
    project = readBoard(next.id);
  } catch {
    project = emptyBoardState(next.title);
  }
  openBoard(next.id, project, rest);
}

export function projectFromState(s: AppState = getState()): Omit<Project, 'type' | 'version'> {
  return {
    title: s.title,
    elements: s.elements,
    appState: { viewport: s.viewport, grid: s.grid, paper: s.paper, theme: s.theme, style: s.style },
  };
}

export function loadProjectIntoState(p: Project) {
  const s = getState();
  resetState({
    elements: p.elements,
    title: p.title,
    viewport: p.appState.viewport,
    grid: p.appState.grid,
    paper: p.appState.paper ?? 'dots',
    theme: s.theme,
    style: p.appState.style,
    wheelZooms: s.wheelZooms,
    hintDismissed: s.hintDismissed,
    smartWrite: s.smartWrite,
    themeSystem: s.themeSystem,
    themeAnimation: s.themeAnimation,
    toolLocked: s.toolLocked,
    smartHighlight: s.smartHighlight,
    clickToType: s.clickToType,
    highlightColor: s.highlightColor,
    highlightWidth: s.highlightWidth,
  });
  clearHistory();
}

export function restoreSession(): boolean {
  try {
    const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}');
    index = readIndex();
    setIndex(index);
    const raw = localStorage.getItem(boardKey(index.current));
    const themePref = prefs.theme === 'dark' || prefs.theme === 'light' ? prefs.theme : matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    if (raw) {
      const p = parseProject(raw);
      loadProjectIntoState(p);
    }
    const systemDark = matchMedia?.('(prefers-color-scheme: dark)').matches;
    // New students follow their computer's light/dark setting; people who already chose keep their choice.
    const themeSystem = 'themeSystem' in prefs ? !!prefs.themeSystem : true;
    setState({
      theme: themeSystem ? (systemDark ? 'dark' : 'light') : themePref,
      wheelZooms: prefs.wheelZooms ?? true,
      hintDismissed: !!prefs.hintDismissed,
      smartWrite: !!prefs.smartWrite,
      themeSystem,
      themeAnimation: ['auto', 'circle', 'fade', 'none'].includes(prefs.themeAnimation) ? prefs.themeAnimation : 'auto',
      toolLocked: !!prefs.toolLocked,
      // On by default: swiping roughly over words should just work.
      smartHighlight: 'smartHighlight' in prefs ? !!prefs.smartHighlight : true,
      clickToType: !!prefs.clickToType,
      ...(typeof prefs.highlightColor === 'string' ? { highlightColor: prefs.highlightColor } : {}),
      ...(typeof prefs.highlightWidth === 'number' && prefs.highlightWidth > 0 ? { highlightWidth: prefs.highlightWidth } : {}),
    });
    return !!raw;
  } catch (err) {
    console.error('Glypha: could not restore session', err);
    return false;
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
let lastSaved: { elements: unknown; title: string; viewport: unknown; grid: boolean; paper: string; style: unknown } | null = null;
let quotaWarned = false;

export function saveNow() {
  clearTimeout(timer);
  const s = getState();
  try {
    if (!index.current) return;
    localStorage.setItem(boardKey(index.current), serializeProject(projectFromState(s)));
    const contentChanged = !lastSaved || lastSaved.elements !== s.elements || lastSaved.title !== s.title;
    lastSaved = { elements: s.elements, title: s.title, viewport: s.viewport, grid: s.grid, paper: s.paper, style: s.style };
    const info = index.boards.find((b) => b.id === index.current);
    if (info && (contentChanged || info.title !== s.title)) {
      setIndex({ ...index, boards: index.boards.map((b) => (b.id === index.current ? { ...b, title: s.title, count: s.elements.length, updated: Date.now() } : b)) });
    }
  } catch (err) {
    if (!quotaWarned) {
      quotaWarned = true;
      toast('Autosave failed: browser storage is full. Export your project to keep it safe.', 5000);
    }
    console.error('Glypha: autosave failed', err);
  }
}

const PREF_KEYS = ['theme', 'wheelZooms', 'hintDismissed', 'smartWrite', 'themeSystem', 'themeAnimation', 'toolLocked', 'highlightColor', 'highlightWidth', 'smartHighlight', 'clickToType'] as const;
type Prefs = Pick<AppState, (typeof PREF_KEYS)[number]>;
const pickPrefs = (s: AppState): Prefs => Object.fromEntries(PREF_KEYS.map((k) => [k, s[k]])) as Prefs;

function savePrefs(s: AppState) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(pickPrefs(s)));
  } catch {
    /* ignore */
  }
}

/** Starts autosaving; returns an unsubscribe function. */
export function startAutosave(): () => void {
  let prefs = pickPrefs(getState());
  const unsub = subscribe(() => {
    const s = getState();
    if (PREF_KEYS.some((k) => s[k] !== prefs[k])) {
      prefs = pickPrefs(s);
      savePrefs(s);
    }
    if (
      lastSaved &&
      lastSaved.elements === s.elements &&
      lastSaved.title === s.title &&
      lastSaved.viewport === s.viewport &&
      lastSaved.grid === s.grid &&
      lastSaved.paper === s.paper &&
      lastSaved.style === s.style
    )
      return;
    clearTimeout(timer);
    // Viewport-only changes are cheap to delay longer than content changes.
    const contentChanged = !lastSaved || lastSaved.elements !== s.elements || lastSaved.title !== s.title;
    timer = setTimeout(saveNow, contentChanged ? 300 : 1000);
  });
  const flush = () => saveNow();
  window.addEventListener('beforeunload', flush);
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', flush);
  return () => {
    unsub();
    window.removeEventListener('beforeunload', flush);
    window.removeEventListener('pagehide', flush);
    document.removeEventListener('visibilitychange', flush);
  };
}
