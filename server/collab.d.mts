import type { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import type { WebSocketServer } from 'ws';
import type { RoomStore } from './roomStore.mjs';

export const MSG_SYNC: 0;
export const MSG_AWARENESS: 1;
export const MSG_ROOM: 2;
export const CLOSE_NOT_FOUND: 4404;
export const CLOSE_FULL: 4429;
export const CLOSE_BAD_CODE: 4400;
export const CODE_RE: RegExp;
export function roomCount(): number;
export interface CollabOptions {
  path?: string;
  log?: boolean;
  maxRooms?: number;
  maxPeers?: number;
  maxRoomBytes?: number;
  maxMessageBytes?: number;
  connectionsPerIp?: number;
  roomsPerIpPerHour?: number;
  badCodesPerIp?: number;
  messagesPerSecond?: number;
  roomTtlDays?: number;
  store?: RoomStore;
  originAllowed?: (req: IncomingMessage) => boolean;
  clientIp?: (req: IncomingMessage) => string;
}
export function attachCollab(httpServer: EventEmitter, opts?: CollabOptions): WebSocketServer;
export function shutdownCollab(): Promise<void>;
export function flushRooms(): Promise<void>;
export function resetRoomsForTests(): void;
