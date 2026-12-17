import { getState, toast } from '../core/store';
import { parseProject, ProjectError, serializeProject } from './serialize';
import { allBoardsBackup, BACKUP_TYPE, createBoard, getBoards, markBackedUp, projectFromState } from './storage';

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
  // With just one board, saving it is a full backup.
  if (getBoards().boards.length <= 1) markBackedUp();
  toast('Project saved to your downloads');
}

/** Downloads every board in this browser as one file that Open project can restore. */
export function exportAllBoards() {
  const json = allBoardsBackup();
  const n = getBoards().boards.length;
  const day = new Date().toISOString().slice(0, 10);
  downloadBlob(new Blob([json], { type: 'application/json' }), `glypha-backup-${day}.glypha`);
  markBackedUp();
  toast(`Backed up ${n} ${n === 1 ? 'board' : 'boards'} to your downloads`);
}

/** The boards inside an all-boards backup file, or null if it's a single project. */
function readBackup(text: string): unknown[] | null {
  try {
    const raw = JSON.parse(text);
    return raw && raw.type === BACKUP_TYPE && Array.isArray(raw.boards) ? raw.boards : null;
  } catch {
    return null;
  }
}

export async function importProjectFile(file: File) {
  try {
    const text = await file.text();
    const backup = readBackup(text);
    if (backup) {
      // A backup of all boards: each one comes back as its own new board.
      let restored = 0;
      for (const b of backup) {
        try {
          createBoard(parseProject(JSON.stringify(b)));
          restored++;
        } catch {
          /* skip a damaged board */
        }
      }
      if (!restored) throw new ProjectError('That backup has no boards in it.');
      toast(`Restored ${restored} ${restored === 1 ? 'board' : 'boards'} from the backup`, 3500);
      return;
    }
    const project = parseProject(text);
    // Opened files become a new board, so nothing on the current one is replaced.
    createBoard(project);
    toast(`Opened “${project.title}” as a new board`);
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
