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

type DocWithVT = Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };

export function setTheme(theme: Theme, from?: { x: number; y: number }) {
  if (getState().theme === theme) return;
  const doc = document as DocWithVT;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const swap = () => {
    flushSync(() => setState({ theme }));
    applyThemeToDocument(theme);
  };
  if (!doc.startViewTransition || reduced) return swap();
  const root = document.documentElement;
  root.classList.add('theme-switching');
  const vt = doc.startViewTransition(swap);
  const x = from?.x ?? window.innerWidth - 60;
  const y = from?.y ?? 34;
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  vt.ready
    .then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: 420, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' },
      );
    })
    .catch(() => {})
    .finally(() => setTimeout(() => root.classList.remove('theme-switching'), 450));
}

export function toggleTheme(from?: { x: number; y: number }) {
  setTheme(getState().theme === 'dark' ? 'light' : 'dark', from);
}
