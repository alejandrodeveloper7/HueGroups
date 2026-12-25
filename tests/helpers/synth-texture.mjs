// Procedural "realistic" textures for Texture mode tests: noisy materials with per-channel
// fabric noise, soft shading and blood splatter over them. Deterministic (seeded), no files.
const rng = (seed) => { let s = seed >>> 0; return () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296); };

// smooth value noise in [0, 1] on a grid of `cell` pixels
function valueNoise(w, h, cell, r) {
  const gw = Math.ceil(w / cell) + 2, gh = Math.ceil(h / cell) + 2, g = new Float32Array(gw * gh).map(() => r());
  const out = new Float32Array(w * h), sm = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = x / cell, fy = y / cell, ix = fx | 0, iy = fy | 0, tx = sm(fx - ix), ty = sm(fy - iy);
    const a = g[iy * gw + ix], b = g[iy * gw + ix + 1], c = g[(iy + 1) * gw + ix], d = g[(iy + 1) * gw + ix + 1];
    out[y * w + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  }
  return out;
}

// materials: { rgb, weave } placed by `regionAt(x, y)` -> index; blood drawn on top
function makeTexture({ w, h, seed, materials, regionAt, blood = 14 }) {
  const r = rng(seed), d = new Uint8ClampedArray(w * h * 4);
  const shade = valueNoise(w, h, 48, r), grain = valueNoise(w, h, 6, r);
  const blobs = Array.from({ length: blood }, () => ({ x: r() * w, y: r() * h, rad: 6 + r() * 26, dark: r() < 0.4 }));
  const splat = valueNoise(w, h, 10, r);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = 4 * i, m = materials[regionAt(x, y)];
    const weave = m.weave ? 14 * Math.sin((x + y) * 1.3) * Math.sin((x - y) * 0.9) : 0;
    const L = (shade[i] - 0.5) * 60 + (grain[i] - 0.5) * 30 + weave + (r() - 0.5) * 30;
    let c = m.rgb.map((v) => v + L + (r() - 0.5) * 36);
    for (const b of blobs) {
      const dist = Math.hypot(x - b.x, y - b.y) / (b.rad * (0.6 + 0.8 * splat[i]));
      if (dist < 1) {
        const k = Math.min(1, (1 - dist) * 3), bl = b.dark ? [70, 8, 10] : [150, 18, 22];
        const n = (r() - 0.5) * 24;
        c = c.map((v, ch) => v * (1 - k) + (bl[ch] + n + (shade[i] - 0.5) * 30) * k);
      }
    }
    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
  }
  return { w, h, data: d };
}

// denim (top half) + gray shirt (bottom half), with blood
export const synthClothes = (w = 384, h = 384) => makeTexture({
  w, h, seed: 11, materials: [{ rgb: [58, 72, 100], weave: true }, { rgb: [96, 94, 92] }],
  regionAt: (x, y) => (y + 18 * Math.sin(x / 40) < h * 0.5 ? 0 : 1),
});

// skin (most) + dark hair (top band), with blood
export const synthBody = (w = 384, h = 384) => makeTexture({
  w, h, seed: 23, materials: [{ rgb: [196, 150, 128] }, { rgb: [52, 38, 30] }],
  regionAt: (x, y) => (y < h * 0.3 + 20 * Math.sin(x / 30) ? 1 : 0), blood: 10,
});
