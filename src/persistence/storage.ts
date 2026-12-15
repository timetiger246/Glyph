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
    highlightColor: s.highlightColor,
    highlightWidth: s.highlightWidth,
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
    const systemDark = matchMedia?.('(prefers-color-scheme: dark)').matches;
    const themeSystem = !!prefs.themeSystem;
    setState({
      theme: themeSystem ? (systemDark ? 'dark' : 'light') : themePref,
      wheelZooms: prefs.wheelZooms ?? true,
      hintDismissed: !!prefs.hintDismissed,
      smartWrite: !!prefs.smartWrite,
      themeSystem,
      themeAnimation: ['auto', 'circle', 'fade', 'none'].includes(prefs.themeAnimation) ? prefs.themeAnimation : 'auto',
      toolLocked: !!prefs.toolLocked,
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
    localStorage.setItem(KEY, serializeProject(projectFromState(s)));
    lastSaved = { elements: s.elements, title: s.title, viewport: s.viewport, grid: s.grid, paper: s.paper, style: s.style };
  } catch (err) {
    if (!quotaWarned) {
      quotaWarned = true;
      toast('Autosave failed: browser storage is full. Export your project to keep it safe.', 5000);
    }
    console.error('Glypha: autosave failed', err);
  }
}

const PREF_KEYS = ['theme', 'wheelZooms', 'hintDismissed', 'smartWrite', 'themeSystem', 'themeAnimation', 'toolLocked', 'highlightColor', 'highlightWidth'] as const;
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
