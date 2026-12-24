/* Pantalla de escritura: barra de arriba, lápices, la hoja (o el tablero) y el texto de Claude al lado. */
import { Surface } from './surface.js';
import { Toolbar } from './toolbar.js';
import { st, on, getDoc, getText, setPref } from './store.js';
import { I, esc, toast, ask, md, ago, menu, closePop } from './ui.js';

let panHint = false, zoomT = 0;
/* en horizontal (iPad acostado) los lápices van en la misma barra de arriba: queda más hoja a la vista */
const ONE_ROW = '(orientation: landscape) and (min-width: 1000px)';

export class Editor {
  constructor(app, o) {
    this.o = o; this.T = o.T; this.off = []; this._text = null; this._tab = null;
    app.innerHTML = `<div class="ed${o.board ? ' board' : ''}">
      <header class="ebar">
        <div class="el"><a class="ib" href="${esc(o.back || '#/inicio')}" aria-label="${(o.back || '#/inicio') === '#/inicio' ? 'Inicio' : 'Volver'}" title="${(o.back || '#/inicio') === '#/inicio' ? 'Inicio' : 'Volver'}">${(o.back || '#/inicio') === '#/inicio' ? I.home : I.back}</a><div class="et">${o.titleHtml || ''}</div></div>
        <div class="ec"><button type="button" class="ib" data-a="undo" disabled aria-label="Deshacer" title="Deshacer (dos dedos)">${I.undo}</button><button type="button" class="ib" data-a="redo" disabled aria-label="Rehacer" title="Rehacer (tres dedos)">${I.redo}</button></div>
        <div class="er"><button type="button" class="ib fing${o.T.fingerDraw ? ' on' : ''}" data-a="finger" aria-pressed="${!!o.T.fingerDraw}" aria-label="Escribir con el dedo" title="${o.T.fingerDraw ? 'El dedo escribe' : 'El dedo mueve la hoja'}">${I.dedo}</button>${o.rightHtml || ''}<button type="button" class="zb" data-a="zoom" aria-label="Zoom">100%</button><button type="button" class="ib" data-a="text" aria-label="Texto de Claude" title="Texto de Claude">${I.text}<i class="dot" hidden></i></button><button type="button" class="ib" data-a="foco" aria-label="Pantalla completa" title="Pantalla completa">${I.expand}</button><button type="button" class="ib" data-a="more" aria-label="Más opciones">${I.more}</button></div>
      </header>
      <div class="etools"></div>
      <div class="ewrap"><div class="estage"></div><aside class="drawer" hidden></aside></div>
      <input type="file" accept="image/*" class="fin" hidden aria-hidden="true" tabindex="-1">
      <div class="fpill" hidden><button type="button" class="ib" data-f="pen" aria-label="Lápiz"></button><button type="button" class="ib" data-f="goma" aria-label="Borrador">${I.goma}</button><button type="button" class="ib" data-f="undo" aria-label="Deshacer">${I.undo}</button><button type="button" class="ib" data-f="exit" aria-label="Salir de pantalla completa">${I.shrink}</button></div>
    </div>`;
    this.root = app.firstElementChild;
    this._mq = matchMedia(ONE_ROW);
    { let raf = 0; const lay = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => this._layout()); };
      this._mq.addEventListener('change', lay); addEventListener('resize', lay);
      this.off.push(() => { this._mq.removeEventListener('change', lay); removeEventListener('resize', lay); cancelAnimationFrame(raf); }); }
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.__ed = this; /* solo para pruebas en el Mac */
    const q = s => this.root.querySelector(s);
    this.q = q;
    this._layout();
    this.drawer = q('.drawer'); this.zoomEl = q('[data-a=zoom]');
    this.tb = new Toolbar(q('.etools'), this.T, { board: !!o.board, onPhoto: () => this.pickPhoto(), onTool: () => { if (!this._quietTool && this.s) this.s.clearSelection(); this._pill(); } });
    this._layout();
    const undo = q('[data-a=undo]'), redo = q('[data-a=redo]');
    this.s = new Surface(q('.estage'), {
      mode: o.board ? 'board' : 'doc', sheets: o.sheets, tools: this.T, view: o.view, startSheet: o.startSheet,
      onChange: d => o.onChange && o.onChange(d, this),
      onNearEnd: sh => o.onNearEnd && o.onNearEnd(sh, this),
      onAddSheet: o.onAddSheet ? how => o.onAddSheet(this, how) : null, addLabel: o.addLabel,
      onZoom: p => { this.zoomEl.textContent = p + '%'; },
      onHistory: (u, r) => { undo.disabled = !u; redo.disabled = !r; },
      onView: v => o.onView && o.onView(v),
      onScroll: i => this._sheet(i),
      onCreated: () => { this._quietTool = true; this.tb.setTool(this.T.pen); this._quietTool = false; },
      onPenSeen: () => setPref('penSeen', true),
      onPan: () => { if (!panHint && !this.T.penSeen && !this.T.fingerDraw) { panHint = true; toast('El dedo mueve la hoja. Para escribir con el dedo, toca la mano de la barra', { ms: 3800 }); } },
      zoom: this.T.zoom,
      onZoomPref: (or, z) => { const Z = this.T.zoom; if (!Z || Z[or] === z) return; Z[or] = z; clearTimeout(zoomT); zoomT = setTimeout(() => setPref('zoom', Z), 600); },
      ask: (t, v) => ask(t, v),
      toast: m => toast(m)
    });
    this.zoomEl.textContent = this.s.zoomPct() + '%';
    q('.ebar').addEventListener('click', e => this._bar(e));
    q('.fpill').addEventListener('click', e => this._pillClick(e));
    this.fileIn = q('.fin');
    this.fileIn.addEventListener('change', async () => {
      const file = this.fileIn.files[0]; this.fileIn.value = ''; if (!file) return;
      try { await this.s.insertImage(file); toast('Foto puesta. Arrástrala o usa la esquina para cambiar el tamaño', { ms: 2800 }); }
      catch (x) { console.warn(x); toast('No se pudo abrir esa foto'); }
    });
    this.drawer.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.d === 'x') this.toggleText(false);
      if (b.dataset.t) { this._tab = b.dataset.t; this._renderDrawer(); }
    });
    const key = e => {
      if (!(e.metaKey || e.ctrlKey) || e.target.closest('input,textarea')) return;
      const k = e.key.toLowerCase();
      if (k === 'z') { e.preventDefault(); e.shiftKey ? this.s.redo() : this.s.undo(); }
      else if (k === 'y') { e.preventDefault(); this.s.redo(); }
    };
    document.addEventListener('keydown', key); this.off.push(() => document.removeEventListener('keydown', key));
    this.off.push(on('remote-doc', id => this._remoteDoc(id)));
    this.off.push(on('remote-text', id => { if (id === this.curId()) this._textState(); }));
    this._pill();
    this._textState();
  }
  destroy() { for (const f of this.off) f(); this.off = []; closePop(); this.s.destroy(); }
  curId() { const sh = this.s && this.s.sheets[this.s.currentSheet()]; return sh ? sh.id : null; }
  setTitle(html) { this.q('.et').innerHTML = html; }
  _sheet(i) {
    if (!this.s) return;
    this.o.onSheet && this.o.onSheet(i, this);
    this._textState();
  }
  _bar(e) {
    const b = e.target.closest('button'); if (!b) return;
    const a = b.dataset.a;
    switch (a) {
      case 'undo': this.s.undo(); break;
      case 'redo': this.s.redo(); break;
      case 'zoom': menu(b, [
        { label: this.o.board ? 'Ver todo el tablero' : 'Ajustar al ancho', icon: I.fit, action: () => this.s.fit() },
        ...(this.o.board ? [] : [{ label: 'Ver la hoja entera', icon: I.paper, action: () => this.s.fitPage() }]),
        { label: 'Acercar', icon: I.plus, action: () => this.s.zoomBy(1.25) },
        { label: 'Alejar', icon: I.x, action: () => this.s.zoomBy(.8) }
      ]); break;
      case 'text': this.toggleText(); break;
      case 'finger': this._finger(b); break;
      case 'foco': this.focus(true); break;
      case 'more': if (this.o.menu) menu(b, this.o.menu(this)); break;
      default: if (a && this.o.onAction) this.o.onAction(a, b, this);
    }
  }
  /* la mano: el dedo escribe (encendida) o mueve la hoja (apagada, lo normal con el Pencil) */
  _finger(b) {
    const T = this.T; T.fingerDraw = !T.fingerDraw; setPref('fingerDraw', T.fingerDraw);
    b.classList.toggle('on', T.fingerDraw); b.setAttribute('aria-pressed', T.fingerDraw); b.title = T.fingerDraw ? 'El dedo escribe' : 'El dedo mueve la hoja';
    toast(T.fingerDraw ? 'El dedo escribe. Con dos dedos mueves y haces zoom' : 'El dedo mueve la hoja. Escribe con el Pencil', { ms: 2600 });
  }
  /* una sola barra en horizontal, dos en vertical; si las herramientas no caben en una (tableros), dos */
  _layout() {
    const bar = this.root.querySelector('.ebar'), tools = this.root.querySelector('.etools');
    let one = this._mq.matches;
    if (one) {
      if (tools.parentNode !== bar) bar.insertBefore(tools, bar.querySelector('.ec'));
      this.root.classList.add('una');
      const dt = bar.querySelector('.dt'), over = dt && dt.getBoundingClientRect().right > tools.getBoundingClientRect().left + 1;
      if (tools.firstElementChild && (over || tools.scrollWidth > tools.clientWidth + 2 || bar.scrollWidth > bar.clientWidth + 2)) one = false;
    }
    if (!one) { this.root.classList.remove('una'); if (tools.parentNode === bar) this.root.insertBefore(tools, this.root.querySelector('.ewrap')); }
  }
  focus(on) {
    this.root.classList.toggle('foco', on);
    this.q('.fpill').hidden = !on;
    if (on) { this.toggleText(false); this.s.clearSelection(); toast('Toca el botón de la esquina para salir'); }
  }
  _pill() {
    const b = this.q('[data-f=pen]'); if (!b) return;
    const T = this.T;
    b.innerHTML = I[T.pen]; b.style.setProperty('--tc', T.cfg[T.pen].c);
    b.classList.toggle('on', T.tool === T.pen);
    this.q('[data-f=goma]').classList.toggle('on', T.tool === 'goma');
  }
  _pillClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    const f = b.dataset.f;
    if (f === 'pen') this.tb.setTool(this.T.pen);
    else if (f === 'goma') this.tb.setTool('goma');
    else if (f === 'undo') this.s.undo();
    else if (f === 'exit') this.focus(false);
    this._pill();
  }
  pickPhoto() { this.fileIn.click(); }
  async _remoteDoc(id) {
    if (!this.s.sheets.some(sh => sh.id === id)) return;
    const doc = await getDoc(id); if (!doc) return;
    const list = this.s.sheets.map(sh => ({ id: sh.id, doc: sh.id === id ? doc : sh.doc, header: sh.header, sub: sh.sub }));
    this.s.clearSelection();
    this.s.hist = { u: [], r: [] }; this.s._updUndo();
    this.s.setSheets(list);
    this.o.onReload && this.o.onReload(this);
  }
  /* ---- texto de Claude ---- */
  async _textState() {
    const id = this.curId();
    const t = id && st.index && st.index.pages[id] ? await getText(id) : null;
    if (id !== this.curId()) return;
    this._text = t;
    this.q('[data-a=text] .dot').hidden = !t;
    if (!this.drawer.hidden) this._renderDrawer();
  }
  toggleText(force) {
    const open = force ?? this.drawer.hidden;
    this.drawer.hidden = !open;
    this.q('[data-a=text]').classList.toggle('on', open);
    if (open) this._renderDrawer();
  }
  _renderDrawer() {
    const id = this.curId(), m = id && st.index.pages[id], t = this._text;
    let body;
    if (!m || !m.n) body = `<p class="mute">Cuando escribas en esta hoja, Claude podrá leerla desde el Mac.</p>`;
    else if (!t) body = `<p class="mute">Claude todavía no ha leído esta hoja.</p><p class="mute">En el Mac abre el proyecto <b>diario</b> en Claude Code y escribe: <i>lee mis páginas nuevas</i>.</p>`;
    else {
      const at = typeof t.at === 'number' ? t.at : Date.parse(t.at) || 0;
      const tab = this._tab === 'texto' || !t.limpio ? 'texto' : 'limpio';
      body = `<div class="seg sm">${t.limpio ? `<button type="button" data-t="limpio" class="${tab === 'limpio' ? 'on' : ''}">Versión limpia</button>` : ''}<button type="button" data-t="texto" class="${tab === 'texto' ? 'on' : ''}">Como lo escribiste</button></div>
        <div class="md">${tab === 'limpio' ? md(t.limpio) : `<p class="lit">${esc(t.texto || '').replace(/\n/g, '<br>')}</p>`}</div>
        ${t.tareas && t.tareas.length ? `<h4>Pendientes de esta hoja</h4><ul class="tasks">${t.tareas.map(x => `<li><i class="box"></i>${esc(x)}</li>`).join('')}</ul>` : ''}
        <p class="mute sm">Leída por Claude ${esc(ago(at))}${(m.updated || 0) > at + 5000 ? ' · cambió después: Claude la volverá a leer' : ''}</p>`;
    }
    this.drawer.innerHTML = `<div class="dh"><b>Texto de Claude</b><button type="button" class="ib" data-d="x" aria-label="Cerrar">${I.x}</button></div><div class="db">${body}</div>`;
  }
}
