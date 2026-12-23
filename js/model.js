/* Estructura: Diario (una página por día), Cuadernos con secciones y Proyectos con tableros. */
import { st, uid, touchIndex, saveDoc, getDoc, delFile, P, forgetDoc, emit } from './store.js';

export const PAGE_W = 1000, PAGE_H = 1414;
const pad = n => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const keyDate = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export function addDays(k, n) { const d = keyDate(k); d.setDate(d.getDate() + n); return dayKey(d); }
export function longDate(k, withYear = true) {
  const f = keyDate(k).toLocaleDateString('es-CO', withYear ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { weekday: 'long', day: 'numeric', month: 'long' });
  return f.charAt(0).toUpperCase() + f.slice(1);
}
export const ix = () => st.index;
const now = () => Date.now();
const alive = id => { const m = st.index.pages[id]; return m && !m.deleted; };

function makeDoc(kind, meta, extra = {}) {
  const id = uid(), t = now();
  const d = { id, k: kind, items: [], updated: t, ...extra };
  if (kind === 'p') { d.w = PAGE_W; d.h = PAGE_H; }
  st.docs.set(id, d);
  st.index.pages[id] = { k: kind, created: t, updated: t, n: 0, ...meta };
  saveDoc(d);
  return d;
}

/* ---- diario ---- */
export function diaryPages(k) { return (st.index.diary[k] || []).filter(alive); }
export function diaryDays() { return Object.keys(st.index.diary).filter(k => diaryPages(k).some(id => (st.index.pages[id].n || 0) > 0)).sort(); }
export function addDiaryPage(k) {
  const paper = st.index.settings.diaryPaper || 'lineas';
  const d = makeDoc('p', { date: k, paper }, { paper });
  (st.index.diary[k] ||= []).push(d.id);
  touchIndex();
  return d;
}
export function ensureDiary(k) { const l = diaryPages(k); return l.length ? l : [addDiaryPage(k).id]; }
/* hoja en blanco que solo entra al diario cuando escribes algo */
export function draftPage(paper) { return { id: uid(), k: 'p', w: PAGE_W, h: PAGE_H, paper: paper || st.index.settings.diaryPaper || 'lineas', tpl: null, items: [], updated: now() }; }
export function isDraft(id) { return !st.index.pages[id]; }
export function adoptDiaryPage(k, d) {
  if (st.index.pages[d.id]) return;
  const t = now();
  st.docs.set(d.id, d);
  st.index.pages[d.id] = { k: 'p', created: t, updated: d.updated || t, mt: t, n: d.items.length, date: k, paper: d.paper };
  (st.index.diary[k] ||= []).push(d.id);
  touchIndex();
}

/* ---- cuadernos ---- */
export const NB_COLORS = ['#e8684a', '#2f2f3a', '#2a9d8f', '#e9c46a', '#6b3fa0', '#2346d8', '#e0457b', '#7a4b2a'];
export function notebooks() { return st.index.notebooks.filter(n => !n.deleted); }
export function notebook(id) { return st.index.notebooks.find(n => n.id === id); }
export function addNotebook(name, color, paper = 'lineas') {
  const t = now();
  const nb = { id: uid(), name: name || 'Cuaderno nuevo', color: color || NB_COLORS[st.index.notebooks.length % NB_COLORS.length], paper, created: t, updated: t, sections: [] };
  nb.sections.push({ id: uid(), name: 'General', pages: [] });
  st.index.notebooks.push(nb);
  addPage(nb.id, nb.sections[0].id, {});
  touchIndex();
  return nb;
}
export function updateNotebook(nb, patch) { Object.assign(nb, patch, { updated: now() }); touchIndex(); }
export function updateProject(pr, patch) { Object.assign(pr, patch, { updated: now() }); touchIndex(); }
export function renameSection(nb, sec, name) { sec.name = name; nb.updated = now(); touchIndex(); }
export function setPagePaper(id, doc, paper, tpl) { const m = st.index.pages[id], t = now(); doc.paper = paper; doc.tpl = tpl || null; doc.updated = t; if (m) { m.paper = paper; m.tpl = tpl || null; m.mt = m.updated = t; } saveDoc(doc); touchIndex(); }
export function addSection(nb, name) {
  const s = { id: uid(), name: name || 'Sección nueva', pages: [] };
  nb.sections.push(s); nb.updated = now();
  addPage(nb.id, s.id, {});
  touchIndex();
  return s;
}
export function sectionPages(sec) { return sec.pages.filter(alive); }
export function addPage(nbId, secId, { paper, tpl, after } = {}) {
  const nb = notebook(nbId); const sec = nb.sections.find(s => s.id === secId);
  const p = paper || nb.paper || 'lineas';
  const d = makeDoc('p', { nb: nbId, sec: secId, paper: p, tpl: tpl || null }, { paper: p, tpl: tpl || null });
  const i = after ? sec.pages.indexOf(after) : -1;
  if (i >= 0) sec.pages.splice(i + 1, 0, d.id); else sec.pages.push(d.id);
  nb.updated = now();
  touchIndex();
  return d;
}
export async function movePage(pageId, toNb, toSec, copy) {
  const m = st.index.pages[pageId];
  const dst = notebook(toNb).sections.find(s => s.id === toSec);
  if (copy) {
    const src = await getDoc(pageId);
    const d = makeDoc('p', { nb: toNb, sec: toSec, paper: m.paper, tpl: m.tpl || null, n: src.items.length },
      { paper: src.paper || m.paper, tpl: src.tpl || null, items: JSON.parse(JSON.stringify(src.items)).map(it => ({ ...it, id: uid() })) });
    dst.pages.push(d.id);
    touchIndex();
    return d.id;
  }
  if (m.date) { const l = st.index.diary[m.date]; if (l) l.splice(l.indexOf(pageId), 1); delete m.date; }
  else { const nb = notebook(m.nb); const sec = nb && nb.sections.find(s => s.id === m.sec); if (sec) sec.pages.splice(sec.pages.indexOf(pageId), 1); }
  m.nb = toNb; m.sec = toSec; m.mt = now();
  dst.pages.push(pageId);
  touchIndex();
  return pageId;
}

/* ---- proyectos ---- */
export function projects() { return st.index.projects.filter(p => !p.deleted); }
export function project(id) { return st.index.projects.find(p => p.id === id); }
export function addProject(name, color) {
  const t = now();
  const pr = { id: uid(), name: name || 'Proyecto nuevo', color: color || NB_COLORS[(st.index.projects.length + 3) % NB_COLORS.length], created: t, updated: t, boards: [] };
  st.index.projects.push(pr);
  addBoard(pr.id, 'Mapa de ideas');
  touchIndex();
  return pr;
}
export function projectBoards(pr) { return pr.boards.filter(alive); }
export function addBoard(prId, name) {
  const pr = project(prId);
  const d = makeDoc('b', { proj: prId, name: name || 'Tablero nuevo', paper: 'puntos' }, { paper: 'puntos' });
  pr.boards.push(d.id); pr.updated = now();
  touchIndex();
  return d;
}
export function renameBoard(id, name) { st.index.pages[id].name = name; st.index.pages[id].mt = now(); touchIndex(); }

/* ---- papelera ---- */
export function trashPage(id) { const m = st.index.pages[id]; if (m) { m.deleted = m.mt = now(); touchIndex(); } }
export function trashNotebook(nb) { nb.deleted = nb.updated = now(); touchIndex(); }
export function trashProject(pr) { pr.deleted = pr.updated = now(); touchIndex(); }
export function trashSection(nb, sec) { sec.deleted = now(); for (const id of sec.pages) trashPage(id); nb.updated = now(); touchIndex(); }
export function restorePage(id) { const m = st.index.pages[id]; if (m) { delete m.deleted; m.mt = now(); touchIndex(); } }
export function trashItems() {
  const out = [];
  for (const nb of st.index.notebooks) if (nb.deleted) out.push({ kind: 'nb', id: nb.id, name: nb.name, when: nb.deleted });
  for (const pr of st.index.projects) if (pr.deleted) out.push({ kind: 'pr', id: pr.id, name: pr.name, when: pr.deleted });
  for (const [id, m] of Object.entries(st.index.pages)) {
    if (!m.deleted) continue;
    const parentGone = (m.nb && notebook(m.nb)?.deleted) || (m.proj && project(m.proj)?.deleted);
    if (parentGone) continue;
    let name = m.k === 'b' ? `Tablero «${m.name || ''}»` : m.date ? `Diario, ${longDate(m.date, true)}` : `Página de «${notebook(m.nb)?.name || 'cuaderno'}»`;
    out.push({ kind: 'pg', id, name, when: m.deleted });
  }
  return out.sort((a, b) => b.when - a.when);
}
export function restore(item) {
  if (item.kind === 'nb') { const nb = notebook(item.id); delete nb.deleted; nb.updated = now(); }
  else if (item.kind === 'pr') { const pr = project(item.id); delete pr.deleted; pr.updated = now(); }
  else {
    const m = st.index.pages[item.id]; delete m.deleted; m.mt = now();
    if (m.sec) { const nb = notebook(m.nb); const sec = nb?.sections.find(s => s.id === m.sec); if (sec?.deleted) { delete sec.deleted; nb.updated = now(); } }
  }
  touchIndex();
}
async function purgePage(id) {
  const m = st.index.pages[id]; if (!m) return;
  try {
    const d = await getDoc(id);
    for (const it of d?.items || []) if (it.k === 'img') await delFile(P.img(it.f));
  } catch (e) {}
  await delFile(P.doc(id)); await delFile(P.snap(id)); await delFile(P.text(id));
  for (let i = 1; i <= (m.zonas || 0); i++) await delFile(`s/${id}-${i}.bin`);
  forgetDoc(id);
  (st.index.purged ||= {})[id] = now();
  if (m.date) { const l = st.index.diary[m.date]; if (l) { const i = l.indexOf(id); if (i >= 0) l.splice(i, 1); if (!l.length) delete st.index.diary[m.date]; } }
  if (m.nb) { const nb = notebook(m.nb); for (const s of nb?.sections || []) { const i = s.pages.indexOf(id); if (i >= 0) s.pages.splice(i, 1); } }
  if (m.proj) { const pr = project(m.proj); if (pr) { const i = pr.boards.indexOf(id); if (i >= 0) pr.boards.splice(i, 1); } }
  delete st.index.pages[id];
}
export async function purge(item) {
  if (item.kind === 'nb') {
    const nb = notebook(item.id);
    for (const s of nb.sections) for (const id of [...s.pages]) await purgePage(id);
    st.index.notebooks.splice(st.index.notebooks.indexOf(nb), 1);
    (st.index.purged ||= {})[nb.id] = now();
  } else if (item.kind === 'pr') {
    const pr = project(item.id);
    for (const id of [...pr.boards]) await purgePage(id);
    st.index.projects.splice(st.index.projects.indexOf(pr), 1);
    (st.index.purged ||= {})[pr.id] = now();
  } else await purgePage(item.id);
  for (const nb of st.index.notebooks) nb.sections = nb.sections.filter(s => !s.deleted || s.pages.length);
  touchIndex();
  emit('index');
}
export async function emptyTrash() { for (const it of trashItems()) await purge(it); }

export function pageTitle(id) {
  const m = st.index.pages[id]; if (!m) return '';
  if (m.date) return longDate(m.date);
  if (m.k === 'b') { const pr = project(m.proj); return `${pr ? pr.name + ' · ' : ''}${m.name || 'Tablero'}`; }
  const nb = notebook(m.nb); const sec = nb?.sections.find(s => s.id === m.sec);
  const n = sec ? sectionPages(sec).indexOf(id) + 1 : 0;
  return `${nb?.name || 'Cuaderno'}${sec ? ' · ' + sec.name : ''}${n ? ' · página ' + n : ''}`;
}
