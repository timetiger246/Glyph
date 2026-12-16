/**
 * Shared constants for live collaboration (must match server/collab.mjs).
 */
export const MSG_SYNC = 0;
export const MSG_AWARENESS = 1;
export const MSG_ROOM = 2;

export const CLOSE_NOT_FOUND = 4404;
export const CLOSE_FULL = 4429;
export const CLOSE_BAD_CODE = 4400;

/** Invite code alphabet: no look-alikes (0/O, 1/I/L). */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;

export function makeCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  // 256 % 31 leaves a tiny bias; reject the top values so every character is equally likely.
  let out = '';
  for (let i = 0; out.length < CODE_LENGTH; i++) {
    const b = i < bytes.length ? bytes[i] : crypto.getRandomValues(new Uint8Array(1))[0];
    if (b < 248) out += ALPHABET[b % ALPHABET.length];
  }
  return out;
}

/** Accepts codes typed with spaces, dashes or lower case, or pasted invite links. */
export function normalizeCode(input: string): string | null {
  const fromLink = /[#?&]join=([^&#\s]+)/i.exec(input);
  const raw = (fromLink ? fromLink[1] : input).toUpperCase().replace(/[\s-]/g, '');
  if (raw.length !== CODE_LENGTH) return null;
  for (const ch of raw) if (!ALPHABET.includes(ch)) return null;
  return raw;
}

/** ABCD-EFGH */
export function formatCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function inviteLink(code: string): string {
  return `${location.origin}${location.pathname}#join=${formatCode(code)}`;
}

export function collabUrl(): string {
  const env = import.meta.env.VITE_COLLAB_URL as string | undefined;
  if (env) return env.replace(/\/$/, '');
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/collab`;
}
