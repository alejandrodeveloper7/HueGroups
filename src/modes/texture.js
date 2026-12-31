// Texture mode backend: region-based groups for realistic textures (see ../texture.js).
// All heavy work happens in workers/texture-worker.js. The main thread keeps, per image, the
// work-res assignment (for hover masks and clicks) and the latest preview / full-res output.
import { textureMask, groupAt as assignGroupAt } from '../texture.js';
import { makeTransform, labToHex, hexToRgb, rgbToOklab } from '../engine.js';

const FULL_RES_DELAY = 700; // ms of no edits before the shown image is rendered at full resolution

export class TextureBackend {
  constructor(onUpdate) {
    this.onUpdate = onUpdate;              // called when a newer output is ready (redraw)
    this.worker = null; this.seq = 0; this.calls = new Map();
    this._groups = []; this.assigns = {}; this.snap = null; this.known = new Set();
    this.version = 0; this.targets = []; this.hueKeep = 1; this.busy = 0;
    this.pending = null; this.running = false; this.fullTimer = 0; this.current = null;
  }
  get kind() { return 'texture'; }
  get groups() { return this._groups; }

  _call(op, args, transfer) {
    if (!this.worker) {
      this.worker = new Worker(new URL('../workers/texture-worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => { const c = this.calls.get(e.data.id); if (!c) return; this.calls.delete(e.data.id); e.data.ok ? c.res(e.data.result) : c.rej(new Error(e.data.error)); };
      this.worker.onerror = (e) => { for (const c of this.calls.values()) c.rej(new Error(e.message || 'worker error')); this.calls.clear(); };
    }
    const id = ++this.seq;
    return new Promise((res, rej) => { this.calls.set(id, { res, rej }); this.worker.postMessage({ id, op, args }, transfer || []); });
  }
  _apply(sum, images) {
    if (!sum) return this._groups;
    this._groups = sum.groups; this.assigns = sum.assigns; this.snap = sum.snapshot;
    for (const im of images) { im.texOut = null; im.texFull = null; }
    return this._groups;
  }
  async _sync(images) {
    const ids = new Set(images.map((im) => im.uid));
    for (const u of [...this.known]) if (!ids.has(u)) { this.known.delete(u); this._call('remove', { uid: u }); }
    for (const im of images) {
      if (this.known.has(im.uid)) continue;
      const copy = im.src.slice();
      const r = await this._call('add', { uid: im.uid, w: im.w, h: im.h, src: copy.buffer }, [copy.buffer]);
      im.texPreview = { data: new Uint8ClampedArray(r.preview), w: r.W, h: r.H };
      this.known.add(im.uid);
    }
  }
  async rebuild(images, { grouping }) {
    if (!images.length) { this._groups = []; return []; }
    await this._sync(images);
    return this._apply(await this._call('group', { uids: images.map((im) => im.uid), grouping }), images);
  }
  async merge(images, ids) { return this._apply(await this._call('merge', { ids }), images); }
  // New group from a clicked spot (work-res coordinates are derived here). Returns its index.
  async addGroupAt(images, im, x, y) {
    const a = this.assigns[im.uid]; if (!a) return -1;
    const wx = Math.floor((x / im.w) * a.W), wy = Math.floor((y / im.h) * a.H);
    const sum = await this._call('addAt', { uid: im.uid, x: wx, y: wy });
    if (!sum) return -1;
    this._apply(sum, images);
    return assignGroupAt(this.assigns[im.uid], wx, wy);
  }

  // Recolor requests are coalesced: while one runs, only the newest waiting one is kept.
  async setTargets(images, targets, hueKeep) {
    this.targets = targets.slice(); this.hueKeep = hueKeep; this.version++;
    for (const im of images) im.texFull = null;
    this.pending = images;
    if (!this.running) this._run();
    clearTimeout(this.fullTimer);
    this.fullTimer = setTimeout(() => this._renderFull(), FULL_RES_DELAY);
  }
  updateGroup(images, gi, targets, hueKeep) { return this.setTargets(images, targets, hueKeep); }
  async _run() {
    this.running = true;
    while (this.pending) {
      const images = this.pending, ver = this.version, targets = this.targets; this.pending = null;
      try {
        const out = await this._call('recolor', { uids: images.map((im) => im.uid), targets, hueKeep: this.hueKeep, full: false });
        if (ver !== this.version && this.pending) continue;
        for (const im of images) if (out[im.uid]) im.texOut = { ...out[im.uid], data: new Uint8ClampedArray(out[im.uid].data.buffer) };
        this.onUpdate();
      } catch (e) { console.error(e); }
    }
    this.running = false;
  }
  // The image on screen gets a full-res render once edits pause.
  async _renderFull() {
    const im = this.current; if (!im || !this.targets.some(Boolean)) return;
    const ver = this.version;
    const out = await this._call('recolor', { uids: [im.uid], targets: this.targets, hueKeep: this.hueKeep, full: true });
    if (ver !== this.version || !out[im.uid]) return;
    im.texFull = { ...out[im.uid], data: new Uint8ClampedArray(out[im.uid].data.buffer) };
    this.onUpdate();
  }
  setCurrent(im) { this.current = im; if (im && !im.texFull && this.targets.some(Boolean)) { clearTimeout(this.fullTimer); this.fullTimer = setTimeout(() => this._renderFull(), FULL_RES_DELAY); } }

  output(im, { preview } = {}) {
    if (!this.targets.some(Boolean)) return preview && im.texPreview ? im.texPreview : { data: im.src, w: im.w, h: im.h };
    if (!preview && im.texFull) return im.texFull;
    return im.texOut || im.texPreview || { data: im.src, w: im.w, h: im.h };
  }
  async exportPixels(im) {
    if (!this.targets.some(Boolean)) return im.src;
    if (im.texFull) return im.texFull.data;
    const out = await this._call('recolor', { uids: [im.uid], targets: this.targets, hueKeep: this.hueKeep, full: true });
    return new Uint8ClampedArray(out[im.uid].data.buffer);
  }
  // Hover mask at work resolution (the app shows the preview while hovering).
  mask(im, gi) { const a = this.assigns[im.uid]; return a ? { m: textureMask(a, gi), w: a.W, h: a.H } : null; }
  groupAt(im, x, y) { const a = this.assigns[im.uid]; return a ? assignGroupAt(a, Math.floor((x / im.w) * a.W), Math.floor((y / im.h) * a.H)) : -1; }
  newStrip(gi) {
    const g = this._groups[gi], t = this.targets[gi];
    if (!t) return g.strip;
    const f = makeTransform(g.base, t, this.hueKeep);
    return g.strip.map((hex) => labToHex(f(...rgbToOklab(...hexToRgb(hex)))));
  }
  stats() { return ['stats.texture']; }
  snapshot() { return { snap: this.snap, groups: this._groups, assigns: this.assigns }; }
  async restore(images, s, opts = { grouping: 50 }) {
    if (!s || !s.snap) return this.rebuild(images, opts);
    await this._sync(images);
    return this._apply(await this._call('restore', { uids: images.map((im) => im.uid), snapshot: s.snap }), images);
  }
  // Leaving texture mode frees the worker's memory (full-res copies of every texture).
  release() { if (this.worker) { this.worker.terminate(); this.worker = null; } this.known.clear(); this.calls.clear(); this._groups = []; this.assigns = {}; this.targets = []; }
}
