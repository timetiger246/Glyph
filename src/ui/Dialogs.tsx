import { useEffect, useRef, useState } from 'react';
import type { Theme } from '../core/colors';
import { getState, selectedElements, setState, toast, useApp } from '../core/store';
import { BACKGROUND, canvasToBlob, renderElementsToCanvas } from '../persistence/exportPng';
import { buildPdf, layoutPages, type PageSize } from '../persistence/exportPdf';
import { downloadBlob, safeFileName } from '../persistence/files';
import { MOD, PaperPicker } from './Chrome';
import { I } from './icons';
import {
  ACTIONS, FIXED, assignCombo, bindingsFor, comboFromEvent, formatCombo, isCustomized, isReserved, removeCombo, resetAction,
  resetAllBindings, useBindings, type ActionDef,
} from './keybindings';
import { followSystemTheme, pickTheme, setTheme } from './theme';
import { setSmartWrite } from '../canvas/smartWrite';
import { ShareDialog } from './Share';

export function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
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
  // Export the whole board unless the student asks for just the selection.
  const [onlySelected, setOnlySelected] = useState(false);
  const [background, setBackground] = useState(true);
  const [theme, setTheme] = useState<Theme>(appTheme);
  const [scale, setScale] = useState(2);
  const [format, setFormat] = useState<'png' | 'pdf'>('png');
  const [pageSize, setPageSize] = useState<PageSize>('a4');
  const boardPaper = useApp((s) => (s.grid ? s.paper : null));
  const [withPaper, setWithPaper] = useState(boardPaper === 'lined' || boardPaper === 'graph' || boardPaper === 'cornell');
  const paper = withPaper ? boardPaper : null;
  // PDF pages are always filled (JPEG has no transparency).
  const bg = format === 'pdf' || background;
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
    void renderElementsToCanvas(els, { scale: 1, background: bg, theme, paper }).then((c) => {
      if (cancelled || !previewRef.current) return;
      previewRef.current.replaceChildren(c);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onlySelected, bg, theme, paper]);

  const run = async (mode: 'download' | 'copy') => {
    const els = elements();
    if (!els.length) return toast('Nothing to export yet');
    setBusy(true);
    try {
      const canvas = await renderElementsToCanvas(els, { scale, background: bg, theme, paper });
      if (format === 'pdf') {
        // 96 CSS px = 72 pt, so pixels per point is scale × 4/3.
        const pdf = buildPdf(layoutPages(canvas, pageSize, BACKGROUND[theme], (scale * 4) / 3), getState().title);
        downloadBlob(pdf, safeFileName(getState().title, 'pdf'));
        toast('PDF exported');
        close();
        return;
      }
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
    <Modal title="Export" onClose={close} wide>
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
          <div className="g-field">
            <span>Format</span>
            <div className="g-seg" role="radiogroup" aria-label="Format">
              {(['png', 'pdf'] as const).map((f) => (
                <button key={f} className={`g-btn sm text${format === f ? ' on' : ''}`} onClick={() => setFormat(f)} role="radio" aria-checked={format === f}>
                  {f === 'png' ? 'Image (PNG)' : 'PDF'}
                </button>
              ))}
            </div>
          </div>
          {format === 'pdf' && (
            <div className="g-field">
              <span>Page</span>
              <div className="g-seg" role="radiogroup" aria-label="Page size">
                {([['a4', 'A4'], ['letter', 'Letter'], ['fit', 'Fit content']] as const).map(([v, l]) => (
                  <button key={v} className={`g-btn sm text${pageSize === v ? ' on' : ''}`} onClick={() => setPageSize(v)} role="radio" aria-checked={pageSize === v}>
                    {l}
                  </button>
                ))}
              </div>
            </div>
          )}
          {format === 'png' && (
            <label className="g-check">
              <input type="checkbox" checked={background} onChange={(e) => setBackground(e.target.checked)} /> Background
            </label>
          )}
          {boardPaper && bg && (
            <label className="g-check">
              <input type="checkbox" checked={withPaper} onChange={(e) => setWithPaper(e.target.checked)} /> Include paper ({boardPaper})
            </label>
          )}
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
              <I.download /> Download {format === 'pdf' ? 'PDF' : 'PNG'}
            </button>
            {format === 'png' && (
              <button className="g-secondary" disabled={busy || empty} onClick={() => run('copy')}>
                <I.copy /> Copy
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

const GROUPS = ['Tools', 'Edit', 'Text', 'View', 'File'] as const;

type Recording = { id: string; replace?: string } | null;

function KeyRow({ action, recording, setRecording, query }: { action: ActionDef; recording: Recording; setRecording: (r: Recording) => void; query: string }) {
  const combos = bindingsFor(action.id);
  const rec = recording?.id === action.id ? recording : null;
  if (query && !action.label.toLowerCase().includes(query) && !combos.some((c) => formatCombo(c).toLowerCase().includes(query))) return null;
  return (
    <div className={`g-key-row${rec ? ' recording' : ''}`} data-action={action.id}>
      <dt>{action.label}</dt>
      <dd>
        {combos.map((c) =>
          rec?.replace === c ? (
            <span key={c} className="g-key rec">Press keys…</span>
          ) : (
            <span key={c} className="g-key-wrap">
              <button className="g-key" onClick={() => setRecording({ id: action.id, replace: c })} data-tip="Click to change">
                {formatCombo(c)}
              </button>
              <button className="g-key-x" onClick={() => removeCombo(action.id, c)} aria-label={`Remove ${formatCombo(c)}`}>
                <I.close />
              </button>
            </span>
          ),
        )}
        {rec && !rec.replace ? (
          <span className="g-key rec">Press keys…</span>
        ) : (
          combos.length < 4 && (
            <button className="g-key add" onClick={() => setRecording({ id: action.id })} aria-label={`Add shortcut for ${action.label}`} data-tip="Add a shortcut">
              +
            </button>
          )
        )}
        {isCustomized(action.id) && (
          <button className="g-key-reset" onClick={() => resetAction(action.id)} data-tip="Back to default">
            Reset
          </button>
        )}
      </dd>
    </div>
  );
}

export function ShortcutsDialog() {
  useBindings();
  const [recording, setRecording] = useState<Recording>(null);
  const [note, setNote] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const recRef = useRef<Recording>(null);
  recRef.current = recording;

  // Registered on mount (before the modal's own Escape handler) so a key
  // press while recording is captured here and nowhere else.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const rec = recRef.current;
      if (!rec) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') {
        setRecording(null);
        setNote(null);
        return;
      }
      const combo = comboFromEvent(e);
      if (!combo) return; // just a modifier so far
      const action = ACTIONS.find((a) => a.id === rec.id)!;
      if (isReserved(combo)) {
        setNote(`${formatCombo(combo)} is reserved. Try another key.`);
        return;
      }
      if (action.scope !== 'canvas' && !/^(Mod|Alt)\+/.test(combo)) {
        setNote(`${action.label} also works while typing, so it needs Ctrl or Alt. Try again.`);
        return;
      }
      const taken = assignCombo(rec.id, combo, rec.replace);
      setNote(taken.length ? `${formatCombo(combo)} moved here from ${taken.join(', ')}.` : null);
      setRecording(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const q = query.trim().toLowerCase();
  return (
    <Modal title="Keyboard shortcuts" onClose={() => setState({ dialog: null })} wide>
      <div className="g-keys-bar">
        <input className="g-input" placeholder="Search shortcuts" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search shortcuts" />
        <span className={`g-keys-note${note ? ' show' : ''}`} role="status">
          {note ?? 'Click a shortcut to change it, or + to add another.'}
        </span>
        <button className="g-btn text" onClick={() => { resetAllBindings(); setNote('All shortcuts are back to their defaults.'); }}>
          Reset all
        </button>
      </div>
      <div className="g-shortcuts scroll">
        {GROUPS.map((g) => (
          <section key={g}>
            <h3>{g}</h3>
            <dl>
              {ACTIONS.filter((a) => a.group === g).map((a) => (
                <KeyRow key={a.id} action={a} recording={recording} setRecording={(r) => { setNote(null); setRecording(r); }} query={q} />
              ))}
            </dl>
          </section>
        ))}
        <section>
          <h3>Always</h3>
          <dl>
            {FIXED.filter(([l]) => !q || l.toLowerCase().includes(q)).map(([label, keys]) => (
              <div key={label} className="g-key-row fixed">
                <dt>{label}</dt>
                <dd>
                  <kbd>{keys.replace(/Mod/g, MOD)}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </Modal>
  );
}

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="g-segctl" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="g-toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <span className="g-toggle-track" />
    </label>
  );
}

function Setting({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="g-setting">
      <div>
        <div className="g-setting-title">{title}</div>
        {hint && <div className="g-setting-hint">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

export function SettingsDialog() {
  const s = useApp((x) => x);
  const themeValue = s.themeSystem ? 'system' : s.theme;
  return (
    <Modal title="Settings" onClose={() => setState({ dialog: null })}>
      <div className="g-settings scroll">
        <h3>Appearance</h3>
        <Setting title="Theme">
          <Seg
            label="Theme"
            value={themeValue}
            options={[['light', 'Light'], ['dark', 'Dark'], ['system', 'System']]}
            onChange={(v) => (v === 'system' ? followSystemTheme(true) : pickTheme(v))}
          />
        </Setting>
        <Setting title="Paper" hint="Saved with each board.">
          <PaperPicker />
        </Setting>

        <h3>Canvas</h3>
        <Setting title="Mouse wheel" hint="Trackpads always scroll; pinch or Ctrl+scroll always zooms.">
          <Seg label="Mouse wheel" value={s.wheelZooms ? 'zoom' : 'scroll'} options={[['zoom', 'Zooms'], ['scroll', 'Scrolls']]} onChange={(v) => setState({ wheelZooms: v === 'zoom' })} />
        </Setting>
        <Setting title="Keep tool active after drawing" hint="Otherwise Glypha switches back to Select after each shape.">
          <Toggle label="Keep tool active" checked={s.toolLocked} onChange={(v) => setState({ toolLocked: v })} />
        </Setting>
        <Setting title="Click to type" hint="With the Select tool, click an empty spot and start typing to add text there. When off, double-click or use the Text tool.">
          <Toggle label="Click to type" checked={s.clickToType} onChange={(v) => setState({ clickToType: v })} />
        </Setting>

        <h3>Highlighter</h3>
        <Setting title="Smart Highlight" hint="Swipe roughly over typed words and Glypha turns it into a neat highlight that covers exactly those words.">
          <Toggle label="Smart Highlight" checked={s.smartHighlight} onChange={(v) => setState({ smartHighlight: v })} />
        </Setting>

        <h3>Handwriting</h3>
        <Setting title="Smart Write" hint="Turn handwriting into text when you pause. The first time, it downloads a 60 MB model; after that it works offline.">
          <Toggle label="Smart Write" checked={s.smartWrite} onChange={(v) => void setSmartWrite(v)} />
        </Setting>

        <h3>Keyboard</h3>
        <Setting title="Keyboard shortcuts" hint="See every shortcut and change any of them.">
          <button className="g-secondary" onClick={() => setState({ dialog: 'shortcuts' })}>
            Edit shortcuts…
          </button>
        </Setting>
        <Setting title="Welcome hint" hint="Show the welcome tips again on an empty board.">
          <button className="g-secondary" disabled={!s.hintDismissed} onClick={() => setState({ hintDismissed: false })}>
            Show again
          </button>
        </Setting>

        <h3>Extras</h3>
        <Setting title="Theme switch animation" hint="Auto uses the circle, or a fade when your computer has animations turned off.">
          <Seg
            label="Theme switch animation"
            value={s.themeAnimation}
            options={[['auto', 'Auto'], ['circle', 'Circle'], ['fade', 'Fade'], ['none', 'Off']]}
            onChange={(v) => {
              setState({ themeAnimation: v });
              // Play it once so you can see what you picked.
              if (v === 'none') return;
              const back = getState().theme;
              setTimeout(() => setTheme(back === 'dark' ? 'light' : 'dark'), 0);
              setTimeout(() => setTheme(back), 750);
            }}
          />
        </Setting>
      </div>
    </Modal>
  );
}

export function Dialogs() {
  const dialog = useApp((s) => s.dialog);
  if (dialog === 'export') return <ExportDialog />;
  if (dialog === 'shortcuts') return <ShortcutsDialog />;
  if (dialog === 'settings') return <SettingsDialog />;
  if (dialog === 'share') return <ShareDialog />;
  return null;
}
