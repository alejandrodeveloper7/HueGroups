// HueGroups – UI state and wiring. Color math lives in engine.js / texture.js, the per-mode
// grouping + recolor logic in modes/*.js, file I/O in io.js, the color picker in ui/picker.js.
import * as E from './engine.js';
import * as IO from './io.js';
import { $, esc, setSeg, toast } from './ui/dom.js';
import { createPicker } from './ui/picker.js';
import { ColorBackend } from './modes/color.js';
import { TextureBackend } from './modes/texture.js';
import { base, onBaseChange, t } from './setup.js';
import { wireBase } from './common/dialog.js';

// Max OKLab distance to carry an edit over to a new group: after a regroup (REMAP_DIST)
// and when applying a saved palette (PRESET_DIST, looser because the images differ).
const REMAP_DIST = 0.06, PRESET_DIST = 0.08;
const MODES = ['ui', 'illustration', 'texture'];

const S = {
  images: [],          // {uid, name, path, w, h, src, ...backend caches}
  cur: -1,
  mode: 'illustration', // 'ui' | 'illustration' | 'texture'
  grouping: 50,
  hueKeep: 0.5,
  groups: [],          // active backend's groups: {base, share, strip, weight}
  targets: [],         // per group: null | [L,a,b]
  sel: new Set(),
  hover: -1,
  tool: null,          // null | 'pick' | 'newgroup'
  busy: 0,             // running rebuilds / exports
  showOriginal: false,
  bg: 'checker',
  view: { zoom: 1, x: 0, y: 0, fit: true },
  undo: [], redo: [],
  exportFolder: '',
  renderTick: 0,
};

const color = new ColorBackend();
const texture = new TextureBackend(() => { invalidate(); refreshThumbsSoon(); renderGroupStrips(); });
const backend = () => (S.mode === 'texture' ? texture : color);
const editsOf = (skip) => S.groups.map((g, i) => [g.base, S.targets[i], i]).filter((x) => x[1] && !(skip && skip.includes(x[2])));

// ---------------- loading ----------------
async function addImages(items) {
  const list = items.filter((it) => IO.isImageName(typeof it === 'string' ? it : it.name));
  if (!list.length) { toast(t('fail.format'), true); return; }
  const errors = [];
  for (const it of list) {
    if (typeof it === 'string' && S.images.some((im) => im.path === it)) continue;
    try { S.images.push(typeof it === 'string' ? await IO.loadFromPath(it) : await IO.loadFromFile(it)); }
    catch (e) { errors.push(String(e)); }
  }
  if (errors.length) toast(t('fail.open', errors.length, errors[0]), true);
  if (S.cur < 0 && S.images.length) S.cur = 0;
  pushUndo();
  S.view.fit = true;
  renderImages();
  await rebuild(true);
}
async function removeImage(i) {
  pushUndo();
  S.images.splice(i, 1);
  if (S.cur >= S.images.length) S.cur = S.images.length - 1;
  await rebuild(true);
}

// ---------------- grouping / recolor ----------------
let buildSeq = 0;
// Rebuild groups with the active backend; keep color edits by matching group base colors.
async function rebuild(keepEdits) {
  const seq = ++buildSeq, old = keepEdits ? editsOf() : [];
  setBusy(+1);
  try {
    const groups = await backend().rebuild(S.images, { mode: S.mode, grouping: S.grouping });
    if (seq !== buildSeq) return;
    setGroups(groups, old);
    await recolorAll();
  } catch (e) { console.error(e); toast(t('fail.group', e.message || e), true); }
  finally { setBusy(-1); }
  if (seq === buildSeq) renderAll();
}
function setGroups(groups, oldEdits = []) {
  S.groups = groups; S.targets = groups.map(() => null); S.sel.clear();
  for (const [base, tgt] of oldEdits) {
    const best = E.nearestGroup(groups, base, REMAP_DIST, (i) => !!S.targets[i]);
    if (best >= 0) S.targets[best] = tgt;
  }
}
const recolorAll = () => backend().setTargets(S.images, S.targets, S.hueKeep);
function setBusy(d) {
  S.busy = Math.max(0, S.busy + d);
  $('viewer').classList.toggle('busy', S.busy > 0 && S.mode === 'texture');
  updateButtons();
}

// ---------------- undo ----------------
function snapshot() {
  return { images: S.images.slice(), cur: S.cur, mode: S.mode, grouping: S.grouping, targets: S.targets.slice(), model: backend().snapshot() };
}
function pushUndo() { S.undo.push(snapshot()); if (S.undo.length > 100) S.undo.shift(); S.redo = []; updateButtons(); }
async function restore(s) {
  if (s.mode !== S.mode && S.mode === 'texture') texture.release();
  Object.assign(S, { images: s.images, cur: s.cur, mode: s.mode, grouping: s.grouping });
  $('grouping').value = S.grouping; setSeg('modeSeg', 'mode', S.mode);
  setBusy(+1);
  try {
    S.groups = await backend().restore(S.images, s.model, { mode: S.mode, grouping: S.grouping });
    S.targets = S.groups.map((_, i) => s.targets[i] || null); S.sel.clear();
    await recolorAll();
  } catch (e) { console.error(e); toast(t('fail.undo', e.message || e), true); }
  finally { setBusy(-1); }
  renderAll();
}
async function undo() { if (!S.undo.length || S.busy) return; S.redo.push(snapshot()); await restore(S.undo.pop()); updateButtons(); }
async function redo() { if (!S.redo.length || S.busy) return; S.undo.push(snapshot()); await restore(S.redo.pop()); updateButtons(); }

// ---------------- viewer ----------------
const view = $('view'), vctx = view.getContext('2d');
const imgCanvas = document.createElement('canvas'), ictx = imgCanvas.getContext('2d');
let imgCanvasKey = '';
function shownPixels(im) {
  if (S.showOriginal) return { data: im.src, w: im.w, h: im.h };
  const b = backend(), hovering = S.hover >= 0 && S.groups.length > 0;
  const out = b.output(im, { preview: hovering });
  if (!hovering) return out;
  const mk = b.mask(im, S.hover);
  return mk && mk.w === out.w && mk.h === out.h ? { data: highlight(out.data, mk.m), w: out.w, h: out.h } : out;
}
function drawView() {
  const dpr = window.devicePixelRatio || 1, rect = view.getBoundingClientRect();
  if (view.width !== Math.round(rect.width * dpr) || view.height !== Math.round(rect.height * dpr)) { view.width = Math.round(rect.width * dpr); view.height = Math.round(rect.height * dpr); }
  vctx.setTransform(1, 0, 0, 1, 0, 0);
  vctx.clearRect(0, 0, view.width, view.height);
  const im = S.images[S.cur];
  $('empty').style.display = im ? 'none' : 'flex';
  if (!im) return;
  if (S.mode === 'texture') texture.setCurrent(im);
  if (S.view.fit) fitView();
  const z = S.view.zoom * dpr, ox = S.view.x * dpr, oy = S.view.y * dpr, w = im.w * z, h = im.h * z;
  if (S.bg === 'checker') {
    const s = 10 * dpr;
    vctx.save(); vctx.beginPath(); vctx.rect(ox, oy, w, h); vctx.clip();
    vctx.fillStyle = '#cfcfcf'; vctx.fillRect(ox, oy, w, h); vctx.fillStyle = '#efefef';
    const x0 = Math.max(ox, 0), y0 = Math.max(oy, 0), x1 = Math.min(ox + w, view.width), y1 = Math.min(oy + h, view.height);
    for (let y = Math.floor((y0 - oy) / s); y * s + oy < y1; y++) for (let x = Math.floor((x0 - ox) / s); x * s + ox < x1; x++) if ((x + y) & 1) vctx.fillRect(ox + x * s, oy + y * s, s, s);
    vctx.restore();
  } else { vctx.fillStyle = S.bg === 'dark' ? '#2a2b30' : '#f2f2f2'; vctx.fillRect(ox, oy, w, h); }
  const key = `${S.cur}|${S.showOriginal}|${S.hover}|${S.renderTick}`;
  if (key !== imgCanvasKey) {
    imgCanvasKey = key;
    const px = shownPixels(im);
    imgCanvas.width = px.w; imgCanvas.height = px.h;
    ictx.putImageData(new ImageData(new Uint8ClampedArray(px.data), px.w, px.h), 0, 0);
  }
  vctx.imageSmoothingEnabled = S.view.zoom * (imgCanvas.width / im.w) < 2;
  vctx.imageSmoothingQuality = 'high';
  vctx.drawImage(imgCanvas, ox, oy, w, h);
  $('origBadge').classList.toggle('show', S.showOriginal);
  const res = imgCanvas.width !== im.w ? ` · ${t('preview')}` : '';
  $('stRight').textContent = `${im.w} × ${im.h} px · ${Math.round(S.view.zoom * 100)}%${res}`;
}
function highlight(data, m) {
  const out = new Uint8ClampedArray(data);
  for (let p = 0; p < m.length; p++) {
    const k = m[p]; if (k >= 0.999) continue;
    const o = p << 2, gray = (out[o] * 0.3 + out[o + 1] * 0.59 + out[o + 2] * 0.11) * 0.35 + 40, f = 1 - k;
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
function invalidate() { S.renderTick++; requestDraw(); }
const imageCoords = (e) => { const r = view.getBoundingClientRect(); return [Math.floor((e.clientX - r.left - S.view.x) / S.view.zoom), Math.floor((e.clientY - r.top - S.view.y) / S.view.zoom)]; };

view.addEventListener('wheel', (e) => { e.preventDefault(); const r = view.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
let pan = null;
view.addEventListener('pointerdown', (e) => { pan = { x: e.clientX, y: e.clientY, vx: S.view.x, vy: S.view.y, moved: false }; view.setPointerCapture(e.pointerId); view.classList.add('drag'); });
view.addEventListener('pointermove', (e) => {
  if (!pan) return;
  if (Math.abs(e.clientX - pan.x) + Math.abs(e.clientY - pan.y) > 4) pan.moved = true;
  if (!pan.moved) return;
  S.view.x = pan.vx + e.clientX - pan.x; S.view.y = pan.vy + e.clientY - pan.y; S.view.fit = false; requestDraw();
});
view.addEventListener('pointerup', (e) => { const click = pan && !pan.moved; pan = null; view.classList.remove('drag'); if (click) onImageClick(e); });
view.addEventListener('dblclick', () => { S.view.fit = true; requestDraw(); });
window.addEventListener('resize', requestDraw);

// Click on the image. "Pick" finds the group there and opens its color. "New group" (texture
// mode) makes a group from that spot: the manual fix for a material the grouping missed.
async function onImageClick(e) {
  const im = S.images[S.cur]; if (!im || !S.tool || S.busy) return;
  const [x, y] = imageCoords(e);
  if (x < 0 || y < 0 || x >= im.w || y >= im.h) return;
  if (S.tool === 'newgroup' && S.mode === 'texture') {
    pushUndo(); setBusy(+1);
    const keep = editsOf();
    let gi = -1;
    try {
      gi = await texture.addGroupAt(S.images, im, x, y);
      setGroups(texture.groups, keep);
      await recolorAll();
    } catch (err) { console.error(err); toast(t('fail.newGroup', err.message || err), true); }
    finally { setBusy(-1); }
    setTool(null); renderAll();
    if (gi >= 0) focusGroup(gi, true); else toast(t('nothingThere'), true);
    return;
  }
  const gi = backend().groupAt(im, x, y);
  if (gi < 0) { toast(t('noGroupThere'), true); return; }
  setTool(null); focusGroup(gi, true);
}
function focusGroup(gi, openIt) {
  const el = document.querySelector(`.group[data-i="${gi}"]`); if (!el) return;
  el.scrollIntoView({ block: 'nearest' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 900);
  if (openIt) picker.open(gi, el.querySelector('.target'));
}
function setTool(tool) {
  S.tool = tool && S.tool !== tool ? tool : null;
  $('btnPick').classList.toggle('on', S.tool === 'pick');
  $('btnNewGroup').classList.toggle('on', S.tool === 'newgroup');
  view.classList.toggle('tool', !!S.tool);
  $('toolHint').textContent = S.tool ? t(`hint.${S.tool}`) : '';
}

// ---------------- side panels ----------------
function thumbOf(im) {
  const c = document.createElement('canvas'), s = 88; c.width = s; c.height = s;
  const x = c.getContext('2d');
  x.fillStyle = '#2a2d36'; x.fillRect(0, 0, s, s);
  const px = backend().output(im, { preview: true }), t = document.createElement('canvas'); t.width = px.w; t.height = px.h;
  t.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.data), px.w, px.h), 0, 0);
  const z = Math.min((s - 8) / im.w, (s - 8) / im.h);
  x.imageSmoothingQuality = 'high';
  x.drawImage(t, (s - im.w * z) / 2, (s - im.h * z) / 2, im.w * z, im.h * z);
  return c;
}
function refreshThumbs() {
  const els = document.querySelectorAll('.img-item');
  if (els.length !== S.images.length) { renderImages(); return; }
  S.images.forEach((im, i) => els[i].querySelector('canvas').replaceWith(thumbOf(im)));
}
let thumbT = 0;
function refreshThumbsSoon() { clearTimeout(thumbT); thumbT = setTimeout(refreshThumbs, 150); }
function renderImages() {
  const list = $('imgList'); list.innerHTML = '';
  S.images.forEach((im, i) => {
    const el = document.createElement('div'); el.className = 'img-item' + (i === S.cur ? ' on' : '');
    el.appendChild(thumbOf(im));
    el.insertAdjacentHTML('beforeend', `<div class="txt"><div class="nm" title="${esc(im.path || im.name)}">${esc(im.name)}</div><div class="sz">${im.w} × ${im.h}</div></div><button class="rm" title="${esc(t('remove'))}">×</button>`);
    el.onclick = (e) => { if (e.target.classList.contains('rm')) { e.stopPropagation(); if (!S.busy) removeImage(i); return; } S.cur = i; S.view.fit = true; renderImages(); invalidate(); };
    list.appendChild(el);
  });
  $('imgCount').textContent = S.images.length;
}
const stripCss = (cols) => (cols.length ? `linear-gradient(90deg, ${cols.map((c, k) => `${c} ${((k + 0.5) / cols.length) * 100}%`).join(', ')})` : '#333');
function renderGroups() {
  const list = $('groupList'); list.innerHTML = '';
  S.groups.forEach((g, i) => {
    if (g.share < 0.0005) return;
    const tgt = S.targets[i], baseHex = E.labToHex(g.base), tHex = tgt ? E.labToHex(tgt) : baseHex;
    const el = document.createElement('div'); el.className = 'group' + (tgt ? ' changed' : ''); el.dataset.i = i;
    el.innerHTML = `
      <input type="checkbox" ${S.sel.has(i) ? 'checked' : ''} title="${esc(t('selectTip'))}">
      <div class="strips"><div class="strip old" style="background:${stripCss(g.strip)}"></div><div class="strip new" style="background:${tgt ? stripCss(backend().newStrip(i)) : 'none'}"></div></div>
      <button class="target" style="background:${tHex}" title="${esc(t('changeTip'))}"></button>
      <div class="gmeta"><span><span class="hex">${baseHex}</span>${tgt ? ` <span class="arrow">→</span> <span class="hex">${tHex}</span>` : ''}</span><span>${(g.share * 100).toFixed(g.share < 0.01 ? 1 : 0)}% ${tgt ? `<button class="rst" title="${esc(t('resetTip'))}">${esc(t('reset'))}</button>` : ''}</span></div>`;
    el.querySelector('input').onchange = (e) => { e.target.checked ? S.sel.add(i) : S.sel.delete(i); updateButtons(); };
    el.querySelector('.target').onclick = (e) => picker.open(i, e.currentTarget);
    const rst = el.querySelector('.rst'); if (rst) rst.onclick = async () => { pushUndo(); S.targets[i] = null; await recolorAll(); renderAll(); };
    el.onmouseenter = () => { S.hover = i; invalidate(); };
    el.onmouseleave = () => { S.hover = -1; invalidate(); };
    list.appendChild(el);
  });
  $('grpCount').textContent = list.children.length;
}
// Update only the "new" strips (texture recolors arrive asynchronously).
function renderGroupStrips() {
  document.querySelectorAll('.group').forEach((el) => { const i = +el.dataset.i; if (S.targets[i] && S.groups[i]) el.querySelector('.strip.new').style.background = stripCss(backend().newStrip(i)); });
}
function updateButtons() {
  const has = S.images.length > 0, changed = S.targets.some(Boolean), busy = S.busy > 0, tex = S.mode === 'texture';
  $('btnExport').disabled = !has || busy; $('btnCompare').disabled = !has;
  $('btnUndo').disabled = !S.undo.length || busy; $('btnRedo').disabled = !S.redo.length || busy;
  $('btnMerge').disabled = S.sel.size < 2 || busy; $('btnResetAll').disabled = !changed || busy;
  $('btnSavePreset').disabled = !changed;
  $('btnPick').disabled = !has || busy; $('btnNewGroup').disabled = !has || busy;
  $('btnNewGroup').hidden = !tex;
  const n = S.images.length, stats = backend().stats();
  $('stLeft').textContent = busy && tex ? t('working')
    : n ? [t('imageCount', n), stats && t(...stats), t('groupCount', S.groups.length), changed && t('changedCount', S.targets.filter(Boolean).length)].filter(Boolean).join(' · ') : t('noImages');
}
function renderAll() { renderImages(); renderGroups(); updateButtons(); invalidate(); }

// ---------------- color picker ----------------
let pickStart = null;
const picker = createPicker({
  base: (gi) => S.groups[gi].base,
  current: (gi) => S.targets[gi],
  open: () => { pickStart = S.targets.slice(); },
  input: async (gi, lab) => {
    S.targets[gi] = lab;
    await backend().updateGroup(S.images, gi, S.targets, S.hueKeep);
    invalidate();
    const el = document.querySelector(`.group[data-i="${gi}"]`);
    if (el && lab) { el.classList.add('changed'); el.querySelector('.target').style.background = E.labToHex(lab); el.querySelector('.strip.new').style.background = stripCss(backend().newStrip(gi)); }
  },
  // one undo step for the whole picking session
  close: () => {
    if (pickStart && JSON.stringify(pickStart) !== JSON.stringify(S.targets)) { S.undo.push({ ...snapshot(), targets: pickStart }); S.redo = []; }
    pickStart = null; renderGroups(); refreshThumbs(); invalidate(); updateButtons();
  },
});

// ---------------- controls ----------------
async function setMode(mode) {
  if (S.mode === mode || S.busy || !MODES.includes(mode)) return;
  if (S.images.length) pushUndo();
  if (S.mode === 'texture') texture.release();
  S.mode = mode; setSeg('modeSeg', 'mode', S.mode); setTool(null);
  await rebuild(true);
}
document.querySelectorAll('#modeSeg button').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
document.querySelectorAll('#bgSeg button').forEach((b) => (b.onclick = () => { S.bg = b.dataset.bg; setSeg('bgSeg', 'bg', S.bg); requestDraw(); }));
let slTimer = 0, slUndo = false;
$('grouping').addEventListener('input', (e) => {
  if (!slUndo && S.images.length) { pushUndo(); slUndo = true; }
  S.grouping = +e.target.value; clearTimeout(slTimer);
  slTimer = setTimeout(() => { if (S.images.length) rebuild(true); }, S.mode === 'texture' ? 200 : 60);
});
$('grouping').addEventListener('change', () => (slUndo = false));
let hkTimer = 0;
$('hueKeep').addEventListener('input', (e) => {
  S.hueKeep = +e.target.value / 100; clearTimeout(hkTimer);
  hkTimer = setTimeout(async () => { if (!S.groups.length) return; await recolorAll(); renderGroups(); refreshThumbs(); invalidate(); }, 30);
});
$('btnMerge').onclick = async () => {
  if (S.sel.size < 2 || S.busy) return;
  pushUndo();
  const ids = [...S.sel].sort((a, b) => a - b), keep = ids.reduce((a, b) => (S.groups[b].weight > S.groups[a].weight ? b : a), ids[0]);
  const keepBase = S.groups[keep].base, keepT = S.targets[keep] || ids.map((i) => S.targets[i]).find(Boolean) || null;
  const others = editsOf(ids);
  setBusy(+1);
  try {
    const groups = await backend().merge(S.images, ids);
    setGroups(groups, others);
    // the merged group keeps the edit of its members
    if (keepT) { const gi = E.nearestGroup(groups, keepBase, Infinity, (i) => !!S.targets[i]); if (gi >= 0) S.targets[gi] = keepT; }
    await recolorAll();
  } catch (e) { console.error(e); toast(t('fail.merge', e.message || e), true); }
  finally { setBusy(-1); }
  renderAll();
};
$('btnResetAll').onclick = async () => { pushUndo(); S.targets = S.targets.map(() => null); await recolorAll(); renderAll(); };
$('btnUndo').onclick = undo; $('btnRedo').onclick = redo;
$('btnPick').onclick = () => setTool('pick');
$('btnNewGroup').onclick = () => setTool('newgroup');
$('btnFit').onclick = () => { S.view.fit = true; requestDraw(); };
$('btn100').onclick = () => { const im = S.images[S.cur]; if (!im) return; const r = view.getBoundingClientRect(); S.view.zoom = 1; S.view.x = (r.width - im.w) / 2; S.view.y = (r.height - im.h) / 2; S.view.fit = false; requestDraw(); };
const cmp = $('btnCompare');
const setOrig = (v) => { if (S.showOriginal === v) return; S.showOriginal = v; invalidate(); };
cmp.addEventListener('pointerdown', () => setOrig(true));
['pointerup', 'pointerleave'].forEach((ev) => cmp.addEventListener(ev, () => setOrig(false)));

// ---------------- open / drop ----------------
async function browse() {
  if (IO.IS_TAURI) { const r = await IO.openImagesDialog(); if (r) addImages(Array.isArray(r) ? r : [r]); }
  else $('fileInput').click();
}
$('btnOpen').onclick = browse;
$('emptyBrowse').onclick = (e) => { e.preventDefault(); browse(); };
document.querySelector('.drop-card').onclick = (e) => { if (e.target.id !== 'emptyBrowse') browse(); };
$('fileInput').onchange = (e) => { addImages([...e.target.files]); e.target.value = ''; };
const overlay = $('dropOverlay');
if (IO.IS_TAURI && IO.T.webview) {
  IO.T.webview.getCurrentWebview().onDragDropEvent((ev) => {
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
function exportExample() {
  const im = S.images[S.cur] || S.images[0]; if (!im) return;
  $('exExample').textContent = t('example', `${IO.stem(im.name)}${$('exSuffix').value}.png`);
}
$('btnExport').onclick = () => {
  if (!S.images.length || S.busy) return;
  $('exFolder').value = S.exportFolder;
  $('exFolder').placeholder = t(IO.IS_TAURI ? 'sameFolder' : 'browserFolder');
  $('exPick').disabled = !IO.IS_TAURI;
  exportExample(); $('exportModal').hidden = false;
};
$('exSuffix').oninput = exportExample;
$('exCancel').onclick = () => ($('exportModal').hidden = true);
$('exPick').onclick = async () => { const d = await IO.pickFolderDialog(); if (d) { S.exportFolder = d; $('exFolder').value = d; } };
$('exGo').onclick = async () => {
  const suffix = $('exSuffix').value; $('exportModal').hidden = true;
  if (!suffix && !S.exportFolder) { toast(t('needSuffix'), true); return; }
  let ok = 0; const errs = [], n = S.images.length;
  setBusy(+1);
  for (const im of S.images) {
    try {
      if (S.mode === 'texture') toast(t('rendering', ok + errs.length + 1, n), false, true);
      const out = await backend().exportPixels(im);
      if (IO.IS_TAURI) {
        const folder = S.exportFolder || (im.path ? IO.dirOf(im.path) : '');
        if (!folder) throw new Error(t('noFolder'));
        const sep = IO.sepOf(folder);
        let path = `${folder}${sep}${IO.stem(im.name)}${suffix}.png`;
        if ($('exSkip').checked) { let k = 2; while (await IO.fileExists(path)) path = `${folder}${sep}${IO.stem(im.name)}${suffix}_${k++}.png`; }
        await IO.savePng(path, im.w, im.h, out);
      } else await IO.downloadPng(`${IO.stem(im.name)}${suffix}.png`, im.w, im.h, out);
      ok++;
    } catch (e) { errs.push(`${im.name}: ${e}`); }
  }
  setBusy(-1);
  if (errs.length) toast(t('exportedSome', ok, errs.length, errs[0]), true);
  else toast(t('exported', ok, IO.IS_TAURI ? S.exportFolder || t('sourceFolder') : ''));
};

// ---------------- palette presets ----------------
$('btnSavePreset').onclick = async () => {
  const mappings = S.groups.map((g, i) => (S.targets[i] ? { from: E.labToHex(g.base), to: E.labToHex(S.targets[i]) } : null)).filter(Boolean);
  const text = JSON.stringify({ app: 'HueGroups', version: 1, mode: S.mode, grouping: S.grouping, hueKeep: S.hueKeep, mappings }, null, 2);
  if (IO.IS_TAURI) { const p = await IO.saveJsonDialog('palette.json'); if (!p) return; await IO.writeText(p, text); toast(t('paletteSaved')); }
  else IO.download('palette.json', new Blob([text], { type: 'application/json' }));
};
$('btnLoadPreset').onclick = async () => {
  if (!S.images.length) { toast(t('imagesFirst'), true); return; }
  if (IO.IS_TAURI) { const p = await IO.openJsonDialog(); if (p) applyPreset(await IO.readText(p)); }
  else $('presetInput').click();
};
$('presetInput').onchange = async (e) => { const f = e.target.files[0]; if (f) applyPreset(await f.text()); e.target.value = ''; };
async function applyPreset(text) {
  let data; try { data = JSON.parse(text); } catch { toast(t('fail.palette'), true); return; }
  if (!data || !Array.isArray(data.mappings)) { toast(t('fail.palette'), true); return; }
  pushUndo();
  if (data.mode && data.mode !== S.mode && MODES.includes(data.mode)) { if (S.mode === 'texture') texture.release(); S.mode = data.mode; setSeg('modeSeg', 'mode', S.mode); }
  if (typeof data.grouping === 'number') { S.grouping = data.grouping; $('grouping').value = S.grouping; }
  if (typeof data.hueKeep === 'number') { S.hueKeep = data.hueKeep; $('hueKeep').value = Math.round(S.hueKeep * 100); }
  await rebuild(true);
  let hits = 0;
  for (const m of data.mappings) {
    const best = E.nearestGroup(S.groups, E.rgbToOklab(...E.hexToRgb(m.from)), PRESET_DIST);
    if (best >= 0) { S.targets[best] = E.rgbToOklab(...E.hexToRgb(m.to)); hits++; }
  }
  await recolorAll();
  renderAll();
  toast(t('paletteApplied', hits, data.mappings.length), hits === 0);
}

// ---------------- keys ----------------
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { picker.close(); setTool(null); $('exportModal').hidden = true; return; }
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  const k = e.key.toLowerCase();
  if (e.ctrlKey && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  else if (e.ctrlKey && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
  else if (e.ctrlKey && k === 'o') { e.preventDefault(); browse(); }
  else if (e.ctrlKey && k === 'e') { e.preventDefault(); $('btnExport').click(); }
  else if (k === ' ' && !e.repeat) { e.preventDefault(); setOrig(true); }
  else if (k === 'f') { S.view.fit = true; requestDraw(); }
  else if (k === '1') $('btn100').click();
  else if (k === 'i') setTool('pick');
  else if (k === 'n' && S.mode === 'texture') setTool('newgroup');
});
window.addEventListener('keyup', (e) => { if (e.key === ' ') setOrig(false); });
document.addEventListener('contextmenu', (e) => { if (IO.IS_TAURI) e.preventDefault(); });

// ---------------- language, color and new versions (common base) ----------------
/** Everything that shows a text. Also after changing the language. */
function renderTexts() {
  base.localize();
  $('toolHint').textContent = S.tool ? t(`hint.${S.tool}`) : '';
  renderAll();
}
const refreshBase = wireBase(base, { settings: $('btnSettings'), update: $('btnUpdate'), failed: (msg) => toast(msg, true) });
onBaseChange((name) => { if (name === 'lang') renderTexts(); refreshBase(); });

window.__hg = { S, addImages, E, backend, rebuild, setMode, onImageClick, setTool, picker }; // for testing
renderTexts();
