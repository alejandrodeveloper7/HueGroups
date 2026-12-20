import * as E from './engine.js';

const T = window.__TAURI__;
const IS_TAURI = !!(T && T.core);
const EXTS = ['png', 'jpg', 'jpeg', 'bmp', 'tga', 'gif'];
const $ = (id) => document.getElementById(id);
// Max OKLab distance to carry an edit over to a new group: after a regroup (REMAP_DIST)
// and when applying a saved palette (PRESET_DIST, looser because the images differ).
const REMAP_DIST = 0.06, PRESET_DIST = 0.08;

const S = {
  images: [],          // {name, path, w, h, src, idx, thumb}
  cur: -1,
  mode: 'illustration',
  grouping: 50,
  hueKeep: 0.5,
  pal: null,
  grp: null,
  targets: [],         // per group: null | [L,a,b]
  lut: null,
  sel: new Set(),
  hover: -1,
  showOriginal: false,
  bg: 'checker',
  view: { zoom: 1, x: 0, y: 0, fit: true },
  undo: [], redo: [],
  exportFolder: '',
};

// ---------------- loading ----------------
async function loadFromPath(path) {
  const buf = await T.core.invoke('load_image', { path });
  const dv = new DataView(buf);
  const w = dv.getUint32(0, true), h = dv.getUint32(4, true);
  return { name: path.split(/[\\/]/).pop(), path, w, h, src: new Uint8ClampedArray(buf, 8, w * h * 4) };
}
async function loadFromFile(file) {
  const bmp = await createImageBitmap(file, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d', { colorSpace: 'srgb' });
  x.drawImage(bmp, 0, 0);
  const d = x.getImageData(0, 0, bmp.width, bmp.height);
  return { name: file.name, path: null, w: bmp.width, h: bmp.height, src: d.data, file };
}
async function addImages(items) {
  const list = items.filter((it) => {
    const name = typeof it === 'string' ? it : it.name;
    return EXTS.includes(name.split('.').pop().toLowerCase());
  });
  if (!list.length) { toast('No supported images (PNG, JPG, BMP, TGA, GIF).', true); return; }
  const errors = [];
  for (const it of list) {
    if (typeof it === 'string' && S.images.some((im) => im.path === it)) continue;
    try { S.images.push(typeof it === 'string' ? await loadFromPath(it) : await loadFromFile(it)); }
    catch (e) { errors.push(String(e)); }
  }
  if (errors.length) toast(`Couldn't open ${errors.length} file(s): ${errors[0]}`, true);
  if (S.cur < 0 && S.images.length) S.cur = 0;
  pushUndo();
  rebuild(true);
  S.view.fit = true;
  renderAll();
}
function removeImage(i) {
  pushUndo();
  S.images.splice(i, 1);
  if (S.cur >= S.images.length) S.cur = S.images.length - 1;
  rebuild(true);
  renderAll();
}

// ---------------- grouping / recolor ----------------
// Rebuild palette + groups; keep color edits by matching group base colors.
function rebuild(keepEdits) {
  const old = keepEdits && S.grp ? S.grp.groups.map((g, i) => [g.base, S.targets[i]]).filter((x) => x[1]) : [];
  if (!S.images.length) { S.pal = S.grp = S.lut = null; S.targets = []; S.sel.clear(); return; }
  const pal = new E.Palette();
  for (const im of S.images) im.idx = pal.addImage(im.src);
  pal.finalize();
  S.pal = pal;
  S.grp = E.groupColors(pal, S.mode, S.grouping);
  S.targets = S.grp.groups.map(() => null);
  for (const [base, tgt] of old) {
    const best = E.nearestGroup(S.grp.groups, base, REMAP_DIST, (i) => !!S.targets[i]);
    if (best >= 0) S.targets[best] = tgt;
  }
  S.sel.clear();
  prepGroupColorLists();
  S.lut = E.buildLUT(S.pal, S.grp, S.targets, { hueKeep: S.hueKeep });
  S.images.forEach((im) => (im.dirty = true));
}
// palette color indices touched by each group (for fast live updates)
function prepGroupColorLists() {
  const { g1, g2 } = S.grp.assign, lists = S.grp.groups.map(() => []);
  for (let i = 0; i < g1.length; i++) { lists[g1[i]].push(i); if (g2[i] >= 0) lists[g2[i]].push(i); }
  S.grp.lists = lists.map((l) => Int32Array.from(l));
}
// fast LUT update for one group's colors
function updateLUTForGroup(gi) {
  const full = E.buildLUT(subPalette(S.grp.lists[gi]), subGrouping(S.grp.lists[gi]), S.targets, { hueKeep: S.hueKeep });
  const list = S.grp.lists[gi];
  for (let k = 0; k < list.length; k++) { const i = list[k]; S.lut[3 * i] = full[3 * k]; S.lut[3 * i + 1] = full[3 * k + 1]; S.lut[3 * i + 2] = full[3 * k + 2]; }
  S.images.forEach((im) => (im.dirty = true));
}
function subPalette(list) {
  const p = S.pal, n = list.length, rgb = new Array(n * 3), lab = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) { const i = list[k]; for (let c = 0; c < 3; c++) { rgb[3 * k + c] = p.rgb[3 * i + c]; lab[3 * k + c] = p.lab[3 * i + c]; } }
  return { count: n, rgb, lab };
}
function subGrouping(list) {
  const { g1, g2, w1 } = S.grp.assign, n = list.length;
  const a = { g1: new Int16Array(n), g2: new Int16Array(n), w1: new Float32Array(n) };
  for (let k = 0; k < n; k++) { const i = list[k]; a.g1[k] = g1[i]; a.g2[k] = g2[i]; a.w1[k] = w1[i]; }
  return { groups: S.grp.groups, assign: a };
}
function outputOf(im) {
  if (!S.lut) return im.src;
  if (im.dirty || !im.out) { im.out = E.applyLUT(im.src, im.idx, S.lut, im.out); im.dirty = false; }
  return im.out;
}

// ---------------- undo ----------------
function snapshot() {
  return { images: S.images.slice(), cur: S.cur, mode: S.mode, grouping: S.grouping, grp: S.grp, pal: S.pal, targets: S.targets.slice() };
}
function pushUndo() { S.undo.push(snapshot()); if (S.undo.length > 100) S.undo.shift(); S.redo = []; updateButtons(); }
function restore(s) {
  Object.assign(S, { images: s.images, cur: s.cur, mode: s.mode, grouping: s.grouping, grp: s.grp, pal: s.pal, targets: s.targets.slice() });
  if (S.pal) { for (const im of S.images) im.idx = null; rebuildIdx(); }
  if (S.grp) { prepGroupColorLists(); S.lut = E.buildLUT(S.pal, S.grp, S.targets, { hueKeep: S.hueKeep }); } else S.lut = null;
  S.images.forEach((im) => (im.dirty = true));
  S.sel.clear();
  $('grouping').value = S.grouping; setSeg('modeSeg', 'mode', S.mode);
  renderAll();
}
// image index arrays must match the restored palette
function rebuildIdx() {
  for (const im of S.images) {
    const n = im.w * im.h, idx = new Uint32Array(n), src = im.src;
    for (let p = 0; p < n; p++) {
      const o = p << 2;
      if (src[o + 3] === 0) { idx[p] = 0xffffffff; continue; }
      const i = S.pal.map.get((src[o] << 16) | (src[o + 1] << 8) | src[o + 2]);
      idx[p] = i === undefined ? 0xffffffff : i;
    }
    im.idx = idx;
  }
}
function undo() { if (!S.undo.length) return; S.redo.push(snapshot()); restore(S.undo.pop()); updateButtons(); }
function redo() { if (!S.redo.length) return; S.undo.push(snapshot()); restore(S.redo.pop()); updateButtons(); }

// ---------------- viewer ----------------
const view = $('view'), vctx = view.getContext('2d');
const imgCanvas = document.createElement('canvas'), ictx = imgCanvas.getContext('2d');
let imgCanvasKey = '';
function drawView() {
  const dpr = window.devicePixelRatio || 1, rect = view.getBoundingClientRect();
  if (view.width !== Math.round(rect.width * dpr) || view.height !== Math.round(rect.height * dpr)) { view.width = Math.round(rect.width * dpr); view.height = Math.round(rect.height * dpr); }
  vctx.setTransform(1, 0, 0, 1, 0, 0);
  vctx.clearRect(0, 0, view.width, view.height);
  const im = S.images[S.cur];
  $('empty').style.display = im ? 'none' : 'flex';
  if (!im) return;
  if (S.view.fit) fitView();
  const z = S.view.zoom * dpr, ox = S.view.x * dpr, oy = S.view.y * dpr, w = im.w * z, h = im.h * z;
  // background
  if (S.bg === 'checker') {
    const s = 10 * dpr;
    vctx.save(); vctx.beginPath(); vctx.rect(ox, oy, w, h); vctx.clip();
    vctx.fillStyle = '#cfcfcf'; vctx.fillRect(ox, oy, w, h); vctx.fillStyle = '#efefef';
    const x0 = Math.max(ox, 0), y0 = Math.max(oy, 0), x1 = Math.min(ox + w, view.width), y1 = Math.min(oy + h, view.height);
    for (let y = Math.floor((y0 - oy) / s); y * s + oy < y1; y++) for (let x = Math.floor((x0 - ox) / s); x * s + ox < x1; x++) if ((x + y) & 1) vctx.fillRect(ox + x * s, oy + y * s, s, s);
    vctx.restore();
  } else { vctx.fillStyle = S.bg === 'dark' ? '#2a2b30' : '#f2f2f2'; vctx.fillRect(ox, oy, w, h); }
  // image buffer
  const showOrig = S.showOriginal;
  const key = `${S.cur}|${showOrig}|${S.hover}|${S.renderTick}`;
  if (key !== imgCanvasKey) {
    imgCanvasKey = key;
    imgCanvas.width = im.w; imgCanvas.height = im.h;
    let data = showOrig ? im.src : outputOf(im);
    if (S.hover >= 0 && !showOrig && S.grp) data = highlight(data, im, S.hover);
    ictx.putImageData(new ImageData(new Uint8ClampedArray(data), im.w, im.h), 0, 0);
  }
  vctx.imageSmoothingEnabled = S.view.zoom < 2;
  vctx.imageSmoothingQuality = 'high';
  vctx.drawImage(imgCanvas, ox, oy, w, h);
  $('origBadge').classList.toggle('show', showOrig);
  $('stRight').textContent = `${im.w} × ${im.h} px · ${Math.round(S.view.zoom * 100)}%`;
}
function highlight(data, im, gi) {
  const m = E.groupMask(im.idx, S.grp, gi), out = new Uint8ClampedArray(data);
  for (let p = 0; p < m.length; p++) {
    const k = m[p]; if (k >= 0.999) continue;
    const o = p << 2, gray = (out[o] * 0.3 + out[o + 1] * 0.59 + out[o + 2] * 0.11) * 0.35 + 40;
    const f = 1 - k;
    out[o] = out[o] * k + gray * f; out[o + 1] = out[o + 1] * k + gray * f; out[o + 2] = out[o + 2] * k + gray * f;
    out[o + 3] = out[o + 3] * (k + f * 0.55);
  }
  return out;
}
function fitView() {
  const im = S.images[S.cur]; if (!im) return;
  const r = view.getBoundingClientRect(), pad = 40;
  const z = Math.min((r.width - pad * 2) / im.w, (r.height - pad * 2) / im.h);
  S.view.zoom = z > 1 ? Math.max(1, Math.floor(z)) : z;
  S.view.x = (r.width - im.w * S.view.zoom) / 2; S.view.y = (r.height - im.h * S.view.zoom) / 2;
}
function zoomAt(f, cx, cy) {
  const z0 = S.view.zoom, z1 = Math.min(64, Math.max(0.05, z0 * f));
  S.view.x = cx - ((cx - S.view.x) * z1) / z0; S.view.y = cy - ((cy - S.view.y) * z1) / z0;
  S.view.zoom = z1; S.view.fit = false; requestDraw();
}
let drawQueued = false;
function requestDraw() { if (drawQueued) return; drawQueued = true; requestAnimationFrame(() => { drawQueued = false; drawView(); }); }
S.renderTick = 0;
function invalidate() { S.renderTick++; requestDraw(); }

view.addEventListener('wheel', (e) => { e.preventDefault(); const r = view.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
let pan = null;
view.addEventListener('pointerdown', (e) => { pan = { x: e.clientX, y: e.clientY, vx: S.view.x, vy: S.view.y }; view.setPointerCapture(e.pointerId); view.classList.add('drag'); });
view.addEventListener('pointermove', (e) => { if (!pan) return; S.view.x = pan.vx + e.clientX - pan.x; S.view.y = pan.vy + e.clientY - pan.y; S.view.fit = false; requestDraw(); });
view.addEventListener('pointerup', () => { pan = null; view.classList.remove('drag'); });
view.addEventListener('dblclick', () => { S.view.fit = true; requestDraw(); });
window.addEventListener('resize', requestDraw);

// ---------------- side panels ----------------
function thumbOf(im) {
  const c = document.createElement('canvas'), s = 88; c.width = s; c.height = s;
  const x = c.getContext('2d');
  x.fillStyle = '#2a2d36'; x.fillRect(0, 0, s, s);
  const t = document.createElement('canvas'); t.width = im.w; t.height = im.h;
  t.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(outputOf(im)), im.w, im.h), 0, 0);
  const z = Math.min((s - 8) / im.w, (s - 8) / im.h);
  x.imageSmoothingQuality = 'high';
  x.drawImage(t, (s - im.w * z) / 2, (s - im.h * z) / 2, im.w * z, im.h * z);
  return c;
}
function refreshThumbs() {
  const els = document.querySelectorAll('.img-item');
  if (els.length !== S.images.length) { renderImages(); return; }
  S.images.forEach((im, i) => { const old = els[i].querySelector('canvas'); old.replaceWith(thumbOf(im)); });
}
function renderImages() {
  const list = $('imgList'); list.innerHTML = '';
  S.images.forEach((im, i) => {
    const el = document.createElement('div'); el.className = 'img-item' + (i === S.cur ? ' on' : '');
    el.appendChild(thumbOf(im));
    el.insertAdjacentHTML('beforeend', `<div class="txt"><div class="nm" title="${esc(im.path || im.name)}">${esc(im.name)}</div><div class="sz">${im.w} × ${im.h}</div></div><button class="rm" title="Remove from list">×</button>`);
    el.onclick = (e) => { if (e.target.classList.contains('rm')) { e.stopPropagation(); removeImage(i); return; } S.cur = i; S.view.fit = true; renderImages(); invalidate(); };
    list.appendChild(el);
  });
  $('imgCount').textContent = S.images.length;
}
const stripCss = (cols) => (cols.length ? `linear-gradient(90deg, ${cols.map((c, k) => `${c} ${((k + 0.5) / cols.length) * 100}%`).join(', ')})` : '#333');
function newStrip(g) {
  return g.strip.map((hex) => {
    const i = S.pal.map.get(parseInt(hex.slice(1), 16));
    return i === undefined ? hex : E.rgbToHex(S.lut[3 * i], S.lut[3 * i + 1], S.lut[3 * i + 2]);
  });
}
function renderGroups() {
  const list = $('groupList'); list.innerHTML = '';
  if (!S.grp) { $('grpCount').textContent = 0; return; }
  S.grp.groups.forEach((g, i) => {
    if (g.share < 0.0005) return;
    const t = S.targets[i], baseHex = E.labToHex(g.base), tHex = t ? E.labToHex(t) : baseHex;
    const el = document.createElement('div'); el.className = 'group' + (t ? ' changed' : ''); el.dataset.i = i;
    el.innerHTML = `
      <input type="checkbox" ${S.sel.has(i) ? 'checked' : ''} title="Select to merge">
      <div class="strips"><div class="strip old" style="background:${stripCss(g.strip)}"></div><div class="strip new" style="background:${t ? stripCss(newStrip(g)) : 'none'}"></div></div>
      <button class="target" style="background:${tHex}" title="Change this color"></button>
      <div class="gmeta"><span><span class="hex">${baseHex}</span>${t ? ` <span class="arrow">→</span> <span class="hex">${tHex}</span>` : ''}</span><span>${(g.share * 100).toFixed(g.share < 0.01 ? 1 : 0)}% ${t ? '<button class="rst" title="Back to original">Reset</button>' : ''}</span></div>`;
    el.querySelector('input').onchange = (e) => { e.target.checked ? S.sel.add(i) : S.sel.delete(i); updateButtons(); };
    el.querySelector('.target').onclick = (e) => openPicker(i, e.currentTarget);
    const rst = el.querySelector('.rst'); if (rst) rst.onclick = () => { pushUndo(); S.targets[i] = null; updateLUTForGroup(i); renderAll(); };
    el.onmouseenter = () => { S.hover = i; invalidate(); };
    el.onmouseleave = () => { S.hover = -1; invalidate(); };
    list.appendChild(el);
  });
  $('grpCount').textContent = list.children.length;
}
function updateButtons() {
  const has = S.images.length > 0, changed = S.targets.some(Boolean);
  $('btnExport').disabled = !has; $('btnCompare').disabled = !has;
  $('btnUndo').disabled = !S.undo.length; $('btnRedo').disabled = !S.redo.length;
  $('btnMerge').disabled = S.sel.size < 2; $('btnResetAll').disabled = !changed;
  $('btnSavePreset').disabled = !changed;
  const n = S.images.length;
  $('stLeft').textContent = n && S.pal ? `${n} image${n > 1 ? 's' : ''} · ${S.pal.count.toLocaleString('en')} unique colors · ${S.grp.groups.length} groups${changed ? ` · ${S.targets.filter(Boolean).length} changed` : ''}` : 'No images loaded';
}
function renderAll() { renderImages(); renderGroups(); updateButtons(); invalidate(); }
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------- color picker ----------------
const pk = { gi: -1, h: 0, s: 1, v: 1, pending: false, startTargets: null, anchor: null };
const svC = $('pkSV'), hueC = $('pkHue');
function openPicker(gi, anchor) {
  if (pk.gi >= 0) closePicker(false);
  pk.gi = gi; pk.anchor = anchor;
  const g = S.grp.groups[gi], cur = S.targets[gi] || g.base;
  const [r, gg, b] = E.oklabToRgb(...cur);
  Object.assign(pk, rgbToHsv(r, gg, b));
  pk.startTargets = S.targets.slice();
  $('pkOld').style.background = E.labToHex(g.base);
  $('picker').hidden = false;
  const rr = anchor.getBoundingClientRect(), P = $('picker');
  const top = Math.min(window.innerHeight - P.offsetHeight - 10, Math.max(10, rr.top - 40));
  P.style.left = Math.max(10, document.querySelector('.panel.right').getBoundingClientRect().left - P.offsetWidth - 12) + 'px'; P.style.top = top + 'px';
  drawPicker();
}
function closePicker(render = true) {
  if (pk.gi < 0) return;
  // commit one undo step for the whole picking session
  const changed = JSON.stringify(pk.startTargets) !== JSON.stringify(S.targets);
  if (changed) { S.undo.push({ ...snapshot(), targets: pk.startTargets }); S.redo = []; }
  pk.gi = -1; $('picker').hidden = true; if (render) { renderGroups(); refreshThumbs(); invalidate(); } updateButtons();
}
function drawPicker() {
  const x = svC.getContext('2d'), W = svC.width, H = svC.height;
  const [hr, hg, hb] = hsvToRgb(pk.h, 1, 1);
  x.fillStyle = `rgb(${hr},${hg},${hb})`; x.fillRect(0, 0, W, H);
  let gr = x.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, '#fff'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, W, H);
  gr = x.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, '#000'); x.fillStyle = gr; x.fillRect(0, 0, W, H);
  const px = pk.s * W, py = (1 - pk.v) * H;
  x.lineWidth = 2; x.strokeStyle = pk.v > 0.6 && pk.s < 0.5 ? '#222' : '#fff'; x.beginPath(); x.arc(px, py, 6, 0, 7); x.stroke();
  const y = hueC.getContext('2d'), hw = hueC.width, hh = hueC.height;
  const hg2 = y.createLinearGradient(0, 0, hw, 0);
  for (let k = 0; k <= 6; k++) { const c = hsvToRgb(k / 6, 1, 1); hg2.addColorStop(k / 6, `rgb(${c})`); }
  y.fillStyle = hg2; y.fillRect(0, 0, hw, hh);
  y.strokeStyle = '#fff'; y.lineWidth = 2; y.strokeRect(pk.h * hw - 3, 1, 6, hh - 2);
  const hex = E.rgbToHex(...hsvToRgb(pk.h, pk.s, pk.v));
  $('pkNew').style.background = hex;
  if (document.activeElement !== $('pkHex')) $('pkHex').value = hex;
}
function applyPicker() {
  const rgb = hsvToRgb(pk.h, pk.s, pk.v);
  S.targets[pk.gi] = E.rgbToOklab(...rgb);
  drawPicker();
  if (pk.pending) return; pk.pending = true;
  requestAnimationFrame(() => {
    pk.pending = false; if (pk.gi < 0) return;
    updateLUTForGroup(pk.gi); invalidate();
    const el = document.querySelector(`.group[data-i="${pk.gi}"]`);
    if (el) { el.classList.add('changed'); el.querySelector('.target').style.background = E.rgbToHex(...rgb); el.querySelector('.strip.new').style.background = stripCss(newStrip(S.grp.groups[pk.gi])); }
  });
}
function dragOn(canvas, fn) {
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); fn(e); const mv = (ev) => fn(ev); const up = () => { canvas.removeEventListener('pointermove', mv); canvas.removeEventListener('pointerup', up); }; canvas.addEventListener('pointermove', mv); canvas.addEventListener('pointerup', up); });
}
dragOn(svC, (e) => { const r = svC.getBoundingClientRect(); pk.s = clamp01((e.clientX - r.left) / r.width); pk.v = 1 - clamp01((e.clientY - r.top) / r.height); applyPicker(); });
dragOn(hueC, (e) => { const r = hueC.getBoundingClientRect(); pk.h = clamp01((e.clientX - r.left) / r.width) * 0.9999; applyPicker(); });
$('pkHex').addEventListener('input', (e) => { const v = e.target.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) { Object.assign(pk, rgbToHsv(...E.hexToRgb(v))); applyPicker(); } });
$('pkReset').onclick = () => { const g = S.grp.groups[pk.gi]; Object.assign(pk, rgbToHsv(...E.oklabToRgb(...g.base))); S.targets[pk.gi] = null; updateLUTForGroup(pk.gi); drawPicker(); invalidate(); closePicker(); };
$('pkClose').onclick = closePicker;
document.addEventListener('pointerdown', (e) => { if (pk.gi >= 0 && !$('picker').contains(e.target) && !e.target.classList.contains('target')) closePicker(); }, true);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
function hsvToRgb(h, s, v) {
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}
function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = ((h / 6) % 1 + 1) % 1;
  return { h, s: mx ? d / mx : 0, v: mx };
}

// ---------------- controls ----------------
function setSeg(id, attr, val) { document.querySelectorAll(`#${id} button`).forEach((b) => b.classList.toggle('on', b.dataset[attr] === val)); }
document.querySelectorAll('#modeSeg button').forEach((b) => (b.onclick = () => { if (S.mode === b.dataset.mode) return; if (S.images.length) pushUndo(); S.mode = b.dataset.mode; setSeg('modeSeg', 'mode', S.mode); rebuild(true); renderAll(); }));
document.querySelectorAll('#bgSeg button').forEach((b) => (b.onclick = () => { S.bg = b.dataset.bg; setSeg('bgSeg', 'bg', S.bg); requestDraw(); }));
let slTimer = 0, slUndo = false;
$('grouping').addEventListener('input', (e) => {
  if (!slUndo && S.images.length) { pushUndo(); slUndo = true; }
  S.grouping = +e.target.value; clearTimeout(slTimer);
  slTimer = setTimeout(() => { if (S.images.length) { rebuild(true); renderAll(); } }, 60);
});
$('grouping').addEventListener('change', () => (slUndo = false));
let hkTimer = 0;
$('hueKeep').addEventListener('input', (e) => {
  S.hueKeep = +e.target.value / 100; clearTimeout(hkTimer);
  hkTimer = setTimeout(() => { if (!S.grp) return; S.lut = E.buildLUT(S.pal, S.grp, S.targets, { hueKeep: S.hueKeep }); S.images.forEach((im) => (im.dirty = true)); renderGroups(); refreshThumbs(); invalidate(); }, 30);
});
$('btnMerge').onclick = () => {
  if (S.sel.size < 2) return;
  pushUndo();
  const ids = [...S.sel].sort((a, b) => a - b);
  const keep = ids.reduce((a, b) => (S.grp.groups[b].weight > S.grp.groups[a].weight ? b : a), ids[0]);
  const keepT = S.targets[keep] || ids.map((i) => S.targets[i]).find(Boolean) || null;
  S.grp = E.mergeGroups(S.pal, S.grp, ids);
  const gone = new Set(ids.filter((i) => i !== keep));
  const nt = []; S.targets.forEach((t, i) => { if (!gone.has(i)) nt.push(i === keep ? keepT : t); });
  S.targets = nt; S.sel.clear();
  prepGroupColorLists(); S.lut = E.buildLUT(S.pal, S.grp, S.targets, { hueKeep: S.hueKeep }); S.images.forEach((im) => (im.dirty = true));
  renderAll();
};
$('btnResetAll').onclick = () => { pushUndo(); S.targets = S.targets.map(() => null); S.lut = E.buildLUT(S.pal, S.grp, S.targets, { hueKeep: S.hueKeep }); S.images.forEach((im) => (im.dirty = true)); renderAll(); };
$('btnUndo').onclick = undo; $('btnRedo').onclick = redo;
$('btnFit').onclick = () => { S.view.fit = true; requestDraw(); };
$('btn100').onclick = () => { const im = S.images[S.cur]; if (!im) return; const r = view.getBoundingClientRect(); S.view.zoom = 1; S.view.x = (r.width - im.w) / 2; S.view.y = (r.height - im.h) / 2; S.view.fit = false; requestDraw(); };
const cmp = $('btnCompare');
const setOrig = (v) => { if (S.showOriginal === v) return; S.showOriginal = v; invalidate(); };
cmp.addEventListener('pointerdown', () => setOrig(true));
['pointerup', 'pointerleave'].forEach((ev) => cmp.addEventListener(ev, () => setOrig(false)));

// ---------------- open / drop ----------------
async function browse() {
  if (IS_TAURI) {
    const r = await T.dialog.open({ multiple: true, filters: [{ name: 'Images', extensions: EXTS }] });
    if (r) addImages(Array.isArray(r) ? r : [r]);
  } else $('fileInput').click();
}
$('btnOpen').onclick = browse;
$('emptyBrowse').onclick = (e) => { e.preventDefault(); browse(); };
document.querySelector('.drop-card').onclick = (e) => { if (e.target.id !== 'emptyBrowse') browse(); };
$('fileInput').onchange = (e) => { addImages([...e.target.files]); e.target.value = ''; };
const overlay = $('dropOverlay');
if (IS_TAURI && T.webview) {
  T.webview.getCurrentWebview().onDragDropEvent((ev) => {
    const p = ev.payload;
    if (p.type === 'enter' || p.type === 'over') overlay.classList.add('show');
    else if (p.type === 'leave') overlay.classList.remove('show');
    else if (p.type === 'drop') { overlay.classList.remove('show'); if (p.paths && p.paths.length) addImages(p.paths); }
  });
} else {
  window.addEventListener('dragover', (e) => { e.preventDefault(); overlay.classList.add('show'); });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) overlay.classList.remove('show'); });
  window.addEventListener('drop', (e) => { e.preventDefault(); overlay.classList.remove('show'); addImages([...e.dataTransfer.files]); });
}

// ---------------- export ----------------
const dirOf = (p) => p.slice(0, Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')));
const sepOf = (p) => (p.includes('\\') ? '\\' : '/');
const stem = (n) => n.replace(/\.[^.]+$/, '');
function exportExample() {
  const im = S.images[S.cur] || S.images[0]; if (!im) return;
  $('exExample').textContent = `e.g. ${stem(im.name)}${$('exSuffix').value}.png`;
}
$('btnExport').onclick = () => {
  if (!S.images.length) return;
  $('exFolder').value = S.exportFolder;
  $('exFolder').placeholder = IS_TAURI ? 'Same folder as each source image' : 'Your browser downloads folder';
  $('exPick').disabled = !IS_TAURI;
  exportExample(); $('exportModal').hidden = false;
};
$('exSuffix').oninput = exportExample;
$('exCancel').onclick = () => ($('exportModal').hidden = true);
$('exPick').onclick = async () => { const d = await T.dialog.open({ directory: true }); if (d) { S.exportFolder = d; $('exFolder').value = d; } };
$('exGo').onclick = async () => {
  const suffix = $('exSuffix').value; $('exportModal').hidden = true;
  if (!suffix && !S.exportFolder) { toast('Add a suffix or choose another folder, so the originals are not overwritten.', true); return; }
  let ok = 0; const errs = [];
  for (const im of S.images) {
    const out = outputOf(im);
    try {
      if (IS_TAURI) {
        const folder = S.exportFolder || (im.path ? dirOf(im.path) : '');
        if (!folder) throw new Error('no folder');
        const sep = sepOf(folder);
        let path = `${folder}${sep}${stem(im.name)}${suffix}.png`;
        if ($('exSkip').checked) { let k = 2; while (await T.core.invoke('file_exists', { path })) path = `${folder}${sep}${stem(im.name)}${suffix}_${k++}.png`; }
        const body = new Uint8Array(8 + out.length), dv = new DataView(body.buffer);
        dv.setUint32(0, im.w, true); dv.setUint32(4, im.h, true); body.set(out, 8);
        await T.core.invoke('save_png', body, { headers: { 'x-path': encodeURIComponent(path) } });
      } else {
        const c = document.createElement('canvas'); c.width = im.w; c.height = im.h;
        c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(out), im.w, im.h), 0, 0);
        const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${stem(im.name)}${suffix}.png`; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
      ok++;
    } catch (e) { errs.push(`${im.name}: ${e}`); }
  }
  if (errs.length) toast(`Exported ${ok}, failed ${errs.length}: ${errs[0]}`, true);
  else toast(`Exported ${ok} image${ok > 1 ? 's' : ''}${IS_TAURI ? ' to ' + (S.exportFolder || 'the source folder') : ''}.`);
};

// ---------------- palette presets ----------------
$('btnSavePreset').onclick = async () => {
  const mappings = S.grp.groups.map((g, i) => (S.targets[i] ? { from: E.labToHex(g.base), to: E.labToHex(S.targets[i]) } : null)).filter(Boolean);
  const text = JSON.stringify({ app: 'HueGroups', version: 1, mode: S.mode, grouping: S.grouping, hueKeep: S.hueKeep, mappings }, null, 2);
  if (IS_TAURI) {
    const p = await T.dialog.save({ defaultPath: 'palette.json', filters: [{ name: 'Palette', extensions: ['json'] }] });
    if (!p) return; await T.core.invoke('write_text', { path: p, text }); toast('Palette saved.');
  } else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = 'palette.json'; a.click(); }
};
$('btnLoadPreset').onclick = async () => {
  if (!S.images.length) { toast('Add images first, then load a palette to apply it.', true); return; }
  if (IS_TAURI) {
    const p = await T.dialog.open({ filters: [{ name: 'Palette', extensions: ['json'] }] });
    if (p) applyPreset(await T.core.invoke('read_text', { path: p }));
  } else $('presetInput').click();
};
$('presetInput').onchange = async (e) => { const f = e.target.files[0]; if (f) applyPreset(await f.text()); e.target.value = ''; };
function applyPreset(text) {
  let data; try { data = JSON.parse(text); } catch { toast('That file is not a valid palette.', true); return; }
  if (!data || !Array.isArray(data.mappings)) { toast('That file is not a HueGroups palette.', true); return; }
  pushUndo();
  if (data.mode && data.mode !== S.mode && E.MODES[data.mode]) { S.mode = data.mode; setSeg('modeSeg', 'mode', S.mode); }
  if (typeof data.grouping === 'number') { S.grouping = data.grouping; $('grouping').value = S.grouping; }
  if (typeof data.hueKeep === 'number') { S.hueKeep = data.hueKeep; $('hueKeep').value = Math.round(S.hueKeep * 100); }
  rebuild(true);
  let hits = 0;
  for (const m of data.mappings) {
    const best = E.nearestGroup(S.grp.groups, E.rgbToOklab(...E.hexToRgb(m.from)), PRESET_DIST);
    if (best >= 0) { S.targets[best] = E.rgbToOklab(...E.hexToRgb(m.to)); hits++; }
  }
  S.lut = E.buildLUT(S.pal, S.grp, S.targets, { hueKeep: S.hueKeep }); S.images.forEach((im) => (im.dirty = true));
  renderAll();
  toast(`Palette applied: ${hits} of ${data.mappings.length} colors matched.`, hits === 0);
}

// ---------------- misc ----------------
let toastT = 0;
function toast(msg, err) { const t = $('toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), err ? 6000 : 3500); }
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closePicker(); $('exportModal').hidden = true; return; }
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  const k = e.key.toLowerCase();
  if (e.ctrlKey && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  else if (e.ctrlKey && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
  else if (e.ctrlKey && k === 'o') { e.preventDefault(); browse(); }
  else if (e.ctrlKey && k === 'e') { e.preventDefault(); $('btnExport').click(); }
  else if (k === ' ' && !e.repeat) { e.preventDefault(); setOrig(true); }
  else if (k === 'f') { S.view.fit = true; requestDraw(); }
  else if (k === '1') $('btn100').click();
});
window.addEventListener('keyup', (e) => { if (e.key === ' ') setOrig(false); });
document.addEventListener('contextmenu', (e) => { if (IS_TAURI) e.preventDefault(); });

window.__hg = { S, addImages, E }; // for testing
renderAll();
