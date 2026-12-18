# Running Glypha in production

This is the checklist for putting Glypha on your own domain, what the server
does to keep people's work and the site safe, and how "Sign in with Google"
will slot in later.

## 1. Where Glypha runs

Glypha is one Node.js process (`npm start`) that serves the app and the live
collaboration relay (WebSockets) together. It needs:

- **A host that runs Node 22+ and allows WebSockets**: a VPS (Hetzner,
  DigitalOcean, Lightsail), Docker anywhere, Render, Railway or Fly.io.
  Website builders and static hosts (Squarespace, Wix, GitHub Pages, plain
  Netlify/Vercel) can't run it.
- **A persistent disk** for `DATA_DIR` if you want live boards to survive
  restarts (Render "Disk", Railway "Volume", Fly "Volume", Docker volume).
- **HTTPS.** Browsers only allow the offline app, clipboard and (later)
  Google sign-in on https. Most hosts do this for you; on a VPS put
  [Caddy](https://caddyserver.com) in front (it gets certificates by itself).

If your main website lives somewhere else, give Glypha a subdomain such as
`glypha.yoursite.com`: add a DNS record (CNAME to the host, or A to the VPS's
IP) and set the custom domain in the host's dashboard.

### Deploy with Docker

```bash
docker build -t glypha .
docker run -d --name glypha --restart unless-stopped -p 8080:8080 \
  -v glypha-data:/app/data \
  -e PUBLIC_URL=https://glypha.yoursite.com -e TRUST_PROXY=1 \
  glypha
```

The image runs as a non-root user, has a health check, and only contains the
server's four packages (about 10 MB) plus the built app.

### Deploy without Docker

```bash
npm ci
npm run build
cp .env.example .env     # then edit it
npm start
```

Keep it running with your host's process manager (systemd, pm2, or the
platform's own). On Render/Railway: build command `npm ci && npm run build`,
start command `npm start`, health check path `/healthz`.

### Caddy in front (VPS)

```
glypha.yoursite.com {
    reverse_proxy localhost:8080
}
```

WebSockets pass through Caddy automatically. With Nginx, forward `Upgrade`
and `Connection` headers for `/collab/`.

## 2. Settings

All settings are environment variables; `.env.example` lists them. The ones
to set in production:

| Variable | What it does |
| --- | --- |
| `PUBLIC_URL` | Your address, e.g. `https://glypha.yoursite.com`. Turns on HSTS and allows live sessions from it. |
| `TRUST_PROXY=1` | When a proxy/load balancer sits in front (almost always), so rate limits see real visitor IPs. Don't set it if visitors reach Node directly, or they could fake their IP. |
| `DATA_DIR` | Where live boards are saved. Must be on a persistent disk. |
| `AUTH_PROVIDER=google` | Later: lets Google's sign-in script through the Content-Security-Policy. |

`GET /healthz` answers `{"ok":true,…}` for uptime monitors.

## 3. Security

What the server does now:

- **Strict security headers on every response.** A Content-Security-Policy
  that only runs scripts from Glypha itself (no inline scripts, no `eval`),
  blocks the site from being framed (clickjacking), and limits network
  access to Glypha and Hugging Face (Smart Write's model). Also HSTS,
  `nosniff`, a strict referrer policy and a permissions policy that turns off
  camera, microphone and location.
- **Other websites can't open live sessions.** WebSocket connections must
  come from your own site (or `ALLOWED_ORIGINS`).
- **Invite codes can't be guessed.** Codes are 8 random characters
  (about 850 billion possibilities), and each IP gets 100 wrong codes per
  10 minutes before it is paused.
- **Abuse limits:** open connections and new live sessions per IP, messages
  per second per connection, message size, board size, rooms per server and
  people per board. Generous enough for a whole class behind one school
  network. All adjustable.
- **A peer can't impersonate another peer's cursor**, and every object a peer
  sends is validated before it reaches anyone's board.
- **Hardened file serving:** no path traversal, real 404s for missing files,
  timeouts against slow clients, only GET/HEAD.
- **The phone-testing Wi-Fi helper is off in production**, so the server
  doesn't reveal its private network addresses.
- **CI checks dependencies** for known vulnerabilities on every push
  (`npm audit`), and runs the end-to-end tests against the production server
  with its real security headers.

Things to know:

- Anyone with an invite link can edit that board, including deleting things.
  That's how the invite works today. Accounts (below) are what would allow
  "view only" links or removing someone.
- Live boards saved on the server are not encrypted on disk. Keep the server
  and its disk private, and keep `ROOM_TTL_DAYS` short.

## 4. Not losing data

Where students' work lives:

1. **In their browser** (localStorage), saved within a second of every change.
   This is the main copy. Glypha now also:
   - only writes real changes, so a second tab left open in the background can
     never write an older copy over newer work, and tabs pick up each other's
     changes and new boards;
   - puts back any board that went missing from the board list;
   - keeps a damaged save under a separate name instead of overwriting it;
   - saves compactly (about a third less space) and asks the browser to keep
     Glypha's storage permanently once there's real work in it;
   - keeps warning while saving fails because storage is full, and points to
     the backup.
2. **In backups**: ☰ → Back up all boards, with a reminder after a week.
3. **On the server, only for live boards.** Saved to `DATA_DIR` two seconds
   after changes (at most 15 seconds while busy), written atomically, saved
   again on shutdown, and reloaded after a restart, so deploys don't end
   live sessions. Deleted when the host ends the session, or after
   `ROOM_TTL_DAYS` without use.

**Back up `DATA_DIR`** with your host's volume snapshots if live boards
matter to you. A deploy that sends SIGTERM (Docker, systemd, every major
host) gives the server time to save first.

The biggest remaining risk is the browser itself: clearing site data, or a
lost laptop, loses boards that weren't backed up. Saving boards to the
student's account on the server is what fixes that for good; see below.

## 5. Sign in with Google (later)

The server is ready for it: the security headers already allow Google's
sign-in popup (`Cross-Origin-Opener-Policy: same-origin-allow-popups`), and
`AUTH_PROVIDER=google` opens the Content-Security-Policy for Google's script,
frame and profile pictures.

**First, decide what signing in should give students**, because it changes
how much needs building:

- **Just a name and photo** (on live cursors, "who's here"). Small: sign-in
  plus a session cookie. No database of boards.
- **Boards saved to their account and on every device.** The real fix for lost
  laptops and cleared browsers, but it needs a database, server-side board
  storage and sync, and it means storing students' notes, which brings
  privacy duties (a privacy policy, and parental-consent rules if users can be
  under 13: COPPA in the US, GDPR in the EU/UK).

**Recommended way to build it** (works with either):

1. In Google Cloud Console, create an OAuth client ID (Web), add your domain
   to the authorised JavaScript origins, and fill in the consent screen
   (Google requires a privacy policy link).
2. In the app, use Google Identity Services' "Sign in with Google" button. It
   hands the browser an ID token.
3. The browser posts that token to a new `POST /api/auth/google`. The server
   verifies it against Google's keys (signature, `aud` = your client ID,
   issuer, expiry, `email_verified`), using `jose` or `google-auth-library`.
   Never trust a token the server hasn't verified.
4. The server creates its own session: a random 32-byte id stored server-side,
   sent as a cookie named `__Host-glypha_session` with `HttpOnly; Secure;
   SameSite=Lax; Path=/`. JavaScript can't read it, other sites can't send
   it, and it works across tabs.
5. State-changing `/api` requests check the `Origin` header (the same check
   the live relay already uses) to block cross-site requests.
6. Live sessions read the same cookie on connect, so a board can know who is
   who and, later, offer view-only links.

Hosted alternatives (Firebase Auth, Supabase Auth, Clerk, Auth.js) do steps
3–4 for you. They also need `AUTH_PROVIDER`-style CSP entries for their own
domains: add those to `contentSecurityPolicy()` in `server/security.mjs`.

The room store (`server/roomStore.mjs`) already has a small
load/save/remove interface, so moving live boards (and, later, account
boards) into a database such as Postgres is a contained change.

## 6. Before launch

- [ ] Merge the open pull requests into `main` and deploy `main`.
- [ ] Choose one name (the app says "Glypha"; the repo is "Glyph").
- [ ] Set `PUBLIC_URL`, `TRUST_PROXY`, and a persistent `DATA_DIR`.
- [ ] Check https://securityheaders.com and https://observatory.mozilla.org
      against your domain.
- [ ] Open the site on a phone, start a live session from a laptop, restart
      the server, and check the phone reconnects with the board intact.
- [ ] Add an uptime monitor on `/healthz`.
- [ ] Write a short privacy page (what's stored in the browser, what the
      server keeps for live boards and for how long). Required for Google
      sign-in anyway.
