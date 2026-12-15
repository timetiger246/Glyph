/**
 * Automatic saving and session restoration (localStorage).
 */
import { clearHistory, getState, resetState, setState, subscribe, toast, type AppState } from '../core/store';
import { parseProject, serializeProject, type Project } from './serialize';

const KEY = 'glyph:project:v1';
const PREFS_KEY = 'glyph:prefs:v1';

export function projectFromState(s: AppState = getState()): Omit<Project, 'type' | 'version'> {
  return {
    title: s.title,
    elements: s.elements,
    appState: { viewport: s.viewport, grid: s.grid, theme: s.theme, style: s.style },
  };
}

export function loadProjectIntoState(p: Project) {
  const s = getState();
  resetState({
    elements: p.elements,
    title: p.title,
    viewport: p.appState.viewport,
    grid: p.appState.grid,
    theme: s.theme,
    style: p.appState.style,
    wheelZooms: s.wheelZooms,
    hintDismissed: s.hintDismissed,
    smartWrite: s.smartWrite,
  });
  clearHistory();
}

export function restoreSession(): boolean {
  try {
    const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}');
    const raw = localStorage.getItem(KEY);
    const themePref = prefs.theme === 'dark' || prefs.theme === 'light' ? prefs.theme : matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    if (raw) {
      const p = parseProject(raw);
      loadProjectIntoState(p);
    }
    setState({ theme: themePref, wheelZooms: prefs.wheelZooms ?? true, hintDismissed: !!prefs.hintDismissed, smartWrite: !!prefs.smartWrite });
    return !!raw;
  } catch (err) {
    console.error('Glyph: could not restore session', err);
    return false;
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
let lastSaved: { elements: unknown; title: string; viewport: unknown; grid: boolean; style: unknown } | null = null;
let quotaWarned = false;

export function saveNow() {
  clearTimeout(timer);
  const s = getState();
  try {
    localStorage.setItem(KEY, serializeProject(projectFromState(s)));
    lastSaved = { elements: s.elements, title: s.title, viewport: s.viewport, grid: s.grid, style: s.style };
  } catch (err) {
    if (!quotaWarned) {
      quotaWarned = true;
      toast('Autosave failed: browser storage is full. Export your project to keep it safe.', 5000);
    }
    console.error('Glyph: autosave failed', err);
  }
}

function savePrefs(s: AppState) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ theme: s.theme, wheelZooms: s.wheelZooms, hintDismissed: s.hintDismissed, smartWrite: s.smartWrite }));
  } catch {
    /* ignore */
  }
}

/** Starts autosaving; returns an unsubscribe function. */
export function startAutosave(): () => void {
  let prefs = { theme: getState().theme, wheelZooms: getState().wheelZooms, hintDismissed: getState().hintDismissed, smartWrite: getState().smartWrite };
  const unsub = subscribe(() => {
    const s = getState();
    if (s.theme !== prefs.theme || s.wheelZooms !== prefs.wheelZooms || s.hintDismissed !== prefs.hintDismissed || s.smartWrite !== prefs.smartWrite) {
      prefs = { theme: s.theme, wheelZooms: s.wheelZooms, hintDismissed: s.hintDismissed, smartWrite: s.smartWrite };
      savePrefs(s);
    }
    if (
      lastSaved &&
      lastSaved.elements === s.elements &&
      lastSaved.title === s.title &&
      lastSaved.viewport === s.viewport &&
      lastSaved.grid === s.grid &&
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
