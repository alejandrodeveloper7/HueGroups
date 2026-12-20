// Small DOM helpers shared by the UI modules.
export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const clamp01 = (v) => Math.min(1, Math.max(0, v));
export function setSeg(id, attr, val) { document.querySelectorAll(`#${id} button`).forEach((b) => b.classList.toggle('on', b.dataset[attr] === val)); }

let toastT = 0;
// Non-blocking notification. `sticky` keeps it until the next toast (for progress).
export function toast(msg, err, sticky) {
  const t = $('toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(toastT); if (!sticky) toastT = setTimeout(() => (t.hidden = true), err ? 6000 : 3500);
}
