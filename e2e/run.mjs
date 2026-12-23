/**
 * End-to-end tests in a real Chrome, using the real system clipboard
 * (navigator.clipboard.write + Ctrl+V), real keyboard and mouse input.
 *
 *   npm run test:e2e                     (starts Vite automatically)
 *   CHROME_PATH=/path/to/chrome npm run test:e2e
 *   E2E_PROD=1 npm run test:e2e         (against the production server: npm run build first)
 *
 * Screenshots are written to e2e/output/.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'e2e', 'output');
mkdirSync(out, { recursive: true });
const PORT = 5188;
const URL = `http://localhost:${PORT}/`;
// The production build exposes the test hook only with ?debug.
const PROD = !!process.env.E2E_PROD;
const APP = PROD ? `${URL}?debug` : URL;

// Run Vite's own script (not via npx) so killing it really stops the server.
// With E2E_PROD, the production server instead: real security headers (CSP), compression, the relay's limits.
const server = PROD
  ? spawn(process.execPath, [join(root, 'server', 'index.mjs')], { cwd: root, stdio: 'pipe', env: { ...process.env, PORT: String(PORT), ROOM_STORAGE: 'memory' } })
  : spawn(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'pipe' });
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));
for (let i = 0; ; i++) {
  try {
    if ((await fetch(URL)).ok) break;
  } catch {
    /* not up yet */
  }
  if (i > 150) throw new Error(`Vite did not start (is another Glypha dev server running?)\n${serverLog}`);
  await new Promise((r) => setTimeout(r, 200));
}

const executablePath =
  process.env.CHROME_PATH ||
  [
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
const errors = [];
let context;
let page;

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
let passed = 0;
const failures = [];

async function test(name, fn) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
  try {
    await fresh();
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`  ✗ ${name}\n      ${err.message.split('\n').join('\n      ')}`);
    await page.screenshot({ path: join(out, `FAIL-${name.replace(/\W+/g, '-')}.png`) });
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
function eq(a, b, msg) {
  const sa = JSON.stringify(a);
  const sb = JSON.stringify(b);
  if (sa !== sb) throw new Error(`${msg}\n      expected ${sb}\n      received ${sa}`);
}

/** Each test gets a brand-new browser profile (empty storage, empty canvas). */
async function fresh() {
  await context?.close();
  context = await browser.newContext({ viewport: { width: 1400, height: 860 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL.slice(0, -1) });
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(APP);
  await page.waitForSelector('.g-canvas');
  // Most tests type straight after a click, so they turn on "Click to type" (off by default).
  await page.evaluate(() => window.__glyph.setState({ clickToType: true }));
}

const state = () => page.evaluate(() => window.__glyph.getState());
const elements = async () => (await state()).elements;

/** Compact view of a doc: "H[2:sub]O" */
function show(doc) {
  return doc.paragraphs.map((p) =>
    p.runs
      .map((r) => {
        const f = [r.marks.va, r.marks.b && 'b', r.marks.i && 'i', r.marks.u && 'u', r.marks.color && `color=${r.marks.color}`].filter(Boolean);
        return f.length ? `[${r.text}:${f.join(',')}]` : r.text;
      })
      .join(''),
  );
}

/** Puts HTML + plain text on the real system clipboard. */
async function setClipboard(html, text) {
  await page.evaluate(
    async ([h, t]) => {
      const items = { 'text/plain': new Blob([t], { type: 'text/plain' }) };
      if (h) items['text/html'] = new Blob([h], { type: 'text/html' });
      await navigator.clipboard.write([new ClipboardItem(items)]);
    },
    [html, text],
  );
}

async function readClipboard() {
  return page.evaluate(async () => {
    const items = await navigator.clipboard.read();
    const out = {};
    for (const it of items) for (const type of it.types) out[type] = await (await it.getType(type)).text();
    return out;
  });
}

/** Puts a solid-colour PNG image (and no text) on the real system clipboard. */
async function setClipboardImage(width, height, color) {
  await page.evaluate(
    async ([w, h, fill]) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = fill;
      g.fillRect(0, 0, w, h);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    },
    [width, height, color],
  );
}

const GOOGLE_DOCS = `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;color:#000000;font-weight:400;vertical-align:baseline;white-space:pre-wrap;">The molecular formula is H</span><span style="font-size:0.6em;color:#000000;font-weight:400;vertical-align:sub;white-space:pre-wrap;">2</span><span style="font-size:11pt;color:#000000;font-weight:400;vertical-align:baseline;white-space:pre-wrap;">SO</span><span style="font-size:0.6em;color:#000000;font-weight:400;vertical-align:sub;white-space:pre-wrap;">4</span><span style="font-size:11pt;color:#000000;font-weight:400;vertical-align:baseline;white-space:pre-wrap;">, and the sulfate ion is SO</span><span style="font-size:0.6em;color:#000000;font-weight:400;vertical-align:sub;white-space:pre-wrap;">4</span><span style="font-size:0.6em;color:#000000;font-weight:400;vertical-align:super;white-space:pre-wrap;">2−</span><span style="font-size:11pt;color:#000000;font-weight:400;vertical-align:baseline;white-space:pre-wrap;">.</span></p></b>`;
const SULFATE = ['The molecular formula is H[2:sub]SO[4:sub], and the sulfate ion is SO[4:sub][2−:sup].'];

console.log('\nGlyph end-to-end tests\n');

await test('click anywhere and type creates an editable text box', async () => {
  await page.mouse.click(500, 400);
  await page.keyboard.type('Hello world');
  const els = await elements();
  eq(els.length, 1, 'one element');
  eq(show(els[0].doc), ['Hello world'], 'text');
  assert((await state()).editingId === els[0].id, 'editing');
  await page.keyboard.press('Escape');
  assert((await state()).editingId === null, 'escape ends editing');
});

await test('pasting Google Docs HTML onto the canvas keeps subscripts and superscripts', async () => {
  await setClipboard(GOOGLE_DOCS, 'The molecular formula is H2SO4, and the sulfate ion is SO42−.');
  await page.mouse.move(300, 300);
  await page.keyboard.press(`${MOD}+V`);
  const els = await elements();
  eq(els.length, 1, 'new text box');
  eq(show(els[0].doc), SULFATE, 'formatting preserved');
  // Rendered as real smaller, offset glyphs.
  const geom = await page.evaluate(() => {
    const sub = document.querySelector('.g-text .m-sub');
    const sup = document.querySelector('.g-text .m-sup');
    const base = sub.previousElementSibling;
    const r = (e) => e.getBoundingClientRect();
    return { subFs: parseFloat(getComputedStyle(sub).fontSize), baseFs: parseFloat(getComputedStyle(base).fontSize), subBottom: r(sub).bottom, baseBottom: r(base).bottom, supTop: r(sup).top, baseTop: r(base).top };
  });
  assert(geom.subFs < geom.baseFs * 0.8, `subscript is smaller (${geom.subFs} vs ${geom.baseFs})`);
  assert(geom.subBottom > geom.baseBottom, 'subscript sits below the baseline');
  assert(geom.supTop < geom.baseTop, 'superscript is raised');
  await page.screenshot({ path: join(out, 'paste-google-docs.png') });
});

await test('pasted images land on the canvas, fit the view, save and export', async () => {
  await setClipboardImage(2000, 1000, '#e11d48');
  await page.mouse.move(700, 430);
  await page.keyboard.press(`${MOD}+V`);
  await page.waitForFunction(() => window.__glyph.getState().elements.some((e) => e.type === 'image'), null, { timeout: 5000 });
  const els = await elements();
  eq(els.length, 1, 'one image element');
  const img = els[0];
  eq(img.type, 'image', 'image type');
  assert(img.src.startsWith('data:image/png;base64,'), 'inline PNG data URL');
  // 2000x1000 fits 80% of the 1400x860 viewport while keeping its aspect ratio.
  eq([img.width, img.height], [1120, 560], 'scaled to fit viewport at natural aspect');
  assert((await state()).selectedIds.includes(img.id), 'new image is selected');
  const box = await page.locator('.g-image').boundingBox();
  assert(box && box.width > 1000 && box.height > 500, `image rendered (${JSON.stringify(box)})`);
  // Autosave and reload: the picture comes back from the saved board.
  await page.waitForTimeout(1300);
  await page.reload();
  await page.waitForSelector('.g-image', { timeout: 5000 });
  const restored = (await elements()).find((e) => e.type === 'image');
  assert(restored && restored.src === img.src, 'image survives reload');
  // Export preview draws the image pixels.
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${MOD}+Shift+E`);
  await page.waitForSelector('.g-export-preview canvas');
  await page.waitForFunction(
    () => {
      const c = document.querySelector('.g-export-preview canvas');
      if (!c) return false;
      const d = c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
      return d[0] > 200 && d[1] < 80 && d[2] > 50;
    },
    null,
    { timeout: 5000 },
  );
  await page.screenshot({ path: join(out, 'paste-image.png') });
});

await test('pasting an image while typing in a text box adds it to the board', async () => {
  await page.mouse.click(500, 400);
  await page.keyboard.type('Caption');
  await setClipboardImage(200, 100, '#2563eb');
  await page.keyboard.press(`${MOD}+V`);
  await page.waitForFunction(() => window.__glyph.getState().elements.some((e) => e.type === 'image'), null, { timeout: 5000 });
  const els = await elements();
  eq(els.filter((e) => e.type === 'image').length, 1, 'one image added');
  eq(show(els.find((e) => e.type === 'text').doc), ['Caption'], 'text box kept its text');
  eq((await state()).editingId, null, 'text editing ended');
});

await test('the welcome hint disappears after the first click and stays hidden', async () => {
  assert(await page.locator('.g-hint').isVisible(), 'hint visible on first visit');
  await page.mouse.click(700, 600);
  assert((await page.locator('.g-hint').count()) === 0, 'hidden after first click');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.reload();
  await page.waitForSelector('.g-canvas');
  assert((await page.locator('.g-hint').count()) === 0, 'still hidden after reload with an empty canvas');
});

await test('pasted text uses the handwriting font and long text wraps to a readable width', async () => {
  const long = 'Photosynthesis converts light energy into chemical energy: 6CO₂ + 6H₂O → C₆H₁₂O₆ + 6O₂. It takes place in the chloroplasts of plant cells, and the light-dependent reactions happen in the thylakoid membranes while the Calvin cycle runs in the stroma.';
  await setClipboard(null, long);
  await page.mouse.move(300, 200);
  await page.keyboard.press(`${MOD}+V`);
  const el = (await elements())[0];
  eq(el.fontFamily, 'hand', 'handwriting font');
  eq(el.widthMode, 'fixed', 'wrapped');
  assert(el.width > 300 && el.width < 720, `comfortable width (${el.width})`);
  assert(el.height > 80, `several lines (${el.height})`);
  const family = await page.evaluate(() => getComputedStyle(document.querySelector('.g-text')).fontFamily);
  assert(family.includes('Patrick Hand'), `font family ${family}`);
  const loaded = await page.evaluate(() => document.fonts.check('20px "Patrick Hand"'));
  assert(loaded, 'font loaded');
  // A short paste keeps its natural width.
  await setClipboard(null, 'Ca²⁺ ions');
  await page.mouse.move(300, 600);
  await page.keyboard.press(`${MOD}+V`);
  eq((await elements())[1].widthMode, 'auto', 'short text not wrapped');
  await page.screenshot({ path: join(out, 'paste-handwriting.png') });
});

await test('pasting ChatGPT copy-button output (Markdown + LaTeX) renders the math', async () => {
  await setClipboard(null, 'Convert units:\n\\[\n1\\ nm = 10^{-9}\\ m\n\\]\nand **remember** \\(E = mc^2\\).');
  await page.keyboard.press(`${MOD}+V`);
  eq(show((await elements())[0].doc), ['Convert units:', '1 nm = 10[−9:sup] m', 'and [remember:b] E = mc[2:sup].'], 'converted');
  await page.screenshot({ path: join(out, 'paste-chatgpt-latex.png') });
});

await test('pasting Unicode scientific notation as plain text is preserved exactly', async () => {
  const samples = 'H₂SO₄\nCa(OH)₂\n10⁻³\nx² + y² = z²\nSO₄²⁻\n2H₂ + O₂ → 2H₂O\nλ = h/p\nE = hc/λ';
  await setClipboard(null, samples);
  await page.keyboard.press(`${MOD}+V`);
  const els = await elements();
  eq(show(els[0].doc), samples.split('\n'), 'unicode preserved');
});

await test('pasting inside an existing text box inserts at the caret with formatting', async () => {
  await page.mouse.click(400, 300);
  await page.keyboard.type('Acid:  is strong');
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowLeft');
  await setClipboard('<p>H<sub>2</sub>SO<sub>4</sub></p>', 'H2SO4');
  await page.keyboard.press(`${MOD}+V`);
  await page.keyboard.type('!');
  const els = await elements();
  eq(els.length, 1, 'no new box');
  eq(show(els[0].doc), ['Acid: H[2:sub]SO[4!:sub] is strong'], 'inserted at caret (typing continues the subscript)');
});

await test('selecting characters and applying sub/superscript affects only them', async () => {
  await page.mouse.click(400, 300);
  await page.keyboard.type('Ca2+ and x2');
  // Select "2+" (positions 2..4)
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Shift');
  await page.keyboard.press(`${MOD}+.`);
  await page.keyboard.press('End');
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.up('Shift');
  await page.click('button[aria-label="Superscript"]');
  await page.keyboard.press('Home');
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Shift');
  await page.keyboard.press(`${MOD}+B`);
  const els = await elements();
  eq(show(els[0].doc), ['[Ca:b][2+:sup] and x[2:sup]'], 'mixed formatting');
});

await test('toggling a format with a collapsed caret applies to the next typed text', async () => {
  await page.mouse.click(400, 300);
  await page.keyboard.type('H');
  await page.keyboard.press(`${MOD}+,`);
  await page.keyboard.type('2');
  await page.keyboard.press(`${MOD}+,`);
  await page.keyboard.type('O');
  eq(show((await elements())[0].doc), ['H[2:sub]O'], 'pending marks');
});

await test('Enter, Backspace across lines and editor undo keep formatting', async () => {
  await setClipboard('<p>x<sup>2</sup> + y<sup>2</sup></p>', 'x2 + y2');
  await page.mouse.click(400, 300);
  await page.keyboard.type('a');
  await page.keyboard.press(`${MOD}+V`);
  await page.keyboard.press('Enter');
  await page.keyboard.type('next');
  eq(show((await elements())[0].doc), ['ax[2:sup] + y[2:sup]', '[next:sup]'.replace('[next:sup]', '[next:sup]')], 'enter keeps caret marks');
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  eq(show((await elements())[0].doc)[0], 'ax[2:sup] + y[2:sup][next:sup]'.replace('[2:sup][next:sup]', '[2next:sup]'), 'backspace merges lines');
  await page.keyboard.press(`${MOD}+Z`);
  eq((await elements())[0].doc.paragraphs.length, 2, 'undo restores the line');
});

await test('formatting survives saving and reopening (autosave + reload)', async () => {
  await setClipboard(GOOGLE_DOCS, 'x');
  await page.keyboard.press(`${MOD}+V`);
  const before = await elements();
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForSelector('.g-text .m-sub');
  const after = await elements();
  eq(show(after[0].doc), SULFATE, 'doc after reload');
  eq([after[0].x, after[0].y], [before[0].x, before[0].y], 'position after reload');
});

await test('copying a text box puts sub/sup HTML on the system clipboard and pasting duplicates it', async () => {
  await setClipboard(GOOGLE_DOCS, 'x');
  await page.keyboard.press(`${MOD}+V`);
  await page.keyboard.press(`${MOD}+C`);
  const clip = await readClipboard();
  assert(clip['text/html']?.includes('<sub>2</sub>'), 'clipboard HTML has <sub>');
  assert(clip['text/plain']?.includes('H2SO4'), 'clipboard plain text');
  await page.mouse.move(700, 600);
  await page.keyboard.press(`${MOD}+V`);
  const els = await elements();
  eq(els.length, 2, 'duplicated');
  eq(show(els[1].doc), SULFATE, 'duplicate keeps formatting');
  assert(els[1].id !== els[0].id, 'new id');
});

await test('copying part of a text box and pasting into another keeps formatting', async () => {
  await setClipboard('<p>Ion: SO<sub>4</sub><sup>2−</sup> done</p>', 'x');
  await page.mouse.move(300, 200);
  await page.keyboard.press(`${MOD}+V`);
  await page.keyboard.press('Enter'); // edit selected box
  await page.keyboard.press('Home');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.down('Shift');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Shift');
  await page.keyboard.press(`${MOD}+C`);
  await page.keyboard.press('Escape');
  await page.mouse.click(400, 500);
  await page.keyboard.type('=');
  await page.keyboard.press(`${MOD}+V`);
  const els = await elements();
  eq(show(els[1].doc), ['=SO[4:sub][2−:sup]'], 'partial copy');
});

await test('text box auto-resizes, wraps when given a width, and is movable', async () => {
  await page.mouse.click(300, 300);
  await page.keyboard.type('short');
  const w1 = (await elements())[0].width;
  await page.keyboard.type(' and now considerably longer');
  const w2 = (await elements())[0].width;
  assert(w2 > w1 * 3, `grows with content (${w1} -> ${w2})`);
  await page.keyboard.press('Escape');
  // Drag the east handle to set a wrapping width.
  const e = await page.locator('[data-handle="e"]').boundingBox();
  await page.mouse.move(e.x + e.width / 2, e.y + e.height / 2);
  await page.mouse.down();
  await page.mouse.move(e.x - w2 / 2, e.y + 4, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  const el = (await elements())[0];
  eq(el.widthMode, 'fixed', 'fixed width');
  assert(el.height > 40, `wrapped to multiple lines (height ${el.height})`);
  // Move it.
  const box = await page.locator('.g-text').boundingBox();
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 110, box.y + 60, { steps: 5 });
  await page.mouse.up();
  const moved = (await elements())[0];
  assert(Math.abs(moved.x - el.x - 100) < 2 && Math.abs(moved.y - el.y - 50) < 2, 'moved');
  await page.keyboard.press(`${MOD}+Z`);
  assert(Math.abs((await elements())[0].x - el.x) < 0.01, 'undo move');
});

await test('zooming toward the cursor keeps the point under the cursor fixed; text stays editable', async () => {
  await page.mouse.click(600, 400);
  await page.keyboard.type('H');
  await page.keyboard.press(`${MOD}+,`);
  await page.keyboard.type('2');
  await page.keyboard.press('Escape');
  const before = await page.locator('.g-text').boundingBox();
  await page.mouse.move(before.x, before.y);
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -100);
  await page.waitForTimeout(50);
  const s = await state();
  assert(s.viewport.zoom > 1.5, `zoomed in (${s.viewport.zoom})`);
  const after = await page.locator('.g-text').boundingBox();
  assert(Math.abs(after.x - before.x) < 2 && Math.abs(after.y - before.y) < 2, 'anchor fixed');
  await page.screenshot({ path: join(out, 'zoomed-text.png') });
  // Edit while zoomed: double-click the text and type.
  await page.mouse.dblclick(after.x + after.width - 2, after.y + after.height / 2);
  await page.keyboard.press('End');
  await page.keyboard.press(`${MOD}+,`);
  await page.keyboard.type('O');
  eq(show((await elements())[0].doc), ['H[2:sub]O'], 'edited while zoomed');
  // Trackpad-style pan (small deltas) moves the view.
  await page.keyboard.press('Escape');
  const vx = (await state()).viewport.x;
  await page.mouse.wheel(30, 0);
  assert((await state()).viewport.x !== vx, 'trackpad pan');
});

await test('space + drag pans the canvas', async () => {
  const v0 = (await state()).viewport;
  await page.mouse.move(500, 500);
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(600, 560, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  const v1 = (await state()).viewport;
  eq([Math.round(v1.x - v0.x), Math.round(v1.y - v0.y)], [100, 60], 'panned');
  eq((await elements()).length, 0, 'no text box created by space');
});

await test('shapes: draw, select, resize, rotate, layer, delete, undo/redo', async () => {
  await page.keyboard.press('r');
  await page.mouse.move(300, 200);
  await page.mouse.down();
  await page.mouse.move(500, 320, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('o');
  await page.mouse.move(450, 250);
  await page.mouse.down();
  await page.mouse.move(600, 400, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('a');
  await page.mouse.move(700, 200);
  await page.mouse.down();
  await page.mouse.move(900, 300, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('p');
  await page.mouse.move(700, 400);
  await page.mouse.down();
  for (let i = 0; i < 20; i++) await page.mouse.move(700 + i * 8, 400 + Math.sin(i / 3) * 30);
  await page.mouse.up();
  let els = await elements();
  eq(els.map((e) => e.type), ['rectangle', 'ellipse', 'arrow', 'draw'], 'created');
  assert(Math.abs(els[0].width - 200) < 1 && Math.abs(els[0].height - 120) < 1, 'rect size');
  // Select the rectangle by its edge and resize from the SE corner.
  await page.keyboard.press('v');
  await page.mouse.click(300, 260);
  eq((await state()).selectedIds, [els[0].id], 'rect selected');
  const se = await page.locator('[data-handle="se"]').boundingBox();
  await page.mouse.move(se.x + 4, se.y + 4);
  await page.mouse.down();
  await page.mouse.move(se.x + 54, se.y + 34, { steps: 4 });
  await page.mouse.up();
  els = await elements();
  assert(Math.abs(els[0].width - 250) < 2 && Math.abs(els[0].height - 150) < 2, `resized (${els[0].width}x${els[0].height})`);
  // Rotate.
  const rot = await page.locator('[data-handle="rotate"]').boundingBox();
  await page.mouse.move(rot.x + 5, rot.y + 5);
  await page.mouse.down();
  await page.mouse.move(rot.x + 200, rot.y + 120, { steps: 5 });
  await page.mouse.up();
  assert(Math.abs((await elements())[0].angle) > 0.3, 'rotated');
  // Bring to front.
  await page.keyboard.press(`${MOD}+Shift+BracketRight`);
  eq((await elements()).at(-1).type, 'rectangle', 'brought to front');
  // Marquee select all, delete, undo, redo.
  await page.mouse.move(260, 110);
  await page.mouse.down();
  await page.mouse.move(1000, 640, { steps: 6 });
  await page.mouse.up();
  eq((await state()).selectedIds.length, 4, 'marquee selects all');
  await page.screenshot({ path: join(out, 'shapes.png') });
  await page.keyboard.press('Delete');
  eq((await elements()).length, 0, 'deleted');
  await page.keyboard.press(`${MOD}+Z`);
  eq((await elements()).length, 4, 'undo delete');
  await page.keyboard.press(`${MOD}+Shift+Z`);
  eq((await elements()).length, 0, 'redo delete');
});

await test('freehand drawing: fast strokes keep every sample, render as smooth ink and stay responsive', async () => {
  await page.keyboard.press('p');
  await page.mouse.move(300, 400);
  await page.mouse.down();
  const t0 = Date.now();
  for (let i = 0; i <= 120; i++) {
    const a = (i / 120) * Math.PI * 4;
    await page.mouse.move(300 + i * 5, 400 + Math.sin(a) * 120, { steps: 1 });
  }
  const live = await page.evaluate(() => document.querySelectorAll('.g-shape path').length);
  await page.mouse.up();
  const elapsed = Date.now() - t0;
  const el = (await elements())[0];
  eq(el.type, 'draw', 'stroke created');
  assert(live === 1, 'stroke is visible while drawing');
  assert(el.points.length > 40, `kept detail (${el.points.length} points)`);
  assert(el.width > 590 && el.height > 230, `follows the pointer (${el.width}x${el.height})`);
  const d = await page.evaluate(() => {
    const p = document.querySelector('.g-shape path');
    return { fill: p.getAttribute('fill'), stroke: p.getAttribute('stroke'), d: p.getAttribute('d') };
  });
  assert(d.fill && d.fill !== 'none' && !d.stroke, 'rendered as filled ink outline');
  assert(d.d.includes('Q') && d.d.endsWith('Z'), 'smooth closed outline');
  console.log(`      (${el.points.length} points, 121 moves in ${elapsed}ms)`);
  await page.screenshot({ path: join(out, 'freehand.png') });
  // Drawing again keeps the tool active.
  eq((await state()).tool, 'draw', 'draw tool stays active');
});

await test('Smart Write reads real handwriting with the on-device model', async () => {
  if (process.env.SKIP_MODEL) return console.log('      (SKIP_MODEL set; skipping the model download)');
  const native = await page.evaluate(() => 'createHandwritingRecognizer' in navigator);
  if (native) return console.log('      (this Chrome has the built-in API; the on-device model is not used)');
  await page.keyboard.press('p');
  await page.click('.g-toggle');
  eq((await state()).smartWrite, true, 'enabled without a built-in recognizer');
  // Block capitals "HELLO", one stroke per pen-down, wobbly like a real hand.
  const W = 40, H = 64, X = 300, Y = 360, GAP = 58;
  const letters = [
    [[[0, 0], [0, H]], [[W, 0], [W, H]], [[0, H / 2], [W, H / 2]]],
    [[[W, 0], [0, 0], [0, H], [W, H]], [[0, H / 2], [W * 0.8, H / 2]]],
    [[[0, 0], [0, H], [W, H]]],
    [[[0, 0], [0, H], [W, H]]],
    [Array.from({ length: 25 }, (_, i) => [W / 2 + (W / 2) * Math.sin((i / 24) * Math.PI * 2), H / 2 - (H / 2) * Math.cos((i / 24) * Math.PI * 2)])],
  ];
  let seed = 1;
  const jitter = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280 - 0.5) * 2;
  for (const [li, strokes] of letters.entries()) {
    for (const stroke of strokes) {
      const pts = [];
      for (let k = 0; k < stroke.length - 1; k++) {
        const [ax, ay] = stroke[k], [bx, by] = stroke[k + 1];
        const n = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / 6));
        for (let j = 0; j < n; j++) pts.push([ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n]);
      }
      pts.push(stroke.at(-1));
      const ox = X + li * GAP;
      await page.mouse.move(ox + pts[0][0], Y + pts[0][1]);
      await page.mouse.down();
      for (const [px, py] of pts.slice(1)) await page.mouse.move(ox + px + jitter(), Y + py + jitter());
      await page.mouse.up();
    }
  }
  await page.screenshot({ path: join(out, 'smartwrite-ink.png') });
  const t0 = Date.now();
  await page.waitForFunction(() => window.__glyph.getState().elements.some((e) => e.type === 'text'), null, { timeout: 240000 });
  const els = await elements();
  const text = els.find((e) => e.type === 'text').doc.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
  console.log(`      (read "${text}" in ${((Date.now() - t0) / 1000).toFixed(1)}s including model download)`);
  eq(els.map((e) => e.type), ['text'], 'ink replaced by text');
  eq(text.toUpperCase().replace(/[^A-Z]/g, ''), 'HELLO', 'recognised');
  await page.screenshot({ path: join(out, 'smartwrite-text.png') });
});

await test('Smart Write converts handwriting into text after a pause (recognizer mocked)', async () => {
  // This machine's Chrome lacks the API, so provide one with the same shape.
  await page.addInitScript(() => {
    window.__hwStrokes = 0;
    window.HandwritingStroke = class { constructor() { this.points = []; } addPoint(p) { this.points.push(p); } };
    navigator.queryHandwritingRecognizer = async () => ({ textAlternatives: true });
    navigator.createHandwritingRecognizer = async () => ({
      startDrawing: () => ({
        strokes: [],
        addStroke(s) { this.strokes.push(s); window.__hwStrokes++; },
        getPrediction: async () => [{ text: 'H2O' }],
      }),
    });
  });
  await page.reload();
  await page.waitForSelector('.g-canvas');
  await page.keyboard.press('p');
  await page.click('.g-toggle');
  eq((await state()).smartWrite, true, 'enabled');
  // Two strokes, like writing a short word.
  for (const [x0, y0] of [[400, 400], [460, 400]]) {
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(x0 + i * 4, y0 + Math.sin(i) * 20);
    await page.mouse.up();
  }
  eq((await elements()).map((e) => e.type), ['draw', 'draw'], 'ink first');
  await page.waitForFunction(() => window.__glyph.getState().elements.some((e) => e.type === 'text'), null, { timeout: 4000 });
  const els = await elements();
  eq(els.map((e) => e.type), ['text'], 'ink replaced by text');
  eq(show(els[0].doc), ['H[2:sub]O'], 'recognised and formatted');
  eq(els[0].fontFamily, 'hand', 'handwriting font');
  eq(await page.evaluate(() => window.__hwStrokes), 2, 'both strokes recognised together');
  await page.keyboard.press(`${MOD}+Z`);
  eq((await elements()).map((e) => e.type), ['draw', 'draw'], 'undo brings the ink back');
  await page.reload();
  await page.waitForSelector('.g-canvas');
  eq((await state()).smartWrite, true, 'setting remembered');
});

const rect = async (x0, y0, x1, y1) => {
  await page.keyboard.press('r');
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x1, y1, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press('v');
};
const menuItems = () => page.$$eval('.g-cmenu .g-menu-item', (els) => els.map((e) => e.querySelector('span:nth-child(2)').textContent));
const clickMenu = async (label) => {
  await page.click(`.g-cmenu .g-menu-item:has-text("${label}")`);
  await page.waitForFunction(() => !document.querySelector('.g-cmenu'));
};

await test('right-click shows Glypha’s own menu for the board, a selection and text', async () => {
  // Empty board.
  await page.mouse.click(700, 500, { button: 'right' });
  await page.waitForSelector('.g-cmenu');
  const board = await menuItems();
  for (const l of ['Paste', 'Select all', 'Fit everything', 'Hide paper', 'Export PNG or PDF…']) assert(board.includes(l), `board menu has ${l}`);
  await page.keyboard.press('Escape');
  eq(await page.$('.g-cmenu'), null, 'Escape closes');
  // An object: right-click selects it and offers object actions.
  await rect(500, 300, 640, 400);
  await page.mouse.click(1000, 700);
  await page.mouse.click(500, 350, { button: 'right' });
  await page.waitForSelector('.g-cmenu');
  eq((await state()).selectedIds.length, 1, 'right-click selected the object');
  const obj = await menuItems();
  for (const l of ['Cut', 'Copy', 'Paste', 'Duplicate', 'Bring to front', 'Send to back', 'Lock', 'Delete']) assert(obj.includes(l), `object menu has ${l}`);
  await clickMenu('Duplicate');
  eq((await elements()).length, 2, 'duplicated from the menu');
  await page.mouse.click(516, 366, { button: 'right' });
  await clickMenu('Delete');
  eq((await elements()).length, 1, 'deleted from the menu');
  // Copy + paste through the menu (real system clipboard).
  await page.mouse.click(500, 350, { button: 'right' });
  await clickMenu('Copy');
  await page.waitForTimeout(150);
  await page.mouse.move(900, 600);
  await page.mouse.click(900, 600, { button: 'right' });
  await clickMenu('Paste');
  await page.waitForFunction(() => window.__glyph.getState().elements.length === 2, null, { timeout: 3000 }).catch(() => {});
  eq((await elements()).length, 2, 'pasted from the menu');
  const pasted = await page.evaluate(() => {
    const s = window.__glyph.getState();
    const e = s.elements[1];
    const v = s.viewport;
    return { x: (e.x + e.width / 2) * v.zoom + v.x, y: (e.y + e.height / 2) * v.zoom + v.y };
  });
  assert(Math.abs(pasted.x - 900) < 4 && Math.abs(pasted.y - 600) < 4, `pasted where I right-clicked (${pasted.x}, ${pasted.y})`);
  // Text being edited gets text commands.
  await page.mouse.click(900, 250);
  await page.keyboard.type('H2O');
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.up('Shift');
  const box = await (await page.$('.g-text.editing')).boundingBox();
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height / 2, { button: 'right' });
  await page.waitForSelector('.g-cmenu');
  const text = await menuItems();
  for (const l of ['Cut', 'Copy', 'Paste', 'Bold', 'Subscript', 'Superscript', 'Format as science']) assert(text.includes(l), `text menu has ${l}`);
  await page.keyboard.press('Escape');
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height / 2, { button: 'right' });
  await page.waitForSelector('.g-cmenu');
  await clickMenu('Format as science');
  await page.keyboard.press('Escape');
  const t = (await elements()).find((e) => e.type === 'text');
  eq(show(t.doc), ['H[2:sub]O'], 'formatted from the text menu');
  await page.screenshot({ path: join(out, 'context-menu.png') });
});

await test('locked objects can’t be selected, moved, erased or deleted until unlocked', async () => {
  await rect(500, 300, 640, 400);
  await page.mouse.click(500, 350);
  await page.keyboard.press(`${MOD}+Shift+L`);
  let el = (await elements())[0];
  const at = [el.x, el.y];
  eq(el.locked, true, 'locked with the shortcut');
  eq((await state()).selectedIds, [], 'lock deselects');
  // Can't select or drag it.
  await page.mouse.move(500, 350);
  await page.mouse.down();
  await page.mouse.move(560, 420, { steps: 4 });
  await page.mouse.up();
  el = (await elements())[0];
  eq([el.x, el.y], at, 'did not move');
  await page.keyboard.press(`${MOD}+A`);
  eq((await state()).selectedIds, [], 'select all skips locked');
  await page.keyboard.press('Delete');
  // Eraser ignores it.
  await page.keyboard.press('e');
  await page.mouse.move(490, 350);
  await page.mouse.down();
  await page.mouse.move(660, 350, { steps: 8 });
  await page.mouse.up();
  eq((await elements()).length, 1, 'not erased');
  await page.keyboard.press('v');
  // Clicking or double-clicking it doesn't start a new text box on top.
  await page.mouse.dblclick(500, 350);
  await page.mouse.click(500, 350);
  await page.keyboard.type('x');
  eq((await elements()).length, 1, 'no text box over a locked object');
  // Survives reload.
  await page.reload();
  await page.waitForSelector('.g-canvas');
  eq((await elements())[0].locked, true, 'lock is saved');
  // Right-click → Unlock.
  await page.mouse.click(500, 350, { button: 'right' });
  await page.waitForSelector('.g-cmenu');
  eq(await menuItems(), ['Unlock'], 'locked object menu');
  await clickMenu('Unlock');
  eq((await elements())[0].locked, false, 'unlocked');
  eq((await state()).selectedIds.length, 1, 'unlocked object is selected');
  // Lock from the menu, undo brings it back unlocked.
  await page.mouse.click(500, 350, { button: 'right' });
  await clickMenu('Lock');
  eq((await elements())[0].locked, true, 'locked from the menu');
  await page.click('.g-history button[aria-label="Undo"]');
  eq((await elements())[0].locked, false, 'undo button unlocks');
  await page.click('.g-history button[aria-label="Redo"]');
  eq((await elements())[0].locked, true, 'redo button locks again');
});

await test('keybind editor: rebind a tool, it works right away, survives reload, and resets', async () => {
  await page.keyboard.press('?');
  await page.waitForSelector('.g-modal .g-key-row');
  // Change Rectangle's "R" to "G".
  await page.click('.g-key-row[data-action="tool.rectangle"] .g-key:has-text("R")');
  await page.waitForSelector('.g-key.rec');
  await page.keyboard.press('g');
  await page.waitForSelector('.g-key-row[data-action="tool.rectangle"] .g-key:has-text("G")');
  // Give Draw the "E" key: it moves away from Eraser.
  await page.hover('.g-key-row[data-action="tool.draw"]');
  await page.click('.g-key-row[data-action="tool.draw"] .g-key.add');
  await page.keyboard.press('e');
  assert((await page.textContent('.g-keys-note')).includes('Eraser'), 'says where the key came from');
  // Text shortcuts need a modifier.
  await page.hover('.g-key-row[data-action="text.bold"]');
  await page.click('.g-key-row[data-action="text.bold"] .g-key.add');
  await page.keyboard.press('k');
  assert((await page.textContent('.g-keys-note')).includes('needs Ctrl or Alt'), 'plain letters refused for text');
  await page.keyboard.press(`${MOD}+k`);
  await page.waitForSelector('.g-key-row[data-action="text.bold"] .g-key:has-text("K")');
  await page.screenshot({ path: join(out, 'keybinds.png') });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.g-modal'));
  await page.keyboard.press('g');
  eq((await state()).tool, 'rectangle', 'G now picks the rectangle');
  await page.keyboard.press('r');
  eq((await state()).tool, 'rectangle', 'R no longer does anything');
  await page.keyboard.press('e');
  eq((await state()).tool, 'draw', 'E now draws');
  // The new text shortcut works while typing.
  await page.keyboard.press('v');
  await page.mouse.click(600, 300);
  await page.keyboard.type('Hi');
  await page.keyboard.press(`${MOD}+a`);
  await page.keyboard.press(`${MOD}+k`);
  await page.keyboard.press('Escape');
  eq(show((await elements())[0].doc), ['[Hi:b]'], 'rebound bold works in the editor');
  // Tooltips follow the new keys.
  assert((await page.textContent('[data-tool="rectangle"] .g-tip')).includes('G'), 'tooltip shows the new key');
  await page.reload();
  await page.waitForSelector('.g-canvas');
  await page.keyboard.press('g');
  eq((await state()).tool, 'rectangle', 'binding saved');
  await page.keyboard.press('?');
  await page.click('.g-keys-bar button:has-text("Reset all")');
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');
  eq((await state()).tool, 'rectangle', 'defaults back');
  await page.keyboard.press('e');
  eq((await state()).tool, 'eraser', 'eraser key back');
});

await test('Settings opens from the ☰ menu and remembers choices', async () => {
  await page.click('.g-menu-btn');
  await page.click('.g-menu-item:has-text("Settings")');
  await page.waitForSelector('.g-settings');
  await page.screenshot({ path: join(out, 'settings.png') });
  await page.click('[aria-label="Mouse wheel"] button:has-text("Scrolls")');
  eq((await state()).wheelZooms, false, 'mouse wheel scrolls');
  await page.click('[aria-label="Theme switch animation"] button:has-text("Off")');
  eq((await state()).themeAnimation, 'none', 'animation off');
  await page.click('.g-settings [aria-label="Theme"] button:has-text("Dark")');
  eq((await state()).theme, 'dark', 'dark theme');
  await page.click('.g-settings [aria-label="Theme"] button:has-text("System")');
  eq((await state()).themeSystem, true, 'follows the system');
  await page.click('label.g-toggle:has([aria-label="Keep tool active"])');
  eq((await state()).toolLocked, true, 'keep tool active');
  await page.click('.g-settings button:has-text("Edit shortcuts")');
  await page.waitForSelector('.g-key-row');
  await page.keyboard.press('Escape');
  await page.reload();
  await page.waitForSelector('.g-canvas');
  const st = await state();
  eq([st.wheelZooms, st.themeAnimation, st.themeSystem, st.toolLocked], [false, 'none', true, true], 'settings saved');
});

await test('by default, a click on empty space with the Select tool makes no text box; double-click does', async () => {
  await page.evaluate(() => window.__glyph.setState({ clickToType: false }));
  await page.mouse.click(500, 400);
  await page.keyboard.type('hello');
  eq((await elements()).length, 0, 'a click and typing makes nothing');
  eq((await state()).caret, null, 'no caret is placed');
  await page.keyboard.press('1'); // the letters above were tool shortcuts; back to Select
  await page.mouse.dblclick(500, 400);
  await page.keyboard.type('hello');
  await page.keyboard.press('Escape');
  eq(show((await elements())[0].doc), ['hello'], 'double-click starts a text box');
});

await test('after clicking the board, ? still opens the shortcuts but letters and numbers type', async () => {
  await page.mouse.click(500, 400);
  await page.keyboard.press('Shift+Slash');
  eq((await state()).dialog, 'shortcuts', '? opens the shortcuts after a click');
  eq((await elements()).length, 0, 'no stray "?" text box');
  await page.keyboard.press('Escape');
  await page.mouse.click(500, 400);
  await page.keyboard.type('6CO2');
  await page.keyboard.press('Escape');
  eq(show((await elements())[0].doc), ['6CO2'], 'a note can start with a number');
  eq((await state()).tool, 'select', 'the digit did not switch tools');
  await page.keyboard.press('Escape');
  await page.mouse.click(500, 250);
  await page.keyboard.type('photosynthesis');
  await page.keyboard.press('Escape');
  eq(show((await elements())[1].doc), ['photosynthesis'], 'letters start a text box, even shortcut letters like p');
});

await test('export starts on the whole board, even with something selected', async () => {
  await page.mouse.click(400, 300);
  await page.keyboard.type('One');
  await page.keyboard.press('Escape');
  await page.mouse.click(400, 500);
  await page.keyboard.type('Two');
  await page.keyboard.press('Escape');
  eq((await state()).selectedIds.length, 1, 'one box selected');
  await page.keyboard.press(`${MOD}+Shift+E`);
  await page.waitForSelector('.g-modal');
  eq(await page.isChecked('text=Only selected'), false, 'Only selected starts unticked');
});

await test('touch: two fingers pinch-zoom and pan, and a finger never draws once a pen is used', async () => {
  await context.close();
  context = await browser.newContext({ viewport: { width: 1000, height: 760 }, hasTouch: true });
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP);
  await page.waitForSelector('.g-canvas');
  const cdp = await context.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  // Pinch out: fingers 100px apart spread to 300px apart.
  const z0 = (await state()).viewport.zoom;
  await touch('touchStart', [[450, 400]]);
  await touch('touchStart', [[450, 400], [550, 400]]);
  for (let i = 1; i <= 10; i++) await touch('touchMove', [[450 - i * 10, 400], [550 + i * 10, 400]]);
  await touch('touchEnd', []);
  const z1 = (await state()).viewport.zoom;
  assert(z1 > z0 * 2.5, `pinch zoomed in (from ${z0} to ${z1})`);
  // Two fingers moving together pan.
  const x0 = (await state()).viewport.x;
  await touch('touchStart', [[400, 400]]);
  await touch('touchStart', [[400, 400], [500, 400]]);
  for (let i = 1; i <= 10; i++) await touch('touchMove', [[400 + i * 10, 400], [500 + i * 10, 400]]);
  await touch('touchEnd', []);
  assert(Math.abs((await state()).viewport.x - x0 - 100) < 2, 'two-finger drag pans');
  // One finger with the pen tool draws...
  await page.keyboard.press('2');
  await touch('touchStart', [[300, 300]]);
  for (let i = 1; i <= 10; i++) await touch('touchMove', [[300 + i * 10, 300 + i * 4]]);
  await touch('touchEnd', []);
  eq((await elements()).length, 1, 'a finger draws before any pen is used');
  // ...a second finger landing mid-stroke turns it into a pinch and drops the half-drawn line.
  await touch('touchStart', [[300, 500]]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [[300 + i * 10, 500]]);
  await touch('touchStart', [[350, 500], [450, 500]]);
  await touch('touchMove', [[340, 500], [470, 500]]);
  await touch('touchEnd', []);
  eq((await elements()).length, 1, 'the stroke the pinch interrupted is dropped');
  // After a stylus stroke, fingers only move the board (palm rejection).
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 600, y: 300, button: 'left', clickCount: 1, pointerType: 'pen', force: 0.5 });
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 600 + i * 10, y: 300, button: 'left', buttons: 1, pointerType: 'pen', force: 0.5 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 700, y: 300, button: 'left', clickCount: 1, pointerType: 'pen' });
  eq((await elements()).length, 2, 'the pen draws');
  await page.keyboard.press('2');
  const x1 = (await state()).viewport.x;
  await touch('touchStart', [[300, 600]]);
  for (let i = 1; i <= 10; i++) await touch('touchMove', [[300 + i * 10, 600]]);
  await touch('touchEnd', []);
  eq((await elements()).length, 2, 'a finger (or palm) does not draw once a pen has been used');
  assert(Math.abs((await state()).viewport.x - x1 - 100) < 2, 'it pans instead');
});

await test('student-friendly toolbar: ranked order, number keys, tips, tooltips', async () => {
  const order = await page.$$eval('.g-dock [data-tool]', (els) => els.map((e) => e.dataset.tool));
  eq(order, ['select', 'draw', 'highlighter', 'text', 'eraser', 'arrow', 'rectangle', 'ellipse', 'line', 'hand'], 'most important tools first');
  eq(await page.textContent('[data-tool="draw"] .g-num'), '2', 'pen shows its number key');
  // Welcome tips mention drawing, and step aside once a tool is picked.
  assert((await page.textContent('.g-hint')).includes('Write by hand'), 'tips teach drawing');
  await page.keyboard.press('2');
  eq((await state()).tool, 'draw', '2 picks the pen');
  eq(await page.locator('.g-hint').count(), 0, 'tips hide when drawing');
  for (const [k, t] of [['3', 'highlighter'], ['4', 'text'], ['5', 'eraser'], ['6', 'arrow'], ['7', 'rectangle'], ['9', 'line'], ['1', 'select']]) {
    await page.keyboard.press(k);
    eq((await state()).tool, t, `${k} picks ${t}`);
  }
  // Toolbar names appear quickly on hover.
  await page.hover('[data-tool="eraser"]');
  await page.waitForTimeout(350);
  eq(await page.evaluate(() => getComputedStyle(document.querySelector('[data-tool="eraser"] .g-tip')).opacity), '1', 'tool name shown');
  // Side panel uses student words and the same styled tooltips.
  await page.keyboard.press('2');
  const headings = await page.$$eval('.g-panel h4', (els) => els.map((e) => e.textContent.trim()));
  assert(headings.includes('Colour') && headings.includes('Thickness') && headings.some((h) => h.startsWith('See-through')), `plain words (${headings})`);
  await page.hover('.g-panel [aria-label="Bold"]');
  await page.waitForSelector('.g-tip-float');
  eq(await page.textContent('.g-tip-float'), 'Bold', 'styled tooltip in the panel');
  // Smart Write download shows a progress bar.
  await page.evaluate(() => window.__glyph.setState({ smartWriteProgress: 0.5 }));
  assert((await page.textContent('.g-progress')).includes('30 of about 60 MB'), 'download progress');
  await page.screenshot({ path: join(out, 'student-ui.png') });
});

await test('highlighter: wide see-through marker that sits behind text and never becomes text', async () => {
  await page.mouse.click(400, 300);
  await page.keyboard.type('Mitochondria');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  // Smart Highlight is on by default; this test checks the raw marker stroke.
  await page.evaluate(() => window.__glyph.setState({ smartWrite: true, smartHighlight: false }));
  await page.keyboard.press('m');
  eq((await state()).tool, 'highlighter', 'M picks the highlighter');
  eq(await page.locator('.g-panel[aria-label="Highlighter"]').count(), 1, 'highlighter panel');
  await page.click('.g-panel [aria-label="Green"]');
  await page.click('.g-panel [aria-label="Wide"]');
  await page.mouse.move(380, 312);
  await page.mouse.down();
  for (let x = 380; x <= 640; x += 10) await page.mouse.move(x, 312);
  await page.mouse.up();
  await page.waitForTimeout(1500);
  const els = await elements();
  const hl = els.find((e) => e.type === 'draw');
  assert(hl && hl.highlight, 'stroke is a highlight');
  eq([hl.strokeColor, hl.strokeWidth], ['#5ee35e', 28], 'chosen colour and width');
  eq(els.map((e) => e.type), ['draw', 'text'], 'highlight goes behind the text');
  eq((await state()).smartWriteBusy, false, 'Smart Write ignores highlights');
  eq(await page.evaluate(() => getComputedStyle(document.querySelector('.g-hl')).mixBlendMode), 'multiply', 'multiplies on paper');
  await page.screenshot({ path: join(out, 'highlighter.png') });
  await page.reload();
  await page.waitForSelector('.g-hl');
  eq((await state()).highlightColor, '#5ee35e', 'colour remembered');
  // The eraser still removes it.
  await page.keyboard.press('e');
  await page.mouse.move(620, 290);
  await page.mouse.down();
  await page.mouse.move(620, 330, { steps: 6 });
  await page.mouse.up();
  eq((await elements()).map((e) => e.type), ['text'], 'erased');
});

await test('Smart Highlight snaps a rough swipe onto the words it touched', async () => {
  await page.mouse.click(400, 300);
  await page.keyboard.type('The mitochondria is the powerhouse');
  await page.keyboard.press('Enter');
  await page.keyboard.type('of the cell');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('m');
  eq((await state()).smartHighlight, true, 'on by default');
  await page.click('.g-panel .g-toggle:has-text("Snap neatly")');
  eq((await state()).smartHighlight, false, 'toggle in the panel turns it off');
  await page.click('.g-panel .g-toggle:has-text("Snap neatly")');
  eq((await state()).smartHighlight, true, 'and back on');
  const text = (await elements())[0];
  // A wobbly, slanted swipe across "mitochondria" on the first line.
  await page.mouse.move(452, 306);
  await page.mouse.down();
  for (let i = 0; i <= 12; i++) await page.mouse.move(452 + i * 8, 306 + Math.sin(i) * 4 + i * 0.6);
  await page.mouse.up();
  await page.waitForTimeout(300);
  const els = await elements();
  const bars = els.filter((e) => e.type === 'draw');
  eq(bars.length, 1, 'one neat bar');
  const bar = bars[0];
  eq(bar.height, 0, 'perfectly straight');
  // It covers the whole word: from just past "The " to the end of "mitochondria".
  const words = await page.evaluate((id) => {
    const node = document.querySelector(`.g-text[data-id="${id}"]`);
    const r = document.createRange();
    const t = node.querySelector('p, div')?.firstChild ?? node.firstChild;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const first = walker.nextNode();
    r.setStart(first, 4); r.setEnd(first, 16);
    const b = r.getBoundingClientRect(), o = node.getBoundingClientRect();
    return { left: b.left - o.left, right: b.right - o.left };
  }, text.id);
  const capL = bar.x - bar.strokeWidth / 2 - text.x, capR = bar.x + bar.width + bar.strokeWidth / 2 - text.x;
  assert(Math.abs(capL - words.left) < 6 && Math.abs(capR - words.right) < 6, `bar hugs the word (${capL.toFixed(1)}–${capR.toFixed(1)} vs ${words.left.toFixed(1)}–${words.right.toFixed(1)})`);
  eq(els.map((e) => e.type), ['draw', 'text'], 'behind the text');
  // Two lines at once give one bar per line.
  await page.mouse.move(410, 300);
  await page.mouse.down();
  await page.mouse.move(430, 320, { steps: 4 });
  await page.mouse.move(440, 335, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  // One bar per line; the one over "The" sits right next to the "mitochondria" bar, so they join.
  const after = (await elements()).filter((e) => e.type === 'draw');
  eq(after.length, 2, 'a bar on each line, and "The" joins the bar beside it');
  assert(after.some((b) => b.x < bar.x - 5 && b.x + b.width >= bar.x + bar.width - 1), 'the joined bar spans "The mitochondria"');
  await page.screenshot({ path: join(out, 'smart-highlight.png') });
  // Off: strokes stay as drawn.
  await page.click('.g-panel .g-toggle:has-text("Snap neatly")');
  await page.mouse.move(452, 360); await page.mouse.down(); await page.mouse.move(520, 370, { steps: 5 }); await page.mouse.up();
  const last = (await elements()).filter((e) => e.type === 'draw').pop();
  assert(last.points.length > 2, 'raw stroke kept when off');
});

await test('Smart Highlight joins highlights on neighbouring words into one', async () => {
  await page.mouse.click(400, 300);
  await page.keyboard.type('the cell membrane is thin');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  // Where are "cell" and "membrane" on screen?
  const words = await page.evaluate(() => {
    const node = document.querySelector('.g-text');
    const t = document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode();
    const box = (w) => {
      const i = t.data.indexOf(w);
      const r = document.createRange();
      r.setStart(t, i);
      r.setEnd(t, i + w.length);
      const b = r.getBoundingClientRect();
      return { x0: b.left + 2, x1: b.right - 2, y: b.top + b.height / 2 };
    };
    return { cell: box('cell'), membrane: box('membrane') };
  });
  await page.keyboard.press('m');
  const swipe = async ({ x0, x1, y }) => {
    await page.mouse.move(x0, y);
    await page.mouse.down();
    for (let x = x0; x <= x1; x += 6) await page.mouse.move(x, y + 1);
    await page.mouse.up();
    await page.waitForTimeout(150);
  };
  await swipe(words.cell);
  eq((await elements()).filter((e) => e.type === 'draw').length, 1, 'one bar over "cell"');
  await swipe(words.membrane);
  const bars = (await elements()).filter((e) => e.type === 'draw');
  eq(bars.length, 1, 'highlighting "membrane" next to it joins into one bar');
  const span = await page.evaluate(() => {
    const b = window.__glyph.getState().elements.find((e) => e.type === 'draw');
    return b.points.map((p) => b.x + p.x);
  });
  const toWorldX = async (x) => page.evaluate((x) => { const v = window.__glyph.getState().viewport; return (x - v.x) / v.zoom; }, x);
  assert(span[0] <= (await toWorldX(words.cell.x1)) && span[1] >= (await toWorldX(words.membrane.x0)), 'the bar covers both words');
  // A highlight on a word further along the line, past a gap, stays separate.
  const far = await page.evaluate(() => {
    const node = document.querySelector('.g-text');
    const t = document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode();
    const i = t.data.indexOf('thin');
    const r = document.createRange();
    r.setStart(t, i);
    r.setEnd(t, i + 4);
    const b = r.getBoundingClientRect();
    return { x0: b.left + 2, x1: b.right - 2, y: b.top + b.height / 2 };
  });
  await swipe(far);
  eq((await elements()).filter((e) => e.type === 'draw').length, 2, '"thin" (two words away) gets its own bar');
});

await test('LaTeX fractions paste as real stacked fractions that edit, copy and export', async () => {
  const latex = '\\[\n8g\\ H_2\n\\times\\frac{1mol\\ H_2}{2.016g\\ H_2}\n\\times\\frac{2mol\\ H_2O}{2mol\\ H_2}\n\\times\\frac{18.02g\\ H_2O}{1mol\\ H_2O}\n\\]';
  await setClipboard('', latex);
  await page.keyboard.press(`${MOD}+V`);
  await page.waitForSelector('.g-text .m-frac');
  eq(await page.locator('.g-text .m-frac').count(), 3, 'three fractions');
  const els = await elements();
  eq(els[0].doc.paragraphs.length, 1, 'one line, like the LaTeX');
  // Numerator sits above the denominator.
  const geo = await page.evaluate(() => {
    const f = document.querySelector('.g-text .m-frac');
    const n = f.shadowRoot.querySelector('.n').getBoundingClientRect();
    const d = f.shadowRoot.querySelector('.d').getBoundingClientRect();
    return { stacked: n.bottom <= d.top + 1, text: f.shadowRoot.querySelector('.n').textContent };
  });
  assert(geo.stacked, 'stacked');
  eq(geo.text, '1mol H2', 'numerator text');
  await page.screenshot({ path: join(out, 'latex-fractions.png') });
  // Edit: caret after the last fraction, type, then Backspace removes text and then the whole fraction.
  const tb = await page.locator('.g-text').boundingBox();
  await page.mouse.dblclick(tb.x + 20, tb.y + tb.height / 2);
  await page.waitForSelector('.g-text.editing');
  await page.keyboard.press(`${MOD}+End`);
  await page.keyboard.type(' = 72g');
  let p = (await elements())[0].doc.paragraphs[0].runs;
  eq(p[p.length - 1].text.endsWith(' = 72g') && !p[p.length - 1].marks.frac, true, 'typed text is plain');
  for (let i = 0; i < 7; i++) await page.keyboard.press('Backspace');
  await page.keyboard.press('Escape');
  eq(await page.locator('.g-text .m-frac').count(), 2, 'backspace deletes a fraction as one piece');
  // Copy as text writes fractions out.
  await page.mouse.click(tb.x + 20, tb.y + tb.height / 2);
  await page.keyboard.press(`${MOD}+C`);
  const clip = await readClipboard();
  assert(clip['text/plain'].includes('(1mol H2)/(2.016g H2)'), `plain copy (${clip['text/plain']})`);
  // Survives reload and exports with the bars.
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForSelector('.g-text .m-frac');
  await page.keyboard.press(`${MOD}+Shift+E`);
  await page.waitForSelector('.g-export-preview canvas');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('text=Download PNG')]);
  await (await import('node:fs/promises')).copyFile(await download.path(), join(out, 'latex-fractions-export.png'));
});

await test('fractions are editable: click one to change its top and bottom, or insert a new one', async () => {
  const latex = '\\[\n8g\\ H_2\n\\times\\frac{1mol\\ H_2}{2.016g\\ H_2}\n\\times\\frac{2mol\\ H_2O}{2mol\\ H_2}\n\\]';
  await setClipboard('', latex);
  await page.keyboard.press(`${MOD}+V`);
  await page.waitForSelector('.g-text .m-frac');
  await page.keyboard.press('Escape');
  const runs = async () => (await elements())[0].doc.paragraphs[0].runs;
  const fracs = async () => (await runs()).filter((r) => r.marks.frac).map((r) => [r.marks.frac.n.map((x) => x.text).join(''), r.marks.frac.d.map((x) => x.text).join('')]);
  // Double-click the first fraction: its editor opens with the current top and bottom.
  let f = await page.locator('.g-text .m-frac').first().boundingBox();
  await page.mouse.dblclick(f.x + f.width / 2, f.y + 6);
  await page.waitForSelector('.g-frac-edit');
  eq(await page.inputValue('.g-frac-edit [aria-label="Top of the fraction"]'), '1mol H2', 'top shown');
  eq(await page.inputValue('.g-frac-edit [aria-label="Bottom of the fraction"]'), '2.016g H2', 'bottom shown');
  await page.keyboard.press(`${MOD}+A`);
  await page.keyboard.type('3mol H2');
  eq((await fracs())[0], ['3mol H2', '2.016g H2'], 'live update');
  eq((await runs()).find((r) => r.marks.frac).marks.frac.n.find((r) => r.text === '2').marks.va, 'sub', 'H2 → H₂');
  await page.keyboard.press('Tab');
  await page.keyboard.press(`${MOD}+A`);
  await page.keyboard.type('4.032g H_2');
  await page.screenshot({ path: join(out, 'fraction-editor.png') });
  await page.keyboard.press('Enter');
  eq(await page.locator('.g-frac-edit').count(), 0, 'closed');
  eq((await fracs())[0], ['3mol H2', '4.032g H2'], 'saved');
  // Still editing the text box: typing goes right after the fraction.
  await page.keyboard.type('!');
  assert((await runs()).some((r) => r.text.startsWith('!') && !r.marks.frac), 'caret after the fraction');
  await page.keyboard.press('Backspace');
  // Click the second fraction while editing; Escape puts it back.
  f = await page.locator('.g-text .m-frac').nth(1).boundingBox();
  await page.mouse.click(f.x + f.width / 2, f.y + f.height - 6);
  await page.waitForSelector('.g-frac-edit');
  await page.keyboard.type('zzz');
  await page.keyboard.press('Escape');
  eq((await fracs())[1], ['2mol H2O', '2mol H2'], 'escape reverts');
  eq((await state()).editingId !== null, true, 'still editing text');
  // Insert a brand new fraction from the toolbar.
  await page.keyboard.press(`${MOD}+End`);
  await page.keyboard.type(' = ');
  await page.click('.g-texttb [aria-label="Fraction"]');
  await page.waitForSelector('.g-frac-edit');
  await page.keyboard.type('a+b');
  await page.keyboard.press('Enter');
  await page.keyboard.type('c');
  await page.keyboard.press('Enter');
  eq((await fracs())[2], ['a+b', 'c'], 'new fraction');
  // Undo brings the old numerator back.
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${MOD}+Z`);
  eq((await page.locator('.g-text .m-frac').count()) >= 2, true, 'undo works');
});

await test('paper backgrounds: pick from the menu, saved with the board', async () => {
  await page.click('.g-menu-btn');
  for (const [name, paper] of [['Lined', 'lined'], ['Graph', 'graph'], ['Cornell', 'cornell']]) {
    await page.click(`.g-menu [aria-label="${name} paper"]`);
    eq(await page.getAttribute('.g-grid', 'data-paper'), paper, `${name} paper shown`);
  }
  eq(await page.locator('.g-cornell-v').count(), 1, 'Cornell cue column');
  await page.mouse.click(700, 300);
  await page.keyboard.type('Krebs cycle');
  await page.keyboard.press('Escape');
  await page.screenshot({ path: join(out, 'paper-cornell.png') });
  await page.waitForTimeout(1200);
  await page.reload();
  await page.waitForSelector('.g-canvas');
  eq((await state()).paper, 'cornell', 'paper saved');
  await page.click('.g-menu-btn');
  await page.click('.g-menu [aria-label="Graph paper"]');
  await page.screenshot({ path: join(out, 'paper-graph.png') });
  await page.click('.g-menu [aria-label="Blank paper"]');
  eq(await page.locator('.g-grid').count(), 0, 'blank paper');
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${MOD}+'`);
  eq(await page.getAttribute('.g-grid', 'data-paper'), 'graph', 'shortcut brings the last paper back');
});

await test('groups: Ctrl+G groups, a click picks up the whole group, copies get their own group', async () => {
  await page.keyboard.press('r');
  await page.mouse.move(300, 300); await page.mouse.down(); await page.mouse.move(380, 360, { steps: 4 }); await page.mouse.up();
  await page.keyboard.press('o');
  await page.mouse.move(450, 300); await page.mouse.down(); await page.mouse.move(520, 360, { steps: 4 }); await page.mouse.up();
  await page.keyboard.press('1');
  await page.keyboard.press(`${MOD}+A`);
  await page.keyboard.press(`${MOD}+G`);
  const els = await elements();
  assert(els[0].groupId && els[0].groupId === els[1].groupId, 'same group');
  await page.mouse.click(800, 600);
  eq((await state()).selectedIds.length, 0, 'deselected');
  await page.mouse.click(300, 330);
  eq((await state()).selectedIds.length, 2, 'click selects the whole group');
  await page.mouse.move(300, 330); await page.mouse.down(); await page.mouse.move(340, 370, { steps: 5 }); await page.mouse.up();
  const moved = await elements();
  eq([moved[0].x - els[0].x, moved[1].x - els[1].x], [40, 40], 'group moves together');
  await page.keyboard.press(`${MOD}+D`);
  const all = await elements();
  eq(all.length, 4, 'duplicated');
  assert(all[2].groupId && all[2].groupId === all[3].groupId && all[2].groupId !== all[0].groupId, 'copy is its own group');
  // Right-click offers Ungroup.
  await page.mouse.click(800, 600);
  await page.mouse.click(340, 370, { button: 'right' });
  const items = await page.$$eval('.g-cmenu [role=menuitem]', (els) => els.map((e) => e.textContent));
  assert(items.some((t) => t.startsWith('Ungroup')), `menu has Ungroup (${items})`);
  await page.click('.g-cmenu [role=menuitem]:has-text("Ungroup")');
  assert(!(await elements())[0].groupId, 'ungrouped');
  await page.mouse.click(800, 600);
  await page.mouse.click(340, 370);
  eq((await state()).selectedIds.length, 1, 'now selects just one');
});

await test('multiple boards: create, switch, rename, delete, and upgrade from one board', async () => {
  await page.mouse.click(400, 300);
  await page.keyboard.type('Biology');
  await page.keyboard.press('Escape');
  await page.fill('.g-title', 'Bio notes');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.click('.g-boards-btn');
  await page.click('.g-boards >> text=New board');
  eq((await elements()).length, 0, 'new board is empty');
  const dated = (await state()).title;
  assert(/^Notes \S+ \S+$/.test(dated), `new board is named by date, got ${dated}`);
  await page.mouse.click(400, 300);
  await page.keyboard.type('Chemistry');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.click('.g-boards-btn');
  const names = await page.$$eval('.g-board-name', (els) => els.map((e) => e.textContent));
  eq(names, [dated, 'Bio notes'], 'both boards listed, newest first');
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(out, 'boards.png') });
  await page.click('.g-board-open:has-text("Bio notes")');
  eq(await page.locator('.g-boards').count(), 0, 'list closes');
  eq((await state()).title, 'Bio notes', 'switched');
  eq(show((await elements())[0].doc), ['Biology'], 'its content came back');
  // Rename the other board from the list.
  await page.click('.g-boards-btn');
  await page.hover(`.g-board-row:has-text("${dated}")`);
  await page.click(`[aria-label="Rename ${dated}"]`);
  await page.fill('.g-board-name-input', 'Chem');
  await page.keyboard.press('Enter');
  eq(await page.$$eval('.g-board-name', (els) => els.map((e) => e.textContent).sort()), ['Bio notes', 'Chem'], 'renamed');
  // Everything survives a reload.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForSelector('.g-canvas');
  eq((await state()).title, 'Bio notes', 'reopens the last board');
  await page.keyboard.press('Alt+B');
  await page.click('.g-board-open:has-text("Chem")');
  eq(show((await elements())[0].doc), ['Chemistry'], 'renamed board kept its content');
  // Deleting the open board asks first, then opens another.
  await page.click('.g-boards-btn');
  await page.hover('.g-board-row:has-text("Chem")');
  await page.click('[aria-label="Delete Chem"]');
  await page.click('.g-board-row.confirm .g-danger-btn');
  eq((await state()).title, 'Bio notes', 'moved to the remaining board');
  eq(await page.$$eval('.g-board-name', (els) => els.map((e) => e.textContent)), ['Bio notes'], 'one board left');
  eq(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('glyph:board:')).length), 1, 'storage cleaned up');
  // A save from before boards existed becomes the first board.
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('glyph:project:v1', JSON.stringify({ type: 'glyph', version: 1, title: 'Old work', elements: [], appState: { viewport: { x: 0, y: 0, zoom: 1 }, grid: true, theme: 'light' } }));
  });
  await page.reload();
  await page.waitForSelector('.g-canvas');
  eq((await state()).title, 'Old work', 'old save opened');
  eq(await page.evaluate(() => localStorage.getItem('glyph:project:v1')), null, 'moved into the board list');
});

await test('eraser removes what it touches', async () => {
  await page.keyboard.press('l');
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await page.mouse.move(500, 300, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.press('e');
  await page.mouse.move(400, 250);
  await page.mouse.down();
  await page.mouse.move(400, 350, { steps: 6 });
  await page.mouse.up();
  eq((await elements()).length, 0, 'erased');
});

await test('export project JSON and import it back without losing formatting', async () => {
  await setClipboard(GOOGLE_DOCS, 'x');
  await page.keyboard.press(`${MOD}+V`);
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press(`${MOD}+S`)]);
  const path = await download.path();
  const json = JSON.parse(await (await import('node:fs/promises')).readFile(path, 'utf8'));
  eq(json.type, 'glyph', 'format');
  eq(show(json.elements[0].doc), SULFATE, 'saved structurally');
  // Clear, then import via the file chooser.
  await page.keyboard.press(`${MOD}+A`);
  await page.keyboard.press('Delete');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press(`${MOD}+O`)]);
  await chooser.setFiles(path);
  await page.waitForFunction(() => window.__glyph.getState().elements.length === 1);
  eq(show((await elements())[0].doc), SULFATE, 'imported');
});

await test('backup: after a week of work a reminder offers to back up every board, and the file restores them all', async () => {
  // Two boards with real work on them.
  await page.mouse.click(400, 300);
  await page.keyboard.type('Biology');
  await page.keyboard.press('Escape');
  await page.fill('.g-title', 'Bio');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 24; i++) await drawRect(page, 80 + (i % 12) * 55, 450 + Math.floor(i / 12) * 60, 115 + (i % 12) * 55, 490 + Math.floor(i / 12) * 60);
  await page.keyboard.press('Alt+N');
  await page.mouse.click(400, 300);
  await page.keyboard.type('Chemistry');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  eq(await page.locator('.g-backup').count(), 0, 'no reminder for a brand-new student');
  // Pretend Glypha was first used 10 days ago.
  await page.evaluate(() => localStorage.setItem('glyph:backup:v1', JSON.stringify({ firstSeen: Date.now() - 10 * 864e5 })));
  await page.reload();
  await page.waitForSelector('.g-canvas');
  await page.waitForSelector('.g-backup', { timeout: 5000 });
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('.g-backup button:has-text("Back up all boards")')]);
  eq(await page.locator('.g-backup').count(), 0, 'reminder goes away');
  const path = await download.path();
  const json = JSON.parse(await (await import('node:fs/promises')).readFile(path, 'utf8'));
  eq(json.type, 'glypha-backup', 'backup format');
  eq(json.boards.map((b) => b.title).sort(), ['Bio', (await state()).title].sort(), 'both boards in the file');
  await page.reload();
  await page.waitForSelector('.g-canvas');
  await page.waitForTimeout(400);
  eq(await page.locator('.g-backup').count(), 0, 'no reminder right after backing up');
  // Restore: both boards come back as new boards.
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press(`${MOD}+O`)]);
  await chooser.setFiles(path);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('glyph:boards:v1')).boards.length === 4, null, { timeout: 5000 });
  const titles = await page.evaluate(() => JSON.parse(localStorage.getItem('glyph:boards:v1')).boards.map((b) => b.title));
  eq(titles.filter((t) => t === 'Bio').length, 2, 'Bio restored alongside the original');
});

await test('PNG export renders text and shapes', async () => {
  await setClipboard(GOOGLE_DOCS, 'x');
  await page.keyboard.press(`${MOD}+V`);
  await page.keyboard.press('r');
  await page.mouse.move(100, 500);
  await page.mouse.down();
  await page.mouse.move(300, 600, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.press('Escape'); // export everything, not just the new rectangle
  await page.keyboard.press(`${MOD}+Shift+E`);
  await page.waitForSelector('.g-export-preview canvas');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('text=Download PNG')]);
  const buf = await (await import('node:fs/promises')).readFile(await download.path());
  assert(buf.subarray(1, 4).toString() === 'PNG', 'is a PNG');
  const { width, height } = { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  assert(width > 400 && height > 200, `reasonable size ${width}x${height}`);
  await (await import('node:fs/promises')).writeFile(join(out, 'export.png'), buf);
});

await test('PDF export: A4 pages with the paper, long boards continue onto more pages', async () => {
  await page.evaluate(() => window.__glyph.setState({ grid: true, paper: 'lined' }));
  await setClipboard(GOOGLE_DOCS, 'x');
  await page.keyboard.press(`${MOD}+V`);
  await page.keyboard.press('r');
  await page.mouse.move(100, 500); await page.mouse.down(); await page.mouse.move(300, 600, { steps: 3 }); await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${MOD}+Shift+E`);
  await page.click('.g-modal [role=radio]:has-text("PDF")');
  assert(await page.isChecked('.g-modal .g-check:has-text("Include paper") input'), 'lined paper included by default');
  eq(await page.locator('.g-modal button:has-text("Copy")').count(), 0, 'no copy for PDF');
  const fs = await import('node:fs/promises');
  const grab = async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('text=Download PDF')]);
    eq(download.suggestedFilename().endsWith('.pdf'), true, 'pdf name');
    return (await fs.readFile(await download.path())).toString('latin1');
  };
  const pdf = await grab();
  assert(pdf.startsWith('%PDF-1.4') && pdf.trimEnd().endsWith('%%EOF'), 'is a PDF');
  assert(pdf.includes('/MediaBox [0 0 595.28 841.89]'), 'A4 page');
  await fs.writeFile(join(out, 'export.pdf'), pdf, 'latin1');
  // A board taller than a page spills onto a second page.
  await page.evaluate(() => {
    const s = window.__glyph.getState();
    const far = { ...s.elements.find((e) => e.type === 'rectangle'), id: 'far', y: 3000 };
    window.__glyph.setState({ elements: [...s.elements, far] });
  });
  await page.keyboard.press(`${MOD}+Shift+E`);
  await page.click('.g-modal [role=radio]:has-text("PDF")');
  const long = await grab();
  assert(/\/Count ([2-9]|\d\d)/.test(long), `several pages (${/\/Count \d+/.exec(long)})`);
});

await test('about and privacy pages open from the menu', async () => {
  await page.click('button[aria-label="Menu"]');
  const [about] = await Promise.all([context.waitForEvent('page'), page.click('.g-menu-item:has-text("About and privacy")')]);
  await about.waitForLoadState();
  assert((await about.textContent('h1')).includes('endless page'), 'about page');
  await about.click('a:has-text("Read the privacy policy")');
  await about.waitForSelector('h1:has-text("Privacy policy")');
  await about.close();
});

await test('if the app breaks, a crash screen says boards are safe and offers a backup', async () => {
  await page.mouse.click(400, 300);
  await page.keyboard.type('Keep me');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500); // autosave
  // Break rendering on purpose with an element the app can't draw.
  const before = errors.length;
  await page.evaluate(() => window.__glyph.setState({ elements: [{ type: 'text', id: 'x', x: 0, y: 0, width: 10, height: 10, doc: null }] }));
  await page.waitForSelector('.g-crash');
  assert((await page.textContent('.g-crash')).includes('Your boards are safe'), 'reassures');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('.g-crash button:has-text("Download a backup")')]);
  const backup = JSON.parse(await (await import('node:fs/promises')).readFile(await download.path(), 'utf8'));
  assert(JSON.stringify(backup.boards).includes('Keep me'), 'backup holds the saved board');
  // Errors from the deliberate crash aren't failures (earlier tests' errors are kept).
  errors.splice(before);
});

await test('dark mode toggles and text stays readable', async () => {
  await setClipboard(GOOGLE_DOCS, 'x');
  await page.keyboard.press(`${MOD}+V`);
  // The theme switch is always visible in the top right.
  assert(await page.isVisible('.g-topbar.right button[aria-label="Dark mode"]'), 'theme switch visible');
  await page.click('.g-topbar.right button[aria-label="Dark mode"]');
  await page.waitForTimeout(400);
  const colors = await page.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, text: getComputedStyle(document.querySelector('.g-text')).color }));
  eq(colors.bg, 'rgb(19, 19, 22)', 'dark background');
  eq(colors.text, 'rgb(230, 230, 234)', 'light ink');
  // Every surface switches together: panels and canvas never disagree mid-switch.
  const panel = await page.evaluate(() => getComputedStyle(document.querySelector('.g-dock')).backgroundColor);
  assert(panel.includes('28, 28, 33'), `dark toolbar (${panel})`);
  await page.waitForFunction(() => !document.documentElement.classList.contains('theme-switching'), null, { timeout: 2000 });
  await page.screenshot({ path: join(out, 'dark.png') });
});

await test('many objects: panning stays responsive', async () => {
  await page.evaluate(() => {
    const els = [];
    for (let i = 0; i < 2000; i++) {
      els.push({ id: 'r' + i, type: 'rectangle', x: (i % 50) * 90, y: Math.floor(i / 50) * 70, width: 70, height: 50, angle: 0, opacity: 1, strokeColor: 'ink', fillColor: 'blue', fillStyle: 'tint', strokeWidth: 2, strokeStyle: 'solid', roundness: 'round' });
    }
    window.__glyph.setState({ elements: els });
  });
  const ms = await page.evaluate(async () => {
    const t0 = performance.now();
    for (let i = 0; i < 60; i++) {
      const v = window.__glyph.getState().viewport;
      window.__glyph.setState({ viewport: { ...v, x: v.x - 15, y: v.y - 10 } });
      await new Promise((r) => requestAnimationFrame(r));
    }
    return (performance.now() - t0) / 60;
  });
  const rendered = await page.evaluate(() => document.querySelectorAll('.g-el').length);
  assert(rendered < 2000, `culling limits DOM nodes (${rendered} of 2000)`);
  assert(ms < 40, `average frame ${ms.toFixed(1)}ms`);
  console.log(`      (avg ${ms.toFixed(1)}ms per pan frame, ${rendered} nodes rendered)`);
});

// ---------------------------------------------------------------------------
// Live collaboration (two browsers in one room through the dev server's relay)
// ---------------------------------------------------------------------------

/** A second person, in their own browser profile. */
async function secondPerson(hash) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL.slice(0, -1) });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`[B] ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`[B] ${m.text()}`));
  await p.goto(APP + (hash ?? ''));
  await p.waitForSelector('.g-canvas');
  return { ctx, p };
}

async function startLive(pg) {
  await pg.click('.g-share-btn');
  await pg.click('.g-modal button:has-text("Start live session")');
  await pg.waitForSelector('.g-share-status.connected', { timeout: 5000 });
  return (await pg.textContent('.g-code')).trim();
}

async function drawRect(pg, x1, y1, x2, y2) {
  await pg.click('.g-dock [data-tool=rectangle]');
  await pg.mouse.move(x1, y1);
  await pg.mouse.down();
  await pg.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 4 });
  await pg.mouse.move(x2, y2, { steps: 4 });
  await pg.mouse.up();
}

await test('live: invite link joins, edits sync both ways, cursors show the tool', async () => {
  // Host: some content, then go live.
  await drawRect(page, 300, 300, 460, 400);
  const code = await startLive(page);
  assert(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code), `code looks right (${code})`);
  const link = await page.inputValue('.g-modal input[aria-label="Invite link"]');
  assert(link.endsWith(`#join=${code}`), `invite link (${link})`);
  await page.click('.g-modal button[aria-label="Close"]');

  // Guest opens the invite link and joins.
  const { ctx, p: guest } = await secondPerson(link.slice(link.indexOf('#')));
  try {
    await guest.waitForSelector('.g-modal >> text=You’ve been invited');
    await guest.fill('.g-modal input.g-input:not(.g-code-input)', 'Sam');
    await guest.press('.g-modal input.g-input:not(.g-code-input)', 'Tab');
    await guest.click('.g-modal button[type=submit]');
    await guest.waitForFunction(() => window.__glyph.getState().elements.length === 1, null, { timeout: 5000 });
    assert(!(await guest.isVisible('.g-modal')), 'dialog closes after joining');
    eq((await guest.evaluate(() => window.__glyph.getState().title)), 'Untitled', 'board title comes along');

    // The host sees the guest: a face in the top bar and a cursor with their tool.
    await page.waitForSelector('.g-face', { timeout: 5000 });
    await guest.click('.g-dock [data-tool=draw]');
    await guest.mouse.move(500, 500);
    await guest.mouse.move(520, 510, { steps: 3 });
    await page.waitForSelector('.g-peer-cursor[data-peer="Sam"][data-tool="draw"]', { timeout: 5000 });

    // Guest draws; host gets the stroke. Host draws; guest gets the shape.
    await guest.mouse.down();
    for (let i = 0; i < 12; i++) await guest.mouse.move(520 + i * 12, 510 + Math.sin(i) * 20);
    await page.waitForFunction(() => window.__glyph.getState().elements.some((e) => e.type === 'draw'), null, { timeout: 5000 });
    // While Sam is still drawing, the host already sees the stroke growing.
    await guest.mouse.up();
    await drawRect(page, 700, 200, 820, 300);
    await guest.waitForFunction(() => window.__glyph.getState().elements.filter((e) => e.type === 'rectangle').length === 2, null, { timeout: 5000 });
    await page.mouse.move(760, 330);
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(out, 'live-host.png') });
    await guest.screenshot({ path: join(out, 'live-guest.png') });

    // Undo on the host only takes back the host's own rectangle, not Sam's ink.
    await page.keyboard.press('Escape');
    await page.keyboard.press(`${MOD}+Z`);
    await guest.waitForFunction(() => window.__glyph.getState().elements.filter((e) => e.type === 'rectangle').length === 1, null, { timeout: 5000 });
    const hostEls = await elements();
    assert(hostEls.some((e) => e.type === 'draw'), 'Sam’s stroke survives the host’s undo');

    // Both boards are the same.
    await page.waitForTimeout(300);
    const a = (await elements()).map((e) => e.id);
    const b = await guest.evaluate(() => window.__glyph.getState().elements.map((e) => e.id));
    eq(b, a, 'same elements in the same order');

    // Host ends the session: the guest keeps a private copy.
    await page.click('.g-share-btn');
    await page.click('.g-modal button:has-text("End session for everyone")');
    await guest.waitForSelector('.g-share-btn:not(.live)', { timeout: 5000 });
    const kept = await guest.evaluate(() => window.__glyph.getState().elements.length);
    eq(kept, a.length, 'guest keeps the board');
  } finally {
    await ctx.close();
  }
});

await test('live: a phone can follow a laptop, the invite has a QR code, and two people can’t follow each other', async () => {
  // Pretend this computer is on Wi-Fi at 192.168.1.6, so the invite link and QR code use that address.
  await page.route('**/__glypha/lan', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ addresses: ['192.168.1.6'], port: 5173, exposed: true }) }));
  const code = await startLive(page);
  const link = await page.inputValue('.g-modal input[aria-label="Invite link"]');
  eq(link, `http://192.168.1.6:5173/#join=${code}`, 'invite link uses the Wi-Fi address, not localhost');
  eq(await page.locator('.g-modal .g-qr').count(), 1, 'QR code shown');
  await page.click('.g-modal button[aria-label="Close"]');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const phone = await ctx.newPage();
    phone.on('pageerror', (e) => errors.push(`[phone] ${e.message}`));
    await phone.goto(APP + '#join=' + code);
    await phone.click('.g-modal button[type=submit]');
    await phone.waitForSelector('.g-share-btn.live', { timeout: 5000 });
    await phone.waitForSelector('.g-face', { timeout: 5000 });
    await page.waitForSelector('.g-face', { timeout: 5000 });
    // On a phone the face is tappable (the top bars used to overlap it).
    await phone.tap('.g-face');
    await phone.waitForSelector('.g-follow-banner');
    await page.evaluate(() => window.__glyph.setState({ viewport: { x: -1500, y: -900, zoom: 2.5 } }));
    const seen = (pg) =>
      pg.evaluate(() => {
        const v = window.__glyph.getState().viewport;
        const r = document.querySelector('.g-canvas').getBoundingClientRect();
        return { l: -v.x / v.zoom, t: -v.y / v.zoom, r: (r.width - v.x) / v.zoom, b: (r.height - v.y) / v.zoom };
      });
    // Wait for the phone to show the laptop's new view. (Waiting on the zoom alone raced: right
    // after Follow starts, the phone is already zoomed out to fit the laptop's previous view.)
    const a = await seen(page);
    await phone
      .waitForFunction(
        (a) => {
          const v = window.__glyph.getState().viewport;
          const r = document.querySelector('.g-canvas').getBoundingClientRect();
          const b = { l: -v.x / v.zoom, t: -v.y / v.zoom, r: (r.width - v.x) / v.zoom, b: (r.height - v.y) / v.zoom };
          return b.l <= a.l + 2 && b.r >= a.r - 2 && b.t <= a.t + 2 && b.b >= a.b - 2 && v.zoom < 1.2;
        },
        a,
        { timeout: 5000 },
      )
      .catch(() => {});
    const b = await seen(phone);
    assert(b.l <= a.l + 2 && b.r >= a.r - 2 && b.t <= a.t + 2 && b.b >= a.b - 2, `the phone sees everything the laptop sees (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);
    // The laptop can't follow the phone back while the phone follows it.
    await page.click('.g-face');
    await page.waitForTimeout(300);
    eq(await page.locator('.g-follow-banner').count(), 0, 'no mutual following');
  } finally {
    await ctx.close();
  }
});

await test('live: a wrong code says so and opens nothing', async () => {
  await page.click('.g-share-btn');
  await page.fill('.g-modal .g-code-input', 'ZZZZ-ZZZZ');
  await page.click('.g-modal button[type=submit]');
  await page.waitForSelector('.g-share-error', { timeout: 5000 });
  const msg = await page.textContent('.g-share-error');
  assert(msg.includes('No live board uses ZZZZ-ZZZZ'), msg);
  const boards = await page.evaluate(() => JSON.parse(localStorage.getItem('glyph:boards:v1')).boards.length);
  eq(boards, 1, 'no board created');
});

await test('live: someone typing in a box keeps others out of it, refresh rejoins', async () => {
  const code = await startLive(page);
  await page.click('.g-modal button[aria-label="Close"]');
  const { ctx, p: guest } = await secondPerson();
  try {
    await guest.click('.g-share-btn');
    await guest.fill('.g-modal .g-code-input', code.toLowerCase());
    await guest.click('.g-modal button[type=submit]');
    await page.waitForSelector('.g-face', { timeout: 5000 });
    // Host types a note.
    await page.mouse.click(400, 400);
    await page.keyboard.type('H2O notes');
    await guest.waitForFunction(() => window.__glyph.getState().elements.some((e) => e.type === 'text' && JSON.stringify(e.doc).includes('H2O notes')), null, { timeout: 5000 });
    await guest.waitForSelector('.g-peer-sel.typing', { timeout: 5000 });
    // The guest can't start typing in the same box.
    const box = await guest.evaluate(() => window.__glyph.getState().elements.find((e) => e.type === 'text').id);
    await guest.evaluate((id) => {
      const el = document.querySelector(`[data-id="${id}"]`) ?? document.querySelector('.g-text');
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: r.left + 5, clientY: r.top + 5 }));
    }, box);
    await guest.waitForTimeout(200);
    eq(await guest.evaluate(() => window.__glyph.getState().editingId), null, 'guest is kept out of the box being typed in');
    await page.keyboard.press('Escape');

    // Follow: the guest clicks the host's face and their view tracks the host's.
    await guest.click('.g-face');
    await guest.waitForSelector('.g-follow-banner');
    await page.evaluate(() => window.__glyph.setState({ viewport: { x: -2000, y: -1500, zoom: 2 } }));
    // The guest's window is smaller, so it zooms out a little to show the host's whole view.
    await guest.waitForFunction(() => window.__glyph.getState().viewport.zoom > 1.5, null, { timeout: 5000 });
    const centres = await Promise.all(
      [page, guest].map((pg) =>
        pg.evaluate(() => {
          const v = window.__glyph.getState().viewport;
          return [Math.round((innerWidth / 2 - v.x) / v.zoom), Math.round((innerHeight / 2 - v.y) / v.zoom)];
        }),
      ),
    );
    assert(Math.abs(centres[0][0] - centres[1][0]) <= 2 && Math.abs(centres[0][1] - centres[1][1]) <= 2, `same view centre (${centres})`);
    await guest.keyboard.press('Escape');
    await guest.waitForSelector('.g-follow-banner', { state: 'detached' });

    // Guest refreshes: still on the live board, with everything.
    await guest.reload();
    await guest.waitForSelector('.g-share-btn.live', { timeout: 5000 });
    await guest.waitForFunction(() => window.__glyph.getState().elements.some((e) => e.type === 'text'), null, { timeout: 5000 });
    await page.waitForSelector('.g-face', { timeout: 5000 });
  } finally {
    await ctx.close();
  }
});

await browser.close();
server.kill();
console.log(`\n${passed} passed, ${failures.length} failed`);
if (errors.length) console.log('Page errors:\n  ' + errors.join('\n  '));
process.exit(failures.length || errors.length ? 1 : 0);
