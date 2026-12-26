/* Sincronización con tu depósito privado de GitHub y copia de seguridad.
   Todo sale ya cifrado: GitHub solo guarda archivos ilegibles con nombres al azar.
   Para Claude, cada página cambiada se guarda también como imagen (cifrada) en s/. */
import * as C from './crypto.js';
import { st, files, kv, putFile, delFile, P, emit, on, flush, getDoc, loadImage, touchIndex, replaceIndex, saveIndex, isPending } from './store.js';
import { renderDoc } from './ink.js';
import { longDate } from './model.js';

/* lost: el cuaderno estuvo en GitHub pero ya no tiene la llave; foreign: en el depósito hay otro cuaderno */
export const state = { on: false, busy: false, last: 0, error: '', pending: 0, offline: false, lost: false, foreign: '' };
let cfg = null, timer = 0, running = null, again = false;
const apiBase = () => localStorage.getItem('cuaderno.api') || 'https://api.github.com';

export function guessRepo() {
  const h = location.hostname;
  return h.endsWith('.github.io') ? `${h.split('.')[0]}/cuaderno-datos` : '';
}
function parseRepo(s) {
  const m = String(s || '').trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '').match(/^([\w.-]+)\/([\w.-]+)$/);
  if (!m) throw new Error('Escribe el depósito así: usuario/cuaderno-datos');
  return { owner: m[1], repo: m[2] };
}
/* nube.json: la llave del cuaderno envuelta con la llave para Claude en la nube (solo si la activas) */
export const isOurs = p => p === P.keyfile || p === P.index || p === P.cloud || /^[pfstc]\/[\w.-]+\.bin$/.test(p);

/* ---- GitHub ---- */
async function gh(c, method, path, body) {
  let r;
  try {
    r = await fetch(`${apiBase()}/repos/${c.owner}/${c.repo}${path}`, {
      method, cache: 'no-store', referrerPolicy: 'no-referrer',
      headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch (e) { const x = new Error('Sin conexión'); x.offline = true; throw x; }
  if (!r.ok) {
    let m = ''; try { m = (await r.json()).message || ''; } catch (e) {}
    const x = new Error(ghError(r.status, m)); x.status = r.status; throw x;
  }
  return r.status === 204 ? null : r.json();
}
function ghError(s, m) {
  if (s === 401) return 'GitHub no aceptó la llave de acceso. Puede estar vencida o mal copiada.';
  if (s === 403) return /rate limit/i.test(m) ? 'GitHub pidió esperar un poco. Se intentará más tarde.' : 'La llave no tiene permiso de escritura en ese depósito.';
  if (s === 404) return 'No se encontró el depósito, o la llave no tiene acceso a él.';
  if (s === 409) return 'El depósito está vacío: créalo con un README.';
  if (s === 422) return 'GitHub rechazó el cambio. Se intentará de nuevo.';
  return `GitHub respondió ${s}${m ? ': ' + m : ''}`;
}
async function listTree(c, sha) {
  const t = await gh(c, 'GET', `/git/trees/${sha}?recursive=1`);
  if (t.truncated) throw new Error('El depósito es demasiado grande para leerlo de una vez');
  const m = new Map();
  for (const e of t.tree) if (e.type === 'blob') m.set(e.path, e.sha);
  return m;
}
async function getBlob(c, sha) {
  const j = await gh(c, 'GET', `/git/blobs/${sha}`);
  return C.b64.dec(String(j.content || '').replace(/\s/g, ''));
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

/* ---- configuración: la llave de GitHub se guarda cifrada en este iPad ---- */
async function storeCfg(c, dek = st.dek) {
  const tok = await C.sealBytes(dek, 'sync-token', 2, C.utf8.enc(c.token));
  await kv.set('sync', { owner: c.owner, repo: c.repo, branch: c.branch, tok });
}
export async function init() {
  /* la configuración nueva se arma aparte: si una subida sigue en camino (al volver a abrir), no se queda sin ella */
  let c = null;
  const s = await kv.get('sync');
  if (s) { try { const { plain } = await C.openBytes(st.dek, 'sync-token', s.tok); c = { owner: s.owner, repo: s.repo, branch: s.branch, token: C.utf8.dec(plain) }; } catch (e) { console.warn(e); } }
  cfg = c;
  state.on = !!cfg; state.last = (await kv.get('syncLast')) || 0; state.error = '';
  state.foreign = cfg ? '' : (await kv.get('syncForeign')) || '';
  state.lost = !cfg && !state.foreign && !!(await kv.get('syncHead'));
  state.pending = await countDirty();
  emit('sync', state);
  if (cfg) syncSoon(1200);
}
export function stop() { cfg = null; clearTimeout(timer); state.on = false; }
export function repoName() { return cfg ? `${cfg.owner}/${cfg.repo}` : ''; }
export async function connect(repoStr, token) {
  const { owner, repo } = parseRepo(repoStr);
  const c = { owner, repo, token: String(token || '').trim() };
  if (!c.token) throw new Error('Falta la llave de acceso');
  const info = await gh(c, 'GET', '');
  if (!info.private) throw new Error('Ese depósito es público. Para tu diario usa uno privado.');
  c.branch = info.default_branch || 'main';
  await checkSame(c); /* antes de guardar nada: si allá hay otro cuaderno, no se conecta */
  await storeCfg(c); cfg = c; state.on = true; state.error = ''; state.lost = false; state.foreign = '';
  await kv.del('syncHead'); await kv.del('syncForeign');
  emit('sync', state);
  return syncNow();
}
export async function disconnect() {
  await kv.del('sync'); await kv.del('syncHead'); await kv.del('syncForeign');
  cfg = null; state.on = false; state.lost = false; state.foreign = ''; emit('sync', state);
}
/* cuaderno nuevo o recuperado en este iPad: ninguna conexión vieja sigue valiendo */
export async function forget() {
  for (const k of ['sync', 'syncHead', 'syncLast', 'syncForeign']) await kv.del(k);
  cfg = null; clearTimeout(timer); state.on = false; state.lost = false; state.foreign = ''; state.error = '';
}

/* ---- ¿lo que hay en el depósito es este mismo cuaderno?
   Su índice tiene que abrir con la llave de este cuaderno. Si no abre, es otro cuaderno:
   no se sube nada ni se trae nada, para no reemplazarlo ni mezclarlo. ---- */
async function remoteTree(c) {
  let ref;
  try { ref = await gh(c, 'GET', `/git/ref/heads/${c.branch}`); }
  catch (e) { if (e.status === 409 || e.status === 404) return null; throw e; } /* depósito vacío: nada que cuidar */
  const commit = await gh(c, 'GET', `/git/commits/${ref.object.sha}`);
  return { head: ref.object.sha, tree: await listTree(c, commit.tree.sha) };
}
const known = async (path, sha) => {
  const f = await files.get(path);
  return !!f && (f.rsha === sha || (!!f.data && !f.del && (await C.gitSha(f.data)) === sha));
};
function foreignError(c) {
  const x = new Error(`En ${c.owner}/${c.repo} ya hay otro cuaderno. Para no borrarlo, este no se guarda ahí.`);
  x.foreign = true; return x;
}
async function checkSame(c, tree) {
  if (!tree) { const r = await remoteTree(c); if (!r) return null; tree = r.tree; }
  const sha = tree.get(P.index);
  if (!sha) {
    /* sin índice no hay cómo comprobar: solo vale si la llave de allá es la misma de aquí */
    const ks = tree.get(P.keyfile);
    if (ks && !(await known(P.keyfile, ks))) throw foreignError(c);
    return null;
  }
  const data = await getBlob(c, sha); /* siempre se prueba con la llave de este cuaderno: es pequeño y no hay atajos que fallen */
  try { await C.openJSON(st.dek, P.index, data); } catch (e) { throw foreignError(c); }
  return { data, sha };
}
async function leaveForeign() {
  const name = cfg ? `${cfg.owner}/${cfg.repo}` : '';
  await kv.del('sync'); await kv.del('syncHead'); await kv.set('syncForeign', name);
  cfg = null; clearTimeout(timer);
  state.on = false; state.foreign = name; state.lost = false; state.error = ''; state.offline = false;
}
async function countDirty() { try { return (await files.all()).filter(f => f.dirty).length; } catch (e) { return 0; } }

on('dirty', () => { if (running) again = true; else syncSoon(); });
export function syncSoon(ms = 20000) { if (!cfg) return; clearTimeout(timer); timer = setTimeout(() => syncNow({ quiet: true }), ms); }

export function syncNow() {
  if (!cfg || !st.dek) return Promise.resolve(false);
  if (running) { again = true; return running; }
  clearTimeout(timer);
  running = (async () => {
    state.busy = true; state.error = ''; emit('sync', state);
    try {
      await flush();
      await makeSnapshots();
      await flush();
      let ok = false;
      for (let i = 0; i < 4 && !ok; i++) ok = await cycle();
      if (!ok) throw new Error('GitHub cambió mientras se guardaba. Se intentará de nuevo.');
      state.last = Date.now(); state.offline = false; await kv.set('syncLast', state.last);
      return true;
    } catch (e) {
      console.warn('sync', e);
      if (e.foreign) { await leaveForeign(); return false; }
      state.offline = !!e.offline;
      state.error = e.offline ? 'Sin conexión: se guarda en el iPad y se sube después' : e.message;
      return false;
    } finally {
      state.busy = false; running = null;
      state.pending = await countDirty();
      emit('sync', state);
      if (again) { again = false; if (state.pending) syncSoon(4000); }
      else if (state.offline) syncSoon(60000);
    }
  })();
  return running;
}

async function cycle() {
  const c = cfg;
  const ref = await gh(c, 'GET', `/git/ref/heads/${c.branch}`);
  const head = ref.object.sha;
  const commit = await gh(c, 'GET', `/git/commits/${head}`);
  const treeSha = commit.tree.sha;
  let remote = null;
  if (head !== (await kv.get('syncHead'))) {
    remote = await listTree(c, treeSha);
    await pull(c, remote);
    await kv.set('syncHead', head);
  }
  const dirty = (await files.all()).filter(f => f.dirty);
  if (!dirty.length) return true;
  if (!remote) remote = await listTree(c, treeSha);
  const tree = [], done = [];
  await pool(dirty, 4, async f => {
    if (f.del || !f.data) {
      if (remote.has(f.path)) tree.push({ path: f.path, mode: '100644', type: 'blob', sha: null });
      done.push({ f, sha: null }); return;
    }
    const sha = await C.gitSha(f.data);
    if (remote.get(f.path) !== sha) {
      const b = await gh(c, 'POST', '/git/blobs', { content: C.b64.enc(f.data), encoding: 'base64' });
      tree.push({ path: f.path, mode: '100644', type: 'blob', sha: b.sha });
    }
    done.push({ f, sha });
  });
  if (tree.length) {
    const t = await gh(c, 'POST', '/git/trees', { base_tree: treeSha, tree });
    const d = new Date(), p2 = n => String(n).padStart(2, '0'), when = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
    const cm = await gh(c, 'POST', '/git/commits', { message: `iPad ${when}`, tree: t.sha, parents: [head] });
    try { await gh(c, 'PATCH', `/git/refs/heads/${c.branch}`, { sha: cm.sha, force: false }); }
    catch (e) { if (e.status === 422 || e.status === 409) return false; throw e; }
    await kv.set('syncHead', cm.sha);
  } else await kv.set('syncHead', head);
  for (const { f, sha } of done) {
    const cur = await files.get(f.path);
    if (!cur || cur.t !== f.t) continue; /* cambió mientras subía: queda para la próxima */
    if (f.del || !f.data) await files.del(f.path);
    else await files.put({ ...cur, dirty: false, rsha: sha });
  }
  return true;
}

/* ---- traer lo que cambió en GitHub (por ejemplo, el texto que escribió Claude) ---- */
async function pull(c, remote) {
  const checked = await checkSame(c, remote); /* si allá hay otro cuaderno, se para aquí sin tocar nada */
  const local = new Map((await files.all()).map(f => [f.path, f]));
  const todo = [], docs = new Set(), texts = new Set();
  let indexData = null, claude = false;
  for (const [path, sha] of remote) {
    if (!isOurs(path)) continue;
    const f = local.get(path);
    if (f && f.rsha === sha) continue;
    if (f && f.data && !f.del && (await C.gitSha(f.data)) === sha) { await files.put({ ...f, rsha: sha }); continue; }
    todo.push([path, sha, f]);
  }
  await pool(todo, 4, async ([path, sha, f]) => {
    if (path === P.index) { indexData = checked && checked.sha === sha ? checked : { data: await getBlob(c, sha), sha }; return; }
    const data = await getBlob(c, sha);
    if (f && f.dirty) {
      if (path.startsWith('p/') && !(await remoteNewer(path, f.data, data))) { await files.put({ ...f, rsha: sha }); return; }
      if (!path.startsWith('p/') && !path.startsWith('t/') && !path.startsWith('c/')) { await files.put({ ...f, rsha: sha }); return; }
    }
    if (path.startsWith('p/') && isPending(path.slice(2, -4))) { if (f) await files.put({ ...f, rsha: sha, dirty: true }); return; }
    await files.put({ path, data, dirty: false, rsha: sha, t: Date.now() });
    if (path.startsWith('p/')) docs.add(path.slice(2, -4));
    if (path.startsWith('t/')) texts.add(path.slice(2, -4));
    if (path.startsWith('c/')) claude = true;
  });
  for (const [path, f] of local) {
    if (!isOurs(path) || remote.has(path) || !f.rsha) continue;
    if (!f.dirty) { await files.del(path); if (path.startsWith('p/')) docs.add(path.slice(2, -4)); }
    else await files.put({ ...f, rsha: null });
  }
  if (indexData) await mergeRemoteIndex(indexData.data, indexData.sha);
  for (const id of docs) { st.docs.delete(id); emit('remote-doc', id); }
  for (const id of texts) emit('remote-text', id);
  if (claude) emit('claude');
}
async function remoteNewer(path, mine, theirs) {
  try {
    const a = await C.openJSON(st.dek, path, mine), b = await C.openJSON(st.dek, path, theirs);
    return (b.updated || 0) > (a.updated || 0);
  } catch (e) { return false; }
}
async function mergeRemoteIndex(data, sha) {
  let remote;
  try { remote = await C.openJSON(st.dek, P.index, data); } catch (e) { console.warn('índice remoto ilegible', e); return; }
  const merged = st.index ? mergeIndex(st.index, remote) : remote;
  const same = canon(merged) === canon(remote);
  replaceIndex(merged); /* sin esperas antes: así no se pierde nada escrito mientras tanto */
  await files.put({ path: P.index, data, dirty: false, rsha: sha, t: Date.now() });
  if (!same) await saveIndex();
}
const canon = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort((a, b) => a[0] < b[0] ? -1 : 1)) : x);

/* une dos versiones del índice: por cada cosa gana la versión más reciente; nada se pierde */
export function mergeIndex(a, b) {
  const tm = x => Math.max((x && x.mt) || 0, (x && x.updated) || 0);
  const clone = x => JSON.parse(JSON.stringify(x));
  const out = { v: 1, updated: Math.max(a.updated || 0, b.updated || 0), diary: {}, notebooks: [], projects: [], pages: {}, settings: clone((a.updated || 0) >= (b.updated || 0) ? a.settings || {} : b.settings || {}), purged: { ...(b.purged || {}), ...(a.purged || {}) } };
  const gone = id => !!out.purged[id];
  for (const id of new Set([...Object.keys(a.pages || {}), ...Object.keys(b.pages || {})])) {
    if (gone(id)) continue;
    const x = (a.pages || {})[id], y = (b.pages || {})[id];
    out.pages[id] = clone(!y ? x : !x ? y : tm(x) >= tm(y) ? x : y);
  }
  const pick = (la = [], lb = []) => {
    const m = new Map();
    for (const it of la) if (!gone(it.id)) m.set(it.id, it);
    for (const it of lb) { if (gone(it.id)) continue; const o = m.get(it.id); if (!o || tm(it) > tm(o)) m.set(it.id, it); }
    return [...m.values()].map(clone);
  };
  const byCreated = (x, y) => ((out.pages[x] || {}).created || 0) - ((out.pages[y] || {}).created || 0);
  const order = (list, belongs) => {
    const keep = (list || []).filter(belongs), seen = new Set(keep);
    const rest = Object.keys(out.pages).filter(id => !seen.has(id) && belongs(id)).sort(byCreated);
    return [...keep, ...rest];
  };
  out.notebooks = pick(a.notebooks, b.notebooks);
  for (const nb of out.notebooks) {
    const all = [...((a.notebooks || []).find(n => n.id === nb.id) || { sections: [] }).sections, ...((b.notebooks || []).find(n => n.id === nb.id) || { sections: [] }).sections];
    const have = new Set(nb.sections.map(s => s.id));
    for (const s of all) if (!have.has(s.id)) { have.add(s.id); nb.sections.push(clone(s)); }
    for (const s of nb.sections) s.pages = order(s.pages, id => { const m = out.pages[id]; return m && !m.date && m.nb === nb.id && m.sec === s.id; });
  }
  out.asks = pick(a.asks, b.asks);
  out.projects = pick(a.projects, b.projects);
  for (const pr of out.projects) pr.boards = order(pr.boards, id => { const m = out.pages[id]; return m && m.k === 'b' && m.proj === pr.id; });
  for (const [id, m] of Object.entries(out.pages)) if (m.date) (out.diary[m.date] ||= []).push(id);
  for (const k of Object.keys(out.diary)) out.diary[k].sort(byCreated);
  return out;
}

/* ---- imágenes de cada página para Claude ---- */
const png = async cv => { const b = await new Promise(ok => cv.toBlob(ok, 'image/png')); cv.width = cv.height = 0; return new Uint8Array(await b.arrayBuffer()); };
/* SNAP_V sube cuando cambia cómo se dibuja la tinta: así las imágenes viejas se rehacen una vez (2 = tinta de la 1.2) */
const SNAP_V = 2;
export async function makeSnapshots() {
  if (!st.index) return 0;
  let n = 0;
  for (const [id, m] of Object.entries(st.index.pages)) {
    if (m.deleted || !(m.n > 0) || (m.snap && m.snap >= (m.updated || 0) && (m.sv || 1) >= SNAP_V)) continue;
    const doc = await getDoc(id); if (!doc) continue;
    for (const it of doc.items) if (it.k === 'img') await loadImage(it.f);
    if (m.k === 'p') {
      const cv = renderDoc(doc, { width: 1200, header: m.date ? longDate(m.date) : null });
      await putFile(P.snap(id), await C.sealBytes(st.dek, P.snap(id), 2, await png(cv)));
    } else {
      await putFile(P.snap(id), await C.sealBytes(st.dek, P.snap(id), 2, await png(renderDoc(doc, { max: 2400 }))));
      const zones = doc.items.filter(i => i.k === 'frame').slice(0, 12);
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i], path = `s/${id}-${i + 1}.bin`;
        const cv = renderDoc(doc, { box: [z.x - 30, z.y - 70, z.x + z.w + 30, z.y + z.h + 30], max: 1800 });
        await putFile(path, await C.sealBytes(st.dek, path, 2, await png(cv)));
      }
      for (let i = zones.length; i < (m.zonas || 0); i++) await delFile(`s/${id}-${i + 1}.bin`);
      m.zonas = zones.length; m.zn = zones.map(z => z.name || 'Zona');
    }
    m.snap = Date.now(); m.sv = SNAP_V; n++;
    await new Promise(r => setTimeout(r, 0));
  }
  if (n) touchIndex();
  return n;
}

/* ---- recuperar todo desde GitHub en un iPad nuevo ----
   1) restoreBegin revisa el depósito y trae solo la llave del cuaderno (llave.json);
   2) con la contraseña ya puesta, restoreFinish guarda la conexión (cifrada) y trae las páginas.
   llave.json se guarda de último: si algo se corta antes, el iPad vuelve a la bienvenida sin un cuaderno a medias. */
export async function restoreBegin({ repo, token }) {
  const { owner, repo: name } = parseRepo(repo);
  const c = { owner, repo: name, token: String(token || '').trim() };
  if (!c.token) throw new Error('Falta la llave de acceso');
  const info = await gh(c, 'GET', '');
  if (!info.private) throw new Error('Ese depósito es público. Para tu diario usa uno privado.');
  c.branch = info.default_branch || 'main';
  const r = await remoteTree(c);
  if (!r || !r.tree.has(P.keyfile)) throw new Error('Ese depósito no tiene un cuaderno todavía.');
  const kfData = await getBlob(c, r.tree.get(P.keyfile));
  let kf = null;
  try { kf = JSON.parse(C.utf8.dec(kfData)); } catch (e) {}
  if (!kf || !kf.pw) throw new Error('La llave del cuaderno que está en GitHub no se puede leer.');
  return { c, head: r.head, tree: r.tree, kf, kfData };
}
export async function restoreFinish(pre, raw, progress = () => {}) {
  const { c, head, tree, kfData } = pre;
  const dek = await C.importDek(raw);
  await forget();
  await files.clear();
  await storeCfg(c, dek); /* la conexión queda guardada desde ya, aunque la app se cierre antes de abrir */
  const list = [...tree].filter(([p]) => isOurs(p) && p !== P.keyfile);
  let n = 0;
  await pool(list, 6, async ([path, sha]) => {
    const data = await getBlob(c, sha);
    await files.put({ path, data, dirty: false, rsha: sha, t: Date.now() });
    progress(`Trayendo páginas… ${++n} de ${list.length}`);
  });
  await kv.set('syncHead', head);
  await files.put({ path: P.keyfile, data: kfData, dirty: false, rsha: tree.get(P.keyfile), t: Date.now() });
  return n + 1;
}

/* ---- copia de seguridad: un solo archivo, todo cifrado ---- */
const MAGIC = 'CDNBAK1\n';
export async function exportBackup() {
  await flush();
  const all = (await files.all()).filter(f => f.data && !f.del);
  const head = C.utf8.enc(JSON.stringify({ v: 1, app: 'cuaderno', creada: new Date().toISOString(), files: all.map(f => ({ p: f.path, n: f.data.length })) }));
  const len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, head.length);
  return new Blob([C.utf8.enc(MAGIC), len, head, ...all.map(f => f.data)], { type: 'application/octet-stream' });
}
export async function importBackup(file) {
  const u = new Uint8Array(await file.arrayBuffer());
  if (C.utf8.dec(u.subarray(0, 8)) !== MAGIC) throw new Error('Ese archivo no es una copia del cuaderno');
  const hl = new DataView(u.buffer, u.byteOffset + 8, 4).getUint32(0);
  const head = JSON.parse(C.utf8.dec(u.subarray(12, 12 + hl)));
  if (!head.files || !head.files.some(f => f.p === P.keyfile)) throw new Error('La copia no trae la llave del cuaderno');
  await files.clear();
  await kv.del('syncHead');
  let o = 12 + hl;
  for (const f of head.files) {
    if (!isOurs(f.p)) { o += f.n; continue; }
    await files.put({ path: f.p, data: u.slice(o, o + f.n), dirty: true, rsha: null, t: Date.now() });
    o += f.n;
  }
  return head.files.length;
}
