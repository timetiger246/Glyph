import { getState, toast } from '../core/store';
import { parseProject, ProjectError, serializeProject } from './serialize';
import { loadProjectIntoState, projectFromState, saveNow } from './storage';

export function safeFileName(title: string, ext: string) {
  const base = title.trim().replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) || 'glyph';
  return `${base}.${ext}`;
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportProjectFile() {
  const json = serializeProject(projectFromState());
  downloadBlob(new Blob([json], { type: 'application/json' }), safeFileName(getState().title, 'glypha'));
  toast('Project saved to your downloads');
}

export async function importProjectFile(file: File) {
  try {
    const text = await file.text();
    const project = parseProject(text);
    loadProjectIntoState(project);
    saveNow();
    toast(`Opened “${project.title}”`);
  } catch (err) {
    toast(err instanceof ProjectError ? err.message : 'Could not open that file.', 4000);
  }
}

export function openProjectPicker() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.glypha,.glyph,.json,application/json';
  input.onchange = () => {
    const f = input.files?.[0];
    if (f) void importProjectFile(f);
  };
  input.click();
}
