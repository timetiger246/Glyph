import { useEffect } from 'react';
import { Canvas } from './canvas/Canvas';
import { getState, useApp } from './core/store';
import { BackupNudge, EmptyHint, HistoryControls, SmartWriteProgress, Toasts, ToolDock, TopBar, ZoomControls } from './ui/Chrome';
import { Dialogs } from './ui/Dialogs';
import { PropertiesPanel } from './ui/PropertiesPanel';
import { TextToolbar } from './ui/TextToolbar';
import { installShortcuts } from './ui/shortcuts';
import { applyThemeToDocument, setTheme } from './ui/theme';
import { ContextMenu } from './ui/ContextMenu';
import { TipLayer } from './ui/TipLayer';
import { FractionEditor } from './ui/FractionEditor';
import { FollowBanner } from './ui/Share';

export function App() {
  const theme = useApp((s) => s.theme);
  useEffect(() => installShortcuts(), []);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onChange = () => getState().themeSystem && setTheme(mq.matches ? 'dark' : 'light');
    mq?.addEventListener('change', onChange);
    return () => mq?.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    // Glyph's bars and panels aren't web content: no browser menu there (inputs keep theirs).
    const onMenu = (e: MouseEvent) => {
      const t = e.target as Element;
      if (t.closest('.g-ui') && !t.closest('input, textarea, [contenteditable="true"]')) e.preventDefault();
    };
    document.addEventListener('contextmenu', onMenu);
    return () => document.removeEventListener('contextmenu', onMenu);
  }, []);
  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);
  return (
    <main className="g-app" aria-label="Glypha board">
      <Canvas />
      <EmptyHint />
      <TopBar />
      <ToolDock />
      <PropertiesPanel />
      <TextToolbar />
      <div className="g-corner-bl">
        <ZoomControls />
        <HistoryControls />
      </div>
      <ContextMenu />
      <TipLayer />
      <FractionEditor />
      <FollowBanner />
      <SmartWriteProgress />
      <BackupNudge />
      <Toasts />
      <Dialogs />
    </main>
  );
}
