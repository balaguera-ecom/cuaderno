/* Miniaturas de las hojas (se dibujan una a la vez y solo cuando se ven) y exportar a PDF. */
import { st, getDoc, loadImage } from './store.js';
import { renderDoc } from './ink.js';
import { longDate } from './model.js';
import { makePdf } from './pdf.js';
import { modal, offerFile, el, toast } from './ui.js';

const cache = new Map();
let queue = Promise.resolve();
export function clearThumbs() { for (const v of cache.values()) URL.revokeObjectURL(v.url); cache.clear(); }

async function ready(doc) { for (const it of doc.items) if (it.k === 'img') await loadImage(it.f); }

export function thumb(id, width = 240) {
  const m = st.index && st.index.pages[id]; if (!m) return Promise.resolve(null);
  const c = cache.get(id);
  if (c && c.t === (m.updated || 0) && c.w === width) return Promise.resolve(c.url);
  const p = queue.then(async () => {
    if (!st.dek || !st.index) return null;
    const doc = await getDoc(id); if (!doc) return null;
    await ready(doc);
    const cv = renderDoc(doc, m.k === 'p' ? { width } : { max: width * 1.5 });
    const blob = await new Promise(ok => cv.toBlob(ok, 'image/jpeg', .82));
    cv.width = cv.height = 0;
    if (!blob || !st.dek) return null;
    const url = URL.createObjectURL(blob);
    const old = cache.get(id); if (old) URL.revokeObjectURL(old.url);
    cache.set(id, { t: m.updated || 0, w: width, url });
    return url;
  });
  queue = p.catch(() => null);
  return p;
}
/* busca los [data-thumb] dentro de root y los llena cuando entran en pantalla */
export function lazyThumbs(root) {
  const io = new IntersectionObserver(es => {
    for (const e of es) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      const t = e.target;
      thumb(t.dataset.thumb, +t.dataset.w || 240).then(u => { if (u && t.isConnected) { t.style.backgroundImage = `url("${u}")`; t.classList.add('ok'); } });
    }
  }, { rootMargin: '400px' });
  root.querySelectorAll('[data-thumb]').forEach(x => io.observe(x));
  return () => io.disconnect();
}

/* ---- PDF ---- */
const safe = s => String(s || 'cuaderno').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'cuaderno';
export async function exportPdf(ids, title) {
  const prog = el('<div class="busyrow"><i class="spin"></i><span>Preparando…</span></div>');
  let closeIt = null;
  modal({ title: 'Creando el PDF', body: prog, actions: [], dismiss: false, onOpen: (b, close) => { closeIt = close; } });
  try {
    const items = [];
    for (const id of ids) {
      const m = st.index.pages[id], doc = await getDoc(id);
      if (!doc) continue;
      await ready(doc);
      if (doc.k === 'b') {
        items.push({ page: false, cv: () => renderDoc(doc, { max: 2400 }) });
        for (const z of doc.items.filter(i => i.k === 'frame')) items.push({ page: false, cv: () => renderDoc(doc, { box: [z.x - 30, z.y - 70, z.x + z.w + 30, z.y + z.h + 30], max: 1800 }) });
      } else items.push({ page: true, cv: () => renderDoc(doc, { width: 1240, header: m && m.date ? longDate(m.date) : null }) });
    }
    if (!items.length) { closeIt && closeIt(); toast('No hay nada para exportar'); return; }
    const blob = await makePdf(items, title, (i, n) => { prog.querySelector('span').textContent = `Hoja ${i} de ${n}…`; });
    closeIt && closeIt();
    await offerFile(blob, safe(title) + '.pdf', 'PDF listo', `${items.length} ${items.length === 1 ? 'hoja' : 'hojas'}. Ojo: el PDF no va cifrado; guárdalo donde solo tú lo veas.`);
  } catch (e) {
    console.error(e); closeIt && closeIt();
    toast('No se pudo crear el PDF');
  }
}
