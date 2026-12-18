/**
 * Where live boards are kept between restarts.
 *
 * The relay holds each live board (a Yjs document) in memory while people use
 * it. Without a store, a restart or a deploy wipes every live board on the
 * server, and anyone opening an invite link afterwards is told the board
 * doesn't exist. The disk store writes each board to DATA_DIR/rooms/<CODE>.ydoc
 * a moment after it changes (and right away on shutdown), and loads it back
 * when someone connects.
 *
 * Writes are atomic (write a temporary file, then rename), so a crash in the
 * middle of a save leaves the previous copy intact rather than a half file.
 *
 * Both stores share one small interface so a database (Postgres, S3, Redis…)
 * can replace the disk later, e.g. once boards belong to signed-in accounts.
 *
 * @typedef {{
 *   load(code: string): Promise<Uint8Array | null>,
 *   save(code: string, state: Uint8Array): Promise<void>,
 *   remove(code: string): Promise<void>,
 *   prune(olderThanMs: number): Promise<number>,
 * }} RoomStore
 */
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const CODE_RE = /^[A-Z0-9]{1,32}$/;

/** @returns {RoomStore} */
export function memoryStore() {
  return {
    async load() {
      return null;
    },
    async save() {},
    async remove() {},
    async prune() {
      return 0;
    },
  };
}

/**
 * @param {string} dataDir
 * @returns {Promise<RoomStore>}
 */
export async function diskStore(dataDir) {
  const dir = join(dataDir, 'rooms');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  /** @param {string} code */
  const file = (code) => {
    // Codes are validated before they get here; this is a second lock on the door.
    if (!CODE_RE.test(code)) throw new Error(`bad room code: ${code}`);
    return join(dir, `${code}.ydoc`);
  };
  let seq = 0;

  return {
    async load(code) {
      try {
        return new Uint8Array(await readFile(file(code)));
      } catch (err) {
        if (/** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') return null;
        throw err;
      }
    },
    async save(code, state) {
      const target = file(code);
      const tmp = `${target}.${process.pid}.${++seq}.tmp`;
      await writeFile(tmp, state, { mode: 0o600 });
      await rename(tmp, target);
    },
    async remove(code) {
      await rm(file(code), { force: true });
    },
    async prune(olderThanMs) {
      const now = Date.now();
      let removed = 0;
      for (const name of await readdir(dir)) {
        const p = join(dir, name);
        try {
          const s = await stat(p);
          // Leftover temp files from a crash are removed after an hour.
          const limit = name.endsWith('.tmp') ? 60 * 60_000 : olderThanMs;
          if (now - s.mtimeMs > limit) {
            await rm(p, { force: true });
            removed++;
          }
        } catch {
          /* removed meanwhile */
        }
      }
      return removed;
    },
  };
}
