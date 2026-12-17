import { beforeEach, describe, expect, it } from 'vitest';
import { _setOverrides, actionForCombo, assignCombo, caretKeepsShortcut, isDigitShortcut, bindingsFor, comboFromEvent, formatCombo, removeCombo, resetAllBindings } from './keybindings';

const ev = (key: string, code: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) => ({
  key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods,
});

describe('keybindings', () => {
  beforeEach(() => _setOverrides({}));

  it('reads combos from physical keys so Shift does not change them', () => {
    expect(comboFromEvent(ev('L', 'KeyL', { ctrlKey: true, shiftKey: true }))).toBe('Mod+Shift+L');
    expect(comboFromEvent(ev('?', 'Slash', { shiftKey: true }))).toBe('Shift+/');
    expect(comboFromEvent(ev('?', '', {}))).toBe('Shift+/');
    expect(comboFromEvent(ev('!', 'Digit1', { shiftKey: true }))).toBe('Shift+1');
    expect(comboFromEvent(ev('Ð', 'KeyD', { altKey: true, shiftKey: true }))).toBe('Alt+Shift+D');
    expect(comboFromEvent(ev('Shift', 'ShiftLeft', { shiftKey: true }))).toBeNull();
  });

  it('keeps ? as a shortcut while the click-to-type caret is showing, but lets letters and digits type', () => {
    expect(caretKeepsShortcut(ev('?', 'Slash', { shiftKey: true }))).toBe(true);
    expect(caretKeepsShortcut(ev('2', 'Digit2'))).toBe(false);
    expect(caretKeepsShortcut(ev('p', 'KeyP'))).toBe(false);
    expect(isDigitShortcut(ev('2', 'Digit2'))).toBe(true);
    expect(isDigitShortcut(ev('0', 'Digit0'))).toBe(false); // not bound to anything
    expect(isDigitShortcut(ev('2', 'Digit2', { ctrlKey: true }))).toBe(false);
  });

  it('formats combos for Windows and Mac', () => {
    expect(formatCombo('Mod+Shift+L', false)).toBe('Ctrl+Shift+L');
    expect(formatCombo('Mod+Shift+L', true)).toBe('⌘⇧L');
    expect(formatCombo('Shift+/', false)).toBe('?');
  });

  it('finds actions by context: canvas keys do not fire while typing', () => {
    expect(actionForCombo('R', 'canvas')).toBe('tool.rectangle');
    expect(actionForCombo('R', 'text')).toBeNull();
    expect(actionForCombo('Mod+B', 'text')).toBe('text.bold');
    expect(actionForCombo('Mod+Z', 'canvas')).toBe('edit.undo');
  });

  it('rebinding moves a key away from the action that had it, and reset restores defaults', () => {
    const taken = assignCombo('tool.draw', 'R');
    expect(taken).toEqual(['Rectangle']);
    expect(actionForCombo('R', 'canvas')).toBe('tool.draw');
    expect(bindingsFor('tool.rectangle')).toEqual(['7']);
    assignCombo('tool.draw', 'D', 'P');
    expect(bindingsFor('tool.draw')).toEqual(['D', '2', 'R']);
    removeCombo('tool.draw', '2');
    expect(bindingsFor('tool.draw')).toEqual(['D', 'R']);
    resetAllBindings();
    expect(bindingsFor('tool.rectangle')).toEqual(['R', '7']);
    expect(bindingsFor('tool.draw')).toEqual(['P', '2']);
  });

  it('saves only what changed', () => {
    assignCombo('edit.lock', 'Mod+K');
    expect(JSON.parse(localStorage.getItem('glyph:keys:v1')!)).toEqual({ 'edit.lock': ['Mod+Shift+L', 'Mod+K'] });
  });
});
