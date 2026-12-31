// File I/O for both runtimes: Tauri (desktop app) and a plain browser (headless tests).
import { t } from './setup.js';

export const T = window.__TAURI__;
export const IS_TAURI = !!(T && T.core);
export const EXTS = ['png', 'jpg', 'jpeg', 'bmp', 'tga', 'gif'];

export const dirOf = (p) => p.slice(0, Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')));
export const sepOf = (p) => (p.includes('\\') ? '\\' : '/');
export const stem = (n) => n.replace(/\.[^.]+$/, '');
export const isImageName = (name) => EXTS.includes(name.split('.').pop().toLowerCase());

let uid = 0;
// Image record used everywhere: {uid, name, path, w, h, src RGBA}
export async function loadFromPath(path) {
  const buf = await T.core.invoke('load_image', { path });
  const dv = new DataView(buf);
  const w = dv.getUint32(0, true), h = dv.getUint32(4, true);
  return { uid: ++uid, name: path.split(/[\\/]/).pop(), path, w, h, src: new Uint8ClampedArray(buf, 8, w * h * 4) };
}
export async function loadFromFile(file) {
  const bmp = await createImageBitmap(file, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d', { colorSpace: 'srgb' });
  x.drawImage(bmp, 0, 0);
  const d = x.getImageData(0, 0, bmp.width, bmp.height);
  return { uid: ++uid, name: file.name, path: null, w: bmp.width, h: bmp.height, src: d.data, file };
}

export const fileExists = (path) => T.core.invoke('file_exists', { path });
export async function savePng(path, w, h, rgba) {
  const body = new Uint8Array(8 + rgba.length), dv = new DataView(body.buffer);
  dv.setUint32(0, w, true); dv.setUint32(4, h, true); body.set(rgba, 8);
  await T.core.invoke('save_png', body, { headers: { 'x-path': encodeURIComponent(path) } });
}
export async function downloadPng(name, w, h, rgba) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  download(name, blob);
}
export function download(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export const openImagesDialog = () => T.dialog.open({ multiple: true, filters: [{ name: t('images'), extensions: EXTS }] });
export const pickFolderDialog = () => T.dialog.open({ directory: true });
export const saveJsonDialog = (name) => T.dialog.save({ defaultPath: name, filters: [{ name: t('palette'), extensions: ['json'] }] });
export const openJsonDialog = () => T.dialog.open({ filters: [{ name: t('palette'), extensions: ['json'] }] });
export const readText = (path) => T.core.invoke('read_text', { path });
export const writeText = (path, text) => T.core.invoke('write_text', { path, text });
