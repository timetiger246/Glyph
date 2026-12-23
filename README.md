# Glypha

An infinite canvas for thinking, learning, and creating, with a rich-text system built for scientific notation.

Copy text from a website, Google Docs, Word, a PDF, a textbook or an AI chat, press <kbd>Ctrl</kbd>+<kbd>V</kbd>, and it lands on the canvas as a text box with its subscripts, superscripts and formatting still in place: H₂SO₄, Ca²⁺, SO₄²⁻, 10⁻³, x² + y² = z².

## Getting started

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # unit tests (clipboard parsing, rich text, serialization, geometry)
npm run test:e2e     # end-to-end tests in real Chrome with the real system clipboard
npm run build        # type-check and production build into dist/
npm start            # serve dist/ and live collaboration from one Node process (PORT, default 8080)
```

**Putting Glypha on your own domain:** see [docs/PRODUCTION.md](docs/PRODUCTION.md) for hosting, HTTPS, settings (`.env.example`), security, data safety and the plan for Google sign-in. There's a `Dockerfile` too.

`test:e2e` looks for Chrome or Chromium in the usual places; set `CHROME_PATH` to point at another one. Stop any other `npm run dev` for this project first. Screenshots land in `e2e/output/`. One test downloads the Smart Write model (about 60 MB) the first time; set `SKIP_MODEL=1` to skip it, or `ONLY=<text>` to run only tests whose name contains that text.

### Live collaboration: sharing with people on other computers

`npm run dev` already runs the live-collaboration relay, so on one computer sharing just works.

**Testing on your phone:** run `npm run dev:phone` instead (phone and computer on the same Wi-Fi), open Share and start a live session. The invite link uses your computer's Wi-Fi address and the dialog shows a QR code: point your phone's camera at it to open the board there.

To share over the internet, deploy the app with `npm run build && npm start` on any host that runs Node and allows WebSockets (Render, Railway, Fly.io, a VPS…). Static-only hosts (GitHub Pages, Netlify, Vercel's static hosting) can serve the app, but then live sharing needs the relay running somewhere else: build with `VITE_COLLAB_URL=wss://your-relay.example.com/collab`.

## Using Glypha

- **Typing:** double-click anywhere, or use the Text tool (<kbd>T</kbd>) and click. With the Select tool, a single click on empty space just clears the selection. If you prefer "click anywhere and start typing", turn on **Click to type** in Settings; then <kbd>?</kbd> right after a click still opens the shortcuts, and <kbd>Esc</kbd> first lets number keys switch tools.
- **Pasting:** <kbd>Ctrl</kbd>+<kbd>V</kbd> on the canvas creates a new annotation-style text box (a neat handwriting font, Patrick Hand) with smart wrapping: short snippets keep their natural width, while long passages wrap to a balanced, comfortable reading width. Inside a text box it inserts at the caret. Copied Glypha objects are duplicated. Pasted images (PNG, JPEG, WebP or GIF, such as screenshots) land on the canvas as moveable, resizable pictures and are saved with the board. <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> pastes without formatting.
- **Formatting:** select characters and use the floating toolbar, or <kbd>Ctrl</kbd>+<kbd>B</kbd>/<kbd>I</kbd>/<kbd>U</kbd>, <kbd>Ctrl</kbd>+<kbd>,</kbd> for subscript and <kbd>Ctrl</kbd>+<kbd>.</kbd> for superscript. The toolbar also covers font, size, colour, alignment and a symbol picker (Greek, chemistry, math).
- **Format science** (flask button, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>): turns plain-text notation such as `H2SO4`, `Ca2+`, `SO42-`, `x^2`, `10^-3`, `x_1` and `->` into real sub/superscripts and symbols. It only runs when you ask for it; pasted text is never altered.
- **Drawing:** freehand strokes render as smooth ink with tapered, pressure-sensitive width (real pen pressure on a stylus, speed-based on a mouse or trackpad). Every pointer sample is captured, including coalesced events, and rendering is batched per frame so long strokes never lag. There are also rectangle, ellipse, arrow, line and eraser tools. Objects can be moved, resized, rotated, multi-selected, layered, recoloured, duplicated (Alt-drag) and deleted.
- **Smart Write** (Draw tool panel or main menu): write with the Draw tool, pause, and your handwriting is replaced in place by a text box. Chemistry like H2O becomes H₂O. Ctrl+Z brings the ink back. Recognition runs entirely on your computer with Glypha's own recognizer: an open-source handwriting model ([TrOCR small](https://huggingface.co/Xenova/trocr-small-handwritten), MIT licensed) running in a Web Worker via [transformers.js](https://github.com/huggingface/transformers.js). The first time you turn Smart Write on it downloads the model once (about 60 MB) from Hugging Face; after that it works offline. Your writing never leaves the device. Ink is split into lines, and each line is read separately. Neat, printed writing gives the best results. In browsers that have the built-in [Handwriting Recognition API](https://developer.chrome.com/docs/web-platform/handwriting-recognition) (Chrome on ChromeOS), that is used instead. Strokes you've selected can also be converted with "Convert selection to text".
- **Navigation:** scroll or pinch to zoom toward the cursor (switch the mouse wheel to scrolling in the menu). Pan with a trackpad, <kbd>Space</kbd>+drag, the middle mouse button or the Hand tool (<kbd>H</kbd>).
- **Touch screens:** drag with two fingers to pan and pinch to zoom. Once you've used a stylus, fingers only move the board, so a hand resting on the screen never leaves marks.
- **Highlighter** (<kbd>M</kbd> or <kbd>3</kbd>): a wide, see-through marker in six highlighter colours. Strokes slide behind the text they cover, so words stay crisp, and Smart Write never turns them into text. Smart Highlight (on by default) snaps a rough swipe onto exactly the words it covers, and a highlight on the word next to an earlier one (same colour, same line) joins it into one bar, so "cell" then "membrane" becomes one highlight over "cell membrane".
- **Paper** (☰ menu or Settings): blank, dots, lined, graph or Cornell (a cue column left of the centre line and a title band above it). Each board remembers its paper.
- **Groups:** <kbd>Ctrl</kbd>+<kbd>G</kbd> groups the selection so it moves and styles as one; clicking any part picks up the whole group. <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd> ungroups. Copies of a group become their own group.
- **Boards** (the stacked-pages button next to the title, or <kbd>Alt</kbd>+<kbd>B</kbd>): keep a separate board per subject or project. Create (<kbd>Alt</kbd>+<kbd>N</kbd>), switch, rename and delete them. New boards start with a dated name like "Notes 17 Dec"; click the title to rename. Opening a project file adds it as a new board.
- **Live collaboration** (Share, top right): <b>Start live session</b> gives the board an invite code like `K7QM-4XPA` and a link. Anyone who opens the link, or types the code under <b>Join someone's board</b>, gets the board as a new board in their list and edits it with you in real time. You see each other's cursors with a name tag and the tool in hand (pen, highlighter, eraser, text…), what each person has selected, and who is typing where (one person types in a text box at a time). Click someone's face in the top bar to follow their view; you see the same area they do even on a different-sized screen (a phone following a laptop). Scroll, drag or <kbd>Esc</kbd> stops following. Two people can't follow each other. Undo only takes back your own changes. Refreshing, or a dropped connection, reconnects on its own and catches up. The host's <b>End session for everyone</b> makes the board private again; everybody keeps their copy.
- **Install it like an app:** on a built or deployed Glypha (`npm run build && npm start`), use your browser's Install button (Chrome/Edge address bar) or Share → Add to Home Screen (iPhone/iPad). It then opens in its own window and works without internet.
- **Backups:** boards are saved in this browser only, so ☰ → **Back up all boards** downloads every board as one file; **Open project** restores it (each board comes back as a new board). After a week of work without a backup, Glypha offers one.
- **Saving:** every board autosaves in the browser and is restored on reopen. <kbd>Ctrl</kbd>+<kbd>S</kbd> downloads the open board as a `.glypha` project file (JSON; older `.glyph` files still open) and <kbd>Ctrl</kbd>+<kbd>O</kbd> opens one.
- **Export** (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd>): PNG (download or copy) or PDF. PDFs can be A4 or Letter, where long boards continue onto extra pages, or one page that fits the content. Lined, graph and Cornell paper can be included.
- Press <kbd>?</kbd> (or the keyboard button, top right) for all shortcuts. Click any shortcut there to rebind it; changes are saved in your browser and "Reset all" restores the defaults.
- **Right-click** anything for actions; **lock** objects (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd>) so they can't be moved or erased.

## Architecture

Vite + React + TypeScript. Runtime dependencies: React, `perfect-freehand` (ink stroke outlines), `@fontsource/patrick-hand` (self-hosted handwriting font) and `@huggingface/transformers` (Smart Write's on-device model; loaded lazily in a worker, with the ONNX Runtime WebAssembly bundled locally rather than fetched from a CDN).

```
src/
  richtext/        the text system (framework-free, unit-tested)
    model.ts       RichDoc = paragraphs -> runs -> { text, marks }; pure operations
    clipboard.ts   text/html + text/plain -> RichDoc (Docs, Word, web, KaTeX, MathJax, MathML, Wikipedia)
    science.ts     on-demand "Format science" and a small LaTeX converter
    html.ts        RichDoc -> clean HTML for copying out of Glypha
    dom.ts         RichDoc <-> DOM rendering and selection mapping
  core/            store, undo history, geometry, element factories, colours, actions
  canvas/          Canvas (pointer/wheel/keyboard), element views, text editor, selection overlay, clipboard
  persistence/     project format + validation, autosave, file import/export, PNG export
  ui/              top bar, tool dock, panels, text toolbar, dialogs, shortcuts
  collab/          live collaboration: session, Yjs binding, connection, presence (cursors)
server/
  collab.mjs       WebSocket relay: one Yjs document + presence per room (used by Vite and npm start)
  index.mjs        production server: dist/ + the relay, security headers, compression, graceful shutdown
  config.mjs       settings from environment variables
  security.mjs     Content-Security-Policy and headers, origin checks, rate limiters
  roomStore.mjs    saves live boards to disk so restarts don't end live sessions
```

### Rich text

Text is never stored as one plain string. A text box holds a `RichDoc`:

```json
{ "paragraphs": [{ "align": "left", "runs": [
  { "text": "H", "marks": {} },
  { "text": "2", "marks": { "va": "sub" } },
  { "text": "SO", "marks": {} },
  { "text": "4", "marks": { "va": "sub" } }
]}]}
```

Marks are `b`, `i`, `u`, `s`, `code`, `va` (`sub`/`sup`), `color` and `size`. Every edit goes through pure model functions (`insertFragment`, `deleteRange`, `applyMarks`, `splitParagraph`…), and the DOM is re-rendered from the model. Only the paragraphs that changed are re-rendered, so the caret and spellcheck stay stable. The editor intercepts `beforeinput` (typing, Enter, delete, paste, drop, undo). Only IME composition is left to the browser, and it is read back into the model when composition ends. This is why formatting survives editing, moving, resizing, copy/paste, saving and reopening.

### Clipboard

`parseClipboard` prefers HTML when it carries formatting and falls back to plain text otherwise. It detects `<sub>`/`<sup>`, `vertical-align: sub|super` (Google Docs, Word), bold/italic/underline from tags and CSS (including Google Docs' `font-weight:normal` wrapper), meaningful colours (neutral greys and blacks are dropped so text stays readable in dark mode), lists, tables and `pre` whitespace. It reads MathML from KaTeX/MathJax (used by AI chat apps) and from Wikipedia, and LaTeX from equation-image alt text. Unicode sub/superscripts are kept byte for byte, with no NFKC normalisation. Markdown + LaTeX from AI copy buttons (`\[ 1\ nm = 10^{-9}\ m \]`, `\( … \)`, `$…$`, `**bold**`, headings, bullets) is converted to real formatting (`richtext/markdown.ts`). Dollar amounts like "$5 and $10" are left alone, and <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> keeps the raw text.

**Sanitisation:** clipboard HTML is parsed with `DOMParser` into an inert document. Only text and whitelisted marks are extracted, and nothing from the clipboard is ever inserted into the page. Scripts, event handlers, images and links therefore cannot run.

When copying out of Glypha, the clipboard gets clean `<sub>`/`<sup>` HTML (so Google Docs and Word keep the notation), plain text, and a lossless embedded copy for pasting back into Glypha.

### Canvas

Elements are absolutely positioned DOM nodes (SVG for shapes, DOM for text) inside one transformed "world" layer, so text stays crisp and selectable at any zoom. Off-screen elements are culled, and re-culling happens only when the view leaves the rendered area. Hit-testing is geometric (`core/geometry.ts`): unfilled shapes are hit only near their outline, so you can click inside a frame to type a label. Undo/redo snapshots the immutable elements array, which shares structure between snapshots and stays cheap.

### Live collaboration

A live board is a [Yjs](https://yjs.dev) document with one map entry per element (`id -> { e: element, z: stacking key }`). Whole elements are last-writer-wins, which fits Glypha's immutable elements, and stacking order is a fractional key per element, so bringing one thing to the front writes one entry. Local changes are batched (about 25 times a second, slower for very long ink strokes) and other people's arrive through `applyExternalElements`, which validates them like an opened file. Undo records which elements *you* changed in each step and only reverts those, so it never wipes out a collaborator's work. Text box sizes measured for someone else's text stay local, since fonts render slightly differently on each computer.

Presence (name, colour, tool, cursor, selection, the text box being typed in, and view for Follow) uses the y-protocols awareness protocol, at most ~30 updates a second. The relay (`server/collab.mjs`) keeps one document per room in memory so late joiners get the whole board; only a client that asks to create a room can create one, so a mistyped code is an error rather than an empty board. Empty rooms leave memory after 10 minutes; with `npm start` they are also saved to `DATA_DIR` and come back after a restart (see docs/PRODUCTION.md). Yjs loads only when a board goes live.

### PNG export

Shapes are drawn from the same SVG path data used on screen (via `Path2D`). Text is laid out by the browser in an off-screen copy of the text box, and each fragment is painted at the exact position the browser chose. Exported sub/superscripts, wrapping and mixed fonts therefore match the canvas.

## Project file format

```json
{
  "type": "glyph",
  "version": 1,
  "title": "Chemistry notes",
  "elements": [ /* text, rectangle, ellipse, line, arrow, draw, image */ ],
  "appState": { "viewport": { "x": 0, "y": 0, "zoom": 1 }, "grid": true, "theme": "light", "style": { } }
}
```

Loading validates every element and drops anything malformed rather than rejecting the whole file.
