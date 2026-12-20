// Hue Groups – color grouping & recolor engine (no dependencies).
// Works on RGBA buffers. Grouping happens on weighted unique colors in OKLab,
// so a whole batch of images shares one set of color groups.

// ---------- color math ----------
const SRGB_TO_LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_TO_LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function linToSrgb(x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}
export function rgbToOklab(r, g, b) {
  const lr = SRGB_TO_LIN[r], lg = SRGB_TO_LIN[g], lb = SRGB_TO_LIN[b];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function oklabToLin(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
const inGamut = (c) => c[0] >= -1e-4 && c[0] <= 1.0001 && c[1] >= -1e-4 && c[1] <= 1.0001 && c[2] >= -1e-4 && c[2] <= 1.0001;
// OKLab -> sRGB bytes, keeping hue & lightness and reducing chroma if out of gamut.
export function oklabToRgb(L, a, b) {
  L = Math.min(1, Math.max(0, L));
  let c = oklabToLin(L, a, b);
  if (!inGamut(c)) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklabToLin(L, a * mid, b * mid))) lo = mid; else hi = mid;
    }
    c = oklabToLin(L, a * lo, b * lo);
  }
  return [Math.round(linToSrgb(c[0]) * 255), Math.round(linToSrgb(c[1]) * 255), Math.round(linToSrgb(c[2]) * 255)];
}
export const hexToRgb = (h) => { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; };
export const rgbToHex = (r, g, b) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
export const labToHex = (lab) => rgbToHex(...oklabToRgb(lab[0], lab[1], lab[2]));

// ---------- modes ----------
// lightW: weight of lightness differences (low = tolerant to shading)
// radius: density kernel / neighbor radius in OKLab
// keepMin/keepMax: persistence ratio range (slider). Two density peaks stay separate
//   only if the density "valley" between them is below keep * (lower peak).
export const MODES = {
  ui:           { lightW: 0.85, radius: 0.022, keepMax: 0.55, keepMin: 0.06, floorFrac: 0.0015, minGroupFrac: 0.002 },
  illustration: { lightW: 0.5,  radius: 0.028, keepMax: 0.45, keepMin: 0.04, floorFrac: 0.003,  minGroupFrac: 0.004 },
};
const ACHROMA = 0.035; // chroma below this counts as gray

// ---------- palette (unique colors across a batch) ----------
export class Palette {
  constructor() {
    this.map = new Map();       // rgb24 -> index
    this.rgb = [];              // flat r,g,b
    this.weight = [];           // alpha-weighted pixel count
  }
  // Each image contributes the same total weight, so small sprites aren't drowned out in a batch.
  addImage(rgba) {
    const n = rgba.length >> 2, idx = new Uint32Array(n);
    let asum = 0; for (let p = 3; p < rgba.length; p += 4) asum += rgba[p];
    const norm = asum > 0 ? (65536 * 255) / asum : 1;
    for (let p = 0; p < n; p++) {
      const o = p << 2, A = rgba[o + 3];
      if (A === 0) { idx[p] = 0xffffffff; continue; }
      const key = (rgba[o] << 16) | (rgba[o + 1] << 8) | rgba[o + 2];
      let i = this.map.get(key);
      if (i === undefined) {
        i = this.weight.length; this.map.set(key, i);
        this.rgb.push(rgba[o], rgba[o + 1], rgba[o + 2]); this.weight.push(0);
      }
      this.weight[i] += (A / 255) * norm;
      idx[p] = i;
    }
    return idx;
  }
  finalize() {
    const n = this.weight.length;
    this.lab = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const l = rgbToOklab(this.rgb[3 * i], this.rgb[3 * i + 1], this.rgb[3 * i + 2]);
      this.lab[3 * i] = l[0]; this.lab[3 * i + 1] = l[1]; this.lab[3 * i + 2] = l[2];
    }
    this.count = n;
  }
}

// ---------- grouping (density peaks + persistence merging) ----------
// grouping slider: 0 = split more, 100 = merge more.
export function groupColors(pal, modeName = 'illustration', grouping = 50) {
  const mode = MODES[modeName] || MODES.illustration;
  const t = Math.min(1, Math.max(0, grouping / 100));
  const keep = mode.keepMax + (mode.keepMin - mode.keepMax) * t;
  const r = mode.radius, r2 = r * r, wL = mode.lightW;
  const n = pal.count, lab = pal.lab;
  let total = 0; for (let i = 0; i < n; i++) total += pal.weight[i];

  // 1) bin unique colors on an OKLab grid (cell = r/2) in lightness-scaled space
  const cell = r / 2, R = 2;
  const binMap = new Map(), binOf = new Int32Array(n);
  const bL = [], bA = [], bB = [], bW = [], bKey = [];
  const K = (x, y, z) => (x + 2000) * 16000000 + (y + 2000) * 4000 + (z + 2000);
  for (let i = 0; i < n; i++) {
    const x = lab[3 * i] * wL, y = lab[3 * i + 1], z = lab[3 * i + 2], w = pal.weight[i];
    const kx = Math.floor(x / cell), ky = Math.floor(y / cell), kz = Math.floor(z / cell);
    const key = K(kx, ky, kz);
    let b = binMap.get(key);
    if (b === undefined) { b = bW.length; binMap.set(key, b); bL.push(0); bA.push(0); bB.push(0); bW.push(0); bKey.push([kx, ky, kz]); }
    bL[b] += x * w; bA[b] += y * w; bB[b] += z * w; bW[b] += w; binOf[i] = b;
  }
  const nb = bW.length;
  for (let b = 0; b < nb; b++) { bL[b] /= bW[b]; bA[b] /= bW[b]; bB[b] /= bW[b]; }
  const dist2 = (b, o) => (bL[o] - bL[b]) ** 2 + (bA[o] - bA[b]) ** 2 + (bB[o] - bB[b]) ** 2;

  // neighbor lists within r
  const nbrs = new Array(nb);
  for (let b = 0; b < nb; b++) {
    const [kx, ky, kz] = bKey[b], list = [];
    for (let dx = -R; dx <= R; dx++) for (let dy = -R; dy <= R; dy++) for (let dz = -R; dz <= R; dz++) {
      const o = binMap.get(K(kx + dx, ky + dy, kz + dz));
      if (o === undefined || o === b) continue;
      const d2 = dist2(b, o); if (d2 <= r2) list.push(o, d2);
    }
    nbrs[b] = list;
  }
  // 2) kernel density
  const dens = new Float64Array(nb);
  for (let b = 0; b < nb; b++) {
    let d = bW[b]; const L = nbrs[b];
    for (let k = 0; k < L.length; k += 2) d += bW[L[k]] * (1 - L[k + 1] / r2);
    dens[b] = d;
  }
  // 3) ToMATo: process by decreasing density, union basins with persistence test
  const order = Array.from({ length: nb }, (_, i) => i).sort((a, b) => dens[b] - dens[a]);
  const parent = new Int32Array(nb).fill(-1), peak = new Float64Array(nb);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const floor = total * mode.floorFrac;
  for (const b of order) {
    const L = nbrs[b]; let best = -1;
    for (let k = 0; k < L.length; k += 2) { const o = L[k]; if (parent[o] >= 0 && (best < 0 || dens[o] > dens[best])) best = o; }
    if (best < 0) { parent[b] = b; peak[b] = dens[b]; continue; }
    let rb = find(best); parent[b] = rb;
    for (let k = 0; k < L.length; k += 2) {
      const o = L[k]; if (parent[o] < 0) continue;
      const ro = find(o); rb = find(b); if (ro === rb) continue;
      const lo = Math.min(peak[ro], peak[rb]);
      if (lo < floor || dens[b] >= keep * lo) {
        if (peak[ro] >= peak[rb]) parent[rb] = ro; else parent[ro] = rb;
      }
    }
  }
  // clusters
  const rootToC = new Map(); let clusters = [];
  const binCluster = new Int32Array(nb);
  for (let b = 0; b < nb; b++) {
    const rt = find(b); let c = rootToC.get(rt);
    if (c === undefined) { c = clusters.length; rootToC.set(rt, c); clusters.push({ bins: [], weight: 0, peak: rt }); }
    clusters[c].bins.push(b); clusters[c].weight += bW[b]; binCluster[b] = c;
  }
  // 4) merge tiny clusters into the nearest bigger one
  const minW = total * mode.minGroupFrac;
  let byW = clusters.map((_, i) => i).sort((a, b) => clusters[b].weight - clusters[a].weight);
  const alive = new Uint8Array(clusters.length).fill(1);
  for (let k = byW.length - 1; k >= 1; k--) {
    const ci = byW[k], C = clusters[ci];
    if (C.weight >= minW) continue;
    let best = -1, bd = Infinity;
    for (let j = 0; j < k; j++) {
      const cj = byW[j]; if (!alive[cj]) continue;
      const D = clusters[cj];
      for (const b of C.bins) for (const o of D.bins) { const d = dist2(b, o); if (d < bd) { bd = d; best = cj; } }
    }
    if (best < 0) continue;
    const D = clusters[best];
    for (const b of C.bins) { D.bins.push(b); binCluster[b] = best; }
    D.weight += C.weight; alive[ci] = 0;
  }
  const remap = new Int32Array(clusters.length).fill(-1), live = [];
  byW.forEach((ci) => { if (alive[ci]) { remap[ci] = live.length; live.push(clusters[ci]); } });
  for (let b = 0; b < nb; b++) binCluster[b] = remap[binCluster[b]];
  clusters = live;
  const nc = clusters.length;

  // group base = palette color closest to the group's densest bin (real OKLab)
  const bases = clusters.map((C) => { const b = C.peak; return [bL[b] / wL, bA[b], bB[b]]; });
  const baseIdx = new Int32Array(nc).fill(-1), baseD = new Float64Array(nc).fill(Infinity);
  for (let i = 0; i < n; i++) {
    const c = binCluster[binOf[i]], B = clusters[c].peak;
    const d = (lab[3 * i] * wL - bL[B]) ** 2 + (lab[3 * i + 1] - bA[B]) ** 2 + (lab[3 * i + 2] - bB[B]) ** 2;
    if (d < baseD[c]) { baseD[c] = d; baseIdx[c] = i; }
  }
  for (let c = 0; c < nc; c++) if (baseIdx[c] >= 0) { const i = baseIdx[c]; bases[c] = [lab[3 * i], lab[3 * i + 1], lab[3 * i + 2]]; }

  // 5) edge (antialias) colors: low-density bins touching another cluster are treated as a
  //    mix of the two group bases: w1 = share of own group from projection on the base segment.
  const g1 = new Int16Array(n), g2 = new Int16Array(n).fill(-1), w1 = new Float32Array(n).fill(1);
  const binOther = new Int32Array(nb).fill(-1);
  for (let b = 0; b < nb; b++) {
    const c = binCluster[b], pk = dens[clusters[c].peak];
    if (dens[b] > 0.25 * pk) continue;
    const L = nbrs[b]; let best = -1, bd = Infinity;
    for (let k = 0; k < L.length; k += 2) { const o = L[k]; if (binCluster[o] !== c && L[k + 1] < bd) { bd = L[k + 1]; best = binCluster[o]; } }
    binOther[b] = best;
  }
  const gw = new Float64Array(nc), members = clusters.map(() => []);
  for (let i = 0; i < n; i++) {
    const b = binOf[i], c = binCluster[b]; g1[i] = c;
    const o = binOther[b];
    if (o >= 0) {
      const A = bases[c], B = bases[o];
      const v = [A[0] - B[0], A[1] - B[1], A[2] - B[2]], p = [lab[3 * i] - B[0], lab[3 * i + 1] - B[1], lab[3 * i + 2] - B[2]];
      const vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
      const tt = vv > 1e-9 ? (p[0] * v[0] + p[1] * v[1] + p[2] * v[2]) / vv : 1;
      // residual: how far from the A-B line (if far, it's not really a mix)
      const res = Math.hypot(p[0] - tt * v[0], p[1] - tt * v[1], p[2] - tt * v[2]);
      if (tt > 0.02 && tt < 0.98 && res < 0.6 * Math.sqrt(vv) + 0.02) { g2[i] = o; w1[i] = Math.max(0.5, tt); }
    }
    gw[c] += pal.weight[i] * w1[i];
    if (g2[i] >= 0) gw[g2[i]] += pal.weight[i] * (1 - w1[i]);
    members[c].push(i);
  }

  const groups = clusters.map((C, gi) => ({ id: gi, base: bases[gi], weight: gw[gi], share: gw[gi] / total, members: members[gi] }));
  // order by share
  groups.forEach((g) => { g.strip = makeStrip(pal, g.members); });
  return { groups, assign: { g1, g2, w1 }, mode: modeName, bases };
}

// Representative gradient of a group: members sorted by lightness, sampled by weight.
function makeStrip(pal, members, steps = 24) {
  if (!members.length) return [];
  const arr = members.map((i) => [pal.lab[3 * i], pal.weight[i], i]).sort((a, b) => a[0] - b[0]);
  let tot = 0; for (const a of arr) tot += a[1];
  const out = []; let acc = 0, k = 0;
  for (let s = 0; s < steps; s++) {
    const target = ((s + 0.5) / steps) * tot;
    while (k < arr.length - 1 && acc + arr[k][1] < target) { acc += arr[k][1]; k++; }
    const i = arr[k][2]; out.push(rgbToHex(pal.rgb[3 * i], pal.rgb[3 * i + 1], pal.rgb[3 * i + 2]));
  }
  return out;
}

// ---------- recolor ----------
// Builds f(L,a,b) -> [L,a,b] moving a group's base color to target, keeping each pixel's
// lightness / chroma / hue offset relative to the base.
export function makeTransform(base, target, hueKeep = 1) {
  const bL = base[0], bC = Math.hypot(base[1], base[2]), bh = Math.atan2(base[2], base[1]);
  const tL = target[0], tC = Math.hypot(target[1], target[2]), th = Math.atan2(target[2], target[1]);
  const dh = th - bh;
  const chromaticBase = bC >= ACHROMA;
  const cRatio = chromaticBase ? tC / bC : 0;
  return (L, a, b) => {
    // lightness: piecewise-linear keeping black at 0 and white at 1 (soft at the extremes)
    let Ln;
    if (L <= bL) Ln = bL > 1e-4 ? (L * tL) / bL : tL;
    else Ln = bL < 1 - 1e-4 ? tL + ((L - bL) * (1 - tL)) / (1 - bL) : tL;
    let Cn, hn;
    const C = Math.hypot(a, b), h = Math.atan2(b, a);
    if (chromaticBase) {
      let dev = h - bh; dev -= Math.round(dev / (2 * Math.PI)) * 2 * Math.PI;
      // how much of the original hue shift survives fades with the pixel's own chroma weight
      hn = th + dev * hueKeep;
      Cn = C * cRatio;
    } else {
      // gray source: tint with the target, chroma following the lightness profile
      hn = th;
      const f = Ln <= tL ? (tL > 1e-4 ? Ln / tL : 1) : tL < 1 - 1e-4 ? (1 - Ln) / (1 - tL) : 1;
      Cn = tC * Math.max(0, f);
    }
    return [Ln, Cn * Math.cos(hn), Cn * Math.sin(hn)];
  };
}

// targets: array (per group) of null | [L,a,b]. Returns Uint8Array rgb per palette color.
export function buildLUT(pal, grouping, targets, opts = {}) {
  const hueKeep = opts.hueKeep ?? 1;
  const n = pal.count, out = new Uint8Array(n * 3);
  const { g1, g2, w1 } = grouping.assign, G = grouping.groups;
  const tf = G.map((g, i) => (targets[i] ? makeTransform(g.base, targets[i], hueKeep) : null));
  // how each base moves (for antialias mixes): delta = f(base) - base
  const delta = G.map((g, i) => { if (!tf[i]) return [0, 0, 0]; const m = tf[i](...g.base); return [m[0] - g.base[0], m[1] - g.base[1], m[2] - g.base[2]]; });
  for (let i = 0; i < n; i++) {
    const r = pal.rgb[3 * i], g = pal.rgb[3 * i + 1], b = pal.rgb[3 * i + 2];
    const a1 = g1[i], a2 = g2[i];
    const f1 = tf[a1];
    if (!f1 && (a2 < 0 || !tf[a2])) { out[3 * i] = r; out[3 * i + 1] = g; out[3 * i + 2] = b; continue; }
    const L = pal.lab[3 * i], A = pal.lab[3 * i + 1], B = pal.lab[3 * i + 2];
    let res;
    if (a2 < 0) res = f1(L, A, B);
    else {
      // pixel ~ w*base1 + (1-w)*base2  ->  shift by the weighted movement of both bases
      const w = w1[i], d1 = delta[a1], d2 = delta[a2];
      res = [L + w * d1[0] + (1 - w) * d2[0], A + w * d1[1] + (1 - w) * d2[1], B + w * d1[2] + (1 - w) * d2[2]];
      // blend toward the full transform of the dominant group to keep its shading behaviour
      if (f1) { const x = f1(L, A, B), k = (w - 0.5) * 2; res = [res[0] * (1 - k) + x[0] * k, res[1] * (1 - k) + x[1] * k, res[2] * (1 - k) + x[2] * k]; }
    }
    const c = oklabToRgb(res[0], res[1], res[2]);
    out[3 * i] = c[0]; out[3 * i + 1] = c[1]; out[3 * i + 2] = c[2];
  }
  return out;
}

// Apply LUT to one image (idx from Palette.addImage). Alpha kept as-is.
export function applyLUT(src, idx, lut, dst) {
  dst = dst || new Uint8ClampedArray(src.length);
  for (let p = 0, n = idx.length; p < n; p++) {
    const o = p << 2, i = idx[p];
    if (i === 0xffffffff) { dst[o] = src[o]; dst[o + 1] = src[o + 1]; dst[o + 2] = src[o + 2]; dst[o + 3] = 0; continue; }
    dst[o] = lut[3 * i]; dst[o + 1] = lut[3 * i + 1]; dst[o + 2] = lut[3 * i + 2]; dst[o + 3] = src[o + 3];
  }
  return dst;
}

// Membership (0..1) of a group per pixel, for hover highlighting.
export function groupMask(idx, grouping, gi) {
  const { g1, g2, w1 } = grouping.assign, m = new Float32Array(idx.length);
  for (let p = 0; p < idx.length; p++) {
    const i = idx[p]; if (i === 0xffffffff) continue;
    m[p] = g1[i] === gi ? w1[i] : g2[i] === gi ? 1 - w1[i] : 0;
  }
  return m;
}

// Merge several groups into one (the biggest keeps its base color). Returns a new grouping.
export function mergeGroups(pal, grouping, ids) {
  const G = grouping.groups;
  if (!ids || ids.length < 2) return grouping;
  const keep = ids.reduce((a, b) => (G[b].weight > G[a].weight ? b : a), ids[0]);
  const gone = new Set(ids.filter((i) => i !== keep));
  const newIndex = new Int32Array(G.length); let k = 0;
  for (let i = 0; i < G.length; i++) newIndex[i] = gone.has(i) ? -1 : k++;
  const tgt = (i) => newIndex[gone.has(i) ? keep : i];
  const { g1, g2, w1 } = grouping.assign;
  const n1 = new Int16Array(g1.length), n2 = new Int16Array(g1.length), nw = new Float32Array(w1);
  for (let i = 0; i < g1.length; i++) {
    n1[i] = tgt(g1[i]); n2[i] = g2[i] >= 0 ? tgt(g2[i]) : -1;
    if (n2[i] === n1[i]) { n2[i] = -1; nw[i] = 1; }
  }
  let total = 0; for (const g of G) total += g.weight;
  const groups = [];
  for (let i = 0; i < G.length; i++) {
    if (gone.has(i)) continue;
    const g = { ...G[i], members: G[i].members.slice() };
    if (i === keep) for (const j of gone) { g.members.push(...G[j].members); g.weight += G[j].weight; }
    g.share = g.weight / total; g.id = groups.length; g.strip = makeStrip(pal, g.members);
    groups.push(g);
  }
  return { ...grouping, groups, assign: { g1: n1, g2: n2, w1: nw } };
}

export const labDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Index of the group whose base is closest to `lab` and nearer than `maxDist`, or -1.
// `skip(i)` (optional) excludes groups, e.g. ones that already received an edit.
export function nearestGroup(groups, lab, maxDist, skip) {
  let best = -1, bd = maxDist;
  for (let i = 0; i < groups.length; i++) {
    if (skip && skip(i)) continue;
    const d = labDist(groups[i].base, lab);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
