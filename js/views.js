/* Las pantallas: Inicio, Diario, Calendario, Cuaderno, Página, Proyecto, De Claude, Ajustes y Papelera. */
import { st, on, kv, getDoc, pref, setPref, touchIndex, claudeList, claudeDoc, uid } from './store.js';
import * as M from './model.js';
import { Editor } from './editor.js';
import { I, el, esc, toast, modal, ask, confirmBox, choose, menu, md, ago, offerFile, popover, bio } from './ui.js';
import { PAPERS, TEMPLATES } from './ink.js';
import { lazyThumbs, exportPdf } from './thumbs.js';
import * as sync from './sync.js';
import * as lock from './lock.js';

const today = () => M.dayKey();
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
function shiftMonths(k, n) {
  const d = M.keyDate(k), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return M.dayKey(d);
}
const firstWritten = k => M.diaryPages(k).find(id => (st.index.pages[id].n || 0) > 0);
function relDay(k) {
  const n = Math.round((M.keyDate(k) - M.keyDate(today())) / 864e5);
  if (n === 0) return 'Hoy';
  if (n === -1) return 'Ayer';
  if (n === 1) return 'Mañana';
  if (n < 0 && n > -31) return `Hace ${-n} días`;
  return 'Diario';
}
const monthTitle = ym => { const [y, m] = ym.split('-').map(Number); return cap(new Date(y, m - 1, 1).toLocaleDateString('es-CO', { month: 'long', year: 'numeric' })); };
const shiftYM = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
function nbPages(nb) { let n = 0; for (const s of nb.sections) if (!s.deleted) n += M.sectionPages(s).length; return n; }

/* ---------- colores, papel, mover ---------- */
function pickColor(title, cur) {
  return modal({
    title, body: `<div class="cgrid">${M.NB_COLORS.map(c => `<button type="button" class="csw${c === cur ? ' on' : ''}" data-c="${c}" style="--c:${c}" aria-label="Color ${c}"></button>`).join('')}</div>`,
    actions: [{ label: 'Cancelar', value: null }],
    onOpen: (b, close) => b.querySelectorAll('[data-c]').forEach(x => x.onclick = () => close(x.dataset.c))
  });
}
async function paperDialog(ed, id, doc, draft, templates = true) {
  const cur = doc.tpl ? 'tpl:' + doc.tpl : doc.paper || 'lineas';
  const opts = Object.entries(PAPERS).map(([p, n]) => ({ label: n, sub: cur === p ? 'Actual' : '', icon: I.paper, value: { paper: p, tpl: null } }));
  if (templates) for (const [t, n] of Object.entries(TEMPLATES)) opts.push({ label: n, sub: cur === 'tpl:' + t ? 'Actual' : 'Plantilla', icon: I.cal, value: { paper: t === 'compras' ? 'lineas' : 'blanco', tpl: t } });
  const v = await choose('Papel de esta hoja', opts);
  if (!v) return;
  if (draft) { doc.paper = v.paper; doc.tpl = v.tpl; } else M.setPagePaper(id, doc, v.paper, v.tpl);
  ed.s.refreshSheet(id);
}
async function moveDialog(id, ctx) {
  const m = st.index.pages[id]; if (!m) return;
  let copy = false;
  if (!m.date) {
    const c = await choose('¿Mover o copiar?', [{ label: 'Mover', sub: 'La página sale de aquí', icon: I.move, value: 'move' }, { label: 'Copiar', sub: 'Queda aquí y también allá', icon: I.copy, value: 'copy' }]);
    if (!c) return; copy = c === 'copy';
  }
  const nbs = M.notebooks();
  if (!nbs.length) { toast('Primero crea un cuaderno en Inicio'); return; }
  const nbId = await choose(copy ? 'Copiar a…' : 'Mover a…', nbs.map(n => ({ label: n.name, sub: plural(nbPages(n), 'página', 'páginas'), icon: `<i class="nbdot" style="--c:${n.color}"></i>`, value: n.id })));
  if (!nbId) return;
  const nb = M.notebook(nbId);
  let secs = nb.sections.filter(s => !s.deleted);
  if (!secs.length) { M.addSection(nb, 'General'); secs = nb.sections.filter(s => !s.deleted); }
  let secId = secs[0].id;
  if (secs.length > 1) { secId = await choose('¿En qué sección?', secs.map(s => ({ label: s.name, value: s.id }))); if (!secId) return; }
  const newId = await M.movePage(id, nbId, secId, copy);
  toast(copy ? 'Copiada' : 'Movida', { action: 'Ver', onAction: () => ctx.go('#/pagina/' + newId) });
  if (!copy) ctx.reload();
}

/* ---------- pedirle algo a Claude (lo hace la próxima vez que lo abras, en la nube o en el Mac) ---------- */
export async function askClaude(ref) {
  const opts = [
    { label: 'Resumen de la semana', sub: 'Lo que escribiste en los últimos 7 días', icon: I.cal, value: 'resumen' },
    { label: 'Lista de pendientes', sub: 'Todo lo que anotaste por hacer', icon: I.check, value: 'tareas' },
    ...(ref ? [{ label: 'Plan con este tablero', sub: 'Pasos concretos a partir de tus ideas', icon: I.board, value: 'plan' }] : []),
    { label: 'Una pregunta', sub: 'Sobre lo que has escrito', icon: I.spark, value: 'pregunta' }
  ];
  const kind = await choose('Pedirle algo a Claude', opts, { text: 'Claude lo hace la próxima vez que abras tu cuaderno en Claude. La respuesta aparece aquí, en «De Claude».' });
  if (!kind) return false;
  let text = '';
  if (kind === 'pregunta') { text = await ask('Tu pregunta para Claude', '', { placeholder: 'Ej. ¿Qué me ha preocupado este mes?', ok: 'Anotar' }); if (!text || !text.trim()) return false; }
  const a = { id: uid(), kind, at: Date.now() };
  if (kind === 'plan') a.ref = ref;
  if (text.trim()) a.text = text.trim();
  (st.index.asks ||= []).push(a);
  touchIndex();
  toast('Anotado. Claude lo verá la próxima vez que abras tu cuaderno en Claude', { ms: 3200 });
  return true;
}
const ASK_NAME = { resumen: 'Resumen de la semana', tareas: 'Lista de pendientes', plan: 'Plan con un tablero', pregunta: 'Pregunta' };
function reconcileAsks(list) {
  const asks = st.index.asks || []; if (!asks.length) return;
  const answered = new Set((list.docs || []).map(d => d.ask).filter(Boolean));
  if (!asks.some(a => answered.has(a.id))) return;
  for (const a of asks) if (answered.has(a.id)) (st.index.purged ||= {})[a.id] = Date.now();
  st.index.asks = asks.filter(a => !answered.has(a.id));
  touchIndex();
}
function asksHtml() {
  const asks = st.index.asks || [];
  if (!asks.length) return '';
  return `<ul class="asks">${asks.map(a => `<li><i class="spin slow"></i><span><b>${esc(ASK_NAME[a.kind] || 'Pedido')}</b>${a.text ? `<small>${esc(a.text)}</small>` : ''}<small>Esperando a Claude · ${esc(ago(a.at))}</small></span><button type="button" class="ib sm" data-cancel="${a.id}" aria-label="Cancelar">${I.x}</button></li>`).join('')}</ul>`;
}
function cancelAsk(id) {
  st.index.asks = (st.index.asks || []).filter(a => a.id !== id);
  (st.index.purged ||= {})[id] = Date.now();
  touchIndex();
}
const docAt = d => typeof d.at === 'number' ? d.at : Date.parse(d.at) || 0;
const KIND = { resumen: 'Resumen', plan: 'Plan', tareas: 'Pendientes', respuesta: 'Respuesta', nota: 'Nota' };

/* ---------- estado de GitHub ---------- */
export function syncLine() {
  const s = sync.state;
  if (!s.on && s.foreign) return `${I.cloud}<span class="err">En GitHub hay otro cuaderno: este ya no se guarda allí, para no mezclarlos. <a href="#/ajustes">Ver</a></span>`;
  if (!s.on && s.lost) return `${I.cloud}<span>Este cuaderno estaba en GitHub, pero ya no se guarda allí. <a href="#/ajustes">Conectar otra vez</a></span>`;
  if (!s.on) return `${I.cloud}<span>Solo en este iPad. <a href="#/ajustes">Conectar GitHub</a></span>`;
  if (s.busy) return `<i class="spin"></i><span>Guardando en GitHub…</span>`;
  if (s.error) return `${I.cloud}<span class="err">${esc(s.error)}</span>`;
  if (s.pending) return `${I.cloud}<span>${plural(s.pending, 'cambio', 'cambios')} por subir</span>`;
  return `${I.check}<span>Guardado en GitHub ${esc(ago(s.last))}</span>`;
}

/* =====================  INICIO  ===================== */
function miniCal(ym, small) {
  const [y, mo] = ym.split('-').map(Number), days = new Date(y, mo, 0).getDate(), lead = (new Date(y, mo - 1, 1).getDay() + 6) % 7;
  const w = new Set(M.diaryDays()), t = today();
  let h = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => `<span class="wd">${d}</span>`).join('') + '<span></span>'.repeat(lead);
  for (let d = 1; d <= days; d++) {
    const k = `${ym}-${String(d).padStart(2, '0')}`, fw = !small && w.has(k) ? firstWritten(k) : null;
    h += `<a href="#/diario/${k}" class="${w.has(k) ? 'w' : ''}${k === t ? ' t' : ''}"${fw ? ` data-thumb="${fw}" data-w="320"` : ''}><span>${d}</span></a>`;
  }
  return h;
}
function agoCards(k) {
  const list = [['Hace un mes', shiftMonths(k, -1)], ['Hace un año', shiftMonths(k, -12)]].filter(([, d]) => firstWritten(d));
  return list.map(([t, d]) => `<a class="agoc" href="#/diario/${d}"><span class="thp" data-thumb="${firstWritten(d)}" data-w="160"></span><span><b>${t}</b><small>${esc(M.longDate(d))}</small></span></a>`).join('');
}
export async function homeView(box, m, ctx) {
  const t = today(), ym = t.slice(0, 7);
  const list = await claudeList();
  reconcileAsks(list);
  const docs = (list.docs || []).slice().sort((a, b) => docAt(b) - docAt(a));
  const tareas = docs.find(d => d.kind === 'tareas');
  const nbs = M.notebooks(), prs = M.projects(), ago1 = agoCards(t);
  box.innerHTML = `<div class="home">
    <aside class="side">
      <a class="hoy" href="#/"><small>Diario</small><b>Hoy</b><span>${esc(M.longDate(t, false))}</span></a>
      <div class="mini"><div class="mh"><b>${esc(monthTitle(ym))}</b><a href="#/calendario/${ym}">Calendario</a></div><div class="cal">${miniCal(ym, true)}</div></div>
      ${ago1 ? `<div class="agos"><h4>Un día como hoy</h4>${ago1}</div>` : ''}
      <nav class="snav">
        <a href="#/claude">${I.spark}<span>De Claude</span>${docs.length ? `<em>${docs.length}</em>` : ''}</a>
        <a href="#/ajustes">${I.gear}<span>Ajustes</span></a>
        <a href="#/papelera">${I.trash}<span>Papelera</span></a>
        <button type="button" data-a="lock">${I.lock}<span>Bloquear</span></button>
      </nav>
      <div class="syncst" data-sync>${syncLine()}</div>
    </aside>
    <main class="lib">
      <section><header class="sh"><h2>Cuadernos</h2><button type="button" class="btn sm" data-a="newnb">${I.plus} Nuevo</button></header>
        <div class="covers">${nbs.map(nb => `<div class="cover" style="--c:${nb.color}"><a class="cvb" href="#/cuaderno/${nb.id}"><b>${esc(nb.name)}</b><small>${plural(nbPages(nb), 'página', 'páginas')}</small></a><button type="button" class="ib sm cvm" data-nb="${nb.id}" aria-label="Opciones de ${esc(nb.name)}">${I.more}</button></div>`).join('')}
        ${nbs.length ? '' : `<button type="button" class="cover empty" data-a="newnb">${I.plus}<small>Tu primer cuaderno</small></button>`}</div></section>
      <section><header class="sh"><h2>Proyectos</h2><button type="button" class="btn sm" data-a="newpr">${I.plus} Nuevo</button></header>
        <div class="covers boards">${prs.map(pr => { const bs = M.projectBoards(pr); return `<div class="cover board" style="--c:${pr.color}"><a class="cvb" href="#/proyecto/${pr.id}"><span class="bthumb"${bs[0] ? ` data-thumb="${bs[0]}" data-w="260"` : ''}></span><b>${esc(pr.name)}</b><small>${plural(bs.length, 'tablero', 'tableros')}</small></a><button type="button" class="ib sm cvm" data-pr="${pr.id}" aria-label="Opciones de ${esc(pr.name)}">${I.more}</button></div>`; }).join('')}
        ${prs.length ? '' : `<button type="button" class="cover board empty" data-a="newpr">${I.plus}<small>Un tablero para mapear ideas</small></button>`}</div></section>
      <section><header class="sh"><h2>De Claude</h2><button type="button" class="btn sm" data-a="ask">${I.spark} Pedirle algo</button></header>
        ${asksHtml()}
        ${tareas ? `<a class="cdoc pin" href="#/claude/${esc(tareas.id)}"><b>${I.check} ${esc(tareas.title || 'Pendientes')}</b><small>Actualizado ${esc(ago(docAt(tareas)))}</small></a>` : ''}
        ${docs.filter(d => d !== tareas).slice(0, 5).map(d => `<a class="cdoc" href="#/claude/${esc(d.id)}"><b>${esc(d.title || 'Sin título')}</b><small>${esc(KIND[d.kind] || 'Nota')} · ${esc(ago(docAt(d)))}</small></a>`).join('')}
        ${!docs.length && !(st.index.asks || []).length ? `<p class="mute">Aquí aparecen los resúmenes, planes y respuestas que Claude prepara con lo que escribes.</p>` : ''}
      </section>
    </main></div>`;
  const root = box.firstElementChild;
  const stop = lazyThumbs(root);
  root.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.cancel) { cancelAsk(b.dataset.cancel); ctx.reload(); return; }
    if (b.dataset.nb) return nbMenu(b, M.notebook(b.dataset.nb), ctx);
    if (b.dataset.pr) return prMenu(b, M.project(b.dataset.pr), ctx);
    switch (b.dataset.a) {
      case 'newnb': return newNotebook(ctx);
      case 'newpr': return newProject(ctx);
      case 'ask': if (await askClaude()) ctx.reload(); return;
      case 'lock': return ctx.lock();
    }
  });
  return { destroy: stop, home: true };
}
async function newNotebook(ctx) {
  let color = M.NB_COLORS[st.index.notebooks.length % M.NB_COLORS.length], paper = 'lineas';
  const body = el(`<div><label class="lbl">Nombre</label><input class="inp" id="n" placeholder="Ej. Ideas, Trabajo, Lecturas" autocomplete="off" autocapitalize="sentences">
    <label class="lbl">Color de la tapa</label><div class="cgrid">${M.NB_COLORS.map(c => `<button type="button" class="csw${c === color ? ' on' : ''}" data-c="${c}" style="--c:${c}" aria-label="Color ${c}"></button>`).join('')}</div>
    <label class="lbl">Papel</label><div class="seg">${Object.entries(PAPERS).map(([p, n]) => `<button type="button" data-p="${p}" class="${p === paper ? 'on' : ''}">${n}</button>`).join('')}</div></div>`);
  body.addEventListener('click', e => {
    const c = e.target.closest('[data-c]'); if (c) { color = c.dataset.c; body.querySelectorAll('.csw').forEach(x => x.classList.toggle('on', x === c)); }
    const p = e.target.closest('[data-p]'); if (p) { paper = p.dataset.p; body.querySelectorAll('[data-p]').forEach(x => x.classList.toggle('on', x === p)); }
  });
  const ok = await modal({ title: 'Cuaderno nuevo', body, actions: [{ label: 'Cancelar', value: null }, { label: 'Crear', primary: true, value: true }], onOpen: (b, close) => { const i = b.querySelector('#n'); setTimeout(() => i.focus(), 60); i.onkeydown = e => { if (e.key === 'Enter') close(true); }; } });
  if (!ok) return;
  const nb = M.addNotebook(body.querySelector('#n').value.trim() || 'Cuaderno nuevo', color, paper);
  ctx.go('#/cuaderno/' + nb.id);
}
async function newProject(ctx) {
  const name = await ask('Proyecto nuevo', '', { placeholder: 'Ej. Tienda nueva, Viaje, Ideas 2027', ok: 'Crear', text: 'Un proyecto guarda uno o varios tableros infinitos.' });
  if (name == null) return;
  const pr = M.addProject(name.trim() || 'Proyecto nuevo');
  ctx.go('#/proyecto/' + pr.id);
}
function nbMenu(b, nb, ctx) {
  if (!nb) return;
  menu(b, [
    { label: 'Abrir', icon: I.book, action: () => ctx.go('#/cuaderno/' + nb.id) },
    { label: 'Cambiar el nombre', icon: I.edit, action: async () => { const n = await ask('Nombre del cuaderno', nb.name); if (n && n.trim()) { M.updateNotebook(nb, { name: n.trim() }); ctx.reload(); } } },
    { label: 'Color de la tapa', icon: I.paper, action: async () => { const c = await pickColor('Color de la tapa', nb.color); if (c) { M.updateNotebook(nb, { color: c }); ctx.reload(); } } },
    { label: 'Papel de las páginas nuevas', icon: I.paper, action: async () => { const p = await choose('Papel de las páginas nuevas', Object.entries(PAPERS).map(([k, n]) => ({ label: n, sub: nb.paper === k ? 'Actual' : '', value: k }))); if (p) { M.updateNotebook(nb, { paper: p }); toast('Listo'); } } },
    '-',
    { label: 'Borrar el cuaderno', icon: I.trash, danger: true, action: async () => { if (await confirmBox(`Borrar «${nb.name}»`, 'Va a la papelera con todas sus páginas. Puedes recuperarlo desde la Papelera.', 'Borrar', true)) { M.trashNotebook(nb); ctx.go('#/inicio'); ctx.reload(); } } }
  ]);
}
function prMenu(b, pr, ctx) {
  if (!pr) return;
  menu(b, [
    { label: 'Abrir', icon: I.board, action: () => ctx.go('#/proyecto/' + pr.id) },
    { label: 'Cambiar el nombre', icon: I.edit, action: async () => { const n = await ask('Nombre del proyecto', pr.name); if (n && n.trim()) { M.updateProject(pr, { name: n.trim() }); ctx.reload(); } } },
    { label: 'Color', icon: I.paper, action: async () => { const c = await pickColor('Color del proyecto', pr.color); if (c) { M.updateProject(pr, { color: c }); ctx.reload(); } } },
    '-',
    { label: 'Borrar el proyecto', icon: I.trash, danger: true, action: async () => { if (await confirmBox(`Borrar «${pr.name}»`, 'Va a la papelera con todos sus tableros. Puedes recuperarlo desde la Papelera.', 'Borrar', true)) { M.trashProject(pr); ctx.go('#/inicio'); ctx.reload(); } } }
  ]);
}

/* =====================  DIARIO  ===================== */
function agoPop(anchor, k) {
  const opts = [['Hace un mes', shiftMonths(k, -1)], ['Hace un año', shiftMonths(k, -12)]];
  const box = el(`<div class="agop"><h4>Un día como hoy</h4>${opts.map(([t, d]) => { const f = firstWritten(d); return f
    ? `<a class="agoc" href="#/diario/${d}"><span class="thp" data-thumb="${f}" data-w="160"></span><span><b>${t}</b><small>${esc(M.longDate(d))}</small></span></a>`
    : `<div class="agoc none"><span class="thp"></span><span><b>${t}</b><small>${esc(M.longDate(d))}: ese día no escribiste</small></span></div>`; }).join('')}</div>`);
  popover(anchor, box, { align: 'right' });
  lazyThumbs(box);
}
/* fecha corta para la barra en horizontal: «Jue 24 dic» */
const shortDate = k => { const d = M.keyDate(k); return ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'][d.getDay()] + ' ' + d.getDate() + ' ' + ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][d.getMonth()]; };
export async function diaryView(box, m, ctx) {
  const k = m[1] || today(), head = M.longDate(k), rel = relDay(k), drafts = new Set();
  const sheets = [];
  for (const id of M.diaryPages(k)) { const doc = await getDoc(id); if (doc) sheets.push({ id, doc, header: head }); }
  if (!sheets.length) { const d = M.draftPage(); drafts.add(d.id); sheets.push({ id: d.id, doc: d, header: head }); }
  const sub = ed => { const n = ed.s.sheets.length, i = ed.s.currentSheet(), x = ed.q('.dt .sub'); if (x) x.textContent = rel + (n > 1 ? ` · hoja ${i + 1} de ${n}` : ''); };
  const addSheet = ed => {
    const n = ed.s.sheets.length, last = ed.s.sheets[n - 1];
    if (last && drafts.has(last.id)) { ed.s.scrollToSheet(n - 1, true); toast('La última hoja ya está en blanco'); return; }
    const d = M.draftPage(); drafts.add(d.id);
    ed.s.addSheet({ id: d.id, doc: d, header: head });
    ed.s.scrollToSheet(n, true); toast('Hoja nueva para este día'); sub(ed);
  };
  const ed = new Editor(box, {
    T: ctx.T, sheets, back: '#/inicio',
    titleHtml: `<div class="dnav"><button type="button" class="ib" data-a="prev" aria-label="Día anterior">${I.left}</button><button type="button" class="dt" data-a="cal" title="Calendario"><b><span class="lg">${esc(head)}</span><span class="st">${esc(shortDate(k))}</span></b><small class="sub">${esc(rel)}</small></button><button type="button" class="ib" data-a="next" aria-label="Día siguiente">${I.right}</button></div>`,
    rightHtml: `<button type="button" class="ib" data-a="ago" aria-label="Un día como hoy" title="Un día como hoy">${I.history}</button>`,
    onChange: doc => { if (drafts.has(doc.id)) { drafts.delete(doc.id); M.adoptDiaryPage(k, doc); } },
    onNearEnd: (sh, ed) => {
      if (drafts.has(sh.id)) return;
      const d = M.draftPage(); drafts.add(d.id);
      ed.s.addSheet({ id: d.id, doc: d, header: head });
      toast('Hoja nueva para este día'); sub(ed);
    },
    /* el botón «Agregar hoja», subir la hoja más allá del final o el menú: otra hoja al final del día */
    addLabel: 'hoja',
    onAddSheet: ed => addSheet(ed),
    onSheet: (i, ed) => sub(ed),
    onAction: (a, b) => {
      if (a === 'prev') ctx.go(`#/diario/${M.addDays(k, -1)}`);
      else if (a === 'next') ctx.go(`#/diario/${M.addDays(k, 1)}`);
      else if (a === 'cal') ctx.go(`#/calendario/${k.slice(0, 7)}`);
      else if (a === 'ago') agoPop(b, k);
    },
    menu: ed => {
      const id = ed.curId(), draft = drafts.has(id), doc = ed.s.sheets[ed.s.currentSheet()].doc;
      return [
        ...(ed.root.classList.contains('una') ? [{ label: 'Un día como hoy', icon: I.history, action: () => agoPop(ed.q('[data-a=more]'), k) }, '-'] : []),
        { label: 'Agregar hoja a este día', icon: I.plus, action: () => addSheet(ed) },
        { label: 'Papel de esta hoja…', icon: I.paper, action: () => paperDialog(ed, id, doc, draft, false) },
        { label: 'Insertar foto', icon: I.photo, action: () => ed.pickPhoto() },
        { label: 'Pasar esta hoja a un cuaderno', icon: I.move, disabled: draft, action: () => moveDialog(id, ctx) },
        { label: 'PDF de este día', icon: I.pdf, disabled: !M.diaryPages(k).length, action: () => exportPdf(M.diaryPages(k), 'Diario ' + k) },
        '-',
        { label: 'Borrar esta hoja', icon: I.trash, danger: true, disabled: draft, action: async () => { if (await confirmBox('Borrar esta hoja', 'Va a la papelera. Puedes recuperarla desde Inicio → Papelera.', 'Borrar', true)) { M.trashPage(id); ctx.reload(); } } }
      ];
    }
  });
  sub(ed);
  return { destroy: () => ed.destroy(), editor: ed, day: k, today: !m[1] };
}

/* =====================  CALENDARIO  ===================== */
export function calendarView(box, m, ctx) {
  const t = today(), ym = m[1] || t.slice(0, 7);
  const days = M.diaryDays().filter(k => k.startsWith(ym));
  box.innerHTML = `<div class="pg calv">
    <header class="tbar"><a class="ib" href="#/inicio" aria-label="Inicio">${I.back}</a><h1>Calendario</h1><span class="sp"></span><a class="btn sm" href="#/">Hoy</a></header>
    <div class="calhead"><a class="ib" href="#/calendario/${shiftYM(ym, -1)}" aria-label="Mes anterior">${I.left}</a><h2>${esc(monthTitle(ym))}</h2><a class="ib" href="#/calendario/${shiftYM(ym, 1)}" aria-label="Mes siguiente">${I.right}</a></div>
    <div class="bigcal">${miniCal(ym, false)}</div>
    <p class="mute center">${days.length ? `Escribiste ${plural(days.length, 'día', 'días')} este mes.` : 'Este mes todavía no hay páginas escritas.'}</p>
  </div>`;
  return { destroy: lazyThumbs(box) };
}

/* =====================  CUADERNO  ===================== */
export function notebookView(box, m, ctx) {
  const nb = M.notebook(m[1]);
  if (!nb || nb.deleted) { toast('Ese cuaderno ya no existe'); ctx.go('#/inicio', true); return null; }
  let secs = nb.sections.filter(s => !s.deleted);
  if (!secs.length) { M.addSection(nb, 'General'); secs = nb.sections.filter(s => !s.deleted); }
  const sec = secs.find(s => s.id === m[2]) || secs[0];
  const pages = M.sectionPages(sec);
  box.innerHTML = `<div class="pg nbv" style="--c:${nb.color}">
    <header class="tbar"><a class="ib" href="#/inicio" aria-label="Inicio">${I.back}</a><h1 class="nbt"><i class="nbdot"></i>${esc(nb.name)}</h1><span class="sp"></span>
      <button type="button" class="ib" data-a="pdf" aria-label="Exportar PDF" title="PDF">${I.pdf}</button><button type="button" class="ib" data-a="more" aria-label="Más opciones">${I.more}</button></header>
    <nav class="tabs" role="tablist">${secs.map(s => `<button type="button" role="tab" class="tab${s === sec ? ' on' : ''}" data-s="${s.id}" aria-selected="${s === sec}">${esc(s.name)}</button>`).join('')}<button type="button" class="tab plus" data-a="addsec">${I.plus} Sección</button></nav>
    <div class="thumbs">${pages.map((id, i) => `<div class="th"><button type="button" class="thp" data-p="${id}" data-thumb="${id}" data-w="360" aria-label="Página ${i + 1}"></button><div class="thf"><small>Página ${i + 1}</small><button type="button" class="ib sm" data-m="${id}" aria-label="Opciones de la página ${i + 1}">${I.more}</button></div></div>`).join('')}
      <div class="th new"><button type="button" class="thp" data-a="addpage" aria-label="Página nueva">${I.plus}</button><div class="thf"><small>Página nueva</small></div></div></div>
  </div>`;
  const root = box.firstElementChild;
  const stop = lazyThumbs(root);
  root.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.s) {
      if (b.dataset.s !== sec.id) return ctx.go(`#/cuaderno/${nb.id}/${b.dataset.s}`);
      return menu(b, [
        { label: 'Cambiar el nombre', icon: I.edit, action: async () => { const n = await ask('Nombre de la sección', sec.name); if (n && n.trim()) { M.renameSection(nb, sec, n.trim()); ctx.reload(); } } },
        { label: 'PDF de la sección', icon: I.pdf, action: () => exportPdf(M.sectionPages(sec), `${nb.name} - ${sec.name}`) },
        { label: 'Borrar la sección', icon: I.trash, danger: true, disabled: secs.length < 2, action: async () => { if (await confirmBox(`Borrar «${sec.name}»`, 'Sus páginas van a la papelera.', 'Borrar', true)) { M.trashSection(nb, sec); ctx.go('#/cuaderno/' + nb.id); } } }
      ], { align: 'left' });
    }
    if (b.dataset.p) return ctx.go('#/pagina/' + b.dataset.p);
    if (b.dataset.m) {
      const id = b.dataset.m;
      return menu(b, [
        { label: 'Abrir', icon: I.book, action: () => ctx.go('#/pagina/' + id) },
        { label: 'Mover o copiar…', icon: I.move, action: () => moveDialog(id, ctx) },
        { label: 'PDF de esta página', icon: I.pdf, action: () => exportPdf([id], `${nb.name} - página`) },
        { label: 'Borrar', icon: I.trash, danger: true, action: async () => { if (await confirmBox('Borrar esta página', 'Va a la papelera.', 'Borrar', true)) { M.trashPage(id); ctx.reload(); } } }
      ]);
    }
    switch (b.dataset.a) {
      case 'addsec': { const n = await ask('Sección nueva', '', { placeholder: 'Ej. Reuniones', ok: 'Crear' }); if (n == null) return; const s = M.addSection(nb, n.trim() || 'Sección nueva'); return ctx.go(`#/cuaderno/${nb.id}/${s.id}`); }
      case 'addpage': {
        const v = await choose('Página nueva', [{ label: 'Hoja en blanco', sub: PAPERS[nb.paper || 'lineas'], icon: I.paper, value: { tpl: null } }, ...Object.entries(TEMPLATES).map(([t, n]) => ({ label: n, sub: 'Plantilla', icon: I.cal, value: { tpl: t, paper: t === 'compras' ? 'lineas' : 'blanco' } }))]);
        if (!v) return;
        const d = M.addPage(nb.id, sec.id, v);
        return ctx.go('#/pagina/' + d.id);
      }
      case 'pdf': {
        const w = await choose('Exportar a PDF', [{ label: `Sección «${sec.name}»`, sub: plural(pages.length, 'página', 'páginas'), icon: I.pdf, value: 'sec' }, { label: 'Todo el cuaderno', sub: plural(nbPages(nb), 'página', 'páginas'), icon: I.book, value: 'nb' }]);
        if (w === 'sec') exportPdf(pages, `${nb.name} - ${sec.name}`);
        else if (w === 'nb') exportPdf(secs.flatMap(s => M.sectionPages(s)), nb.name);
        return;
      }
      case 'more': return nbMenu(b, nb, ctx);
    }
  });
  return { destroy: stop };
}

/* =====================  PÁGINA DE UN CUADERNO  ===================== */
export async function pageView(box, m, ctx) {
  const id = m[1], meta = st.index.pages[id];
  if (!meta || meta.deleted) { toast('Esa página ya no existe'); ctx.go('#/inicio', true); return null; }
  if (meta.date) { ctx.go(`#/diario/${meta.date}`, true); return null; }
  if (meta.k === 'b') { ctx.go(`#/proyecto/${meta.proj}/${id}`, true); return null; }
  const nb = M.notebook(meta.nb), sec = nb && nb.sections.find(s => s.id === meta.sec);
  if (!nb || !sec) { ctx.go('#/inicio', true); return null; }
  const sheets = [];
  for (const pid of M.sectionPages(sec)) { const doc = await getDoc(pid); if (doc) sheets.push({ id: pid, doc }); }
  const start = Math.max(0, sheets.findIndex(s => s.id === id));
  const sub = ed => {
    const i = ed.s.currentSheet(), n = ed.s.sheets.length, x = ed.q('.dt .sub');
    if (x) x.textContent = `${sec.name} · página ${i + 1} de ${n}`;
    const cid = ed.curId(); if (cid && location.hash !== '#/pagina/' + cid) history.replaceState(null, '', '#/pagina/' + cid);
  };
  const ed = new Editor(box, {
    T: ctx.T, sheets, startSheet: start, back: `#/cuaderno/${nb.id}/${sec.id}`,
    titleHtml: `<button type="button" class="dt" data-a="nb"><b><i class="nbdot" style="--c:${nb.color}"></i>${esc(nb.name)}</b><small class="sub"></small></button>`,
    onSheet: (i, ed) => sub(ed),
    onNearEnd: (sh, ed) => { const d = M.addPage(nb.id, sec.id, {}); ed.s.addSheet({ id: d.id, doc: d }); toast('Página nueva'); sub(ed); },
    addLabel: 'página',
    onAddSheet: ed => {
      const n = ed.s.sheets.length, last = ed.s.sheets[n - 1];
      if (last && !last.doc.items.length) { ed.s.scrollToSheet(n - 1, true); toast('La última página ya está en blanco'); return; }
      const d = M.addPage(nb.id, sec.id, {}); ed.s.addSheet({ id: d.id, doc: d });
      ed.s.scrollToSheet(n, true); toast('Página nueva'); sub(ed);
    },
    onAction: a => { if (a === 'nb') ctx.go(`#/cuaderno/${nb.id}/${sec.id}`); },
    menu: ed => {
      const pid = ed.curId(), doc = ed.s.sheets[ed.s.currentSheet()].doc;
      return [
        { label: 'Papel y plantilla…', icon: I.paper, action: () => paperDialog(ed, pid, doc, false) },
        { label: 'Página nueva después de esta', icon: I.plus, action: () => { const d = M.addPage(nb.id, sec.id, { after: pid }); ctx.go('#/pagina/' + d.id); } },
        { label: 'Insertar foto', icon: I.photo, action: () => ed.pickPhoto() },
        { label: 'Mover o copiar…', icon: I.move, action: () => moveDialog(pid, ctx) },
        '-',
        { label: 'PDF de esta página', icon: I.pdf, action: () => exportPdf([pid], `${nb.name} - página`) },
        { label: 'PDF de la sección', icon: I.pdf, action: () => exportPdf(M.sectionPages(sec), `${nb.name} - ${sec.name}`) },
        '-',
        { label: 'Borrar esta página', icon: I.trash, danger: true, action: async () => { if (await confirmBox('Borrar esta página', 'Va a la papelera.', 'Borrar', true)) { M.trashPage(pid); ctx.go(`#/cuaderno/${nb.id}/${sec.id}`); } } }
      ];
    }
  });
  sub(ed);
  return { destroy: () => ed.destroy(), editor: ed };
}

/* =====================  PROYECTO Y TABLEROS  ===================== */
export async function projectView(box, m, ctx) {
  const pr = M.project(m[1]);
  if (!pr || pr.deleted) { toast('Ese proyecto ya no existe'); ctx.go('#/inicio', true); return null; }
  let boards = M.projectBoards(pr);
  if (!boards.length) { M.addBoard(pr.id, 'Tablero'); boards = M.projectBoards(pr); }
  let bid = boards.includes(m[2]) ? m[2] : null;
  if (!bid) { const last = await pref('lastBoard:' + pr.id); bid = boards.includes(last) ? last : boards[0]; history.replaceState(null, '', `#/proyecto/${pr.id}/${bid}`); }
  setPref('lastBoard:' + pr.id, bid);
  const doc = await getDoc(bid), meta = st.index.pages[bid], view = await pref('view:' + bid, null);
  let vt = 0;
  const ed = new Editor(box, {
    T: ctx.T, board: true, sheets: [{ id: bid, doc }], view, back: '#/inicio',
    titleHtml: `<button type="button" class="dt" data-a="boards"><b><i class="nbdot" style="--c:${pr.color}"></i>${esc(pr.name)}</b><small class="sub">${esc(meta.name || 'Tablero')}${boards.length > 1 ? ` · ${boards.length} tableros` : ''} ▾</small></button>`,
    rightHtml: `<button type="button" class="ib" data-a="zones" aria-label="Zonas" title="Ir a una zona">${I.zones}</button>`,
    onView: v => { clearTimeout(vt); vt = setTimeout(() => setPref('view:' + bid, v), 400); },
    onAction: (a, b, ed) => {
      if (a === 'boards') menu(b, [
        { head: 'Tableros de este proyecto' },
        ...boards.map(id => ({ label: st.index.pages[id].name || 'Tablero', icon: I.board, check: id === bid, action: () => ctx.go(`#/proyecto/${pr.id}/${id}`) })),
        '-',
        { label: 'Tablero nuevo', icon: I.plus, action: async () => { const n = await ask('Tablero nuevo', '', { placeholder: 'Ej. Lluvia de ideas', ok: 'Crear' }); if (n == null) return; const d = M.addBoard(pr.id, n.trim() || 'Tablero nuevo'); ctx.go(`#/proyecto/${pr.id}/${d.id}`); } },
        { label: 'Cambiar el nombre de este tablero', icon: I.edit, action: async () => { const n = await ask('Nombre del tablero', meta.name || ''); if (n && n.trim()) { M.renameBoard(bid, n.trim()); ctx.reload(); } } }
      ], { align: 'left' });
      if (a === 'zones') {
        const zs = ed.s.frames();
        if (!zs.length) { toast('Todavía no hay zonas. Usa la herramienta Zona para marcar partes del tablero', { ms: 3000 }); return; }
        menu(b, [{ head: 'Ir a…' }, ...zs.map(z => ({ label: z.name || 'Zona', icon: I.zona, action: () => ed.s.flyTo([z.x - 20, z.y - 60, z.x + z.w + 20, z.y + z.h + 20]) })), '-', { label: 'Ver todo el tablero', icon: I.fit, action: () => ed.s.fit() }]);
      }
    },
    menu: ed => [
      { label: 'Fondo del tablero…', icon: I.paper, action: async () => {
        const p = await choose('Fondo del tablero', ['puntos', 'cuadros', 'blanco'].map(k => ({ label: PAPERS[k], sub: (doc.paper || 'puntos') === k ? 'Actual' : '', value: k })));
        if (p) { M.setPagePaper(bid, doc, p, null); ed.s.refreshSheet(bid); }
      } },
      { label: 'Insertar foto', icon: I.photo, action: () => ed.pickPhoto() },
      { label: 'Pedir a Claude un plan con este tablero', icon: I.spark, action: () => askClaude(bid) },
      { label: 'PDF del tablero y sus zonas', icon: I.pdf, action: () => exportPdf([bid], `${pr.name} - ${meta.name || 'tablero'}`) },
      '-',
      { label: 'Cambiar el nombre del proyecto', icon: I.edit, action: async () => { const n = await ask('Nombre del proyecto', pr.name); if (n && n.trim()) { M.updateProject(pr, { name: n.trim() }); ctx.reload(); } } },
      { label: 'Borrar este tablero', icon: I.trash, danger: true, disabled: boards.length < 2, action: async () => { if (await confirmBox(`Borrar «${meta.name || 'Tablero'}»`, 'Va a la papelera.', 'Borrar', true)) { M.trashPage(bid); ctx.go('#/proyecto/' + pr.id); } } },
      { label: 'Borrar el proyecto', icon: I.trash, danger: true, action: async () => { if (await confirmBox(`Borrar «${pr.name}»`, 'Va a la papelera con todos sus tableros.', 'Borrar', true)) { M.trashProject(pr); ctx.go('#/inicio'); } } }
    ]
  });
  return { destroy: () => { clearTimeout(vt); ed.destroy(); }, editor: ed };
}

/* =====================  DE CLAUDE  ===================== */
function refLink(ref) {
  const m = ref && st.index.pages[ref]; if (!m || m.deleted) return '';
  const href = m.date ? `#/diario/${m.date}` : m.k === 'b' ? `#/proyecto/${m.proj}/${ref}` : `#/pagina/${ref}`;
  return `<a class="btn sm" href="${href}">${m.k === 'b' ? I.board : I.book} Ver lo que escribiste</a>`;
}
export async function claudeView(box, m, ctx) {
  const list = await claudeList();
  reconcileAsks(list);
  if (m[1]) {
    const d = await claudeDoc(m[1]);
    box.innerHTML = `<div class="pg clv"><header class="tbar"><a class="ib" href="#/claude" aria-label="Volver">${I.back}</a><h1>${esc(d ? d.title || 'Sin título' : 'No encontrado')}</h1></header>
      <article class="doc">${d ? `<p class="mute">${esc(KIND[d.kind] || 'Nota')} · ${esc(new Date(docAt(d)).toLocaleString('es-CO', { dateStyle: 'long', timeStyle: 'short' }))}</p><div class="md">${md(d.md || '')}</div>${refLink(d.ref)}` : '<p>Este documento ya no está. Puede que Claude lo haya reemplazado.</p>'}</article></div>`;
    return { destroy() {} };
  }
  const docs = (list.docs || []).slice().sort((a, b) => docAt(b) - docAt(a));
  box.innerHTML = `<div class="pg clv"><header class="tbar"><a class="ib" href="#/inicio" aria-label="Inicio">${I.back}</a><h1>De Claude</h1><span class="sp"></span><button type="button" class="btn sm" data-a="ask">${I.spark} Pedirle algo</button></header>
    <div class="col">${asksHtml()}
    ${docs.map(d => `<a class="cdoc" href="#/claude/${esc(d.id)}"><b>${esc(d.title || 'Sin título')}</b><small>${esc(KIND[d.kind] || 'Nota')} · ${esc(ago(docAt(d)))}</small></a>`).join('')}
    ${docs.length ? '' : `<div class="empty-note"><p><b>Aún no hay nada de Claude.</b></p><p class="mute">Cuando abras tu cuaderno en Claude (en la nube o en el Mac), Claude lee tus páginas nuevas, las pasa a texto y deja aquí lo que le pidas: resúmenes, pendientes, planes o respuestas.</p></div>`}
    </div></div>`;
  box.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.cancel) { cancelAsk(b.dataset.cancel); ctx.reload(); }
    if (b.dataset.a === 'ask' && await askClaude()) ctx.reload();
  });
  return { destroy() {}, claude: true };
}

/* =====================  AJUSTES  ===================== */
export async function settingsView(box, m, ctx) {
  const lockAfter = await pref('lockAfter', 0), idleLock = await pref('idleLock', 5), curtain = await pref('curtain', true), finger = ctx.T.fingerDraw, B = bio();
  const paper = st.index.settings.diaryPaper || 'lineas', quick = await kv.get('quick');
  const seg = (name, cur, opts) => `<div class="seg" data-set="${name}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  box.innerHTML = `<div class="pg setv"><header class="tbar"><a class="ib" href="#/inicio" aria-label="Inicio">${I.back}</a><h1>Ajustes</h1></header>
    <div class="col">
      <section class="card"><h2>${I.cloud} Copia en GitHub</h2><div data-gh></div></section>
      <section class="card"><h2>${I.lock} Privacidad</h2>
        <div class="row"><span><b>Cómo abrir cada día</b><small>${quick?.type === 'prf' ? B.name : quick?.type === 'pin' ? 'Código de 6 números' : 'Solo con la contraseña'}</small></span><button type="button" class="btn sm" data-a="quick">Cambiar</button></div>
        <div class="row"><span><b>Bloquear al salir</b><small>Al cambiar de app o bloquear el iPad</small></span>${seg('lockAfter', lockAfter, [[0, 'Enseguida'], [1, '1 min'], [5, '5 min'], [60, '1 hora']])}</div>
        <div class="row"><span><b>Bloquear si no la tocas</b><small>Aunque siga abierta en la pantalla</small></span>${seg('idleLock', idleLock, [[2, '2 min'], [5, '5 min'], [15, '15 min'], [0, 'Nunca']])}</div>
        <div class="row"><span><b>Tapar al cambiar de app</b><small>Para que no se vea en la lista de apps abiertas</small></span>${seg('curtain', curtain, [[true, 'Sí'], [false, 'No']])}</div>
        <div class="row"><span><b>Contraseña</b><small>La que cifra todo</small></span><button type="button" class="btn sm" data-a="pw">Cambiar</button></div>
        <div class="row"><span><b>Código de recuperación</b><small>Crea uno nuevo si perdiste el papel</small></span><button type="button" class="btn sm" data-a="rec">Nuevo código</button></div>
        <div class="row"><span><b>Bloquear ahora</b></span><button type="button" class="btn sm" data-a="lock">${I.lock} Bloquear</button></div>
      </section>
      <section class="card"><h2>${I.pluma} Escritura</h2>
        <div class="row"><span><b>Escribir también con el dedo</b><small>Si está apagado, el dedo solo mueve y hace zoom. También se cambia con la mano de la barra</small></span>${seg('finger', finger, [[true, 'Sí'], [false, 'No']])}</div>
        <div class="row"><span><b>Papel del diario</b><small>Para los días nuevos</small></span>${seg('diaryPaper', paper, Object.entries(PAPERS))}</div>
      </section>
      <section class="card"><h2>${I.download} Copia de seguridad</h2>
        <p class="mute">Un archivo con todo tu cuaderno, cifrado. Para abrirlo se necesita tu contraseña o tu código de recuperación.</p>
        <div class="row"><span><b>Descargar copia</b><small>Guárdala en Archivos o en otra parte segura</small></span><button type="button" class="btn sm" data-a="backup">${I.download} Descargar</button></div>
      </section>
      <section class="card"><h2>${I.spark} Claude</h2>
        <p class="mute">Claude lee tu cuaderno desde el proyecto <b>diario</b> en el Mac, con tu contraseña, o desde <b>Claude en la nube</b>, con una llave aparte que creas aquí. Ningún otro proyecto tiene la llave.</p>
        <div data-cloud></div>
      </section>
      <p class="mute center sm">Cuaderno · versión ${esc(ctx.version)}</p>
    </div></div>`;
  const root = box.firstElementChild, gh = root.querySelector('[data-gh]');
  const drawGh = () => {
    const s = sync.state;
    if (!s.on) {
      const note = s.foreign ? `<p class="msg">En <b>${esc(s.foreign)}</b> hay otro cuaderno. Para no mezclarlos, este ya no se guarda ahí. Puedes conectarlo a otro depósito privado.</p>`
        : s.lost ? `<p><b>Este cuaderno estaba en GitHub.</b> Para seguir guardando ahí, pega otra vez tu llave de acceso y toca «Conectar».</p>` : '';
      gh.innerHTML = `${note}<p class="mute">Guarda tus páginas cifradas en tu depósito privado <b>cuaderno-datos</b>. Así Claude puede leerlas y no se pierden si cambias de iPad.</p>
        <form class="ghf" autocomplete="off"><label class="lbl">Depósito</label><input class="inp" name="repo" value="${esc(sync.guessRepo() || 'balaguera-ecom/cuaderno-datos')}" autocapitalize="off" spellcheck="false">
        <label class="lbl">Llave de acceso (token)</label><input class="inp" name="tok" type="password" placeholder="github_pat_…" autocapitalize="off" spellcheck="false" autocomplete="off">
        <small class="hint">Créala en github.com → Settings → Developer settings → Fine-grained tokens. Solo con acceso a cuaderno-datos y permiso Contents: Read and write.</small>
        <button class="btn pri">Conectar</button><p class="msg" hidden></p></form>`;
      gh.querySelector('form').onsubmit = async e => {
        e.preventDefault();
        const f = e.target, msg = f.querySelector('.msg'), btn = f.querySelector('button');
        btn.disabled = true; btn.textContent = 'Conectando…'; msg.hidden = true;
        try { await sync.connect(f.repo.value, f.tok.value); if (sync.state.on) toast('Conectado con GitHub'); }
        catch (x) { msg.hidden = false; msg.textContent = x.message || 'No se pudo conectar'; btn.disabled = false; btn.textContent = 'Conectar'; }
      };
    } else {
      gh.innerHTML = `<div class="row"><span><b>Conectado a ${esc(sync.repoName())}</b><small data-sync>${syncLine()}</small></span><button type="button" class="btn sm" data-a="syncnow">${I.sync} Sincronizar</button></div>
        <div class="row"><span><b>Desconectar</b><small>Tus páginas quedan en el iPad y en GitHub</small></span><button type="button" class="btn sm" data-a="disc">Desconectar</button></div>`;
    }
  };
  drawGh();
  /* Claude en la nube: crear, cambiar o quitar su llave */
  const cloudBox = root.querySelector('[data-cloud]');
  let cloudOn = null;
  const drawCloud = async () => {
    const k = await lock.readCloud(), con = sync.state.on;
    cloudOn = con;
    const since = k && k.creada ? new Date(k.creada).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    const activo = `Activo${since ? ' desde el ' + esc(since) : ''}.`;
    cloudBox.innerHTML = k && !con
      ? `<div class="row"><span><b>Claude en la nube</b><small>${activo} Para cambiar o quitar su llave, primero conecta GitHub, arriba.</small></span></div>`
      : k
      ? `<div class="row"><span><b>Claude en la nube</b><small>${activo} Lee tu cuaderno desde la app de Claude, sin el Mac.</small></span><button type="button" class="btn sm" data-a="cloudnew">Llave nueva</button></div>
        <div class="row"><span><b>Quitar el acceso</b><small>La llave que pegaste en Claude deja de abrir tu cuaderno</small></span><button type="button" class="btn sm" data-a="cloudoff">Quitar</button></div>`
      : `<div class="row"><span><b>Claude en la nube</b><small>${con ? 'Apagado. Actívalo para que Claude lea tu cuaderno desde su app, sin el Mac.' : 'Primero conecta GitHub, arriba.'}</small></span>${con ? `<button type="button" class="btn sm" data-a="cloudon">${I.key} Crear llave</button>` : ''}</div>`;
  };
  drawCloud();
  const offSync = on('sync', () => {
    if (!gh.querySelector('form')) drawGh(); else if (sync.state.on) drawGh();
    if (sync.state.on !== cloudOn) drawCloud();
  });
  root.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    const g = b.closest('[data-set]');
    if (g) {
      const name = g.dataset.set, raw = b.dataset.v, v = raw === 'true' ? true : raw === 'false' ? false : isNaN(+raw) ? raw : +raw;
      g.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      if (name === 'lockAfter' || name === 'idleLock') { await setPref(name, v); ctx.prefsChanged(); }
      else if (name === 'curtain') { await setPref('curtain', v); ctx.prefsChanged(); }
      else if (name === 'finger') { ctx.T.fingerDraw = v; await setPref('fingerDraw', v); toast(v ? 'Ahora el dedo también escribe' : 'El dedo solo mueve la hoja'); }
      else if (name === 'diaryPaper') { st.index.settings.diaryPaper = v; touchIndex(); toast('Los días nuevos usarán ese papel'); }
      return;
    }
    switch (b.dataset.a) {
      case 'quick': await lock.quickOptions(); ctx.reload(); break;
      case 'pw': await lock.changePassword(); break;
      case 'rec': await lock.newRecovery(); break;
      case 'lock': ctx.lock(); break;
      case 'syncnow': sync.syncNow(); break;
      case 'cloudon': case 'cloudnew': if (await lock.cloudKey(b.dataset.a === 'cloudnew')) { await drawCloud(); sync.syncNow(); } break;
      case 'cloudoff': if (await lock.cloudOff()) { await drawCloud(); sync.syncNow(); } break;
      case 'disc': if (await confirmBox('Desconectar GitHub', 'Este iPad deja de subir y traer cambios. Nada se borra.', 'Desconectar')) { await sync.disconnect(); drawGh(); } break;
      case 'backup': {
        b.disabled = true;
        try { const blob = await sync.exportBackup(); await offerFile(blob, `cuaderno-${today()}.cuaderno`, 'Copia lista', `Archivo cifrado de ${(blob.size / 1048576).toFixed(1)} MB.`); }
        catch (x) { console.error(x); toast('No se pudo crear la copia'); }
        b.disabled = false; break;
      }
    }
  });
  return { destroy: offSync };
}

/* =====================  PAPELERA  ===================== */
export function trashView(box, m, ctx) {
  const items = M.trashItems();
  const kindIcon = { nb: I.book, pr: I.board, pg: I.paper };
  box.innerHTML = `<div class="pg trv"><header class="tbar"><a class="ib" href="#/inicio" aria-label="Inicio">${I.back}</a><h1>Papelera</h1><span class="sp"></span>${items.length ? `<button type="button" class="btn sm dng" data-a="empty">Vaciar</button>` : ''}</header>
    <div class="col">${items.length ? items.map((it, i) => `<div class="row trow">${kindIcon[it.kind]}<span><b>${esc(it.kind === 'nb' ? `Cuaderno «${it.name}»` : it.kind === 'pr' ? `Proyecto «${it.name}»` : it.name)}</b><small>Borrado ${esc(ago(it.when))}</small></span><button type="button" class="btn sm" data-r="${i}">Recuperar</button><button type="button" class="ib sm" data-d="${i}" aria-label="Borrar para siempre">${I.trash}</button></div>`).join('')
      : '<p class="mute center">La papelera está vacía.</p>'}</div></div>`;
  box.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.r) { M.restore(items[+b.dataset.r]); toast('Recuperado'); ctx.reload(); }
    else if (b.dataset.d) { if (await confirmBox('Borrar para siempre', 'No se podrá recuperar.', 'Borrar', true)) { await M.purge(items[+b.dataset.d]); ctx.reload(); } }
    else if (b.dataset.a === 'empty') { if (await confirmBox('Vaciar la papelera', `Se borran para siempre ${plural(items.length, 'elemento', 'elementos')}. No se podrán recuperar.`, 'Vaciar', true)) { await M.emptyTrash(); ctx.reload(); } }
  });
  return { destroy() {} };
}
