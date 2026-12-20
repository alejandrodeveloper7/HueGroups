// Engine tests. Run: npm test   (Node 20+, no dependencies)
// Golden values guard grouping against silent regressions. After an intended change to the
// grouping algorithm, look at the diff, then refresh them with UPDATE_GOLDEN=1 npm test
// (PowerShell: $env:UPDATE_GOLDEN=1; npm test; Remove-Item env:UPDATE_GOLDEN) and commit golden.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as E from '../src/engine.js';
import { decodePng } from './helpers/png.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const FIX = here('./fixtures/');
const load = (name) => decodePng(FIX + name);
const paletteOf = (...imgs) => { const pal = new E.Palette(); const idx = imgs.map((im) => pal.addImage(im.data)); pal.finalize(); return { pal, idx }; };
const hueDeg = (lab) => ((Math.atan2(lab[2], lab[1]) * 180) / Math.PI + 360) % 360;

// ---------- color math ----------
test('sRGB -> OKLab -> sRGB round-trips within 1 step', () => {
  for (let r = 0; r < 256; r += 17) for (let g = 0; g < 256; g += 17) for (let b = 0; b < 256; b += 17) {
    const back = E.oklabToRgb(...E.rgbToOklab(r, g, b));
    assert.ok(Math.abs(back[0] - r) <= 1 && Math.abs(back[1] - g) <= 1 && Math.abs(back[2] - b) <= 1, `${r},${g},${b} -> ${back}`);
  }
});

test('OKLab reference values (white, black)', () => {
  const w = E.rgbToOklab(255, 255, 255), k = E.rgbToOklab(0, 0, 0);
  assert.ok(Math.abs(w[0] - 1) < 1e-3 && Math.hypot(w[1], w[2]) < 1e-3);
  assert.ok(Math.abs(k[0]) < 1e-6);
});

test('hex helpers', () => {
  assert.deepEqual(E.hexToRgb('#FF8000'), [255, 128, 0]);
  assert.deepEqual(E.hexToRgb('0a0b0c'), [10, 11, 12]);
  assert.equal(E.rgbToHex(255, 128, 0), '#FF8000');
  assert.equal(E.labToHex(E.rgbToOklab(18, 52, 86)), '#123456');
});

// ---------- palette ----------
test('Palette marks transparent pixels and dedupes colors', () => {
  const rgba = new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 128, 0, 0, 255, 0, 0, 255, 0, 255]);
  const pal = new E.Palette(); const idx = pal.addImage(rgba); pal.finalize();
  assert.equal(pal.count, 2);
  assert.equal(idx[0], idx[1]);
  assert.equal(idx[2], 0xffffffff);
});

test('each image adds the same total weight to a batch', () => {
  const small = load('button_orange.png'), big = load('lock.png');
  const sum = (im) => { const p = new E.Palette(); p.addImage(im.data); return p.weight.reduce((a, b) => a + b, 0); };
  assert.ok(Math.abs(sum(small) - sum(big)) / sum(big) < 1e-6);
});

// ---------- grouping: golden snapshot on real assets ----------
const GOLDEN = here('./golden.json');
test('grouping on the fixture assets matches the golden snapshot', () => {
  const now = {};
  for (const f of readdirSync(FIX).filter((n) => n.endsWith('.png') && !n.startsWith('texture_')).sort()) {
    const im = load(f);
    for (const mode of ['ui', 'illustration']) {
      const { pal } = paletteOf(im);
      const g = E.groupColors(pal, mode, 50);
      now[`${f} ${mode}`] = { colors: pal.count, groups: g.groups.length, bases: g.groups.map((x) => E.labToHex(x.base)) };
    }
  }
  if (process.env.UPDATE_GOLDEN || !existsSync(GOLDEN)) { writeFileSync(GOLDEN, JSON.stringify(now, null, 1) + '\n'); return; }
  assert.deepEqual(now, JSON.parse(readFileSync(GOLDEN, 'utf8')));
});

test('grouping slider: Split never gives fewer groups than Merge', () => {
  for (const f of ['star.png', 'emerald.png', 'bomb.png', 'bolt.png']) {
    const { pal } = paletteOf(load(f));
    const split = E.groupColors(pal, 'illustration', 0).groups.length;
    const merge = E.groupColors(pal, 'illustration', 100).groups.length;
    assert.ok(split >= merge, `${f}: split ${split} < merge ${merge}`);
  }
});

test('every visible color belongs to a group, with weights in 0..1', () => {
  const { pal } = paletteOf(load('emerald.png'));
  const g = E.groupColors(pal, 'illustration', 50), { g1, g2, w1 } = g.assign, n = g.groups.length;
  for (let i = 0; i < pal.count; i++) {
    assert.ok(g1[i] >= 0 && g1[i] < n);
    assert.ok(g2[i] >= -1 && g2[i] < n && g2[i] !== g1[i]);
    assert.ok(w1[i] >= 0 && w1[i] <= 1);
  }
});

test('a batch shares groups: star and bolt yellow land in one group', () => {
  const star = load('star.png'), bolt = load('bolt.png');
  const { pal } = paletteOf(star, bolt);
  const g = E.groupColors(pal, 'illustration', 50);
  const yellow = E.nearestGroup(g.groups, E.rgbToOklab(255, 222, 0), 0.08);
  assert.ok(yellow >= 0, 'no yellow group');
  const hit = (rgb) => g.assign.g1[pal.map.get((rgb[0] << 16) | (rgb[1] << 8) | rgb[2])] === yellow;
  // most common opaque yellow pixel of an image
  const most = (im) => { const c = new Map(); for (let p = 0; p < im.data.length; p += 4) if (im.data[p + 3] === 255 && im.data[p] > 200 && im.data[p + 1] > 180 && im.data[p + 2] < 80) { const k = `${im.data[p]},${im.data[p + 1]},${im.data[p + 2]}`; c.set(k, (c.get(k) || 0) + 1); } return [...c].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number); };
  assert.ok(hit(most(star)) && hit(most(bolt)));
});

// ---------- recolor ----------
test('no targets -> LUT reproduces every color exactly', () => {
  const im = load('star.png'); const { pal, idx } = paletteOf(im);
  const g = E.groupColors(pal, 'illustration', 50);
  const out = E.applyLUT(im.data, idx[0], E.buildLUT(pal, g, g.groups.map(() => null)));
  for (let p = 0; p < out.length; p += 4) if (im.data[p + 3]) for (let c = 0; c < 4; c++) assert.equal(out[p + c], im.data[p + c]);
});

test('makeTransform(base -> base) is the identity', () => {
  const base = E.rgbToOklab(220, 120, 40), f = E.makeTransform(base, base, 1);
  for (const rgb of [[200, 100, 30], [250, 160, 60], [120, 60, 20]]) {
    const lab = E.rgbToOklab(...rgb), out = f(...lab);
    assert.ok(E.labDist(lab, out) < 1e-6);
  }
});

test('recolor yellow star to blue: star turns blue, alpha and other groups stay', () => {
  const im = load('star.png'); const { pal, idx } = paletteOf(im);
  const g = E.groupColors(pal, 'illustration', 50);
  const gi = E.nearestGroup(g.groups, E.rgbToOklab(255, 234, 30), 0.1);
  const targets = g.groups.map(() => null); targets[gi] = E.rgbToOklab(30, 90, 255);
  const out = E.applyLUT(im.data, idx[0], E.buildLUT(pal, g, targets, { hueKeep: 0.5 }));
  let blue = 0, members = 0;
  for (let p = 0, k = 0; p < out.length; p += 4, k++) {
    assert.equal(out[p + 3], im.data[p + 3]);
    const i = idx[0][k]; if (i === 0xffffffff) continue;
    if (g.assign.g1[i] === gi && g.assign.w1[i] > 0.99) {
      members++;
      const lab = E.rgbToOklab(out[p], out[p + 1], out[p + 2]), h = hueDeg(lab);
      if (h > 220 && h < 300) blue++;
    } else if (g.assign.g1[i] !== gi && g.assign.g2[i] !== gi) {
      assert.deepEqual([out[p], out[p + 1], out[p + 2]], [im.data[p], im.data[p + 1], im.data[p + 2]]);
    }
  }
  assert.ok(members > 1000 && blue / members > 0.95, `${blue}/${members} blue`);
});

test('recolor keeps shading order: darker stays darker', () => {
  const base = E.rgbToOklab(255, 225, 0), f = E.makeTransform(base, E.rgbToOklab(200, 30, 60), 0.5);
  const shades = [[255, 157, 0], [255, 200, 0], [255, 225, 0], [255, 245, 150]].map((c) => E.rgbToOklab(...c));
  const L = shades.map((s) => f(...s)[0]);
  for (let i = 1; i < L.length; i++) assert.ok(L[i] > L[i - 1]);
});

test('gray groups get tinted, black and white stay at the ends', () => {
  const base = E.rgbToOklab(128, 128, 128), f = E.makeTransform(base, E.rgbToOklab(200, 60, 60), 1);
  assert.ok(f(...E.rgbToOklab(0, 0, 0))[0] < 1e-3);
  assert.ok(f(...E.rgbToOklab(255, 255, 255))[0] > 0.999);
  const mid = f(...base); assert.ok(Math.hypot(mid[1], mid[2]) > 0.05);
});

// ---------- groups tools ----------
test('mergeGroups joins groups and keeps every color assigned', () => {
  const { pal } = paletteOf(load('bomb.png'));
  const g = E.groupColors(pal, 'ui', 50), n = g.groups.length;
  const m = E.mergeGroups(pal, g, [0, 1]);
  assert.equal(m.groups.length, n - 1);
  assert.equal(m.groups.reduce((a, x) => a + x.members.length, 0), g.groups.reduce((a, x) => a + x.members.length, 0));
  for (let i = 0; i < pal.count; i++) assert.ok(m.assign.g1[i] >= 0 && m.assign.g1[i] < n - 1);
});

test('groupMask is the group membership per pixel', () => {
  const im = load('button_orange.png'); const { pal, idx } = paletteOf(im);
  const g = E.groupColors(pal, 'ui', 50);
  const total = g.groups.map((_, gi) => E.groupMask(idx[0], g, gi));
  for (let p = 0; p < idx[0].length; p++) {
    const s = total.reduce((a, m) => a + m[p], 0);
    assert.ok(idx[0][p] === 0xffffffff ? s === 0 : Math.abs(s - 1) < 1e-6);
  }
});

test('nearestGroup respects maxDist and skip', () => {
  const groups = [{ base: [0.5, 0, 0] }, { base: [0.6, 0, 0] }];
  assert.equal(E.nearestGroup(groups, [0.58, 0, 0], 0.1), 1);
  assert.equal(E.nearestGroup(groups, [0.58, 0, 0], 0.1, (i) => i === 1), 0);
  assert.equal(E.nearestGroup(groups, [0.9, 0, 0], 0.1), -1);
});
