/* Barra de lápices: cinco trazos, borrador, lazo, herramientas del tablero, colores, grosores y favoritos.
   Cada lápiz recuerda su color y su grosor. */
import { TOOL_DEF, PENS, COLORS, HL, NOTE_COLORS } from './ink.js';
import { pref, setPref } from './store.js';
import { I, el, esc, popover, closePop, toast, confirmBox } from './ui.js';

export const SIZES = { pluma: [2, 3.5, 6], boli: [1.6, 2.6, 4.2], lapiz: [3, 5, 8.5], marcador: [5, 7, 11], pincel: [3, 6, 11], goma: [6, 12, 28], flecha: [2, 3, 5.5] };
const RANGE = { pluma: [1, 14], boli: [1, 10], lapiz: [1.5, 16], marcador: [3, 22], pincel: [1.5, 24], goma: [4, 70], flecha: [1.5, 10] };
const DEF_FAVS = [{ t: 'pluma', c: '#1b1b1f', w: 3.5 }, { t: 'boli', c: '#2346d8', w: 2.6 }, { t: 'marcador', c: '#ffe14d', w: 7 }];

export async function loadTools() {
  const saved = await pref('tools', null);
  const cfg = {};
  for (const [k, d] of Object.entries(TOOL_DEF)) cfg[k] = { ...d, ...(saved && saved.cfg && saved.cfg[k] || {}) };
  return {
    tool: saved && cfg[saved.tool] && saved.tool !== 'mano' ? saved.tool : 'pluma',
    pen: saved && PENS.includes(saved.pen) ? saved.pen : 'pluma',
    cfg, favs: saved && saved.favs || DEF_FAVS.map(f => ({ ...f })), mine: saved && saved.mine || [],
    fingerDraw: await pref('fingerDraw', false), penSeen: await pref('penSeen', false),
    zoom: await pref('zoom', { land: 1, port: 1 })
  };
}
let saveT = 0;
export function saveTools(T) {
  clearTimeout(saveT);
  saveT = setTimeout(() => setPref('tools', {
    tool: T.tool, pen: T.pen, favs: T.favs, mine: T.mine,
    cfg: Object.fromEntries(Object.entries(T.cfg).map(([k, v]) => [k, { c: v.c, w: v.w, g: v.g }]))
  }), 250);
}
const near = (a, b) => Math.abs(a - b) < .05;

export class Toolbar {
  constructor(host, T, opt) {
    this.host = host; this.T = T; this.o = opt; this.board = !!opt.board;
    if (!this.board && !PENS.includes(T.tool) && !['goma', 'lazo'].includes(T.tool)) T.tool = T.pen;
    host.addEventListener('click', e => this._click(e));
    host.addEventListener('pointerdown', e => this._favDown(e));
    this.render();
  }
  setTool(t) {
    const T = this.T;
    T.tool = t; if (PENS.includes(t)) T.pen = t;
    saveTools(T); this.render();
    this.o.onTool && this.o.onTool(t);
  }
  render() {
    const T = this.T, tools = [...PENS, 'goma', 'lazo', ...(this.board ? ['nota', 'flecha', 'zona'] : [])];
    const cur = T.cfg[T.tool] || {}, sizes = SIZES[T.tool], colorable = cur.c != null;
    this.host.innerHTML = `<div class="tb">
      <div class="tg">${tools.map(t => `<button type="button" class="tbtn${t === T.tool ? ' on' : ''}" data-t="${t}" style="--tc:${T.cfg[t].c || 'currentColor'}" aria-label="${esc(TOOL_DEF[t].n)}" title="${esc(TOOL_DEF[t].n)}">${I[t]}</button>`).join('')}</div>
      <span class="sep"></span>
      <button type="button" class="tbtn" data-a="photo" aria-label="Insertar foto" title="Foto">${I.photo}</button>
      <span class="sep"></span>
      <div class="tg">
        ${colorable ? `<button type="button" class="swb" data-a="pal" style="--c:${cur.c}" aria-label="Color y grosor"><i></i></button>` : ''}
        ${sizes ? sizes.map((w, i) => `<button type="button" class="szb${near(cur.w, w) ? ' on' : ''}" data-w="${w}" aria-label="Grosor ${i + 1}"><i style="width:${6 + i * 5}px;height:${6 + i * 5}px;${colorable && T.tool !== 'goma' ? `background:${cur.c}` : ''}"></i></button>`).join('') : ''}
        ${T.tool === 'goma' ? `<button type="button" class="chip" data-a="gmode">${cur.g === 'area' ? 'Por partes' : 'Trazo entero'}</button>` : ''}
      </div>
      ${T.tool === 'goma' ? '' : `<span class="sep"></span>
      <div class="tg favs">${T.favs.map((f, i) => `<button type="button" class="fav${this._isFav(f) ? ' on' : ''}" data-f="${i}" style="--tc:${f.c}" aria-label="Favorito ${esc(TOOL_DEF[f.t].n)}">${I[f.t]}<i style="background:${f.c};height:${Math.max(2, Math.min(9, f.w * (f.t === 'marcador' ? 1 : 1.2)))}px"></i></button>`).join('')}
        ${PENS.includes(T.tool) && !T.favs.some(f => this._isFav(f)) ? `<button type="button" class="tbtn sm" data-a="addfav" aria-label="Guardar como favorito" title="Guardar como favorito">${I.star}</button>` : ''}
      </div>`}</div>`;
  }
  _isFav(f) { const T = this.T, c = T.cfg[f.t]; return T.tool === f.t && c.c === f.c && near(c.w, f.w); }
  _click(e) {
    const b = e.target.closest('button'); if (!b || !this.host.contains(b)) return;
    if (this._longFired) { this._longFired = false; return; }
    const T = this.T;
    if (b.dataset.t) { const t = b.dataset.t; if (t === T.tool && !['lazo', 'zona'].includes(t)) this.palette(b); else this.setTool(t); return; }
    if (b.dataset.w) { T.cfg[T.tool].w = +b.dataset.w; saveTools(T); this.render(); return; }
    if (b.dataset.f) { const f = T.favs[+b.dataset.f]; T.cfg[f.t].c = f.c; T.cfg[f.t].w = f.w; this.setTool(f.t); return; }
    switch (b.dataset.a) {
      case 'pal': this.palette(b); break;
      case 'photo': this.o.onPhoto && this.o.onPhoto(); break;
      case 'gmode': T.cfg.goma.g = T.cfg.goma.g === 'area' ? 'trazo' : 'area'; saveTools(T); this.render(); toast(T.cfg.goma.g === 'area' ? 'Borra solo por donde pasas' : 'Borra el trazo entero'); break;
      case 'addfav': this.addFav(); break;
    }
  }
  addFav() {
    const T = this.T, c = T.cfg[T.tool];
    if (!PENS.includes(T.tool)) return;
    if (T.favs.length >= 8) { toast('Máximo 8 favoritos. Mantén presionado uno para quitarlo'); return; }
    T.favs.push({ t: T.tool, c: c.c, w: c.w }); saveTools(T); this.render(); toast('Guardado en favoritos');
  }
  /* mantener presionado un favorito: quitarlo */
  _favDown(e) {
    const b = e.target.closest('.fav'); if (!b) return;
    clearTimeout(this._lt); this._longFired = false;
    const up = () => { clearTimeout(this._lt); b.removeEventListener('pointerup', up); b.removeEventListener('pointerleave', up); };
    b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up);
    this._lt = setTimeout(async () => {
      this._longFired = true;
      if (await confirmBox('Quitar este favorito', '', 'Quitar', true)) { this.T.favs.splice(+b.dataset.f, 1); saveTools(this.T); this.render(); }
    }, 600);
  }
  palette(anchor) {
    const T = this.T, t = T.tool, c = T.cfg[t];
    const box = el('<div class="pal"></div>');
    const colors = t === 'marcador' ? HL : t === 'nota' ? NOTE_COLORS : COLORS;
    const R = RANGE[t];
    const paint = () => {
      box.innerHTML = `<div class="ph">${esc(TOOL_DEF[t].n)}</div>
        ${t === 'goma' ? `<div class="seg"><button type="button" data-g="trazo" class="${c.g !== 'area' ? 'on' : ''}">Trazo entero</button><button type="button" data-g="area" class="${c.g === 'area' ? 'on' : ''}">Por partes</button></div>` : ''}
        ${c.c != null ? `<div class="pgrid">${colors.map(x => `<button type="button" class="sw${x === c.c ? ' on' : ''}" data-c="${x}" style="--c:${x}" aria-label="Color ${x}"></button>`).join('')}</div>` : ''}
        ${c.c != null && t !== 'nota' ? `<div class="ph sm">Tus colores</div><div class="pgrid">${T.mine.map(x => `<button type="button" class="sw${x === c.c ? ' on' : ''}" data-c="${x}" style="--c:${x}" aria-label="Color ${x}"></button>`).join('')}
          <label class="sw add" aria-label="Agregar color">${I.plus}<input type="color" value="${c.c}"></label></div>` : ''}
        ${R ? `<div class="ph sm">Grosor</div><div class="srow"><input type="range" min="${R[0]}" max="${R[1]}" step="0.1" value="${c.w}"><canvas width="120" height="44"></canvas></div>` : ''}
        ${PENS.includes(t) ? `<button type="button" class="btn sm" data-a="fav">${I.star} Guardar como favorito</button>` : ''}`;
      const cv = box.querySelector('canvas');
      if (cv) preview(cv, t, c);
    };
    paint();
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.c) { c.c = b.dataset.c; saveTools(T); this.render(); paint(); }
      else if (b.dataset.g) { c.g = b.dataset.g; saveTools(T); this.render(); paint(); }
      else if (b.dataset.a === 'fav') { closePop(); this.addFav(); }
    });
    box.addEventListener('input', e => {
      if (e.target.type === 'range') { c.w = +e.target.value; saveTools(T); preview(box.querySelector('canvas'), t, c); this.render(); }
    });
    box.addEventListener('change', e => {
      if (e.target.type === 'color') { const x = e.target.value; if (!T.mine.includes(x)) { T.mine.push(x); if (T.mine.length > 10) T.mine.shift(); } c.c = x; saveTools(T); this.render(); paint(); }
    });
    popover(anchor, box, { align: 'left' });
  }
}
function preview(cv, t, c) {
  const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height);
  x.lineCap = 'round';
  if (t === 'goma') { x.strokeStyle = '#555'; x.lineWidth = 1.2; x.beginPath(); x.arc(60, 22, Math.min(20, c.w * .9), 0, Math.PI * 2); x.stroke(); return; }
  x.strokeStyle = c.c === '#ffffff' ? '#ccc' : c.c; x.globalAlpha = t === 'marcador' ? .5 : 1;
  x.lineWidth = t === 'marcador' ? c.w * 3.2 * .7 : t === 'flecha' ? c.w : c.w * .9;
  x.beginPath(); x.moveTo(12, 30); x.bezierCurveTo(40, 4, 70, 40, 108, 14); x.stroke();
}
