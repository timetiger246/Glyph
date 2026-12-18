import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { CrashScreen } from './ui/CrashScreen';
import { getState, setState } from './core/store';
import { restoreSession, startAutosave } from './persistence/storage';
import { startCollab } from './collab/session';
import '@fontsource/patrick-hand/400.css';
import './styles/app.css';

// Load the handwriting font up front so pasted text is measured with it.
void document.fonts?.load('20px "Patrick Hand"');

restoreSession();
startAutosave();
startCollab();

// Expose a tiny debugging/testing hook (used by the end-to-end tests).
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
  (window as unknown as { __glyph: unknown }).__glyph = { getState, setState };
}

// Installable and usable offline once built (not during development, where it would serve stale code).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CrashScreen>
      <App />
    </CrashScreen>
  </StrictMode>,
);
