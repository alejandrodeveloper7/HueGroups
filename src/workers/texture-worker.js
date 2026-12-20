// Texture mode worker: holds the full-res sources and the heavy analysis, so the UI never
// freezes on 4K textures. Protocol: {id, op, ...args} -> {id, ok, result} | {id, ok:false, error}.
import * as TX from '../texture.js';

const images = new Map();   // uid -> { src, w, h, an }
let order = [];             // uids of the current batch, in list order
let cl = null, table = null, model = null, clusterKey = '';

function ensureModel(grouping, keepTable) {
  const key = order.join(',');
  if (!cl || key !== clusterKey) { cl = TX.clusterTextures(order.map((u) => images.get(u).an)); clusterKey = key; keepTable = false; }
  if (!keepTable || !table) table = TX.groupClusters(cl, grouping);
  return rebuildModel();
}
function rebuildModel() {
  model = TX.buildTextureModel(order.map((u) => images.get(u).an), cl, table);
  table = model.table;
  return summary();
}
// What the UI needs: groups + per-image assignment (copied, small at work res).
function summary() {
  return {
    groups: model.groups,
    assigns: Object.fromEntries(order.map((u, k) => [u, model.assigns[k]])),
    snapshot: { centers: cl.centers.slice(), counts: cl.counts.slice(), table: table.slice(), key: clusterKey },
  };
}

const ops = {
  add({ uid, w, h, src }) {
    if (!images.has(uid)) {
      const s = new Uint8ClampedArray(src);
      images.set(uid, { src: s, w, h, an: TX.analyzeTexture(s, w, h) });
    }
    const an = images.get(uid).an;
    return { W: an.W, H: an.H, preview: an.preview.slice() };
  },
  remove({ uid }) { images.delete(uid); return true; },
  group({ uids, grouping }) { order = uids; return ensureModel(grouping, false); },
  merge({ ids }) { table = TX.mergeTable(table, ids); return rebuildModel(); },
  addAt({ uid, x, y }) {
    const r = TX.addClusterAt(cl, table, images.get(uid).an, x, y);
    if (!r) return null;
    cl = r.cl; table = r.table; return rebuildModel();
  },
  restore({ uids, snapshot }) {
    order = uids;
    if (snapshot.key !== order.join(',')) return ensureModel(50, false);
    cl = { centers: snapshot.centers, counts: snapshot.counts }; table = snapshot.table; clusterKey = snapshot.key;
    return rebuildModel();
  },
  // Recolor at work resolution (preview) or full resolution (one image).
  recolor({ uids, targets, hueKeep, full }) {
    const out = {};
    for (const u of uids) {
      const k = order.indexOf(u); if (k < 0) continue;
      const im = images.get(u), as = model.assigns[k];
      out[u] = full
        ? { w: im.w, h: im.h, data: TX.recolorTexture(im.src, im.w, im.h, as, model.groups, targets, { hueKeep }) }
        : { w: as.W, h: as.H, data: TX.recolorTexture(im.an.preview, as.W, as.H, as, model.groups, targets, { hueKeep }) };
    }
    return out;
  },
};

self.onmessage = (e) => {
  const { id, op, args } = e.data;
  try {
    const result = ops[op](args);
    const transfer = [];
    if (op === 'recolor') for (const v of Object.values(result)) transfer.push(v.data.buffer);
    if (op === 'add') transfer.push(result.preview.buffer);
    self.postMessage({ id, ok: true, result }, transfer);
  } catch (err) { self.postMessage({ id, ok: false, error: String(err && err.stack || err) }); }
};
