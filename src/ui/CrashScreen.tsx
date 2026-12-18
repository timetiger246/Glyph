/**
 * If Glypha itself breaks, show what happened instead of a blank page, and
 * make it obvious that the boards are safe: they live in browser storage,
 * which a crash doesn't touch. Offers a backup download that reads storage
 * directly, so it works even when the app's own state is broken.
 */
import { Component, type ReactNode } from 'react';

const BACKUP_TYPE = 'glypha-backup';

/** Every board in browser storage as one backup file, without going through the app. */
function rawBackup(): string {
  const boards: unknown[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith('glyph:board:')) continue;
    try {
      boards.push(JSON.parse(localStorage.getItem(key) ?? ''));
    } catch {
      /* skip an unreadable board, keep the rest */
    }
  }
  return JSON.stringify({ type: BACKUP_TYPE, version: 1, saved: new Date().toISOString(), boards }, null, 2);
}

function downloadBackup() {
  const url = URL.createObjectURL(new Blob([rawBackup()], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `glypha-backup-${new Date().toISOString().slice(0, 10)}.glypha`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export class CrashScreen extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('Glypha crashed:', error);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="g-crash" role="alert">
        <div className="g-crash-card">
          <h1>Something went wrong</h1>
          <p>
            Glypha hit a problem it couldn’t recover from. <b>Your boards are safe</b>: they’re saved in this browser, and reloading usually fixes this.
          </p>
          <div className="g-crash-actions">
            <button className="g-primary" onClick={() => location.reload()}>
              Reload Glypha
            </button>
            <button className="g-secondary" onClick={downloadBackup}>
              Download a backup first
            </button>
          </div>
          <details>
            <summary>Technical details</summary>
            <pre>{String(error.stack || error.message || error).slice(0, 2000)}</pre>
          </details>
        </div>
      </div>
    );
  }
}
