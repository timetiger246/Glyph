import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A fresh copy of the storage module (it keeps the board list in module state), as on page load. */
async function freshTab() {
  vi.resetModules();
  const storage = await import('./storage');
  const store = await import('../core/store');
  return { ...storage, ...store };
}

const board = (title: string, n: number) =>
  JSON.stringify({
    type: 'glyph',
    version: 1,
    title,
    elements: Array.from({ length: n }, (_, i) => ({ type: 'rectangle', id: `r${i}`, x: i * 10, y: 0, width: 5, height: 5 })),
    appState: { viewport: { x: 0, y: 0, zoom: 1 }, grid: true },
  });

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});

describe('saving with two tabs open', () => {
  it('a tab left in the background does not write its old copy over newer work', async () => {
    localStorage.setItem('glyph:boards:v1', JSON.stringify({ current: 'b1', boards: [{ id: 'b1', title: 'Bio', updated: 1, count: 1 }] }));
    localStorage.setItem('glyph:board:b1', board('Bio', 1));
    const tab = await freshTab();
    tab.restoreSession();
    tab.startAutosave();

    // The other tab saves newer work to the same board…
    const newer = board('Bio', 5);
    localStorage.setItem('glyph:board:b1', newer);
    // …and this tab is hidden or closed without anyone touching it.
    tab.saveNow();
    expect(JSON.parse(localStorage.getItem('glyph:board:b1')!).elements).toHaveLength(5);
  });

  it('shows the other tab’s changes to the same board', async () => {
    localStorage.setItem('glyph:boards:v1', JSON.stringify({ current: 'b1', boards: [{ id: 'b1', title: 'Bio', updated: 1, count: 1 }] }));
    localStorage.setItem('glyph:board:b1', board('Bio', 1));
    const tab = await freshTab();
    tab.restoreSession();
    tab.startAutosave();
    const newer = board('Bio', 3);
    localStorage.setItem('glyph:board:b1', newer);
    window.dispatchEvent(new StorageEvent('storage', { key: 'glyph:board:b1', newValue: newer, storageArea: localStorage }));
    expect(tab.getState().elements).toHaveLength(3);
  });

  it('keeps boards created in another tab in the list', async () => {
    localStorage.setItem('glyph:boards:v1', JSON.stringify({ current: 'b1', boards: [{ id: 'b1', title: 'Bio', updated: 1, count: 1 }] }));
    localStorage.setItem('glyph:board:b1', board('Bio', 1));
    const tab = await freshTab();
    tab.restoreSession();
    tab.startAutosave();

    // Another tab adds a board.
    const list = JSON.stringify({ current: 'b2', boards: [{ id: 'b2', title: 'Chem', updated: 2, count: 2 }, { id: 'b1', title: 'Bio', updated: 1, count: 1 }] });
    localStorage.setItem('glyph:board:b2', board('Chem', 2));
    localStorage.setItem('glyph:boards:v1', list);
    window.dispatchEvent(new StorageEvent('storage', { key: 'glyph:boards:v1', newValue: list, storageArea: localStorage }));

    // This tab then edits and saves its own board: the new board must survive.
    tab.setState({ title: 'Biology' });
    tab.saveNow();
    const saved = JSON.parse(localStorage.getItem('glyph:boards:v1')!);
    expect(saved.boards.map((b: { id: string }) => b.id).sort()).toEqual(['b1', 'b2']);
    expect(saved.current).toBe('b1');
  });
});

describe('recovering boards', () => {
  it('puts boards missing from the list back into it', async () => {
    localStorage.setItem('glyph:boards:v1', JSON.stringify({ current: 'b1', boards: [{ id: 'b1', title: 'Bio', updated: 1, count: 1 }] }));
    localStorage.setItem('glyph:board:b1', board('Bio', 1));
    localStorage.setItem('glyph:board:lost', board('Physics', 4));
    const tab = await freshTab();
    tab.restoreSession();
    const lost = tab.getBoards().boards.find((b) => b.id === 'lost');
    expect(lost).toMatchObject({ title: 'Physics', count: 4 });
  });

  it('keeps a damaged save instead of overwriting it', async () => {
    localStorage.setItem('glyph:boards:v1', JSON.stringify({ current: 'b1', boards: [{ id: 'b1', title: 'Bio', updated: 1, count: 1 }] }));
    localStorage.setItem('glyph:board:b1', '{"type":"glyph", truncated');
    const tab = await freshTab();
    tab.restoreSession();
    tab.saveNow();
    const kept = Object.keys(localStorage).filter((k) => k.startsWith('glyph:damaged:b1:'));
    expect(kept).toHaveLength(1);
    expect(localStorage.getItem(kept[0])).toBe('{"type":"glyph", truncated');
  });

  it('saves boards compactly to leave room in browser storage', async () => {
    const tab = await freshTab();
    tab.restoreSession();
    tab.setState({ title: 'Compact' });
    tab.saveNow();
    const key = Object.keys(localStorage).find((k) => k.startsWith('glyph:board:'))!;
    expect(localStorage.getItem(key)).not.toContain('\n');
  });
});
