/**
 * Theme switching. Everything flips in the same frame inside a View
 * Transition, revealed as a circle from the button (or a quick cross-fade),
 * so panels, canvas and ink never disagree mid-switch.
 */
import { flushSync } from 'react-dom';
import { paletteCssVars, type Theme } from '../core/colors';
import { getState, setState } from '../core/store';

export function applyThemeToDocument(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.setAttribute('style', paletteCssVars(theme));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#131316' : '#fafaf9');
}

type VT = { ready: Promise<void>; finished: Promise<void>; skipTransition(): void };
type DocWithVT = Document & { startViewTransition?: (cb: () => void) => VT };

let running: VT | null = null;
/** A switch requested while the reveal plays; applied (without animation) when it ends. */
let queued: Theme | null = null;

export function setTheme(theme: Theme, from?: { x: number; y: number }) {
  if ((running ? queued ?? getState().theme : getState().theme) === theme) return;
  const doc = document as DocWithVT;
  const pref = getState().themeAnimation;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const style = pref === 'auto' ? (reduced ? 'fade' : 'circle') : pref;
  const swap = () => {
    flushSync(() => setState({ theme }));
    applyThemeToDocument(theme);
  };
  // A second switch while the reveal is still playing: finish the first one
  // and swap straight away rather than stacking transitions.
  if (running) {
    queued = theme;
    return;
  }
  if (!doc.startViewTransition || style === 'none') return swap();
  const root = document.documentElement;
  root.classList.add('theme-switching');
  const vt = doc.startViewTransition(swap);
  running = vt;
  vt.finished.catch(() => {}).finally(() => {
    if (running === vt) running = null;
    const next = queued;
    queued = null;
    if (next && next !== getState().theme) {
      flushSync(() => setState({ theme: next }));
      applyThemeToDocument(next);
    }
  });
  const x = from?.x ?? window.innerWidth - 60;
  const y = from?.y ?? 34;
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  vt.ready
    .then(() => {
      // With "reduce motion" on (Windows: Settings > Accessibility > Animation
      // effects off) use a gentle cross-fade instead of the expanding circle.
      if (style === 'fade') {
        root.animate({ opacity: [0, 1] }, { duration: 260, easing: 'ease-out', pseudoElement: '::view-transition-new(root)' });
        return;
      }
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: 420, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' },
      );
    })
    .catch(() => {})
    .finally(() => setTimeout(() => root.classList.remove('theme-switching'), 450));
}

/** A theme picked by hand stops following the system setting. */
export function pickTheme(theme: Theme, from?: { x: number; y: number }) {
  if (getState().themeSystem) setState({ themeSystem: false });
  setTheme(theme, from);
}

export function followSystemTheme(on: boolean) {
  setState({ themeSystem: on });
  if (on) setTheme(window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}

export function toggleTheme(from?: { x: number; y: number }) {
  if (getState().themeSystem) setState({ themeSystem: false });
  const current = queued ?? getState().theme;
  setTheme(current === 'dark' ? 'light' : 'dark', from);
}
