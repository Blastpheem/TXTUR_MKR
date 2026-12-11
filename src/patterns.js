// "My patterns": saved textures (height map + every setting that shapes it)
// kept in the browser's IndexedDB, plus export/import as a .zip so they can
// be backed up or shared.

import { zipStore } from './zip.js';

const DB = 'txtur-patterns', STORE = 'patterns';

/** Settings that make up a pattern's look. */
export const PATTERN_KEYS = [
  // height map edit (step 1)
  'cropL', 'cropR', 'cropT', 'cropB', 'black', 'white', 'gamma', 'blur', 'invert',
  // tiling (step 2)
  'seamless', 'seamBlend', 'tileOffset', 'offsetDir', 'overlap', 'jitter', 'mirror',
  // mapping
  'projection', 'imgPpi', 'ppiScale', 'scale', 'aspect', 'rotation', 'offsetU', 'offsetV', 'blendSharpness', 'fitWrap',
  // displacement & falloff
  'height', 'midlevel', 'falloff', 'falloffCurve', 'falloffPos', 'falloffStop', 'edgeSmooth',
  // sampling
  'cubic', 'antiAlias',
];

let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      if (!('indexedDB' in globalThis)) { rej(new Error('Browser storage is not available here')); return; }
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error || new Error('Browser storage is not available here'));
    });
    dbp.catch(() => { dbp = null; });
  }
  return dbp;
}
function tx(mode, fn) {
  return db().then((d) => new Promise((res, rej) => {
    const t = d.transaction(STORE, mode);
    const st = t.objectStore(STORE);
    let out;
    Promise.resolve(fn(st)).then((v) => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('Storage is full'));
  }));
}
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

/** All patterns without their height data (for the list), newest first. */
export async function listPatterns() {
  const all = await tx('readonly', (st) => req(st.getAll()));
  return (all || []).map(({ map, ...rest }) => rest).sort((a, b) => b.updated - a.updated);
}
export const getPattern = (id) => tx('readonly', (st) => req(st.get(id)));
export const putPattern = (p) => tx('readwrite', (st) => req(st.put(p)));
export const deletePattern = (id) => tx('readwrite', (st) => req(st.delete(id)));

/** Float 0..1 map → 16-bit for storage. */
export function packMap(map) {
  const q = new Uint16Array(map.data.length);
  for (let i = 0; i < q.length; i++) q[i] = Math.round(Math.min(1, Math.max(0, map.data[i])) * 65535);
  return { w: map.w, h: map.h, q };
}
export function unpackMap(m) {
  const data = new Float32Array(m.q.length);
  for (let i = 0; i < data.length; i++) data[i] = m.q[i] / 65535;
  return { w: m.w, h: m.h, data };
}

const dataUrlBytes = (u) => Uint8Array.from(atob(u.split(',')[1] || ''), (c) => c.charCodeAt(0));
const bytesDataUrl = (b, type) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return `data:${type};base64,${btoa(s)}`;
};

/** Pattern → stored .zip (pattern.json + height.u16 + preview.png). */
export function patternZip(p) {
  const meta = { app: 'TXTUR_MKR', kind: 'pattern', version: 1, name: p.name, label: p.label, settings: p.settings, w: p.map.w, h: p.map.h, created: p.created };
  const files = [
    { name: 'pattern.json', data: new TextEncoder().encode(JSON.stringify(meta, null, 2)) },
    { name: 'height.u16', data: new Uint8Array(p.map.q.buffer, p.map.q.byteOffset, p.map.q.byteLength) },
  ];
  if (p.preview) files.push({ name: 'preview.png', data: dataUrlBytes(p.preview) });
  if (p.thumb) files.push({ name: 'thumb.png', data: dataUrlBytes(p.thumb) });
  return zipStore(files);
}

/** Read a stored (uncompressed) zip such as the ones patternZip writes. */
export function readStoredZip(buf) {
  const dv = new DataView(buf);
  let e = buf.byteLength - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not a zip file');
  const n = dv.getUint16(e + 10, true);
  let o = dv.getUint32(e + 16, true);
  const out = {};
  const dec = new TextDecoder();
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(o, true) !== 0x02014b50) throw new Error('Damaged zip file');
    const method = dv.getUint16(o + 10, true);
    const size = dv.getUint32(o + 20, true);
    const nl = dv.getUint16(o + 28, true), xl = dv.getUint16(o + 30, true), cl = dv.getUint16(o + 32, true);
    const lo = dv.getUint32(o + 42, true);
    const name = dec.decode(new Uint8Array(buf, o + 46, nl));
    if (method !== 0) throw new Error('This zip is compressed; use a pattern file exported from TXTUR_MKR');
    const ln = dv.getUint16(lo + 26, true), lx = dv.getUint16(lo + 28, true);
    out[name] = new Uint8Array(buf.slice(lo + 30 + ln + lx, lo + 30 + ln + lx + size));
    o += 46 + nl + xl + cl;
  }
  return out;
}

/** .zip bytes → pattern record (new id). */
export function patternFromZip(buf) {
  const f = readStoredZip(buf);
  if (!f['pattern.json'] || !f['height.u16']) throw new Error('Not a TXTUR_MKR pattern file');
  const meta = JSON.parse(new TextDecoder().decode(f['pattern.json']));
  const raw = f['height.u16'];
  const q = new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  if (q.length !== meta.w * meta.h) throw new Error('Pattern file is damaged');
  const now = Date.now();
  return {
    id: 'p' + now.toString(36) + Math.random().toString(36).slice(2, 6),
    name: String(meta.name || 'Imported pattern').slice(0, 80),
    label: meta.label || '',
    settings: meta.settings || {},
    map: { w: meta.w, h: meta.h, q },
    preview: f['preview.png'] ? bytesDataUrl(f['preview.png'], 'image/png') : null,
    thumb: f['thumb.png'] ? bytesDataUrl(f['thumb.png'], 'image/png') : null,
    created: meta.created || now,
    updated: now,
  };
}
