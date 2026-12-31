// UI scenarios in headless Chromium with a fake Tauri that keeps files in memory, under the same content policy as the app.
// NODE_PATH=$(npm root -g) node tests/ui/run.mjs [screenshot folder] · ONLY=<part of a name> runs one scenario.
// IMAGE=docs/images/screenshot.jpg remakes the image of the README instead.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('../../src/', import.meta.url), shots = process.argv[2];
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png' };
const csp = JSON.parse(await readFile(new URL('../../src-tauri/tauri.conf.json', import.meta.url))).app.security.csp;
const server = createServer(async (q, r) => {
  const f = q.url === '/' ? 'index.html' : q.url.slice(1);
  try { const body = await readFile(new URL(f.startsWith('fixtures/') ? `../tests/${f}` : f, root)); r.writeHead(200, { 'content-type': types[f.split('.').pop()] ?? 'text/plain', 'content-security-policy': csp }); r.end(body); } catch { r.writeHead(404); r.end(); }
}).listen(0);
const url = `http://localhost:${server.address().port}/`;

/** Runs in the page. window.fake = { saved: path → text or size of the PNG, opened, open and save: answers of the next dialogs }. C:\\art holds tests/fixtures. */
function fakeTauri() {
  const fake = window.fake = { saved: {}, open: null, save: null, opened: '' }, real = window.fetch;
  window.fetch = async (u, o) => (String(u).startsWith('https://api.github.com/') ? new Response(JSON.stringify({ tag_name: 'v9.1.0' })) : real(u, o));
  const cmd = {
    async load_image({ path }) {
      const bmp = await createImageBitmap(await (await real(`/fixtures/${path.split('\\').pop()}`)).blob(), { premultiplyAlpha: 'none' });
      const x = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d'); x.drawImage(bmp, 0, 0);
      const out = new Uint8Array(8 + bmp.width * bmp.height * 4), v = new DataView(out.buffer);
      v.setUint32(0, bmp.width, true); v.setUint32(4, bmp.height, true); out.set(x.getImageData(0, 0, bmp.width, bmp.height).data, 8);
      return out.buffer;
    },
    save_png: (body, o) => { fake.saved[decodeURIComponent(o.headers['x-path'])] = body.length; }, file_exists: ({ path }) => path in fake.saved,
    write_text: ({ path, text }) => { fake.saved[path] = text; }, read_text: ({ path }) => fake.saved[path], open_url: ({ url: u }) => { fake.opened = u; },
  };
  window.__TAURI__ = {
    core: { invoke: async (c, a, o) => cmd[c](a ?? {}, o) }, app: { getVersion: async () => '0.3.0' },
    dialog: { open: async () => fake.open, save: async () => fake.save }, webview: { getCurrentWebview: () => ({ onDragDropEvent: () => {} }) },
  };
}

const browser = await chromium.launch();
const helpers = (p) => ({
  p, shot: (n) => shots && p.screenshot({ path: `${shots}/${n}.png` }), until: (fn) => p.waitForFunction(fn),
  async add(...names) { await p.evaluate((x) => { window.fake.open = x; }, names.map((n) => `C:\\art\\${n}.png`)); await p.click('#btnOpen'); await p.waitForFunction((n) => document.querySelectorAll('.img-item').length === n && document.querySelector('.group') && !window.__hg.S.busy, names.length); },
  async paint(hex, i = 0) { await p.locator('.target').nth(i).click(); await p.fill('#pkHex', hex); await p.waitForSelector('.group.changed'); },
});
const scenarios = {
  async 'a color changes in two images, is saved as a palette and exported'({ p, add, paint, until, shot }) {
    await add('bomb', 'bolt'); assert.match(await p.textContent('#stLeft'), /^2 images · [\d,]+ unique colors · \d+ groups$/); assert.equal(await p.locator('#btnNewGroup').isVisible(), false);
    await paint('#D6283A'); await shot('picker'); await p.keyboard.press('Escape'); assert.match(await p.textContent('#stLeft'), /1 changed$/);
    await p.evaluate(() => { window.fake.save = window.fake.open = 'C:\\art\\red.json'; }); await p.click('#btnSavePreset'); await until(() => 'C:\\art\\red.json' in window.fake.saved);
    await p.click('#btnResetAll'); await until(() => !document.querySelector('.group.changed')); await p.click('#btnLoadPreset'); await p.waitForSelector('.group.changed');
    for (const name of ['bomb_recolor.png', 'bomb_recolor_2.png']) { await p.click('#btnExport'); await p.click('#exGo'); await p.waitForFunction((n) => `C:\\art\\${n}` in window.fake.saved && !window.__hg.S.busy, name); }
    await p.keyboard.press('Control+z'); await until(() => !document.querySelector('.group.changed'));
  },
  async 'texture mode works in its worker'({ p, add, paint, until, shot }) {
    await add('emerald'); await p.click('[data-mode=texture]'); await until(() => /texture mode/.test(document.getElementById('stLeft').textContent)); await paint('#3060FF'); await p.keyboard.press('Escape');
    await p.click('#btnNewGroup'); assert.match(await p.textContent('#toolHint'), /becomes its own group/); await shot('texture');
  },
  async 'settings: language, color, new version'({ p, add, paint, until, shot }) {
    await add('bomb'); await p.waitForSelector('#btnUpdate:not([hidden])'); await paint('#D6283A'); await p.keyboard.press('Escape');
    await p.click('#btnSettings'); await p.click('.base-color[title=teal]'); await shot('settings'); await p.selectOption('.base select', 'es'); await p.keyboard.press('Escape');
    assert.equal(await p.textContent('#btnOpen'), 'Añadir imágenes'); assert.match(await p.textContent('#stLeft'), /^1 imagen · .* distintos · \d+ grupos · 1 cambiado$/); assert.equal(await p.locator('.group.changed').count(), 1);
    await p.click('[data-mode=texture]'); await until(() => /modo textura/.test(document.getElementById('stLeft').textContent)); await p.click('#btnPick'); await shot('spanish');
    for (const width of [1360, 960]) { await p.setViewportSize({ width, height: 700 }); assert.ok(await p.evaluate(() => document.querySelector('.toolbar').scrollWidth <= innerWidth), `toolbar at ${width}`); } await shot('narrow');
    await p.click('#btnExport'); await shot('export-es'); await p.click('#exCancel'); await p.click('#btnUpdate'); await p.click('.base-main');
    await until(() => window.fake.opened === 'https://github.com/alejandrodeveloper7/HueGroups/releases/latest');
    await p.reload(); assert.equal(await p.textContent('#dropOverlay'), 'Suelta para añadir las imágenes'); await shot('empty-es');
  },
};
if (process.env.IMAGE) {
  for (const name of Object.keys(scenarios)) delete scenarios[name];
  scenarios['image of the README'] = async ({ p, add, paint }) => { await add('bomb'); await paint('#D6283A'); await p.evaluate(() => { document.getElementById('btnUpdate').hidden = true; }); await p.mouse.move(500, 800); await p.waitForTimeout(400); await p.screenshot({ path: process.env.IMAGE, ...(process.env.IMAGE.endsWith('.jpg') && { quality: 92 }) }); };
}

let failed = 0;
await Promise.all(Object.entries(scenarios).filter(([n]) => n.includes(process.env.ONLY ?? '')).map(async ([name, run]) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: process.env.IMAGE ? 2 : 1, locale: 'en-US' }), p = await ctx.newPage(), errors = [];
  p.setDefaultTimeout(15000); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  try {
    await p.addInitScript(fakeTauri); await p.goto(url); await p.waitForSelector('#empty h2');
    await run(helpers(p)); assert.deepEqual(errors, []);
    console.log('ok   ', name);
  } catch (e) { failed++; console.log('FAIL ', name, '\n', e.message, errors); if (shots) await p.screenshot({ path: `${shots}/FAIL-${failed}.png` }); }
  await ctx.close();
}));
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
