export interface RoomStore {
  load(code: string): Promise<Uint8Array | null>;
  save(code: string, state: Uint8Array): Promise<void>;
  remove(code: string): Promise<void>;
  prune(olderThanMs: number): Promise<number>;
}
export function memoryStore(): RoomStore;
export function diskStore(dataDir: string): Promise<RoomStore>;
