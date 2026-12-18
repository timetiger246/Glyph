/**
 * Production settings, all read from environment variables so the same build
 * runs on a laptop, a VPS or a container host without code changes.
 *
 * See docs/PRODUCTION.md for what each one does and sensible values.
 */
import { resolve } from 'node:path';

/** @param {string | undefined} v @param {boolean} d */
const bool = (v, d) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v));
/** @param {string | undefined} v @param {number} d */
const int = (v, d) => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : d;
};
/** @param {string | undefined} v */
const list = (v) =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/** Turns "https://glypha.example.com/" into "https://glypha.example.com" (an Origin header's form). */
export function toOrigin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * @param {NodeJS.ProcessEnv} env
 */
export function loadConfig(env = process.env) {
  const publicUrl = env.PUBLIC_URL ? toOrigin(env.PUBLIC_URL) : null;
  if (env.PUBLIC_URL && !publicUrl) throw new Error(`PUBLIC_URL is not a valid URL: ${env.PUBLIC_URL}`);

  const allowedOrigins = new Set(list(env.ALLOWED_ORIGINS).map((o) => toOrigin(o)).filter((o) => o !== null));
  if (publicUrl) allowedOrigins.add(publicUrl);

  const storage = (env.ROOM_STORAGE ?? 'disk').toLowerCase();
  if (storage !== 'disk' && storage !== 'memory') throw new Error(`ROOM_STORAGE must be "disk" or "memory", not "${env.ROOM_STORAGE}"`);

  return {
    port: int(env.PORT, 8080),
    host: env.HOST || '0.0.0.0',
    /** The site's own address, e.g. https://glypha.example.com. Used for origin checks and HSTS. */
    publicUrl,
    /** Origins (besides the site itself) allowed to open live-collaboration connections. */
    allowedOrigins,
    /** Set when running behind a reverse proxy / load balancer (Nginx, Caddy, Render, Fly…) so client IPs come from X-Forwarded-For. */
    trustProxy: bool(env.TRUST_PROXY, false),
    /** Send Strict-Transport-Security. Defaults to on when PUBLIC_URL is https. */
    hsts: bool(env.HSTS, publicUrl?.startsWith('https://') ?? false),
    /** The Wi-Fi-address helper for phone testing; leaks private IPs, so off in production. */
    lanHelper: bool(env.GLYPHA_LAN, false),

    rooms: {
      /** "disk" keeps live boards across restarts and deploys; "memory" forgets them. */
      storage,
      dataDir: resolve(env.DATA_DIR || 'data'),
      /** Saved live boards nobody has opened for this many days are deleted. */
      ttlDays: int(env.ROOM_TTL_DAYS, 30),
      maxRooms: int(env.MAX_ROOMS, 500),
      maxPeers: int(env.MAX_PEERS_PER_ROOM, 24),
      /** A single room's document may not grow past this (bytes). */
      maxRoomBytes: int(env.MAX_ROOM_MB, 64) * 1024 * 1024,
      maxMessageBytes: int(env.MAX_MESSAGE_MB, 8) * 1024 * 1024,
    },

    // A whole school often shares one public IP address, so these are per-IP
    // ceilings generous enough for a class, yet far below what abuse needs.
    limits: {
      /** Open live connections from one IP address. */
      connectionsPerIp: int(env.MAX_CONNECTIONS_PER_IP, 200),
      /** New live sessions one IP address may start per hour. */
      roomsPerIpPerHour: int(env.MAX_NEW_ROOMS_PER_IP_PER_HOUR, 120),
      /** Wrong invite codes one IP address may try per 10 minutes (stops code guessing). */
      badCodesPerIp: int(env.MAX_BAD_CODES_PER_IP, 100),
      /** Messages per second one connection may send (drawing and cursors send ~60/s). */
      messagesPerSecond: int(env.MAX_MESSAGES_PER_SECOND, 300),
    },

    /** Sign-in provider whose scripts the Content-Security-Policy should allow: "" or "google". */
    authProvider: (env.AUTH_PROVIDER ?? '').toLowerCase(),
    /** Extra origins for connect-src (e.g. a relay on another host given to the build as VITE_COLLAB_URL). */
    extraConnectSrc: list(env.CSP_CONNECT_SRC),
  };
}

/** @typedef {ReturnType<typeof loadConfig>} Config */
