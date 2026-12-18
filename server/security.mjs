/**
 * HTTP security for the production server: response headers (including the
 * Content-Security-Policy), which sites may open live-collaboration
 * connections, client IPs behind a proxy, and small in-memory rate limiters.
 */

/**
 * Builds the Content-Security-Policy.
 *
 * - Scripts only from this site. 'wasm-unsafe-eval' lets Smart Write's
 *   handwriting model (ONNX Runtime, WebAssembly) run; it does not allow eval().
 * - Styles allow inline because fractions render with a <style> in a shadow
 *   root and text styling is applied inline. Inline styles can't run code.
 * - connect-src: this site (incl. its live-collaboration WebSocket) and
 *   Hugging Face, where Smart Write downloads its model once.
 * - With AUTH_PROVIDER=google, Google Identity Services ("Sign in with Google")
 *   is allowed too.
 *
 * @param {import('./config.mjs').Config} config
 */
export function contentSecurityPolicy(config) {
  const connect = ["'self'", 'https://huggingface.co', 'https://*.huggingface.co', 'https://*.hf.co', ...config.extraConnectSrc];
  // Same-host WebSockets: 'self' covers ws(s) on the same host in current browsers;
  // listing the site's wss origin as well keeps older Safari happy.
  if (config.publicUrl) connect.push(config.publicUrl.replace(/^http/, 'ws'));
  const script = ["'self'", "'wasm-unsafe-eval'"];
  const style = ["'self'", "'unsafe-inline'"];
  const frame = ["'none'"];
  const img = ["'self'", 'data:', 'blob:'];

  if (config.authProvider === 'google') {
    script.push('https://accounts.google.com/gsi/client');
    style.push('https://accounts.google.com/gsi/style');
    connect.push('https://accounts.google.com/gsi/');
    frame.splice(0, 1, 'https://accounts.google.com/gsi/');
    img.push('https://*.googleusercontent.com');
  }

  return [
    "default-src 'self'",
    `script-src ${script.join(' ')}`,
    `style-src ${style.join(' ')}`,
    `img-src ${img.join(' ')}`,
    "font-src 'self' data:",
    `connect-src ${connect.join(' ')}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    `frame-src ${frame.join(' ')}`,
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

/**
 * Headers sent with every response.
 * @param {import('./config.mjs').Config} config
 * @returns {Record<string, string>}
 */
export function securityHeaders(config) {
  /** @type {Record<string, string>} */
  const h = {
    'Content-Security-Policy': contentSecurityPolicy(config),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    // Glypha needs none of these. (Clipboard access is granted per gesture, not by this header.)
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    // same-origin-allow-popups (not same-origin) so a "Sign in with Google" popup can report back.
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Origin-Agent-Cluster': '?1',
  };
  if (config.hsts) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  return h;
}

/**
 * The client's IP address. Behind a reverse proxy (TRUST_PROXY=1) it is the
 * last address the proxy appended to X-Forwarded-For; otherwise the socket's.
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {boolean} trustProxy
 */
export function clientIp(req, trustProxy) {
  if (trustProxy) {
    const xff = req.headers['x-forwarded-for'];
    const raw = Array.isArray(xff) ? xff.join(',') : xff;
    if (raw) {
      const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
      if (parts.length) return parts[parts.length - 1];
    }
  }
  return req.socket.remoteAddress ?? 'unknown';
}

/**
 * Whether a WebSocket upgrade may proceed. Browsers always send Origin on
 * WebSocket requests, so this stops other websites from opening live
 * sessions from their own pages with a visitor's browser. Allowed: the
 * site itself (Origin matches Host, or PUBLIC_URL) and ALLOWED_ORIGINS.
 * Requests with no Origin (not from a browser) are allowed: they can't
 * borrow anyone's browser, and the code + rate limits still apply.
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {Set<string>} allowed
 */
export function originAllowed(req, allowed) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (allowed.has(origin)) return true;
  try {
    const o = new URL(origin);
    const host = req.headers['x-forwarded-host'] ?? req.headers.host;
    return typeof host === 'string' && o.host === host.split(',')[0].trim();
  } catch {
    return false;
  }
}

/**
 * Counts events per key in a sliding window: "at most `max` per `windowMs`".
 */
export class WindowLimiter {
  /** @param {number} max @param {number} windowMs */
  constructor(max, windowMs) {
    this.max = max;
    this.windowMs = windowMs;
    /** @type {Map<string, number[]>} */
    this.hits = new Map();
    const sweep = setInterval(() => this.sweep(), Math.min(windowMs, 60_000));
    sweep.unref?.();
  }

  /** True if `key` is still under the limit (doesn't count). */
  ok(key, now = Date.now()) {
    return this.recent(key, now).length < this.max;
  }

  /** Counts one event for `key`; returns false if that puts it over the limit. */
  take(key, now = Date.now()) {
    const r = this.recent(key, now);
    r.push(now);
    this.hits.set(key, r);
    return r.length <= this.max;
  }

  /** @param {string} key @param {number} now */
  recent(key, now) {
    return (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
  }

  sweep(now = Date.now()) {
    for (const [k, v] of this.hits) {
      const r = v.filter((t) => now - t < this.windowMs);
      if (r.length) this.hits.set(k, r);
      else this.hits.delete(k);
    }
  }
}

/**
 * Token bucket: `rate` events per second on average, bursts up to `burst`.
 */
export class TokenBucket {
  /** @param {number} rate @param {number} burst */
  constructor(rate, burst) {
    this.rate = rate;
    this.burst = burst;
    this.tokens = burst;
    this.at = Date.now();
  }

  take(now = Date.now()) {
    this.tokens = Math.min(this.burst, this.tokens + ((now - this.at) / 1000) * this.rate);
    this.at = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}
