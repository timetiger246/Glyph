import { useEffect } from 'react';
import { Canvas } from './canvas/Canvas';
import { paletteCssVars } from './core/colors';
import { useApp } from './core/store';
import { EmptyHint, Toasts, ToolDock, TopBar, ZoomControls } from './ui/Chrome';
import { Dialogs } from './ui/Dialogs';
import { PropertiesPanel } from './ui/PropertiesPanel';
import { TextToolbar } from './ui/TextToolbar';
import { installShortcuts } from './ui/shortcuts';

export function App() {
  const theme = useApp((s) => s.theme);
  useEffect(() => installShortcuts(), []);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.setAttribute('style', paletteCssVars(theme));
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#141416' : '#fbfbfa');
  }, [theme]);
  return (
    <div className="g-app">
      <Canvas />
      <EmptyHint />
      <TopBar />
      <ToolDock />
      <PropertiesPanel />
      <TextToolbar />
      <ZoomControls />
      <Toasts />
      <Dialogs />
    </div>
  );
}
