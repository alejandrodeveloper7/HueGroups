// Floating HSV color picker for one group at a time. Knows nothing about groups:
// the app passes callbacks for the group's base / current color and for changes.
import { $, clamp01 } from './dom.js';
import { oklabToRgb, rgbToOklab, labToHex, rgbToHex, hexToRgb } from '../engine.js';

export function hsvToRgb(h, s, v) {
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}
export function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = ((h / 6) % 1 + 1) % 1;
  return { h, s: mx ? d / mx : 0, v: mx };
}
export function dragOn(canvas, fn) {
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); fn(e); const mv = (ev) => fn(ev); const up = () => { canvas.removeEventListener('pointermove', mv); canvas.removeEventListener('pointerup', up); }; canvas.addEventListener('pointermove', mv); canvas.addEventListener('pointerup', up); });
}

// cb: { base(gi) -> lab, current(gi) -> lab|null, open(gi), input(gi, lab|null), close(gi) }
export function createPicker(cb) {
  const pk = { gi: -1, h: 0, s: 1, v: 1, pending: false };
  const svC = $('pkSV'), hueC = $('pkHue');
  function draw() {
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
    const hex = rgbToHex(...hsvToRgb(pk.h, pk.s, pk.v));
    $('pkNew').style.background = hex;
    if (document.activeElement !== $('pkHex')) $('pkHex').value = hex;
  }
  function apply() {
    draw();
    if (pk.pending) return; pk.pending = true;
    requestAnimationFrame(() => { pk.pending = false; if (pk.gi >= 0) cb.input(pk.gi, rgbToOklab(...hsvToRgb(pk.h, pk.s, pk.v))); });
  }
  function open(gi, anchor) {
    if (pk.gi >= 0) close();
    pk.gi = gi;
    Object.assign(pk, rgbToHsv(...oklabToRgb(...(cb.current(gi) || cb.base(gi)))));
    cb.open(gi);
    $('pkOld').style.background = labToHex(cb.base(gi));
    const P = $('picker'); P.hidden = false;
    const rr = anchor.getBoundingClientRect();
    P.style.left = Math.max(10, document.querySelector('.panel.right').getBoundingClientRect().left - P.offsetWidth - 12) + 'px';
    P.style.top = Math.min(window.innerHeight - P.offsetHeight - 10, Math.max(10, rr.top - 40)) + 'px';
    draw();
  }
  function close() { if (pk.gi < 0) return; const gi = pk.gi; pk.gi = -1; $('picker').hidden = true; cb.close(gi); }
  dragOn(svC, (e) => { const r = svC.getBoundingClientRect(); pk.s = clamp01((e.clientX - r.left) / r.width); pk.v = 1 - clamp01((e.clientY - r.top) / r.height); apply(); });
  dragOn(hueC, (e) => { const r = hueC.getBoundingClientRect(); pk.h = clamp01((e.clientX - r.left) / r.width) * 0.9999; apply(); });
  $('pkHex').addEventListener('input', (e) => { const v = e.target.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) { Object.assign(pk, rgbToHsv(...hexToRgb(v))); apply(); } });
  $('pkReset').onclick = () => { const gi = pk.gi; cb.input(gi, null); close(); };
  $('pkClose').onclick = close;
  document.addEventListener('pointerdown', (e) => { if (pk.gi >= 0 && !$('picker').contains(e.target) && !e.target.classList.contains('target')) close(); }, true);
  return { open, close, get gi() { return pk.gi; } };
}
