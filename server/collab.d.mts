import type { EventEmitter } from 'node:events';
import type { WebSocketServer } from 'ws';

export const MSG_SYNC: 0;
export const MSG_AWARENESS: 1;
export const MSG_ROOM: 2;
export const CLOSE_NOT_FOUND: 4404;
export const CLOSE_FULL: 4429;
export const CLOSE_BAD_CODE: 4400;
export const CODE_RE: RegExp;
export function roomCount(): number;
export function attachCollab(httpServer: EventEmitter, opts?: { path?: string; log?: boolean }): WebSocketServer;
