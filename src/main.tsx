import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { getState, setState } from './core/store';
import { restoreSession, startAutosave } from './persistence/storage';
import './styles/app.css';

restoreSession();
startAutosave();

// Expose a tiny debugging/testing hook (used by the end-to-end tests).
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
  (window as unknown as { __glyph: unknown }).__glyph = { getState, setState };
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
