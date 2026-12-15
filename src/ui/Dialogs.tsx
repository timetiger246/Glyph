import { useEffect, useRef, useState } from 'react';
import type { Theme } from '../core/colors';
import { getState, selectedElements, setState, toast, useApp } from '../core/store';
import { canvasToBlob, renderElementsToCanvas } from '../persistence/exportPng';
import { downloadBlob, safeFileName } from '../persistence/files';
import { MOD } from './Chrome';
import { I } from './icons';

function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div className="g-ui g-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`g-modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button className="g-btn sm" onClick={onClose} aria-label="Close">
            <I.close />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function ExportDialog() {
  const hasSelection = useApp((s) => s.selectedIds.length > 0);
  const appTheme = useApp((s) => s.theme);
  const [onlySelected, setOnlySelected] = useState(hasSelection);
  const [background, setBackground] = useState(true);
  const [theme, setTheme] = useState<Theme>(appTheme);
  const [scale, setScale] = useState(2);
  const [busy, setBusy] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const close = () => setState({ dialog: null });

  const elements = () => {
    const s = getState();
    return onlySelected && s.selectedIds.length ? selectedElements(s) : s.elements;
  };

  useEffect(() => {
    let cancelled = false;
    const els = elements();
    if (!els.length) return;
    void renderElementsToCanvas(els, { scale: 1, background, theme }).then((c) => {
      if (cancelled || !previewRef.current) return;
      previewRef.current.replaceChildren(c);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onlySelected, background, theme]);

  const run = async (mode: 'download' | 'copy') => {
    const els = elements();
    if (!els.length) return toast('Nothing to export yet');
    setBusy(true);
    try {
      const canvas = await renderElementsToCanvas(els, { scale, background, theme });
      const blob = await canvasToBlob(canvas);
      if (mode === 'download') {
        downloadBlob(blob, safeFileName(getState().title, 'png'));
        toast('PNG exported');
      } else {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        toast('Image copied to clipboard');
      }
      close();
    } catch (err) {
      console.error(err);
      toast(mode === 'copy' ? 'Your browser blocked copying the image. Use Download instead.' : 'Export failed', 4000);
    } finally {
      setBusy(false);
    }
  };

  const empty = getState().elements.length === 0;
  return (
    <Modal title="Export image" onClose={close} wide>
      <div className="g-export">
        <div className={`g-export-preview ${theme}${background ? '' : ' checker'}`} ref={previewRef}>
          {empty && <p className="g-muted">The canvas is empty.</p>}
        </div>
        <div className="g-export-opts">
          {hasSelection && (
            <label className="g-check">
              <input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} /> Only selected
            </label>
          )}
          <label className="g-check">
            <input type="checkbox" checked={background} onChange={(e) => setBackground(e.target.checked)} /> Background
          </label>
          <div className="g-field">
            <span>Theme</span>
            <div className="g-seg">
              {(['light', 'dark'] as const).map((t) => (
                <button key={t} className={`g-btn sm text${theme === t ? ' on' : ''}`} onClick={() => setTheme(t)}>
                  {t === 'light' ? 'Light' : 'Dark'}
                </button>
              ))}
            </div>
          </div>
          <div className="g-field">
            <span>Scale</span>
            <div className="g-seg">
              {[1, 2, 3, 4].map((s) => (
                <button key={s} className={`g-btn sm text${scale === s ? ' on' : ''}`} onClick={() => setScale(s)}>
                  {s}×
                </button>
              ))}
            </div>
          </div>
          <div className="g-export-actions">
            <button className="g-primary" disabled={busy || empty} onClick={() => run('download')}>
              <I.download /> Download PNG
            </button>
            <button className="g-secondary" disabled={busy || empty} onClick={() => run('copy')}>
              <I.copy /> Copy
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

const SHORTCUTS: [string, [string, string][]][] = [
  [
    'Tools',
    [
      ['Select', 'V or 1'],
      ['Pan', 'H, Space+drag, middle mouse'],
      ['Text', 'T or 2, or just click and type'],
      ['Rectangle', 'R or 3'],
      ['Ellipse', 'O or 4'],
      ['Arrow', 'A or 5'],
      ['Line', 'L or 6'],
      ['Draw', 'P or 7'],
      ['Eraser', 'E or 8'],
      ['Keep tool active', 'Q'],
    ],
  ],
  [
    'Text',
    [
      ['Bold / Italic / Underline', `${MOD}+B / I / U`],
      ['Subscript', `${MOD}+,`],
      ['Superscript', `${MOD}+.`],
      ['Strikethrough', `${MOD}+⇧+X`],
      ['Format science (H2O → H₂O)', `${MOD}+⇧+F`],
      ['Clear formatting', `${MOD}+\\`],
      ['Paste without formatting', `${MOD}+⇧+V`],
      ['Edit selected text box', 'Enter'],
      ['Finish editing', 'Esc'],
    ],
  ],
  [
    'Edit',
    [
      ['Undo / Redo', `${MOD}+Z / ${MOD}+⇧+Z`],
      ['Copy / Cut / Paste', `${MOD}+C / X / V`],
      ['Duplicate', `${MOD}+D`],
      ['Delete', 'Delete or Backspace'],
      ['Select all', `${MOD}+A`],
      ['Lock selection', `${MOD}+⇧+L`],
      ['More actions', 'Right-click'],
      ['Bring forward / to front', `${MOD}+] / ${MOD}+⇧+]`],
      ['Send backward / to back', `${MOD}+[ / ${MOD}+⇧+[`],
      ['Nudge', 'Arrow keys (⇧ for 10)'],
      ['Duplicate while dragging', 'Alt+drag'],
      ['Constrain / keep proportions', '⇧ while dragging'],
    ],
  ],
  [
    'View',
    [
      ['Zoom in / out', `${MOD}++ / ${MOD}+−, ${MOD}+scroll, pinch`],
      ['Reset zoom', `${MOD}+0`],
      ['Back to centre', '⇧+0'],
      ['Fit everything', '⇧+1'],
      ['Toggle grid', `${MOD}+'`],
      ['Dark / light mode', '⇧+Alt+D'],
      ['Save project file', `${MOD}+S`],
      ['Open project', `${MOD}+O`],
      ['Export image', `${MOD}+⇧+E`],
    ],
  ],
];

export function ShortcutsDialog() {
  return (
    <Modal title="Keyboard shortcuts" onClose={() => setState({ dialog: null })} wide>
      <div className="g-shortcuts scroll">
        {SHORTCUTS.map(([title, rows]) => (
          <section key={title}>
            <h3>{title}</h3>
            <dl>
              {rows.map(([a, k]) => (
                <div key={a}>
                  <dt>{a}</dt>
                  <dd>
                    <kbd>{k}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}

export function Dialogs() {
  const dialog = useApp((s) => s.dialog);
  if (dialog === 'export') return <ExportDialog />;
  if (dialog === 'shortcuts') return <ShortcutsDialog />;
  return null;
}
