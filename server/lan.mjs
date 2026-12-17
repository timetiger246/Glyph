/**
 * Lets the Share dialog build an invite link (and QR code) that a phone on the
 * same Wi-Fi can open while you run Glypha on your own computer.
 *
 * GET /__glypha/lan -> { addresses: ["192.168.1.6", ...], port: 5173, exposed: true }
 * `exposed` is false when the server only listens on localhost (plain `npm run dev`),
 * in which case a phone can't reach it and the dialog says how to fix that.
 */
import { networkInterfaces } from 'node:os';

/** This computer's private IPv4 addresses, home-network ones first. */
export function lanAddresses() {
  const out = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal) continue;
      const private_ = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address);
      if (private_) out.push(a.address);
    }
  }
  const rank = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
  return out.sort((x, y) => rank(x) - rank(y));
}

/** Answers GET /__glypha/lan. Returns true if it handled the request. */
export function handleLan(req, res, getInfo) {
  if ((req.url ?? '').split('?')[0] !== '/__glypha/lan') return false;
  const { port, exposed } = getInfo();
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ addresses: exposed ? lanAddresses() : [], port, exposed }));
  return true;
}

/** The same route as Connect middleware, for Vite's dev and preview servers. */
export function lanRoute(getInfo) {
  return (req, res, next) => {
    if (!handleLan(req, res, getInfo)) next();
  };
}
