// Texture mode tests (src/texture.js). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as E from '../src/engine.js';
import * as TX from '../src/texture.js';
import { decodePng } from './helpers/png.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const load = (n) => decodePng(here('./fixtures/' + n));
const model = (imgs, grouping = 50) => {
  const ans = imgs.map((im) => TX.analyzeTexture(im.data, im.w, im.h));
  const cl = TX.clusterTextures(ans), table = TX.groupClusters(cl, grouping);
  return { ans, cl, table, M: TX.buildTextureModel(ans, cl, table) };
};

// Two noisy materials whose pixel colors overlap (like denim vs a gray shirt):
// left half slightly blue gray, right half neutral gray, heavy per-pixel noise.
function noisyPair(w = 160, h = 120, seed = 7) {
  let s = seed; const r = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // shading + brightness noise + independent color noise per channel, like real fabric
    const o = 4 * (y * w + x), n = (r() - 0.5) * 50, shade = 25 * Math.sin(x / 9) * Math.cos(y / 11);
    const base = x < w / 2 ? [62, 72, 92] : [80, 78, 76];
    for (let c = 0; c < 3; c++) d[o + c] = base[c] + n + shade + (r() - 0.5) * 44;
    d[o + 3] = 255;
  }
  return { w, h, data: d };
}
const hueDeg = (lab) => ((Math.atan2(lab[2], lab[1]) * 180) / Math.PI + 360) % 360;

test('texture mode separates two noisy materials that color mode merges', () => {
  const im = noisyPair();
  // how well a per-pixel labelling splits the image into its two halves (0.5 = not at all)
  const purity = (labelAt, W, H) => {
    const cnt = new Map();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (Math.abs(x - W / 2) < 6) continue; const k = `${labelAt(x, y)}|${x < W / 2}`; cnt.set(k, (cnt.get(k) || 0) + 1); }
    const byLabel = new Map(); for (const [k, c] of cnt) { const l = k.split('|')[0]; byLabel.set(l, Math.max(byLabel.get(l) || 0, c)); }
    let best = 0, tot = 0; for (const v of byLabel.values()) best += v; for (const c of cnt.values()) tot += c; return best / tot;
  };
  const pal = new E.Palette(), idx = pal.addImage(im.data); pal.finalize();
  const cg = E.groupColors(pal, 'illustration', 50);
  const colorPurity = purity((x, y) => cg.assign.g1[idx[y * im.w + x]], im.w, im.h);
  assert.ok(colorPurity < 0.8, `color mode should not split the halves (purity ${colorPurity})`);
  const { M } = model([im]);
  assert.ok(M.groups.length >= 2, `texture groups: ${M.groups.length}`);
  const a = M.assigns[0], left = a.g1[60 * a.W + 20], right = a.g1[60 * a.W + 140];
  assert.notEqual(left, right);
  // most of each half belongs to its side's group, far better than color mode
  const texPurity = purity((x, y) => a.g1[y * a.W + x], a.W, a.H);
  assert.ok(texPurity > 0.88 && texPurity > colorPurity + 0.15, `texture ${texPurity} vs color ${colorPurity}`);
});

test('recolor one material: it changes, the other stays exactly as it was', () => {
  const im = noisyPair(); const { M } = model([im]);
  const a = M.assigns[0], left = a.g1[60 * a.W + 20];
  const targets = M.groups.map(() => null); targets[left] = E.rgbToOklab(40, 160, 60);
  const out = TX.recolorTexture(im.data, im.w, im.h, a, M.groups, targets, { hueKeep: 0.5 });
  let green = 0, n = 0, same = 0, m = 0;
  for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) {
    const o = 4 * (y * im.w + x);
    if (x < im.w / 2 - 6) { n++; const h = hueDeg(E.rgbToOklab(out[o], out[o + 1], out[o + 2])); if (h > 110 && h < 170) green++; }
    if (x > im.w / 2 + 6) { m++; if (out[o] === im.data[o] && out[o + 1] === im.data[o + 1] && out[o + 2] === im.data[o + 2]) same++; }
    assert.equal(out[o + 3], im.data[o + 3]);
  }
  assert.ok(green / n > 0.8, `green ${green}/${n}`);
  assert.ok(same / m > 0.97, `unchanged ${same}/${m}`);
});

test('no targets -> output equals input', () => {
  const im = noisyPair(); const { M } = model([im]);
  const out = TX.recolorTexture(im.data, im.w, im.h, M.assigns[0], M.groups, M.groups.map(() => null));
  assert.deepEqual(out, im.data);
});

test('mergeTable and addClusterAt keep a consistent model', () => {
  const im = load('texture_clothes.png'); const { ans, cl, table, M } = model([im]);
  const n = M.groups.length;
  const merged = TX.buildTextureModel(ans, cl, TX.mergeTable(M.table, [0, 1]));
  assert.equal(merged.groups.length, n - 1);
  const add = TX.addClusterAt(cl, M.table, ans[0], 100, 100);
  const added = TX.buildTextureModel(ans, add.cl, add.table);
  assert.equal(added.groups.length, n + 1);
  for (const g of added.groups) assert.ok(g.strip.length === 24 || g.weight === 0);
  // the clicked spot belongs to some group, and shares add up
  assert.ok(TX.groupAt(added.assigns[0], 100, 100) >= 0);
  assert.ok(Math.abs(added.groups.reduce((s, g) => s + g.share, 0) - 1) < 1e-6);
  assert.ok(table.length === cl.counts.length);
});

test('textureMask is the group membership per work pixel', () => {
  const { M } = model([noisyPair()]); const a = M.assigns[0];
  const masks = M.groups.map((_, g) => TX.textureMask(a, g));
  for (let i = 0; i < a.g1.length; i += 7) { const s = masks.reduce((t, m) => t + m[i], 0); assert.ok(Math.abs(s - 1) < 1e-5); }
});

test('Split gives at least as many groups as Merge', () => {
  const ims = [load('texture_clothes.png'), load('texture_body.png')];
  const ans = ims.map((im) => TX.analyzeTexture(im.data, im.w, im.h)), cl = TX.clusterTextures(ans);
  const count = (g) => new Set(TX.groupClusters(cl, g)).size;
  assert.ok(count(0) >= count(50) && count(50) >= count(100));
});

// Golden snapshot on downscaled copies of the two realistic textures (zombie clothes + body).
const GOLDEN = here('./golden-texture.json');
test('texture grouping matches the golden snapshot', () => {
  const now = {};
  for (const set of [['texture_clothes.png'], ['texture_body.png'], ['texture_clothes.png', 'texture_body.png']]) {
    const { M } = model(set.map(load));
    now[set.join('+')] = M.groups.map((g) => `${E.labToHex(g.base)} ${(g.share * 100).toFixed(1)}`);
  }
  if (process.env.UPDATE_GOLDEN || !existsSync(GOLDEN)) { writeFileSync(GOLDEN, JSON.stringify(now, null, 1) + '\n'); return; }
  assert.deepEqual(now, JSON.parse(readFileSync(GOLDEN, 'utf8')));
});
