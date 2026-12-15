import { useEffect } from 'react';
import { Canvas } from './canvas/Canvas';
import { useApp } from './core/store';
import { EmptyHint, HistoryControls, Toasts, ToolDock, TopBar, ZoomControls } from './ui/Chrome';
import { Dialogs } from './ui/Dialogs';
import { PropertiesPanel } from './ui/PropertiesPanel';
import { TextToolbar } from './ui/TextToolbar';
import { installShortcuts } from './ui/shortcuts';
import { applyThemeToDocument } from './ui/theme';
import { ContextMenu } from './ui/ContextMenu';

export function App() {
  const theme = useApp((s) => s.theme);
  useEffect(() => installShortcuts(), []);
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
    <div className="g-app">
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
      <Toasts />
      <Dialogs />
    </div>
  );
}
