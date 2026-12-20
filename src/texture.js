// HueGroups – Texture mode: region-based material grouping for noisy, realistic textures.
// Pure module (no DOM, no Tauri): runs in the texture worker and in tests.
//
// Why: in realistic textures a material (denim, skin, blood…) is defined by its *area*, not by
// single pixel colors: per pixel, denim is just a slightly blue gray. So we:
//   1. analyze each image at a work resolution (~1024 px): edge-preserving smoothing, then a
//      feature per pixel that cares about hue more than shading;
//   2. cluster the features of the whole batch into k0 small clusters (k-means);
//   3. join clusters into material groups (agglomerative, Grouping slider) — a group is a SET of
//      clusters, so merging groups or adding a group from a click is exact and cheap;
//   4. recolor each full-res pixel by its own color, moved by the transforms of its groups,
//      blended with soft weights upsampled from the work resolution.
import { rgbToOklab, oklabToRgb, makeTransform, rgbToHex } from './engine.js';

export const TEXTURE_DEFAULTS = {
  workSize: 1024,   // analysis resolution (long side)
  radius: 4,        // bilateral radius at work resolution
  sigmaR: 0.06,     // bilateral range sigma (OKLab)
  lightW: 0.3,      // weight of lightness in the feature space (low = shading matters less)
  chromaW: 3,       // weight of a/b (hue and saturation)
  chromaNorm: 0.15, // a/b are divided by (L + chromaNorm): a darker shade keeps its feature
  k0: 18,           // clusters before grouping, per image (a batch gets more, see clusterTextures)
  minShare: 0.004,  // groups smaller than this join their nearest neighbour
  mergeSatW: 0.5,   // weight of saturation differences when joining clusters
  tau: 0.012,       // softness of group borders (feature-distance units)
};

// ---------- analysis (per image) ----------
function downsample(rgba, w, h, f) {
  const W = Math.ceil(w / f), H = Math.ceil(h / f);
  const lab = new Float32Array(W * H * 3), alpha = new Float32Array(W * H), rgbaS = new Uint8ClampedArray(W * H * 4);
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let y = Y * f; y < Math.min(h, Y * f + f); y++) for (let x = X * f; x < Math.min(w, X * f + f); x++) {
      const o = (y * w + x) * 4, A = rgba[o + 3]; r += rgba[o] * A; g += rgba[o + 1] * A; b += rgba[o + 2] * A; a += A; n++;
    }
    const i = Y * W + X; alpha[i] = a / (n * 255);
    const R = a ? Math.round(r / a) : 0, G = a ? Math.round(g / a) : 0, B = a ? Math.round(b / a) : 0;
    rgbaS[4 * i] = R; rgbaS[4 * i + 1] = G; rgbaS[4 * i + 2] = B; rgbaS[4 * i + 3] = Math.round(alpha[i] * 255);
    const L = rgbToOklab(R, G, B); lab[3 * i] = L[0]; lab[3 * i + 1] = L[1]; lab[3 * i + 2] = L[2];
  }
  return { W, H, lab, alpha, rgba: rgbaS };
}

// Edge-preserving smoothing: averages noise inside a material, stops at material borders.
function bilateral(lab, alpha, W, H, R, sigmaR, step = 2) {
  const out = new Float32Array(lab.length), inv = 1 / (2 * sigmaR * sigmaR), invS = 1 / (2 * (R * 0.6) ** 2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, L0 = lab[3 * i], a0 = lab[3 * i + 1], b0 = lab[3 * i + 2];
    let sw = 0, sL = 0, sa = 0, sb = 0;
    for (let dy = -R; dy <= R; dy += step) {
      const yy = y + dy; if (yy < 0 || yy >= H) continue;
      for (let dx = -R; dx <= R; dx += step) {
        const xx = x + dx; if (xx < 0 || xx >= W) continue;
        const j = yy * W + xx; if (alpha[j] < 0.5) continue;
        const dL = lab[3 * j] - L0, da = lab[3 * j + 1] - a0, db = lab[3 * j + 2] - b0;
        const wgt = Math.exp(-(dL * dL + da * da + db * db) * inv - (dx * dx + dy * dy) * invS);
        sw += wgt; sL += wgt * lab[3 * j]; sa += wgt * lab[3 * j + 1]; sb += wgt * lab[3 * j + 2];
      }
    }
    if (sw > 0) { out[3 * i] = sL / sw; out[3 * i + 1] = sa / sw; out[3 * i + 2] = sb / sw; }
    else { out[3 * i] = L0; out[3 * i + 1] = a0; out[3 * i + 2] = b0; }
  }
  return out;
}

const featureOf = (L, a, b, o, out, k) => {
  const s = o.chromaW * (o.chromaNorm ? (1 + o.chromaNorm) / (L + o.chromaNorm) : 1);
  out[k] = L * o.lightW; out[k + 1] = a * s; out[k + 2] = b * s;
};

export function analyzeTexture(rgba, w, h, opts = {}) {
  const o = { ...TEXTURE_DEFAULTS, ...opts };
  const f = Math.max(1, Math.ceil(Math.max(w, h) / o.workSize));
  const { W, H, lab, alpha, rgba: preview } = downsample(rgba, w, h, f);
  const sm = bilateral(bilateral(lab, alpha, W, H, o.radius, o.sigmaR), alpha, W, H, o.radius, o.sigmaR);
  const F = new Float32Array(sm.length);
  for (let i = 0; i < W * H; i++) featureOf(sm[3 * i], sm[3 * i + 1], sm[3 * i + 2], o, F, 3 * i);
  return { w, h, f, W, H, lab, alpha, F, preview, opts: o };
}

// ---------- clustering (whole batch) ----------
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// k-means++ on a sample of visible pixels from every image (each image sampled equally).
export function clusterTextures(analyses, opts = {}) {
  const o = { ...TEXTURE_DEFAULTS, ...opts }, rand = rng(12345), pts = [];
  const per = Math.ceil(40000 / Math.max(1, analyses.length));
  for (const an of analyses) {
    const vis = []; for (let i = 0; i < an.W * an.H; i++) if (an.alpha[i] >= 0.5) vis.push(i);
    const step = Math.max(1, Math.floor(vis.length / per));
    for (let k = 0; k < vis.length; k += step) pts.push(an.F[3 * vis[k]], an.F[3 * vis[k] + 1], an.F[3 * vis[k] + 2]);
  }
  const P = Float32Array.from(pts), n = P.length / 3, k = Math.max(1, Math.min(Math.round(o.k0 * Math.sqrt(analyses.length)), 48, n));
  const C = new Float32Array(k * 3), d2 = new Float32Array(n).fill(Infinity);
  if (!n) return { centers: C.subarray(0, 0), counts: new Float64Array(0) };
  const dist = (i, c) => { const x = P[3 * i] - C[3 * c], y = P[3 * i + 1] - C[3 * c + 1], z = P[3 * i + 2] - C[3 * c + 2]; return x * x + y * y + z * z; };
  C.set(P.subarray(3 * Math.floor(rand() * n), 3 * Math.floor(rand() * n) + 3), 0);
  for (let c = 1; c < k; c++) {
    let tot = 0; for (let i = 0; i < n; i++) { d2[i] = Math.min(d2[i], dist(i, c - 1)); tot += d2[i]; }
    let r = rand() * tot, pick = 0; for (; pick < n - 1; pick++) { r -= d2[pick]; if (r <= 0) break; }
    C.set(P.subarray(3 * pick, 3 * pick + 3), 3 * c);
  }
  const label = new Int32Array(n);
  for (let it = 0; it < 20; it++) {
    const S = new Float64Array(k * 4);
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity; for (let c = 0; c < k; c++) { const d = dist(i, c); if (d < bd) { bd = d; best = c; } }
      label[i] = best; S[4 * best] += P[3 * i]; S[4 * best + 1] += P[3 * i + 1]; S[4 * best + 2] += P[3 * i + 2]; S[4 * best + 3]++;
    }
    for (let c = 0; c < k; c++) if (S[4 * c + 3]) for (let j = 0; j < 3; j++) C[3 * c + j] = S[4 * c + j] / S[4 * c + 3];
  }
  const counts = new Float64Array(k); for (let i = 0; i < n; i++) counts[label[i]]++;
  return { centers: C, counts };
}

// Distance used to join clusters: hue counts fully, saturation only partly, so the bright, dark
// and dried shades of one material (e.g. blood) end up together.
function joinDist(a, b, satW) {
  const Ca = Math.hypot(a[1], a[2]), Cb = Math.hypot(b[1], b[2]);
  const dh = Math.atan2(a[2], a[1]) - Math.atan2(b[2], b[1]);
  return Math.hypot(a[0] - b[0], (Ca - Cb) * satW, 2 * Math.sqrt(Ca * Cb) * Math.abs(Math.sin(dh / 2)));
}
// Grouping slider 0..100 (Split..Merge) -> join distance.
const joinThreshold = (grouping) => 0.03 + (Math.min(100, Math.max(0, grouping)) / 100) * 0.1;

// Cluster -> group table for a grouping value. Agglomerative with average linkage (mean distance
// between the clusters of two groups, weighted by size): unlike joining by centroid, a chain of
// similar grays cannot slowly pull skin, shirt and hair into one group.
export function groupClusters(cl, grouping = 50, opts = {}) {
  const o = { ...TEXTURE_DEFAULTS, ...opts }, k = cl.counts.length, thr = joinThreshold(grouping);
  const C = (c) => cl.centers.subarray(3 * c, 3 * c + 3), D = new Float32Array(k * k);
  for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) D[a * k + b] = joinDist(C(a), C(b), o.mergeSatW);
  let gs = [];
  for (let c = 0; c < k; c++) if (cl.counts[c] > 0) gs.push({ n: cl.counts[c], members: [c] });
  const total = gs.reduce((a, g) => a + g.n, 0);
  const link = (A, B) => { let s = 0, w = 0; for (const a of A.members) for (const b of B.members) { const q = cl.counts[a] * cl.counts[b]; s += D[a * k + b] * q; w += q; } return s / w; };
  const join = (i, j) => { gs[i].n += gs[j].n; gs[i].members.push(...gs[j].members); gs.splice(j, 1); };
  for (;;) {
    let bi = -1, bj = -1, bd = Infinity;
    for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) { const d = link(gs[i], gs[j]); if (d < bd) { bd = d; bi = i; bj = j; } }
    if (bi >= 0 && bd < thr) { join(bi, bj); continue; }
    const small = gs.findIndex((g) => g.n / total < o.minShare);
    if (small >= 0 && gs.length > 1) {
      let nj = -1, nd = Infinity;
      gs.forEach((g, j) => { if (j !== small) { const d = link(gs[small], g); if (d < nd) { nd = d; nj = j; } } });
      join(Math.min(small, nj), Math.max(small, nj)); continue;
    }
    break;
  }
  const table = new Int16Array(k).fill(-1);
  gs.forEach((g, gi) => g.members.forEach((c) => (table[c] = gi)));
  return table;
}

// ---------- assignment ----------
// Each work pixel gets its two nearest groups (distance to a group = to its nearest cluster)
// and a soft weight for the first. Then a 3x3 majority vote removes isolated specks.
function assignOne(an, centers, table, nGroups, tau) {
  const { W, H, F, alpha } = an, n = W * H, k = table.length, gd = new Float32Array(nGroups);
  const g1 = new Int16Array(n).fill(-1), g2 = new Int16Array(n).fill(-1), w1 = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (alpha[i] < 0.02) continue;
    gd.fill(Infinity);
    for (let c = 0; c < k; c++) {
      const g = table[c]; if (g < 0) continue;
      const x = F[3 * i] - centers[3 * c], y = F[3 * i + 1] - centers[3 * c + 1], z = F[3 * i + 2] - centers[3 * c + 2];
      const d = x * x + y * y + z * z; if (d < gd[g]) gd[g] = d;
    }
    let a = -1, b = -1, da = Infinity, db = Infinity;
    for (let g = 0; g < nGroups; g++) { const d = gd[g]; if (d < da) { db = da; b = a; da = d; a = g; } else if (d < db) { db = d; b = g; } }
    g1[i] = a; g2[i] = b; w1[i] = b < 0 ? 1 : 1 / (1 + Math.exp(-(Math.sqrt(db) - Math.sqrt(da)) / tau));
  }
  const src = g1.slice(), cnt = new Int32Array(nGroups);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x; if (src[i] < 0) continue;
    let best = src[i], bc = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const v = src[i + dy * W + dx]; if (v >= 0 && ++cnt[v] > bc) { bc = cnt[v]; best = v; } }
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const v = src[i + dy * W + dx]; if (v >= 0) cnt[v] = 0; }
    if (best !== src[i] && bc >= 6) { if (g2[i] === best) g2[i] = src[i]; g1[i] = best; w1[i] = 1; }
  }
  return { W, H, f: an.f, g1, g2, w1 };
}

// Build the full model for a batch: groups (sorted by share) + per-image assignment.
export function buildTextureModel(analyses, cl, table, opts = {}) {
  const o = { ...TEXTURE_DEFAULTS, ...opts };
  let nGroups = 0; for (const g of table) nGroups = Math.max(nGroups, g + 1);
  const assigns = analyses.map((an) => assignOne(an, cl.centers, table, nGroups, o.tau));
  // group stats on the *unsmoothed* colors, so recolor keeps each pixel's own detail
  const S = new Float64Array(nGroups * 4), samples = Array.from({ length: nGroups }, () => []);
  analyses.forEach((an, ai) => {
    const { g1, w1 } = assigns[ai], step = Math.max(1, Math.floor((an.W * an.H) / 60000));
    for (let i = 0; i < an.W * an.H; i++) {
      const g = g1[i]; if (g < 0) continue;
      const wt = w1[i] * an.alpha[i] / analyses.length / (an.W * an.H);
      S[4 * g] += an.lab[3 * i] * wt; S[4 * g + 1] += an.lab[3 * i + 1] * wt; S[4 * g + 2] += an.lab[3 * i + 2] * wt; S[4 * g + 3] += wt;
      if (i % step === 0 && w1[i] > 0.9) samples[g].push(i, ai);
    }
  });
  const total = S.reduce((a, v, j) => (j % 4 === 3 ? a + v : a), 0) || 1;
  const order = [...Array(nGroups).keys()].sort((x, y) => S[4 * y + 3] - S[4 * x + 3]), remap = new Int16Array(nGroups);
  order.forEach((old, nw) => (remap[old] = nw));
  const groups = order.map((g, id) => {
    const wt = S[4 * g + 3], base = wt ? [S[4 * g] / wt, S[4 * g + 1] / wt, S[4 * g + 2] / wt] : [0.5, 0, 0];
    return { id, base, weight: wt, share: wt / total, strip: stripOf(analyses, samples[g]) };
  });
  for (const a of assigns) for (let i = 0; i < a.g1.length; i++) { if (a.g1[i] >= 0) a.g1[i] = remap[a.g1[i]]; if (a.g2[i] >= 0) a.g2[i] = remap[a.g2[i]]; }
  const tbl = Int16Array.from(table, (g) => (g >= 0 ? remap[g] : -1));
  return { kind: 'texture', groups, assigns, table: tbl };
}

// Representative gradient of a group: its pixels sorted by lightness, 24 quantiles.
function stripOf(analyses, s, steps = 24) {
  if (!s.length) return [];
  const arr = []; for (let k = 0; k < s.length; k += 2) { const an = analyses[s[k + 1]], i = s[k]; arr.push([an.lab[3 * i], an.preview, i]); }
  arr.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (let t = 0; t < steps; t++) { const [, p, i] = arr[Math.min(arr.length - 1, Math.floor(((t + 0.5) / steps) * arr.length))]; out.push(rgbToHex(p[4 * i], p[4 * i + 1], p[4 * i + 2])); }
  return out;
}

// Merge groups: the clusters of `ids` become one group (table edit, then re-assign).
export function mergeTable(table, ids) {
  const keep = Math.min(...ids), gone = new Set(ids);
  const t = Int16Array.from(table, (g) => (gone.has(g) ? keep : g));
  return compactTable(t);
}
// New group from a clicked spot: add the spot's feature as a new cluster in its own group.
export function addClusterAt(cl, table, an, x, y) {
  const r = 2; let sx = 0, sy = 0, sz = 0, n = 0;
  for (let yy = Math.max(0, y - r); yy <= Math.min(an.H - 1, y + r); yy++) for (let xx = Math.max(0, x - r); xx <= Math.min(an.W - 1, x + r); xx++) {
    const i = yy * an.W + xx; if (an.alpha[i] < 0.5) continue; sx += an.F[3 * i]; sy += an.F[3 * i + 1]; sz += an.F[3 * i + 2]; n++;
  }
  if (!n) return null;
  const centers = new Float32Array(cl.centers.length + 3); centers.set(cl.centers); centers.set([sx / n, sy / n, sz / n], cl.centers.length);
  const counts = new Float64Array(cl.counts.length + 1); counts.set(cl.counts); counts[cl.counts.length] = 1;
  let ng = 0; for (const g of table) ng = Math.max(ng, g + 1);
  const t = new Int16Array(table.length + 1); t.set(table); t[table.length] = ng;
  return { cl: { centers, counts }, table: t };
}
function compactTable(t) {
  const ids = [...new Set(Array.from(t).filter((g) => g >= 0))].sort((a, b) => a - b), m = new Map(ids.map((g, i) => [g, i]));
  return Int16Array.from(t, (g) => (g >= 0 ? m.get(g) : -1));
}

// ---------- recolor ----------
// Calls fn(p, ga, wa, gb, wb) for each visible pixel of a w x h image, with weights blended
// bilinearly from the work-res assignment (top-2 groups after blending).
function forEachWeights(as, w, h, fn) {
  const { W, H } = as, f = W === w ? 1 : w / W, { g1, g2, w1 } = as, acc = new Float32Array(256), used = [];
  for (let y = 0; y < h; y++) {
    const fy = (y + 0.5) / f - 0.5, y0 = Math.min(H - 1, Math.max(0, Math.floor(fy))), y1 = Math.min(H - 1, y0 + 1), ty = Math.min(1, Math.max(0, fy - y0));
    for (let x = 0; x < w; x++) {
      const fx = (x + 0.5) / f - 0.5, x0 = Math.min(W - 1, Math.max(0, Math.floor(fx))), x1 = Math.min(W - 1, x0 + 1), tx = Math.min(1, Math.max(0, fx - x0));
      used.length = 0;
      const add = (i, k) => {
        if (k <= 0 || g1[i] < 0) return;
        const a = g1[i], b = g2[i];
        if (!acc[a]) used.push(a); acc[a] += k * w1[i];
        if (b >= 0 && w1[i] < 1) { if (!acc[b]) used.push(b); acc[b] += k * (1 - w1[i]); }
      };
      add(y0 * W + x0, (1 - tx) * (1 - ty)); add(y0 * W + x1, tx * (1 - ty)); add(y1 * W + x0, (1 - tx) * ty); add(y1 * W + x1, tx * ty);
      let ga = -1, gb = -1, wa = 0, wb = 0;
      for (const g of used) { const v = acc[g]; if (v > wa) { gb = ga; wb = wa; ga = g; wa = v; } else if (v > wb) { gb = g; wb = v; } acc[g] = 0; }
      if (ga >= 0) { const s = wa + wb; fn(y * w + x, ga, wa / s, gb, wb / s); }
    }
  }
}

// Recolor one image (work-res preview or full-res source): each pixel moves by the transforms
// of its groups, blended by weight. Untouched groups leave pixels exactly as they were.
export function recolorTexture(src, w, h, assign, groups, targets, opts = {}) {
  const hueKeep = opts.hueKeep ?? 1, dst = opts.dst || new Uint8ClampedArray(src.length);
  dst.set(src);
  const tf = groups.map((g, i) => (targets[i] ? makeTransform(g.base, targets[i], hueKeep) : null));
  if (!tf.some(Boolean)) return dst;
  forEachWeights(assign, w, h, (p, ga, wa, gb, wb) => {
    const fa = tf[ga], fb = gb >= 0 ? tf[gb] : null;
    if (!fa && !fb) return;
    const o = p * 4; if (!src[o + 3]) return;
    const lab = rgbToOklab(src[o], src[o + 1], src[o + 2]);
    const A = fa ? fa(lab[0], lab[1], lab[2]) : lab, B = fb ? fb(lab[0], lab[1], lab[2]) : lab;
    const c = oklabToRgb(A[0] * wa + B[0] * wb, A[1] * wa + B[1] * wb, A[2] * wa + B[2] * wb);
    dst[o] = c[0]; dst[o + 1] = c[1]; dst[o + 2] = c[2];
  });
  return dst;
}

// Membership (0..1) of group gi per work-res pixel (hover highlight).
export function textureMask(assign, gi) {
  const { g1, g2, w1 } = assign, m = new Float32Array(g1.length);
  for (let i = 0; i < g1.length; i++) m[i] = g1[i] === gi ? w1[i] : g2[i] === gi ? 1 - w1[i] : 0;
  return m;
}

// Group under a work-res pixel, or -1.
export const groupAt = (assign, x, y) => (x < 0 || y < 0 || x >= assign.W || y >= assign.H ? -1 : assign.g1[y * assign.W + x]);
