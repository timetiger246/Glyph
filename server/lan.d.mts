import type { IncomingMessage, ServerResponse } from 'node:http';

export interface LanInfo {
  port: number;
  exposed: boolean;
}
export function lanAddresses(): string[];
export function handleLan(req: IncomingMessage, res: ServerResponse, getInfo: () => LanInfo): boolean;
export function lanRoute(getInfo: () => LanInfo): (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
