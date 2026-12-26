/* Guardado en el iPad. Todo queda en IndexedDB ya cifrado, con la misma forma que en GitHub:
   la sincronización solo sube los archivos marcados como cambiados. */
import * as C from './crypto.js';

export const st = { dek: null, raw: null, index: null, docs: new Map(), imgs: new Map() };

/* ---- avisos entre partes de la app ---- */
const subs = {};
export function on(ev, fn) { (subs[ev] ||= new Set()).add(fn); return () => subs[ev].delete(fn); }
export function emit(ev, data) { for (const fn of subs[ev] || []) { try { fn(data); } catch (e) { console.error(e); } } }

/* ---- IndexedDB ---- */
let db = null;
const req = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
export async function openDB() {
  if (db) return db;
  db = await new Promise((ok, ko) => {
    const r = indexedDB.open('cuaderno', 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('files', { keyPath: 'path' }); d.createObjectStore('kv'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
  });
  return db;
}
const os = (name, mode = 'readonly') => db.transaction(name, mode).objectStore(name);
export const kv = {
  get: k => req(os('kv').get(k)),
  set: (k, v) => req(os('kv', 'readwrite').put(v, k)),
  del: k => req(os('kv', 'readwrite').delete(k)),
  clear: () => req(os('kv', 'readwrite').clear())
};
export const files = {
  get: p => req(os('files').get(p)),
  put: rec => req(os('files', 'readwrite').put(rec)),
  del: p => req(os('files', 'readwrite').delete(p)),
  all: () => req(os('files').getAll()),
  keys: () => req(os('files').getAllKeys()),
  clear: () => req(os('files', 'readwrite').clear())
};

export const P = {
  keyfile: 'llave.json', index: 'i.bin', cloud: 'nube.json',
  doc: id => `p/${id}.bin`, img: id => `f/${id}.bin`, snap: id => `s/${id}.bin`,
  text: id => `t/${id}.bin`, cdoc: id => `c/${id}.bin`, clist: 'c/lista.bin'
};

export function uid() {
  const a = C.rand(9); let s = '';
  for (const b of a) s += (b % 36).toString(36);
  return s;
}

/* ---- abrir y cerrar ---- */
export async function unlock(raw) {
  st.raw = raw;
  st.dek = await C.importDek(raw);
  st.index = await loadIndex();
  emit('unlocked');
}
export async function lockNow() {
  try { await flush(); } catch (e) { console.error(e); }
  if (st.raw) st.raw.fill(0);
  st.raw = null; st.dek = null; st.index = null;
  st.docs.clear();
  for (const b of st.imgs.values()) { try { b.close && b.close(); } catch (e) {} }
  st.imgs.clear();
  emit('locked');
}

/* ---- archivos ---- */
export async function putFile(path, data, opts = {}) {
  const old = await files.get(path);
  await files.put({ path, data, dirty: opts.clean ? false : true, rsha: opts.rsha ?? old?.rsha ?? null, t: Date.now() });
  if (!opts.clean) emit('dirty', path);
}
export async function delFile(path) {
  const old = await files.get(path);
  if (!old) return;
  if (old.rsha) await files.put({ path, data: null, del: true, dirty: true, rsha: old.rsha, t: Date.now() });
  else await files.del(path);
  emit('dirty', path);
}
export async function readJSON(path) {
  const r = await files.get(path);
  if (!r || !r.data) return null;
  return C.openJSON(st.dek, path, r.data);
}
export async function writeJSON(path, obj) {
  await putFile(path, await C.sealJSON(st.dek, path, obj));
}

/* ---- índice: cuadernos, secciones, páginas, proyectos y tableros ---- */
export function blankIndex() {
  return { v: 1, updated: Date.now(), diary: {}, notebooks: [], projects: [], pages: {}, settings: {}, purged: {}, asks: [] };
}
async function loadIndex() {
  const ix = await readJSON(P.index);
  if (!ix) return blankIndex();
  ix.diary ||= {}; ix.notebooks ||= []; ix.projects ||= []; ix.pages ||= {}; ix.settings ||= {}; ix.purged ||= {}; ix.asks ||= [];
  return ix;
}
let idxTimer = null;
export function touchIndex() {
  if (!st.index) return;
  st.index.updated = Date.now();
  clearTimeout(idxTimer);
  idxTimer = setTimeout(saveIndex, 500);
  emit('index');
}
export async function saveIndex() {
  clearTimeout(idxTimer); idxTimer = null;
  if (!st.dek || !st.index) return;
  await writeJSON(P.index, st.index);
}
export async function replaceIndex(ix) {
  ix.diary ||= {}; ix.notebooks ||= []; ix.projects ||= []; ix.pages ||= {}; ix.settings ||= {}; ix.purged ||= {}; ix.asks ||= [];
  st.index = ix;
  emit('index');
  emit('index-replaced');
}

/* ---- documentos: una hoja o un tablero cada uno ---- */
export async function getDoc(id) {
  if (st.docs.has(id)) return st.docs.get(id);
  let d = null;
  try { d = await readJSON(P.doc(id)); } catch (e) { console.error('No se pudo abrir la hoja', id, e); }
  if (!d) {
    const m = st.index.pages[id];
    if (!m) return null;
    d = { id, k: m.k, items: [], updated: m.updated || Date.now() };
    if (m.k === 'p') { d.w = 1000; d.h = 1414; }
  }
  d.items ||= [];
  st.docs.set(id, d);
  return d;
}
export function forgetDoc(id) { st.docs.delete(id); }
const docTimers = new Map();
export function touchDoc(doc) {
  doc.updated = Date.now();
  const m = st.index.pages[doc.id];
  if (m) { m.updated = doc.updated; m.n = doc.items.length; }
  clearTimeout(docTimers.get(doc.id));
  docTimers.set(doc.id, setTimeout(() => saveDoc(doc), 700));
  touchIndex();
  emit('doc', doc);
}
export async function saveDoc(doc) {
  clearTimeout(docTimers.get(doc.id)); docTimers.delete(doc.id);
  if (!st.dek) return;
  await writeJSON(P.doc(doc.id), doc);
}
export async function flush() {
  const pend = [...docTimers.keys()];
  for (const id of pend) { const d = st.docs.get(id); if (d) await saveDoc(d); }
  if (idxTimer) await saveIndex();
}
export function pendingSaves() { return docTimers.size + (idxTimer ? 1 : 0); }
export function isPending(id) { return docTimers.has(id); }

/* ---- fotos ---- */
export async function addImage(file) {
  const src = await createImageBitmap(file);
  const k = Math.min(1, 2048 / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.drawImage(src, 0, 0, w, h);
  src.close && src.close();
  const blob = await new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.86));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const id = uid();
  await putFile(P.img(id), await C.sealBytes(st.dek, P.img(id), 2, bytes));
  st.imgs.set(id, await createImageBitmap(blob));
  return { id, w, h };
}
const imgWait = new Map();
export function getImage(id) {
  if (st.imgs.has(id)) return st.imgs.get(id);
  if (!imgWait.has(id)) {
    imgWait.set(id, (async () => {
      try {
        const r = await files.get(P.img(id));
        if (!r || !r.data) return null;
        const { plain } = await C.openBytes(st.dek, P.img(id), r.data);
        const bmp = await createImageBitmap(new Blob([plain], { type: 'image/jpeg' }));
        st.imgs.set(id, bmp);
        emit('image', id);
        return bmp;
      } catch (e) { console.error(e); return null; } finally { imgWait.delete(id); }
    })());
  }
  return null;
}
export function loadImage(id) {
  if (st.imgs.has(id)) return Promise.resolve(st.imgs.get(id));
  getImage(id);
  return imgWait.get(id) || Promise.resolve(st.imgs.get(id) || null);
}
export async function imageBytes(id) {
  const r = await files.get(P.img(id));
  if (!r || !r.data) return null;
  return (await C.openBytes(st.dek, P.img(id), r.data)).plain;
}

/* ---- lo que escribe Claude (desde el Mac o desde la nube) ---- */
export async function getText(pageId) { try { return await readJSON(P.text(pageId)); } catch (e) { return null; } }
export async function claudeList() { try { return (await readJSON(P.clist)) || { docs: [] }; } catch (e) { return { docs: [] }; } }
export async function claudeDoc(id) { try { return await readJSON(P.cdoc(id)); } catch (e) { return null; } }

/* ---- ajustes de este iPad (no viajan) ---- */
export async function pref(k, def) { const v = await kv.get('pref:' + k); return v === undefined ? def : v; }
export async function setPref(k, v) { await kv.set('pref:' + k, v); }
