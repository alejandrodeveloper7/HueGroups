// Color mode backend (UI / Flat and Illustration): groups the unique colors of the batch and
// recolors through a per-color LUT. Runs on the main thread: it is fast even for big batches.
// Same interface as modes/texture.js, so app.js never needs to know which mode is active.
import * as E from '../engine.js';

export class ColorBackend {
  constructor() { this.pal = null; this.grp = null; this.lut = null; this.lists = null; }
  get kind() { return 'color'; }
  get groups() { return this.grp ? this.grp.groups : []; }

  async rebuild(images, { mode, grouping }) {
    if (!images.length) { this.pal = this.grp = this.lut = null; return []; }
    const pal = new E.Palette();
    for (const im of images) im.idx = pal.addImage(im.src);
    pal.finalize();
    this.pal = pal; this.grp = E.groupColors(pal, mode, grouping);
    this._prep();
    return this.groups;
  }
  // targets: per group null | [L,a,b]
  async setTargets(images, targets, hueKeep) {
    if (!this.grp) return;
    this.lut = E.buildLUT(this.pal, this.grp, targets, { hueKeep });
    images.forEach((im) => (im.dirty = true));
  }
  // Fast path while dragging the picker: only the colors of one group are recomputed.
  async updateGroup(images, gi, targets, hueKeep) {
    if (!this.lut) return this.setTargets(images, targets, hueKeep);
    const list = this.lists[gi], { g1, g2, w1 } = this.grp.assign, n = list.length, p = this.pal;
    const rgb = new Array(n * 3), lab = new Float32Array(n * 3), a = { g1: new Int16Array(n), g2: new Int16Array(n), w1: new Float32Array(n) };
    for (let k = 0; k < n; k++) {
      const i = list[k];
      for (let c = 0; c < 3; c++) { rgb[3 * k + c] = p.rgb[3 * i + c]; lab[3 * k + c] = p.lab[3 * i + c]; }
      a.g1[k] = g1[i]; a.g2[k] = g2[i]; a.w1[k] = w1[i];
    }
    const part = E.buildLUT({ count: n, rgb, lab }, { groups: this.grp.groups, assign: a }, targets, { hueKeep });
    for (let k = 0; k < n; k++) { const i = list[k]; this.lut[3 * i] = part[3 * k]; this.lut[3 * i + 1] = part[3 * k + 1]; this.lut[3 * i + 2] = part[3 * k + 2]; }
    images.forEach((im) => (im.dirty = true));
  }
  // Recolored pixels to show: {data, w, h}. Always full resolution in this mode.
  output(im) {
    if (!this.lut) return { data: im.src, w: im.w, h: im.h };
    if (im.dirty || !im.out) { im.out = E.applyLUT(im.src, im.idx, this.lut, im.out); im.dirty = false; }
    return { data: im.out, w: im.w, h: im.h };
  }
  async exportPixels(im) { return this.output(im).data; }
  mask(im, gi) { return { m: E.groupMask(im.idx, this.grp, gi), w: im.w, h: im.h }; }
  groupAt(im, x, y) {
    if (!this.grp || x < 0 || y < 0 || x >= im.w || y >= im.h) return -1;
    const i = im.idx[y * im.w + x]; return i === 0xffffffff ? -1 : this.grp.assign.g1[i];
  }
  async merge(images, ids) { this.grp = E.mergeGroups(this.pal, this.grp, ids); this._prep(); return this.groups; }
  // The group's strip as it looks after recolor.
  newStrip(gi) {
    return this.grp.groups[gi].strip.map((hex) => {
      const i = this.pal.map.get(parseInt(hex.slice(1), 16));
      return i === undefined || !this.lut ? hex : E.rgbToHex(this.lut[3 * i], this.lut[3 * i + 1], this.lut[3 * i + 2]);
    });
  }
  stats() { return this.pal ? `${this.pal.count.toLocaleString('en')} unique colors` : ''; }
  snapshot() { return { pal: this.pal, grp: this.grp }; }
  async restore(images, snap) {
    this.pal = snap.pal; this.grp = snap.grp; this.lut = null;
    if (this.pal) { this._reindex(images); this._prep(); }
    return this.groups;
  }
  release() {}

  // palette color indices touched by each group (for fast live updates)
  _prep() {
    const { g1, g2 } = this.grp.assign, lists = this.grp.groups.map(() => []);
    for (let i = 0; i < g1.length; i++) { lists[g1[i]].push(i); if (g2[i] >= 0) lists[g2[i]].push(i); }
    this.lists = lists.map((l) => Int32Array.from(l));
  }
  // image index arrays must match a restored palette
  _reindex(images) {
    for (const im of images) {
      const n = im.w * im.h, idx = new Uint32Array(n), src = im.src;
      for (let p = 0; p < n; p++) {
        const o = p << 2;
        if (src[o + 3] === 0) { idx[p] = 0xffffffff; continue; }
        const i = this.pal.map.get((src[o] << 16) | (src[o + 1] << 8) | src[o + 2]);
        idx[p] = i === undefined ? 0xffffffff : i;
      }
      im.idx = idx; im.dirty = true;
    }
  }
}
