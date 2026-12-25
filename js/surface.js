/* La hoja: dibuja con el Pencil, ignora la palma, hace zoom y mueve con los dedos.
   Lo ya escrito se guarda en baldosas de 512 px: moverse o hacer zoom solo recoloca imágenes. */
import { PENS, DESK, PAPER_BG, NOTE_COLORS, COLORS, drawPaper, drawItem, drawStroke, ordered, itemBox, boxHit, unionBox, strokeBox, strokePad, arrowEnds, contentBox, PI2, liveInk, keepInk, prec } from './ink.js';
import { recognize, lineP } from './shapes.js';
import { touchDoc, uid, on as onStore, addImage } from './store.js';
import { I } from './ui.js';

const TILE = 512, GAP = 48, MAXT = 96, PALM = 90;
/* Safari da el ancho de cada toque (dos veces su radio). Desde 90 px se toma como la palma, pero el dedo
   gordo apoyado también mide eso (83–125 px). Un toque grande de menos de THUMB que cae casi a la vez que
   otro dedo (PAIR_MS) cuenta como dedo en cuanto los dos se abren o se cierran como pellizco. */
const THUMB = 140, PAIR_MS = 500, PINCH_SLOP = 24;
/* subir la hoja más allá del final: cuánto se estira la vista y desde dónde, al soltar, se agrega una hoja */
const PULL_MAX = 130, PULL_ARM = 70;
export const diag = { pen: 0, cancel: 0, palm: 0, gest: 0, hover: false, pr: 0, co: false, np: false, tw: null, pinch: 0, rate: 0, thumb: 0 };

const cen = p => { let x = 0, y = 0; for (const q of p) { x += q.x; y += q.y; } return { x: x / p.length, y: y / p.length }; };
const spread = p => p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0;
function segD2(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  let t = L ? ((px - a[0]) * dx + (py - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
  const x = a[0] + t * dx - px, y = a[1] + t * dy - py; return x * x + y * y;
}
/* ¿se cruzan los segmentos ab y cd? */
function segX(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
/* distancia² entre los segmentos ab y cd (un segmento puede ser un solo punto) */
function segSegD2(a, b, c, d) {
  if (segX(a, b, c, d)) return 0;
  return Math.min(segD2(a[0], a[1], c, d), segD2(b[0], b[1], c, d), segD2(c[0], c[1], a, b), segD2(d[0], d[1], a, b));
}
function inPoly(x, y, P) {
  let ins = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[i], b = P[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1] || 1e-9) + a[0]) ins = !ins;
  }
  return ins;
}
const isObj = it => it.k === 'note' || it.k === 'img' || it.k === 'frame';

/* ¿En qué rejilla llega la posición del Pencil? 1 = píxeles enteros, 0,5 = medios píxeles (iPadOS 26.2
   en adelante), 0 = con decimales, null = aún no se sabe. Se mira en px de la pantalla, así sirve con
   cualquier zoom. Cada trazo guarda la suya (g) y la de todos los trazos sirve para empezar el siguiente. */
const GRID = { e: 0, m: 0, d: 0, g: null };
const rejilla = o => { const t = o.e + o.m + o.d; if (t < 24) return null; if (o.d > t * .1) return 0; return o.m > t * .15 ? .5 : 1; };
function countGrid(o, x, y) {
  for (const v of [x, y]) { const f = v - Math.floor(v); if (f < 1e-4 || f > 1 - 1e-4) o.e++; else if (Math.abs(f - .5) < 1e-4) o.m++; else o.d++; }
}
/* cuadros por segundo de la pantalla (59 en el iPad de Andrés): la predicción se adelanta 1,2 cuadros */
let HZ = 60;
(function medirHz() {
  if (typeof requestAnimationFrame !== 'function') return;
  const T = []; let last = 0;
  const f = t => {
    if (last) T.push(t - last);
    last = t;
    if (T.length < 90) requestAnimationFrame(f);
    else { T.sort((a, b) => a - b); const m = T[T.length >> 1]; if (m > 0) HZ = Math.max(30, Math.min(240, Math.round(1000 / m))); }
  };
  requestAnimationFrame(f);
})();
/* Lo que viene, siguiendo la curva: con las muestras de los últimos 33 ms se calcula la velocidad y
   cuánto va girando la punta, y se sigue ese arco 1,2 cuadros (20 ms a 60 Hz: la pantalla tarda más
   que eso en mostrar la tinta). Si la punta va frenando (antes de una esquina), se frena igual. Es la
   predicción de la prueba de tinta v3: deja la tinta más cerca de la punta que la recta de antes y se
   sale la mitad hacia los lados en las vueltas. R: [x, y, hora en ms]; k: px por unidad de la hoja. */
function ahead(R, L, k) {
  const n = R.length; if (n < 4) return [];
  const tn = R[n - 1][2];
  let i0 = n - 1; while (i0 > 0 && tn - R[i0 - 1][2] <= 33) i0--;
  if (n - i0 < 4) i0 = n - 4;
  if (tn - R[i0][2] < 6) return [];   /* muestras sin hora distinta: no se puede medir la velocidad */
  /* mínimos cuadrados: x(u) = a + b·u + c·u², con u en ms antes de la última muestra */
  const S = [0, 0, 0, 0, 0], X = [0, 0, 0], Y = [0, 0, 0];
  for (let i = i0; i < n; i++) {
    const u = R[i][2] - tn; let w = 1;
    for (let j = 0; j < 5; j++) { S[j] += w; if (j < 3) { X[j] += w * R[i][0]; Y[j] += w * R[i][1]; } w *= u; }
  }
  const M = [[S[0], S[1], S[2]], [S[1], S[2], S[3]], [S[2], S[3], S[4]]], cx = solve3(M, X), cy = solve3(M, Y);
  if (!cx || !cy) return [];
  const vx = cx[1], vy = cy[1], ax = 2 * cx[2], ay = 2 * cy[2], v = Math.hypot(vx, vy);   /* por ms */
  if (!(v * k * 1000 >= 20)) return [];   /* casi quieta: no hace falta adelantarse */
  const w = Math.max(-.04, Math.min(.04, (vx * ay - vy * ax) / (v * v))), th = Math.atan2(vy, vx);   /* giro: rad por ms */
  const at = Math.min(0, (vx * ax + vy * ay) / v);
  const T = Math.max(8, Math.min(22, 1.2 * 1000 / HZ)), out = [];
  for (const f of [.34, .67, 1]) {
    const u = T * f, sd = at < 0 && u > -v / at ? -v * v / (2 * at) : v * u + .5 * at * u * u;   /* camino recorrido */
    const ue = sd / v, recto = Math.abs(w) < 1e-7;
    const dx = recto ? sd * Math.cos(th) : v / w * (Math.sin(th + w * ue) - Math.sin(th));
    const dy = recto ? sd * Math.sin(th) : v / w * (Math.cos(th) - Math.cos(th + w * ue));
    out.push([L[0] + dx, L[1] + dy, L[2], L[3]]);
  }
  return out;
}
function solve3(M, b) {   /* sistema de 3 × 3 (regla de Cramer) */
  const det = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det(M); if (!d || !isFinite(d)) return null;
  const x = [0, 1, 2].map(c => det(M.map((r, i) => r.map((q, j) => j === c ? b[i] : q))) / d);
  return x.every(isFinite) ? x : null;
}

export class Surface {
  constructor(host, o) {
    this.host = host; this.o = o; this.mode = o.mode; this.tools = o.tools;
    host.classList.add('stage');
    this.cv = {};
    for (const k of ['ink', 'sel', 'live', 'pred']) { const c = document.createElement('canvas'); c.className = 'cv cv-' + k; host.appendChild(c); this.cv[k] = c; }
    this.ink = this.cv.ink.getContext('2d', { alpha: false });
    this.sel = this.cv.sel.getContext('2d');
    this.live = this.cv.live.getContext('2d', { desynchronized: true });
    this.pred = this.cv.pred.getContext('2d', { desynchronized: true });
    this.menu = document.createElement('div'); this.menu.className = 'selmenu'; this.menu.hidden = true; host.appendChild(this.menu);
    this.over = 0; this._pullSt = '';
    if (this.mode !== 'board' && o.onAddSheet) {
      this.addEl = document.createElement('button'); this.addEl.type = 'button'; this.addEl.className = 'addsheet'; this.addEl.hidden = true;
      this.addEl.innerHTML = `${I.plus}<span></span>`; host.appendChild(this.addEl);
      this.addEl.addEventListener('click', e => { e.stopPropagation(); this.o.onAddSheet && this.o.onAddSheet('boton'); });
      this._pullUI();
    }
    if (this.mode === 'board') {
      this.mm = document.createElement('canvas'); this.mm.className = 'minimap'; this.mm.hidden = true; host.appendChild(this.mm);
      this.mmCtx = this.mm.getContext('2d');
    }
    this.v = { s: 1, x: 0, y: 0 }; this.W = 0; this.H = 0; this.DPR = 1;
    this.tiles = new Map(); this.old = new Map(); this.oldTw = 0; this.rs = 0; this.frameNo = 0; this.pool = [];
    this.hist = { u: [], r: [] }; this.selection = null; this.hidden = new Set();
    this.touches = new Map(); this.penDown = false; this.penUpAt = -1e9; this.evr = { t: 0, dt: 16 }; this.recent = [];
    this.act = null; this.gesture = null; this.panning = null;
    this.sheets = [];
    this.setSheets(o.sheets || [], true);
    this._bind();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.offImg = onStore('image', id => this._imgLoaded(id));
    this.resize(true);
  }
  destroy() {
    this.dead = true;
    this.ro.disconnect(); this.offImg();
    for (const [t, ev, fn, opt] of this._ls || []) t.removeEventListener(ev, fn, opt);
    cancelAnimationFrame(this.raf); this._stopInertia(); clearTimeout(this.holdT); clearTimeout(this._st); clearTimeout(this._mmT);
    this.tiles.clear(); this.old.clear(); this.pool = [];
    this.host.replaceChildren();
  }

  /* ---------- hojas ---------- */
  setSheets(list, quiet) {
    let y = 0;
    this.sheets = list.map(s => {
      const d = s.doc;
      const sh = this.mode === 'board'
        ? { id: s.id, doc: d, x: 0, y: 0, w: Infinity, h: Infinity, paper: d.paper || 'puntos' }
        : { id: s.id, doc: d, x: 0, y, w: d.w || 1000, h: d.h || 1414, paper: d.paper || 'lineas', tpl: d.tpl || null, header: s.header, sub: s.sub };
      if (this.mode !== 'board') y += sh.h + GAP;
      this._refresh(sh);
      return sh;
    });
    this.totalH = Math.max(0, y - GAP);
    if (!quiet) { this.clamp(); this.invalidateAll(); this._endUI(); }
  }
  addSheet(s) {
    const list = this.sheets.map(sh => ({ id: sh.id, doc: sh.doc, header: sh.header, sub: sh.sub }));
    list.push(s); this.setSheets(list);
  }
  refreshSheet(id) { const sh = this.sheets.find(s => s.id === id); if (sh) { sh.paper = sh.doc.paper || sh.paper; sh.tpl = sh.doc.tpl || null; this._refresh(sh); this.invalidateAll(); } }
  _refresh(sh) {
    sh.ord = ordered(sh.doc.items);
    sh.lookup = new Map();
    for (const it of sh.doc.items) if (isObj(it)) sh.lookup.set(it.id, it);
  }
  fitScale() { return this.mode === 'board' ? 1 : Math.max(.2, (this.W - 24) / 1000); }
  /* zoom mínimo y máximo: en las hojas se puede alejar hasta ver una hoja entera */
  _zr() {
    if (this.mode === 'board') return [.1, 8];
    const f = this.fitScale(), sh = this.sheets[0], ph = sh ? sh.h : 1414;
    return [Math.min(f * .5, Math.max(.1, (this.H - 40) / ph)), f * 5];
  }
  _orient() { return innerWidth >= innerHeight ? 'land' : 'port'; }
  /* zoom que la persona dejó en esta orientación (1 = ajustada al ancho) */
  _z(or) { const z = this.o.zoom && this.o.zoom[or]; return z >= 1 && z <= 5 ? z : 1; }
  toWorld(px, py) { return [(px - this.v.x) / this.v.s, (py - this.v.y) / this.v.s]; }
  sheetAt(wx, wy) {
    if (this.mode === 'board') return this.sheets[0];
    for (const sh of this.sheets) if (wx >= sh.x && wx <= sh.x + sh.w && wy >= sh.y && wy <= sh.y + sh.h) return sh;
    return null;
  }
  currentSheet() {
    if (this.mode === 'board' || !this.sheets.length) return 0;
    const [, wy] = this.toWorld(this.W / 2, this.H * .4);
    let best = 0;
    this.sheets.forEach((sh, i) => { if (wy >= sh.y - GAP) best = i; });
    return best;
  }
  scrollToSheet(i, anim) {
    const sh = this.sheets[i]; if (!sh) return;
    const ty = 16 - sh.y * this.v.s;
    if (anim) this._animTo({ s: this.v.s, x: this.v.x, y: ty }); else { this.v.y = ty; this.clamp(); this._viewChanged(); }
  }

  /* ---------- vista ---------- */
  clamp() {
    if (this.mode === 'board' || !this.W) return;
    const v = this.v, [lo, hi] = this._zr();
    v.s = Math.max(lo, Math.min(hi, v.s));
    const cw = 1000 * v.s;
    if (cw <= this.W) v.x = (this.W - cw) / 2; else v.x = Math.min(12, Math.max(this.W - cw - 12, v.x));
    v.y = Math.min(16, Math.max(this._yMin() - (this.over || 0), v.y));
  }
  /* lo más abajo que se puede bajar: el final de la última hoja queda a un 70 % de la pantalla */
  _yMin() { return Math.min(16, this.H - this.totalH * this.v.s - this.H * .3); }
  zoomAt(px, py, k) {
    const v = this.v, [lo, hi] = this._zr();
    const ns = Math.max(lo, Math.min(hi, v.s * k)), kk = ns / v.s;
    v.x = px - (px - v.x) * kk; v.y = py - (py - v.y) * kk; v.s = ns;
    this.clamp(); this._viewChanged();
  }
  zoomBy(k) { this.zoomAt(this.W / 2, this.H / 2, k); this._viewSaved(); }
  zoomPct() { return Math.round(this.v.s / this.fitScale() * 100); }
  fit(anim = true) {
    let t;
    if (this.mode === 'board') {
      const b = contentBox(this.sheets[0].doc);
      if (!b) t = { s: 1, x: 40, y: 40 };
      else {
        const m = 60, s = Math.max(.1, Math.min(1.5, Math.min((this.W - m * 2) / (b[2] - b[0]), (this.H - m * 2) / (b[3] - b[1]))));
        t = { s, x: (this.W - (b[2] - b[0]) * s) / 2 - b[0] * s, y: (this.H - (b[3] - b[1]) * s) / 2 - b[1] * s };
      }
    } else {
      const s = this.fitScale(), wy = (this.H / 2 - this.v.y) / this.v.s;
      t = { s, x: (this.W - 1000 * s) / 2, y: this.H / 2 - wy * s };
    }
    if (anim) this._animTo(t); else { Object.assign(this.v, t); this.clamp(); this._viewChanged(); }
  }
  fitPage(anim = true) {
    if (this.mode === 'board') return this.fit(anim);
    const sh = this.sheets[this.currentSheet()]; if (!sh) return;
    const s = Math.min(this.fitScale(), Math.max(.1, (this.H - 32) / sh.h));
    const t = { s, x: (this.W - sh.w * s) / 2, y: (this.H - sh.h * s) / 2 - sh.y * s };
    if (anim) this._animTo(t); else { Object.assign(this.v, t); this.clamp(); this._viewChanged(); }
  }
  flyTo(box) {
    const m = 50, s = Math.max(.1, Math.min(3, Math.min((this.W - m * 2) / (box[2] - box[0]), (this.H - m * 2) / (box[3] - box[1]))));
    this._animTo({ s, x: (this.W - (box[2] - box[0]) * s) / 2 - box[0] * s, y: (this.H - (box[3] - box[1]) * s) / 2 - box[1] * s });
  }
  _animTo(t) {
    this._stopInertia();
    const f = { ...this.v }, t0 = performance.now(), D = 320;
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / D), e = 1 - Math.pow(1 - k, 3);
      this.v.s = f.s + (t.s - f.s) * e; this.v.x = f.x + (t.x - f.x) * e; this.v.y = f.y + (t.y - f.y) * e;
      if (k >= 1) this.clamp();
      this._viewChanged();
      if (k < 1) this.inert = requestAnimationFrame(step); else { this.inert = 0; this._viewSaved(); }
    };
    this.inert = requestAnimationFrame(step);
  }
  _viewChanged() {
    this._schedule(); this._endUI();
    clearTimeout(this._st);
    if (Math.abs(this.v.s - this.rs) > 1e-9) this._st = setTimeout(() => this._rescale(), 170);
    this.o.onZoom && this.o.onZoom(this.zoomPct());
    if (this.o.onScroll && this.mode !== 'board') { const i = this.currentSheet(); if (i !== this._lastSheet) { this._lastSheet = i; this.o.onScroll(i); } }
  }
  _viewSaved() {
    if (this.mode !== 'board' && this.W && this.o.onZoomPref) this.o.onZoomPref(this._orient(), Math.round(Math.max(1, this.v.s / this.fitScale()) * 100) / 100);
    this.o.onView && this.o.onView({ ...this.v });
  }
  resize(first) {
    const r = this.host.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const D = Math.min(devicePixelRatio || 1, 2), prevW = this.W, prevH = this.H, prevF = this.fitScale(), pv = { ...this.v };
    const dprChanged = D !== this.DPR;
    this.W = r.width; this.H = r.height; this.DPR = D; this.R = null;
    for (const c of Object.values(this.cv)) { c.width = Math.round(this.W * D); c.height = Math.round(this.H * D); c.style.width = this.W + 'px'; c.style.height = this.H + 'px'; }
    const or = this._orient();
    if (first || !prevW) {
      if (this.o.view && this.o.view.s) Object.assign(this.v, this.o.view);
      else if (this.mode === 'board') this.fit(false);
      else {
        const s = this.fitScale() * this._z(or), sh = this.sheets[this.o.startSheet || 0];
        Object.assign(this.v, { s, x: 1000 * s <= this.W ? (this.W - 1000 * s) / 2 : 12, y: 16 - (sh ? sh.y : 0) * s });
      }
    } else if (this.mode !== 'board' && prevW !== this.W) {
      /* lo último que escribiste, si estaba a la vista; si no, un punto cerca de arriba */
      let ax = prevW / 2, ay = prevH * .35;
      const L = this.lastInk;
      if (L) { const sx = L[0] * pv.s + pv.x, sy = L[1] * pv.s + pv.y; if (sx >= 0 && sx <= prevW && sy >= 0 && sy <= prevH) { ax = sx; ay = sy; } }
      const wx = (ax - pv.x) / pv.s, wy = (ay - pv.y) / pv.s, fy = Math.max(.15, Math.min(.7, ay / prevH));
      const s = or !== this._or ? this.fitScale() * this._z(or) : pv.s / prevF * this.fitScale();
      this.v.s = s; this.v.x = this.W * (ax / prevW) - wx * s; this.v.y = this.H * fy - wy * s;
    }
    this._or = or;
    this.clamp(); this._endUI();
    if (first || dprChanged) { this._clearTiles(); this.rs = this.v.s; }
    else if (Math.abs(this.v.s - this.rs) > 1e-9) this._rescale(true);
    this._mmSoon();
    this._schedule();
  }

  /* ---------- baldosas ---------- */
  _tw(rs = this.rs) { return TILE / (rs * this.DPR); }
  _clearTiles() { for (const t of this.tiles.values()) this._free(t); for (const t of this.old.values()) this._free(t); this.tiles.clear(); this.old.clear(); }
  _free(t) { if (this.pool.length < 24) this.pool.push(t.cv); }
  _dropOld() { for (const t of this.old.values()) this._free(t); this.old.clear(); }
  _rescale(force) {
    if (!force && this.gesture && this._good().length >= 2) { this._st = setTimeout(() => this._rescale(), 170); return; }
    if (Math.abs(this.v.s - this.rs) < 1e-9) return;
    this._dropOld(); this.old = this.tiles; this.oldTw = this._tw(); this.tiles = new Map(); this.rs = this.v.s;
    this._schedule();
  }
  invalidateAll() { this._clearTiles(); this.rs = this.v.s || this.rs; this.sync = true; this._schedule(); this._mmSoon(); }
  _imgLoaded(id) {
    for (const sh of this.sheets) for (const it of sh.doc.items) if (it.k === 'img' && it.f === id) this.invalidate(sh, itemBox(it, sh.lookup));
  }
  invalidate(sh, box, onlyOld) {
    if (!box) return;
    const p = 6, B = [box[0] + sh.x - p, box[1] + sh.y - p, box[2] + sh.x + p, box[3] + sh.y + p];
    for (const [map, tw] of onlyOld ? [[this.old, this.oldTw]] : [[this.tiles, this._tw()], [this.old, this.oldTw]]) {
      if (!tw) continue;
      for (const key of [...map.keys()]) {
        const [i, j] = key.split(',').map(Number);
        if (B[0] < (i + 1) * tw && B[2] > i * tw && B[1] < (j + 1) * tw && B[3] > j * tw) { this._free(map.get(key)); map.delete(key); }
      }
    }
    this.sync = true; this._schedule(); this._mmSoon();
  }
  _newTile(i, j) {
    const cv = this.pool.pop() || document.createElement('canvas');
    cv.width = TILE; cv.height = TILE;
    const t = { cv, used: this.frameNo };
    this._renderTile(i, j, cv.getContext('2d'));
    this.tiles.set(i + ',' + j, t);
    return t;
  }
  _renderTile(i, j, c) {
    const rs = this.rs, D = this.DPR, tw = this._tw();
    const R = [i * tw, j * tw, (i + 1) * tw, (j + 1) * tw];
    c.setTransform(rs * D, 0, 0, rs * D, -i * TILE, -j * TILE);
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    if (this.mode !== 'board') { c.fillStyle = DESK; c.fillRect(R[0], R[1], tw, tw); }
    for (const sh of this.sheets) {
      if (this.mode !== 'board' && !(R[0] < sh.x + sh.w + 8 && R[2] > sh.x - 8 && R[1] < sh.y + sh.h + 8 && R[3] > sh.y - 8)) continue;
      drawPaper(c, sh, R, rs);
      c.save();
      if (this.mode !== 'board') { c.beginPath(); c.rect(sh.x, sh.y, sh.w, sh.h); c.clip(); }
      c.translate(sh.x, sh.y);
      const L = [R[0] - sh.x, R[1] - sh.y, R[2] - sh.x, R[3] - sh.y];
      const fast = rs < .3;
      for (const it of sh.ord) {
        if (this.hidden.size && (this.hidden.has(it.id))) continue;
        if (boxHit(itemBox(it, sh.lookup), L)) drawItem(c, it, sh.lookup, rs, fast);
      }
      c.restore();
    }
  }
  _paintOnTiles(sh, it) {
    const tw = this._tw(), b = itemBox(it, sh.lookup), B = [b[0] + sh.x, b[1] + sh.y, b[2] + sh.x, b[3] + sh.y];
    for (const [key, t] of this.tiles) {
      const [i, j] = key.split(',').map(Number);
      if (!(B[0] < (i + 1) * tw && B[2] > i * tw && B[1] < (j + 1) * tw && B[3] > j * tw)) continue;
      const c = t.cv.getContext('2d');
      c.save(); c.setTransform(this.rs * this.DPR, 0, 0, this.rs * this.DPR, -i * TILE, -j * TILE);
      if (this.mode !== 'board') { c.beginPath(); c.rect(sh.x, sh.y, sh.w, sh.h); c.clip(); }
      c.translate(sh.x, sh.y); drawItem(c, it, sh.lookup, this.rs); c.restore();
    }
    if (this.old.size) this.invalidate(sh, b, true);
    this._mmSoon();
  }
  _schedule() { if (!this.raf && !this.dead) this.raf = requestAnimationFrame(() => this._frame()); }
  _frame() {
    this.raf = 0; if (this.dead || !this.W) return;
    this.frameNo++;
    const c = this.ink, D = this.DPR, v = this.v, W = this.W, H = this.H;
    if (!this.rs) this.rs = v.s;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = this.mode === 'board' ? PAPER_BG : DESK; c.fillRect(0, 0, c.canvas.width, c.canvas.height);
    if (this.old.size) {
      const ow = this.oldTw;
      for (const [key, t] of this.old) {
        const [i, j] = key.split(',').map(Number);
        const x = (i * ow * v.s + v.x) * D, y = (j * ow * v.s + v.y) * D, s = ow * v.s * D;
        if (x > c.canvas.width || y > c.canvas.height || x + s < 0 || y + s < 0) continue;
        c.drawImage(t.cv, x, y, s, s);
      }
    }
    const tw = this._tw(), k = v.s / this.rs, exact = Math.abs(k - 1) < 1e-6;
    const i0 = Math.floor(-v.x / v.s / tw), i1 = Math.floor((W - v.x) / v.s / tw), j0 = Math.floor(-v.y / v.s / tw), j1 = Math.floor((H - v.y) / v.s / tw);
    const want = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) want.push([i, j]);
    const ci = (i0 + i1) / 2, cj = (j0 + j1) / 2;
    want.sort((a, b) => Math.hypot(a[0] - ci, a[1] - cj) - Math.hypot(b[0] - ci, b[1] - cj));
    const t0 = performance.now(), budget = this.sync ? 1e9 : 10;
    let missing = 0;
    for (const [i, j] of want) {
      let t = this.tiles.get(i + ',' + j);
      if (!t) { if (performance.now() - t0 < budget) t = this._newTile(i, j); else { missing++; continue; } }
      t.used = this.frameNo;
      let x, y, s;
      if (exact) { x = i * TILE + Math.round(v.x * D); y = j * TILE + Math.round(v.y * D); s = TILE; }
      else { x = (i * tw * v.s + v.x) * D; y = (j * tw * v.s + v.y) * D; s = tw * v.s * D; }
      c.drawImage(t.cv, x, y, s, s);
    }
    this.sync = false;
    if (!missing && this.old.size && exact) this._dropOld();
    if (missing) this._schedule();
    if (this.tiles.size > MAXT) {
      const l = [...this.tiles.entries()].filter(([, t]) => t.used !== this.frameNo).sort((a, b) => a[1].used - b[1].used);
      for (let n = this.tiles.size - MAXT, q = 0; n > 0 && q < l.length; n--, q++) { this._free(l[q][1]); this.tiles.delete(l[q][0]); }
    }
    this._drawSelection();
    if (this.mm) this._mmDraw();
  }
  _clear(c) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height); }
  /* mismo redondeo que las baldosas: lo que se dibuja en vivo cae en el mismo píxel al guardarse */
  _setT(c, sh) { const v = this.v, D = this.DPR; c.setTransform(D * v.s, 0, 0, D * v.s, Math.round(D * v.x) + D * sh.x * v.s, Math.round(D * v.y) + D * sh.y * v.s); }
  _clip(c, sh) { if (this.mode !== 'board') { c.beginPath(); c.rect(0, 0, sh.w, sh.h); c.clip(); } }

  /* ---------- historial ---------- */
  _diff(before, after) {
    const A = new Set(after), B = new Set(before), rem = [], add = [];
    before.forEach((it, i) => { if (!A.has(it)) rem.push({ it, i }); });
    after.forEach((it, i) => { if (!B.has(it)) add.push({ it, i }); });
    return { rem, add };
  }
  _record(sh, before, opts = {}) {
    const d = this._diff(before, sh.doc.items);
    if (!d.rem.length && !d.add.length) return null;
    d.sh = sh;
    this.hist.u.push(d); this.hist.r = [];
    if (this.hist.u.length > 300) this.hist.u.shift();
    this._changed(sh, d, opts);
    return d;
  }
  _changed(sh, d, opts = {}) {
    const oldLookup = sh.lookup;
    this._refresh(sh);
    if (opts.fast) { for (const a of d.add) this._paintOnTiles(sh, a.it); cancelAnimationFrame(this.raf); this.raf = 0; this._frame(); }
    else if (!opts.skip) {
      const boxes = [];
      for (const x of d.rem) boxes.push(itemBox(x.it, oldLookup));
      for (const x of d.add) boxes.push(itemBox(x.it, sh.lookup));
      const moved = new Set([...d.rem, ...d.add].filter(x => isObj(x.it)).map(x => x.it.id));
      if (moved.size) for (const it of sh.doc.items) if (it.k === 'arrow' && (moved.has(it.a.o) || moved.has(it.b.o))) { boxes.push(itemBox(it, oldLookup), itemBox(it, sh.lookup)); }
      this.invalidate(sh, unionBox(boxes));
    }
    touchDoc(sh.doc);
    this.o.onChange && this.o.onChange(sh.doc);
    this._updUndo();
  }
  _updUndo() { this.o.onHistory && this.o.onHistory(this.hist.u.length > 0, this.hist.r.length > 0); }
  undo() {
    if (this.act) return;
    const d = this.hist.u.pop(); if (!d) return;
    const D = d.sh.doc.items;
    for (const a of d.add) { const j = D.indexOf(a.it); if (j >= 0) D.splice(j, 1); }
    for (const r of d.rem) D.splice(Math.min(r.i, D.length), 0, r.it);
    this.hist.r.push(d); this.clearSelection();
    this._changed(d.sh, { rem: d.add, add: d.rem });
    this.o.toast && this.o.toast('Deshecho');
  }
  redo() {
    if (this.act) return;
    const d = this.hist.r.pop(); if (!d) return;
    const D = d.sh.doc.items;
    for (const r of d.rem) { const j = D.indexOf(r.it); if (j >= 0) D.splice(j, 1); }
    for (const a of d.add) D.splice(Math.min(a.i, D.length), 0, a.it);
    this.hist.u.push(d); this.clearSelection();
    this._changed(d.sh, d);
    this.o.toast && this.o.toast('Rehecho');
  }
  canUndo() { return this.hist.u.length > 0; }

  /* ---------- entrada ---------- */
  _bind() {
    const h = this.host, ls = this._ls = [];
    const add = (t, ev, fn, opt) => { t.addEventListener(ev, fn, opt); ls.push([t, ev, fn, opt]); };
    const onUI = e => e.target.closest && e.target.closest('.selmenu,.minimap,.addsheet');
    for (const k of ['touchstart', 'touchmove']) add(h, k, e => { if (!onUI(e) && e.cancelable) e.preventDefault(); }, { passive: false });
    add(h, 'pointerdown', e => { if (onUI(e)) return; this._down(e); });
    add(h, 'pointermove', e => this._move(e));
    add(h, 'pointerup', e => this._up(e));
    add(h, 'pointercancel', e => this._cancel(e));
    add(h, 'pointerleave', e => { if (e.pointerType === 'pen' && !this.penDown) this._clear(this.pred); });
    add(h, 'wheel', e => this._wheel(e), { passive: false });
    add(h, 'contextmenu', e => e.preventDefault());
    add(window, 'scroll', () => { this.R = null; }, { passive: true });
    if (this.mm) {
      const nav = e => { e.stopPropagation(); e.preventDefault(); const r = this.mm.getBoundingClientRect(); const m = this._mmMap; if (!m) return; const wx = m.b[0] + (e.clientX - r.left) / m.k, wy = m.b[1] + (e.clientY - r.top) / m.k; this.v.x = this.W / 2 - wx * this.v.s; this.v.y = this.H / 2 - wy * this.v.s; this._viewChanged(); };
      add(this.mm, 'pointerdown', e => { this._mmDrag = true; try { this.mm.setPointerCapture(e.pointerId); } catch (x) {} nav(e); });
      add(this.mm, 'pointermove', e => { if (this._mmDrag) nav(e); });
      add(this.mm, 'pointerup', e => { this._mmDrag = false; this._viewSaved(); e.stopPropagation(); });
    }
  }
  local(e) { const r = this.R || (this.R = this.host.getBoundingClientRect()); return [e.clientX - r.left, e.clientY - r.top]; }
  _evs(e) { if (typeof e.getCoalescedEvents === 'function') { const l = e.getCoalescedEvents(); if (l && l.length) { diag.co = true; return l; } } return [e]; }
  _penNear() { return this.penDown || performance.now() - this.penUpAt < 500; }
  _isPalm(e) { const w = Math.max(e.width || 0, e.height || 0); diag.tw = Math.round(w); return this._penNear() || w >= PALM; }
  _good() { return [...this.touches.values()].filter(t => !t.palm); }
  /* un toque grande y un dedo que caen casi a la vez, en cualquier orden, quedan como pareja con su
     separación de partida. Solo si no hay otro dedo ni el Pencil cerca. */
  _pair(id, t) {
    if (this._penNear() || this._good().length !== 1) return;
    for (const [oid, o] of this.touches) {
      if (oid === id || Math.abs(t.t0 - o.t0) > PAIR_MS) continue;
      const [b, fid] = t.big && !o.palm ? [t, oid] : o.big && o.palm && !t.palm ? [o, id] : [null];
      if (!b || b.mate != null) continue;
      const f = this.touches.get(fid);
      b.mate = fid; b.d0 = Math.hypot(b.x - f.x, b.y - f.y);
      return;
    }
  }
  /* si la pareja se abre o se cierra como un pellizco, el toque grande era el dedo gordo: desde ahí
     cuenta como dedo. La palma que se acomoda no se mueve tanto respecto al otro dedo. */
  _thumb() {
    if (this._penNear()) return;
    for (const b of this.touches.values()) {
      if (!b.big || !b.palm || b.mate == null) continue;
      const f = this.touches.get(b.mate);
      if (!f || f.palm || this._good().length !== 1) { b.mate = null; continue; }
      const dd = Math.abs(Math.hypot(b.x - f.x, b.y - f.y) - b.d0);
      if (dd < Math.max(PINCH_SLOP, b.d0 * .1)) continue;
      b.palm = false; b.mate = null; diag.thumb++;
      if (this.act && this.act.touch) this._abort();
      this._cancelLong(); this._gStart();
      this.gesture.thumb = true; this.gesture.moved += dd;   /* ya se movió: no cuenta como toque para deshacer */
      return;
    }
  }

  _down(e) {
    this.R = null; this._stopInertia();
    const T = this.tools;
    if (e.pointerType === 'pen') {
      e.preventDefault(); diag.pen++;
      if (!T.penSeen) { T.penSeen = true; this.o.onPenSeen && this.o.onPenSeen(); }
      this.penDown = true;
      for (const t of this.touches.values()) t.palm = true;
      this._cancelLong(); this._dropGesture();
      if (this.act && this.act.pid !== e.pointerId) { this.act.touch ? this._abort() : this._finish(); }
      this.panning = null;
      try { this.host.setPointerCapture(e.pointerId); } catch (x) {}
      this._start(e); return;
    }
    if (e.pointerType === 'touch') {
      const palm = this._isPalm(e), w = Math.max(e.width || 0, e.height || 0);
      const t = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, palm, t0: performance.now(), big: palm && !this._penNear() && w < THUMB, mate: null };
      this.touches.set(e.pointerId, t);
      try { this.host.setPointerCapture(e.pointerId); } catch (x) {}
      this._pair(e.pointerId, t);
      if (palm) { diag.palm++; return; }
      if (this.gesture) this.gesture.add = performance.now();
      const g = this._good();
      if (g.length >= 2) { if (this.act && this.act.touch) this._abort(); this._cancelLong(); this._gStart(); return; }
      if (!T.fingerDraw || T.tool === 'mano') { this._gStart(); this._armLong(e); return; }
      if (this.act) return;
      this._start(e); if (this.act) this.act.touch = true;
      return;
    }
    if (e.button === 1 || (T.tool === 'mano' && e.button === 0)) {
      this.panning = { x: e.clientX, y: e.clientY, id: e.pointerId };
      try { this.host.setPointerCapture(e.pointerId); } catch (x) {}
      e.preventDefault(); return;
    }
    if (e.button !== 0) return;
    if (this.act) this._finish();
    try { this.host.setPointerCapture(e.pointerId); } catch (x) {}
    this._start(e);
  }
  _start(e) {
    const [sx, sy] = this.local(e), [wx, wy] = this.toWorld(sx, sy), T = this.tools, tool = T.tool;
    this._clear(this.pred);
    if (this.selection) {
      const hit = this._selHit(sx, sy);
      if (hit) { this._beginDrag(e, hit); return; }
      this.clearSelection();
    }
    if (tool === 'mano') { this.panning = { x: e.clientX, y: e.clientY, id: e.pointerId }; return; }
    const sh = this.sheetAt(wx, wy); if (!sh) return;
    const lx = wx - sh.x, ly = wy - sh.y;
    if (PENS.includes(tool)) return this._beginStroke(e, sh, lx, ly);
    if (tool === 'goma') return this._beginErase(e, sh);
    if (tool === 'lazo') return this._beginLasso(e, sh, lx, ly);
    if (this.mode === 'board') {
      if (tool === 'nota') return this._beginCreate(e, sh, 'note', lx, ly);
      if (tool === 'zona') return this._beginCreate(e, sh, 'frame', lx, ly);
      if (tool === 'flecha') return this._beginArrow(e, sh, lx, ly);
    }
  }
  _move(e) {
    if (e.pointerType === 'pen' && !this.penDown && !e.buttons) { this._hover(e); return; }
    if (e.pointerType === 'touch') {
      const t = this.touches.get(e.pointerId);
      if (t) {
        t.x = e.clientX; t.y = e.clientY;
        this._thumb();
        if (t.palm) return;
        if (this.long && this.long.pid === e.pointerId && Math.hypot(t.x - t.x0, t.y - t.y0) > 9) this._cancelLong();
        if (this.gesture) { this._gMove(); return; }
      }
    }
    if (this.panning) {
      if (e.pointerId !== this.panning.id) return;
      this.v.x += e.clientX - this.panning.x; this._panY(e.clientY - this.panning.y, this.panning);
      this.panning.x = e.clientX; this.panning.y = e.clientY;
      this.clamp(); this._viewChanged(); return;
    }
    const a = this.act; if (!a || e.pointerId !== a.pid) return;
    switch (a.type) {
      case 'stroke': this._moveStroke(e); break;
      case 'erase': this._eraseAt(e); break;
      case 'lasso': this._moveLasso(e); break;
      case 'drag': this._moveDrag(e); break;
      case 'create': this._moveCreate(e); break;
      case 'arrow': this._moveArrow(e); break;
    }
  }
  _up(e) {
    if (e.pointerType === 'touch') {
      const t = this.touches.get(e.pointerId); this.touches.delete(e.pointerId);
      if (this.long && this.long.pid === e.pointerId) this._cancelLong();
      const a = this.act;
      if (a && a.touch && a.pid === e.pointerId) { this._finish(); return; }
      if (t && !t.palm && this.gesture) {
        if (!this._good().length) {
          const g = this.gesture; this.gesture = null;
          if (this._tapOk(g)) { diag.gest++; if (g.n === 2) this.undo(); else if (g.n >= 3) this.redo(); else this._tap(e); }
          else if (this.over) this._pullEnd();
          else if (g.n === 1) { this._inertia(g); if (g.moved > 30 && this.o.onPan) this.o.onPan(); }
          this._viewSaved();
        } else this._gStart();
      }
      return;
    }
    if (e.pointerType === 'pen') { this.penDown = false; this.penUpAt = performance.now(); }
    if (this.panning && e.pointerId === this.panning.id) { this.panning = null; if (this.over) this._pullEnd(); this._viewSaved(); return; }
    if (this.act && this.act.pid === e.pointerId) this._finish();
  }
  _cancel(e) {
    if (e.pointerType === 'touch') {
      this.touches.delete(e.pointerId);
      if (this.long && this.long.pid === e.pointerId) this._cancelLong();
      const a = this.act; if (a && a.touch && a.pid === e.pointerId) this._abort();
      if (!this._good().length) { this.gesture = null; this._pullReset(); }
      return;
    }
    diag.cancel++; this._up(e);
  }
  _wheel(e) {
    e.preventDefault(); this._stopInertia();
    if (e.ctrlKey || e.metaKey) { const [px, py] = this.local(e); this.zoomAt(px, py, Math.exp(-e.deltaY * .01)); }
    else { this.v.x -= e.deltaX; this.v.y -= e.deltaY; this.clamp(); this._viewChanged(); }
    clearTimeout(this._wt); this._wt = setTimeout(() => this._viewSaved(), 400);
  }
  _finish() {
    const a = this.act; if (!a) return;
    switch (a.type) {
      case 'stroke': this._endStroke(); break;
      case 'erase': this._endErase(); break;
      case 'lasso': this._endLasso(); break;
      case 'drag': this._endDrag(); break;
      case 'create': this._endCreate(); break;
      case 'arrow': this._endArrow(); break;
      default: this.act = null;
    }
  }
  _abort() {
    const a = this.act; if (!a) return;
    clearTimeout(this.holdT); this.act = null;
    this._clear(this.live); this._clear(this.pred);
    if (a.type === 'erase') { const D = a.sh.doc.items; D.splice(0, D.length, ...a.before); this._refresh(a.sh); this.invalidateAll(); }
    if (a.type === 'drag') { this.hidden = new Set(); this.invalidateAll(); }
  }

  /* gestos con los dedos */
  _gStart() {
    const p = this._good(); if (!p.length) { this.gesture = null; return; }
    const now = performance.now();
    if (!this.gesture) this.gesture = { t: now, add: now, n: 0, moved: 0, v0: { ...this.v }, hist: [] };
    this.gesture.n = Math.max(this.gesture.n, p.length);
    this.gesture.c = cen(p); this.gesture.d = spread(p); this.gesture.nf = p.length;
    this.gesture.lock = null; this.gesture.ax = this.gesture.ay = 0; this.gesture.ry = null;
    if (p.length > 1) this._pullReset();
  }
  _gMove() {
    if (this.penDown || !this.gesture) return;
    const p = this._good(); if (!p.length) return;
    const g = this.gesture;
    if (p.length !== g.nf) { this._gStart(); return; }
    const c = cen(p), d = spread(p);
    let dx = c.x - g.c.x, dy = c.y - g.c.y;
    g.moved += Math.hypot(dx, dy) + (d && g.d ? Math.abs(d - g.d) : 0);
    if (p.length === 1 && this.mode !== 'board') {
      if (!g.lock) { g.ax = (g.ax || 0) + dx; g.ay = (g.ay || 0) + dy; const ax = Math.abs(g.ax), ay = Math.abs(g.ay); if (Math.hypot(ax, ay) > 10) g.lock = ax > ay * 1.7 ? 'x' : ay > ax * 1.7 ? 'y' : 'free'; }
      if (g.lock === 'x') dy = 0; else if (g.lock === 'y') dx = 0;
    }
    this.v.x += dx;
    if (p.length === 1) this._panY(dy, g); else this.v.y += dy;
    if (p.length >= 2 && d && g.d) { const r = this.R || (this.R = this.host.getBoundingClientRect()); this.zoomAt(c.x - r.left, c.y - r.top, d / g.d); diag.pinch++; }
    else { this.clamp(); this._viewChanged(); }
    g.px = (g.px || 0) + dx; g.py = (g.py || 0) + dy;
    g.hist.push([performance.now(), g.px, g.py]); if (g.hist.length > 6) g.hist.shift();
    g.c = c; g.d = d;
  }
  /* cae el Pencil durante un gesto de los dedos: si el gesto era reciente, era la mano apoyándose y la
     vista vuelve a como estaba (con un dedo o con un toque grande, hasta 1,2 s) */
  _dropGesture() {
    const g = this.gesture; if (!g) return;
    const dt = performance.now() - g.t;
    this.over = 0; this._pullUI();
    if (dt < 450 || ((g.n === 1 || g.thumb) && dt < 1200)) { Object.assign(this.v, g.v0); this.clamp(); this._viewChanged(); }
    this.gesture = null;
  }
  /* mover en vertical. Pasado el final de la última hoja la vista se estira con resistencia;
     si se estira lo suficiente, al soltar se agrega una hoja (como en GoodNotes) */
  _panY(dy, g) {
    if (!this.addEl) { this.v.y += dy; return; }
    const lo = this._yMin(), raw = (g.ry ?? this.v.y) + dy;
    if (raw < lo) { this.over = PULL_MAX * (1 - Math.exp(-(lo - raw) / PULL_MAX)); this.v.y = lo - this.over; g.ry = raw; }
    else { this.over = 0; this.v.y = raw; g.ry = null; }
    this._pullUI();
  }
  _pullEnd() {
    const armed = this.over >= PULL_ARM, y = this.v.y + this.over;
    this.over = 0; this._pullUI();
    this._animTo({ s: this.v.s, x: this.v.x, y });
    if (armed && this.o.onAddSheet) this.o.onAddSheet('deslizar');
  }
  _pullReset() { if (!this.over) return; this.over = 0; this._pullUI(); this.clamp(); this._viewChanged(); }
  _pullUI() {
    const b = this.addEl; if (!b) return;
    const st = this.over >= PULL_ARM ? 'armed' : this.over > 4 ? 'pull' : '';
    if (st === this._pullSt && b.lastChild.textContent) return;
    this._pullSt = st;
    b.classList.toggle('pull', st === 'pull'); b.classList.toggle('armed', st === 'armed');
    const what = this.o.addLabel || 'hoja';
    b.lastChild.textContent = st === 'armed' ? `Suelta para agregar ${what}` : st === 'pull' ? `Sigue subiendo para agregar ${what}` : `Agregar ${what}`;
  }
  /* el botón va pegado debajo de la última hoja y se ve solo cuando ese final está en pantalla */
  _endUI() {
    const b = this.addEl; if (!b || !this.W) return;
    const sh = this.sheets[this.sheets.length - 1]; if (!sh) { b.hidden = true; return; }
    const v = this.v, x = v.x + (sh.x + sh.w / 2) * v.s, y = v.y + (sh.y + sh.h) * v.s + 14;
    const show = y < this.H - 30;
    if (b.hidden === show) b.hidden = !show;
    if (show) b.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translateX(-50%)`;
  }
  _tapOk(g) { const now = performance.now(); return now - g.t < 300 && g.moved < 12 && g.add - g.t < 160 && !this.penDown && now - this.penUpAt > 800; }
  _tap(e) { if (this.selection) { const [sx, sy] = this.local(e); if (!this._selHit(sx, sy)) this.clearSelection(); } }
  _inertia(g) {
    const h = g.hist; if (h.length < 2) return;
    const a = h[0], b = h[h.length - 1], dt = b[0] - a[0];
    if (dt <= 0 || performance.now() - b[0] > 90) return;
    let vx = (b[1] - a[1]) / dt, vy = (b[2] - a[2]) / dt;
    if (Math.hypot(vx, vy) < .2) return;
    let last = performance.now();
    const step = () => {
      const now = performance.now(), d = Math.min(34, now - last); last = now;
      this.v.x += vx * d; this.v.y += vy * d;
      const f = Math.pow(.9965, d); vx *= f; vy *= f;
      this.clamp(); this._viewChanged();
      if (Math.hypot(vx, vy) > .02) this.inert = requestAnimationFrame(step); else { this.inert = 0; this._viewSaved(); }
    };
    this.inert = requestAnimationFrame(step);
  }
  _stopInertia() { if (this.inert) { cancelAnimationFrame(this.inert); this.inert = 0; } }
  /* mantener el dedo quieto sobre una nota, foto o zona: la levanta para moverla */
  _armLong(e) {
    const [sx, sy] = this.local(e), [wx, wy] = this.toWorld(sx, sy), sh = this.sheetAt(wx, wy);
    if (!sh) return;
    const o = this._objAt(sh, wx - sh.x, wy - sh.y, true); if (!o) return;
    const pid = e.pointerId;
    this.long = { pid, t: setTimeout(() => {
      const t = this.touches.get(pid);
      if (!t || this._good().length !== 1 || this.penDown) return;
      this.long = null; this.gesture = null;
      this.setSelection(sh, [o.id]);
      this._beginDrag({ pointerId: pid, clientX: t.x, clientY: t.y, pointerType: 'touch' }, 'move');
      if (this.act) this.act.touch = true;
      this.o.toast && this.o.toast('Arrastra para mover');
    }, 450) };
  }
  _cancelLong() { if (this.long) { clearTimeout(this.long.t); this.long = null; } }

  /* ---------- trazos ---------- */
  _pt(e, sh, prev) {
    const [sx, sy] = this.local(e); let [x, y] = this.toWorld(sx, sy); x -= sh.x; y -= sh.y;
    let p = .55, alt = 1.4;
    if (e.pointerType === 'pen') {
      p = e.pressure || .5;
      if (e.altitudeAngle != null) alt = e.altitudeAngle;
      else if (e.tiltX || e.tiltY) { const tx = Math.tan(e.tiltX * Math.PI / 180), ty = Math.tan(e.tiltY * Math.PI / 180); alt = Math.atan(1 / Math.max(.001, Math.hypot(tx, ty))); }
    } else if (prev) {
      const dt = Math.max(1, e.timeStamp - this.lastT); const sp = Math.hypot(x - prev[0], y - prev[1]) * this.v.s / dt;
      const tg = Math.max(.25, Math.min(1, 1.05 - sp * .4)); p = prev[2] + (tg - prev[2]) * .3;
    }
    /* el Pencil no se suaviza: la tinta cae justo donde está la punta */
    if (prev && e.pointerType !== 'pen') { x = prev[0] + (x - prev[0]) * .6; y = prev[1] + (y - prev[1]) * .6; }
    this.lastT = e.timeStamp;
    const m = prec(this.v.s);
    return [Math.round(x * m) / m, Math.round(y * m) / m, Math.round(p * 100) / 100, Math.round(alt * 100) / 100];
  }
  _beginStroke(e, sh, lx, ly) {
    const T = this.tools, cfg = T.cfg[T.tool], pen = e.pointerType === 'pen';
    this.recent = []; this.evr.t = 0;
    /* z: px de la pantalla por unidad de la hoja con que se escribe (con zoom la tinta sigue a la mano
       igual de cerca); g: en qué rejilla llega la posición (solo el Pencil: lo del dedo se suaviza) */
    const s = { k: 's', id: uid(), t: T.tool, c: cfg.c, w: cfg.w, p: [], seed: (Math.random() * 1e9) | 0, z: Math.round(this.v.s * 1000) / 1000 };
    if (!pen) s.g = 0; else if (GRID.g != null) s.g = GRID.g;
    if (this.mode === 'board') { const n = this._noteAt(sh, lx, ly); if (n) s.on = n.id; }
    this.act = { type: 'stroke', pid: e.pointerId, touch: e.pointerType === 'touch', pen, sh, s, pred: null, straight: null, rec: liveInk(s), tu: -Infinity, ux: NaN, uy: NaN, g: null, gc: { e: 0, m: 0, d: 0 } };
    this.lastT = e.timeStamp;
    this._addPt(e);
    this.holdAt = this.local(e); this._arm();
    this._clear(this.live); this._paint();
  }
  /* una muestra: se guarda, se cuenta para saber la rejilla y alimenta las curvas en vivo */
  _addPt(ev) {
    const a = this.act, s = a.s;
    /* una muestra que ya había llegado (error 316105 de WebKit: vuelve con su misma hora) no se usa
       otra vez; si dos muestras distintas caen en el mismo milisegundo, las dos valen */
    if (ev.timeStamp < a.tu || (ev.timeStamp === a.tu && ev.clientX === a.ux && ev.clientY === a.uy)) return;
    a.tu = ev.timeStamp; a.ux = ev.clientX; a.uy = ev.clientY;
    if (ev.pointerType === 'pen') { diag.pr = ev.pressure; countGrid(GRID, ev.clientX, ev.clientY); countGrid(a.gc, ev.clientX, ev.clientY); }
    const p = this._pt(ev, a.sh, s.p.length ? s.p[s.p.length - 1] : null);
    this.recent.push([p[0], p[1], ev.timeStamp]);
    while (this.recent.length > 5 && (ev.timeStamp - this.recent[0][2] > 45 || this.recent.length > 64)) this.recent.shift();
    if (a.straight === 'line') s.p = lineP(s.p[0], p, a.avg);
    else if (!a.straight) { s.p.push(p); if (a.rec) a.rec.add(p[0], p[1], p[2]); }
  }
  /* el trazo en vivo se redibuja entero (con el pedacito predicho al final) en una sola figura:
     así se ve igual que cuando queda guardado, sin uniones ni partes más oscuras */
  _paint() {
    const a = this.act; if (!a || a.type !== 'stroke') return;
    const s = a.s, c = this.live, q = !a.straight && a.pred && a.pred.length ? a.pred : null;
    this._clear(c); c.save(); this._setT(c, a.sh); this._clip(c, a.sh);
    if (a.rec) drawStroke(c, s, false, { rec: a.rec, pred: q });
    else drawStroke(c, q ? { t: s.t, c: s.c, w: s.w, p: s.p.concat(q), z: s.z, g: s.g } : s);
    c.restore();
  }
  _moveStroke(e) {
    const a = this.act, s = a.s;
    if (e.pointerType === 'pen') {
      const t = e.timeStamp;
      if (this.evr.t) this.evr.dt = this.evr.dt * .85 + Math.max(4, Math.min(50, t - this.evr.t)) * .15;
      this.evr.t = t; diag.rate = Math.round(1000 / this.evr.dt);
    }
    for (const ev of this._evs(e)) this._addPt(ev);
    /* en cuanto se sabe en qué rejilla llega la posición, la curva la tiene en cuenta */
    if (a.pen && a.g == null) {
      const g = rejilla(a.gc);
      if (g != null) { a.g = g; if (!a.straight) s.g = g; if (g && a.rec) a.rec.setQ(g / s.z); }
    }
    const L = this.local(e);
    if (!a.straight && Math.hypot(L[0] - this.holdAt[0], L[1] - this.holdAt[1]) > 4) { this.holdAt = L; this._arm(); }
    this._predict(e); this._paint();
  }
  /* predicción: dibuja por adelantado el pedacito que viene, para que la tinta vaya pegada a la punta */
  _predict(e) {
    const a = this.act; if (!a || a.type !== 'stroke') return;
    a.pred = null;
    if (a.straight || a.s.p.length < 2) return;
    const P = a.s.p, L = P[P.length - 1], sc = this.v.s;
    const pe = e && typeof e.getPredictedEvents === 'function' ? e.getPredictedEvents() : null, saf = !!(pe && pe.length);
    let Q = [];
    if (saf) {
      diag.np = true;
      for (const q of pe) { const [sx, sy] = this.local(q); const w = this.toWorld(sx, sy); Q.push([w[0] - a.sh.x, w[1] - a.sh.y, q.pressure > 0 ? q.pressure : L[2], L[3]]); }
    } else Q = ahead(this.recent, L, sc);
    if (!Q.length) return;
    const cap = (saf ? 44 : 30) / sc; let acc = 0, pv = L; const out = [];
    for (const q of Q) {
      const d = Math.hypot(q[0] - pv[0], q[1] - pv[1]);
      if (acc + d > cap) { const k = (cap - acc) / (d || 1); if (k > 0) out.push([pv[0] + (q[0] - pv[0]) * k, pv[1] + (q[1] - pv[1]) * k, q[2], q[3]]); break; }
      acc += d; out.push(q); pv = q;
    }
    /* si lo que predice Safari tuerce más de 40° respecto de hacia dónde iba la punta, se descarta: así
       no salen ganchos que luego desaparecen. La predicción propia ya sigue la curva */
    if (saf && out.length && P.length >= 4) {
      const B0 = P[P.length - 4], dx = L[0] - B0[0], dy = L[1] - B0[1], E = out[out.length - 1], ex = E[0] - L[0], ey = E[1] - L[1];
      const l1 = Math.hypot(dx, dy), l2 = Math.hypot(ex, ey);
      if (l1 * sc > 1.5 && l2 * sc > 1 && dx * ex + dy * ey < Math.cos(40 * Math.PI / 180) * l1 * l2) return;
    }
    a.pred = out.length ? out : null;
  }
  _hover(e) {
    diag.hover = true; this._clear(this.pred);
    const T = this.tools; if (!PENS.includes(T.tool) && T.tool !== 'goma') return;
    const [sx, sy] = this.local(e), cfg = T.cfg[T.tool], c = this.pred, D = this.DPR;
    c.setTransform(D, 0, 0, D, 0, 0); c.beginPath();
    if (T.tool === 'goma') { c.arc(sx, sy, this._eraseR() * this.v.s, 0, PI2); c.strokeStyle = 'rgba(30,30,40,.5)'; c.lineWidth = 1.2; c.stroke(); return; }
    const r = Math.max(1.5, (T.tool === 'marcador' ? cfg.w * 1.6 : cfg.w * .6) * this.v.s);
    c.arc(sx, sy, r, 0, PI2); c.fillStyle = cfg.c; c.globalAlpha = .45; c.fill(); c.globalAlpha = 1;
  }
  _arm() { clearTimeout(this.holdT); this.holdT = setTimeout(() => this._straighten(), 650); }
  _straighten() {
    const a = this.act; if (!a || a.type !== 'stroke' || a.straight) return;
    const r = recognize(a.s.p, this.v.s); if (!r) return;
    a.s.p = r.p; a.straight = r.line ? 'line' : 'shape';
    a.avg = r.p[0][2]; a.pred = null; a.rec = null; a.s.g = 0;
    this.o.toast && this.o.toast(r.name);
    this._clear(this.pred); this._paint();
  }
  _endStroke() {
    clearTimeout(this.holdT); this._clear(this.pred);
    const a = this.act; this.act = null;
    const s = a.s, sh = a.sh;
    if (a.rec) keepInk(s, a.rec);
    if (a.pen) GRID.g = rejilla(GRID);
    const before = sh.doc.items.slice();
    sh.doc.items.push(s);
    { const b = strokeBox(s); this.lastInk = [sh.x + (b[0] + b[2]) / 2, sh.y + b[3]]; }
    this._record(sh, before, { fast: true });
    this._clear(this.live);
    if (this.mode !== 'board' && sh === this.sheets[this.sheets.length - 1]) { const b = strokeBox(s); if (b[3] > sh.h * .8) this.o.onNearEnd && this.o.onNearEnd(sh); }
  }

  /* ---------- borrador ---------- */
  _eraseR() { return Math.max(3, this.tools.cfg.goma.w * .9); }
  _beginErase(e, sh) {
    this.act = { type: 'erase', pid: e.pointerId, touch: e.pointerType === 'touch', sh, before: sh.doc.items.slice(), g: this.tools.cfg.goma.g };
    this._eraseAt(e);
  }
  /* el Pencil llega a saltos (más aún si el iPad está ocupado redibujando): se borra todo el camino
     entre un punto y el siguiente, no solo los puntos, para que nada se salte al pasar rápido */
  _eraseAt(e) {
    const a = this.act, sh = a.sh, r = this._eraseR(), boxes = [], D = sh.doc.items;
    for (const ev of this._evs(e)) {
      const [sx, sy] = this.local(ev), w = this.toWorld(sx, sy), B = [w[0] - sh.x, w[1] - sh.y], A = a.last || B;
      const x0 = Math.min(A[0], B[0]) - r, y0 = Math.min(A[1], B[1]) - r, x1 = Math.max(A[0], B[0]) + r, y1 = Math.max(A[1], B[1]) + r;
      for (let i = D.length - 1; i >= 0; i--) {
        const it = D[i];
        if (it.k === 's') {
          const b = strokeBox(it); if (x1 < b[0] || x0 > b[2] || y1 < b[1] || y0 > b[3]) continue;
          const pad = r + strokePad(it) * .5;
          if (a.g === 'area') { const pcs = this._cut(it, A, B, pad); if (pcs) { D.splice(i, 1, ...pcs); boxes.push(b); } }
          else if (this._nearSeg(it.p, A, B, pad)) { D.splice(i, 1); boxes.push(b); }
        } else if (it.k === 'arrow') {
          const [p, q] = arrowEnds(it, sh.lookup);
          if (segSegD2(A, B, p, q) < (r + it.w) ** 2) { boxes.push(itemBox(it, sh.lookup)); D.splice(i, 1); }
        }
      }
      a.last = B;
    }
    if (boxes.length) { this._refresh(sh); this.invalidate(sh, unionBox(boxes)); }
    if (a.last) this._ring(sh, a.last[0], a.last[1], r);
  }
  _near(P, x, y, pad) { return this._nearSeg(P, [x, y], [x, y], pad); }
  /* ¿pasa el trazo P a menos de pad del camino del borrador (de A a B)? */
  _nearSeg(P, A, B, pad) {
    const p2 = pad * pad;
    if (P.length === 1) return segD2(P[0][0], P[0][1], A, B) < p2;
    for (let k = 1; k < P.length; k++) if (segSegD2(A, B, P[k - 1], P[k]) < p2) return true;
    return false;
  }
  /* borrador «por partes»: quita lo que queda a menos de R del camino de A a B y deja los pedazos */
  _cut(s, A, B, R) {
    const P = s.p, R2 = R * R, pts = [];
    for (let i = 0; i < P.length; i++) {
      if (i) {
        const a = P[i - 1], b = P[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (d > R * .5 && segSegD2(a, b, A, B) < R2 * 1.2) {
          const n = Math.ceil(d / (R * .33));
          for (let k = 1; k < n; k++) { const t = k / n; pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, b[3]]); }
        }
      }
      pts.push(P[i]);
    }
    const runs = []; let run = [], any = false;
    for (const q of pts) {
      if (segD2(q[0], q[1], A, B) < R2) { any = true; if (run.length) runs.push(run); run = []; }
      else run.push(q);
    }
    if (run.length) runs.push(run);
    if (!any) return null;
    const m = prec(s.z || 1);
    return runs.filter(r => r.length > 1).map((r, k) => ({ ...s, id: uid(), seed: s.seed + k + 1, p: r.map(q => [Math.round(q[0] * m) / m, Math.round(q[1] * m) / m, q[2], q[3]]) }));
  }
  _ring(sh, x, y, r) {
    const c = this.live; this._clear(c); this._setT(c, sh);
    c.strokeStyle = 'rgba(30,30,40,.55)'; c.lineWidth = 1.2 / this.v.s; c.beginPath(); c.arc(x, y, r, 0, PI2); c.stroke();
  }
  _endErase() {
    const a = this.act; this.act = null; this._clear(this.live);
    this._record(a.sh, a.before, { skip: true });
  }

  /* ---------- lazo y selección ---------- */
  _beginLasso(e, sh, lx, ly) { this.act = { type: 'lasso', pid: e.pointerId, touch: e.pointerType === 'touch', sh, pts: [[lx, ly]], len: 0 }; }
  _moveLasso(e) {
    const a = this.act;
    for (const ev of this._evs(e)) {
      const [sx, sy] = this.local(ev), w = this.toWorld(sx, sy), p = [w[0] - a.sh.x, w[1] - a.sh.y], L = a.pts[a.pts.length - 1];
      const d = Math.hypot(p[0] - L[0], p[1] - L[1]);
      if (d * this.v.s > 2) { a.pts.push(p); a.len += d; }
    }
    const c = this.live; this._clear(c); this._setT(c, a.sh);
    c.setLineDash([6 / this.v.s, 5 / this.v.s]); c.strokeStyle = '#2346d8'; c.lineWidth = 1.6 / this.v.s; c.fillStyle = 'rgba(35,70,216,.06)';
    c.beginPath(); a.pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); c.fill(); c.stroke(); c.setLineDash([]);
  }
  _endLasso() {
    const a = this.act; this.act = null; this._clear(this.live);
    const sh = a.sh; let ids = [];
    if (a.len * this.v.s < 14) { const it = this._hitItem(sh, a.pts[0][0], a.pts[0][1]); if (it) ids = [it.id]; }
    else {
      const P = a.pts;
      for (const it of sh.doc.items) {
        if (it.k === 's') {
          if (it.on && sh.lookup.has(it.on)) continue;
          const step = Math.max(1, Math.floor(it.p.length / 30)); let n = 0, ins = 0;
          for (let i = 0; i < it.p.length; i += step) { n++; if (inPoly(it.p[i][0], it.p[i][1], P)) ins++; }
          if (n && ins / n >= .6) ids.push(it.id);
        } else if (it.k === 'arrow') {
          const [p, q] = arrowEnds(it, sh.lookup);
          if (inPoly((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, P)) ids.push(it.id);
        } else if (inPoly(it.x + it.w / 2, it.y + it.h / 2, P)) ids.push(it.id);
      }
    }
    if (ids.length) this.setSelection(sh, ids); else this.clearSelection();
  }
  _hitItem(sh, x, y) {
    const D = sh.doc.items, tol = 10 / this.v.s;
    for (let i = D.length - 1; i >= 0; i--) {
      const it = D[i];
      if (it.k === 's') { const b = strokeBox(it); if (x < b[0] - tol || x > b[2] + tol || y < b[1] - tol || y > b[3] + tol) continue; if (this._near(it.p, x, y, strokePad(it) + tol)) return it.on && sh.lookup.get(it.on) || it; }
      else if (it.k === 'arrow') { const [p, q] = arrowEnds(it, sh.lookup); if (segD2(x, y, p, q) < (tol + it.w) ** 2) return it; }
    }
    return this._objAt(sh, x, y, true);
  }
  _objAt(sh, x, y, frames) {
    const D = sh.doc.items;
    for (let i = D.length - 1; i >= 0; i--) { const it = D[i]; if ((it.k === 'note' || it.k === 'img') && x >= it.x && x <= it.x + it.w && y >= it.y && y <= it.y + it.h) return it; }
    if (frames) for (let i = D.length - 1; i >= 0; i--) { const it = D[i]; if (it.k === 'frame' && x >= it.x && x <= it.x + it.w && y >= it.y - 40 && y <= it.y + it.h) { if (y < it.y + 4 || x < it.x + 30 || x > it.x + it.w - 30 || y > it.y + it.h - 30) return it; } }
    return null;
  }
  _noteAt(sh, x, y) { const D = sh.doc.items; for (let i = D.length - 1; i >= 0; i--) { const it = D[i]; if (it.k === 'note' && x >= it.x && x <= it.x + it.w && y >= it.y && y <= it.y + it.h) return it; } return null; }
  setSelection(sh, ids) {
    this.selection = { sh, ids: new Set(ids) };
    this._selBox(); this._drawSelection(); this._showMenu();
    this.o.onSelect && this.o.onSelect(this.selection);
  }
  clearSelection() {
    if (!this.selection) return;
    this.selection = null; this._clear(this.sel); this.menu.hidden = true;
    this.o.onSelect && this.o.onSelect(null);
  }
  hasSelection() { return !!this.selection; }
  _selItems() { const s = this.selection; return s ? s.sh.doc.items.filter(it => s.ids.has(it.id)) : []; }
  _selBox() { const s = this.selection; if (!s) return; s.box = unionBox(this._selItems().map(it => itemBox(it, s.sh.lookup))); if (!s.box) this.clearSelection(); }
  _selScreen() {
    const s = this.selection, sh = s.sh, v = this.v, a = this.act && this.act.type === 'drag' ? this.act : null;
    let b = s.box.slice();
    if (a) { if (a.kind === 'move') b = [b[0] + a.dx, b[1] + a.dy, b[2] + a.dx, b[3] + a.dy]; else b = [b[0], b[1], b[0] + (b[2] - b[0]) * a.k, b[1] + (b[3] - b[1]) * a.k]; }
    return [(b[0] + sh.x) * v.s + v.x, (b[1] + sh.y) * v.s + v.y, (b[2] + sh.x) * v.s + v.x, (b[3] + sh.y) * v.s + v.y];
  }
  _selHit(sx, sy) {
    if (!this.selection || !this.selection.box) return null;
    const b = this._selScreen();
    if (Math.hypot(sx - b[2], sy - b[3]) < 26) return 'resize';
    if (sx >= b[0] - 10 && sx <= b[2] + 10 && sy >= b[1] - 10 && sy <= b[3] + 10) return 'move';
    return null;
  }
  _drawSelection() {
    const c = this.sel; this._clear(c);
    const s = this.selection; if (!s || !s.box) return;
    const a = this.act && this.act.type === 'drag' ? this.act : null;
    if (a) {
      const sh = s.sh, xf = it => this._xf(it, a), tl = new Map(sh.lookup);
      for (const id of a.ids) { const o = sh.lookup.get(id); if (o) tl.set(id, xf(o)); }
      c.save(); this._setT(c, sh);
      const fast = a.items.length > 400, b = a.box;
      for (const it of ordered(a.items)) {
        if (it.k === 's') {   /* los trazos, tal cual pero corridos o agrandados: así no se rehacen sus curvas en cada cuadro */
          c.save();
          if (a.kind === 'move') c.translate(a.dx, a.dy); else { c.translate(b[0], b[1]); c.scale(a.k, a.k); c.translate(-b[0], -b[1]); }
          drawItem(c, it, tl, this.v.s, fast); c.restore();
        } else drawItem(c, it.k === 'arrow' && (a.ids.has(it.a.o) || a.ids.has(it.b.o)) && !a.ids.has(it.id) ? it : xf(it), tl, this.v.s, fast);
      }
      c.restore();
    }
    const D = this.DPR, b = this._selScreen();
    c.setTransform(D, 0, 0, D, 0, 0);
    c.setLineDash([6, 5]); c.strokeStyle = '#2346d8'; c.lineWidth = 1.5;
    c.strokeRect(b[0] - 6, b[1] - 6, b[2] - b[0] + 12, b[3] - b[1] + 12); c.setLineDash([]);
    c.fillStyle = '#fff'; c.beginPath(); c.arc(b[2] + 6, b[3] + 6, 10, 0, PI2); c.fill(); c.stroke();
    c.fillStyle = '#2346d8'; c.beginPath(); c.arc(b[2] + 6, b[3] + 6, 4, 0, PI2); c.fill();
    this._placeMenu(b);
  }
  _placeMenu(b) {
    if (this.menu.hidden) return;
    const mw = this.menu.offsetWidth || 300, mh = this.menu.offsetHeight || 48;
    let x = (b[0] + b[2]) / 2 - mw / 2, y = b[1] - mh - 18;
    if (y < 8) y = Math.min(this.H - mh - 8, b[3] + 22);
    x = Math.max(8, Math.min(this.W - mw - 8, x));
    this.menu.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }
  _showMenu() {
    const items = this._selItems(); if (!items.length) { this.menu.hidden = true; return; }
    const notes = items.some(i => i.k === 'note'), inks = items.some(i => i.k === 's' || i.k === 'arrow');
    const sw = [...(inks ? COLORS.slice(0, 8) : []), ...(notes ? NOTE_COLORS : [])];
    const oneFrame = items.length === 1 && items[0].k === 'frame';
    this.menu.innerHTML = `${sw.map(c => `<button class="sw1" data-c="${c}" style="--c:${c}" aria-label="Color"></button>`).join('')}
      ${oneFrame ? '<button data-a="name">Nombre</button>' : ''}<button data-a="dup">Duplicar</button><button data-a="del" class="danger">Borrar</button>`;
    this.menu.hidden = false;
    this.menu.onclick = ev => {
      const b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.c) this.recolor(b.dataset.c);
      else if (b.dataset.a === 'dup') this.duplicate();
      else if (b.dataset.a === 'del') this.deleteSelection();
      else if (b.dataset.a === 'name') this.renameFrame();
    };
    this.menu.onpointerdown = ev => ev.stopPropagation();
    requestAnimationFrame(() => this.selection && this._drawSelection());
  }
  _moving(sh, ids) {
    const D = sh.doc.items, set = new Set(ids);
    for (const it of D) if (set.has(it.id) && it.k === 'frame') {
      for (const x of D) { if (x === it || x.k === 'arrow' || x.k === 'frame' && set.has(x.id)) continue; const b = itemBox(x, sh.lookup); if (b[0] >= it.x - 2 && b[2] <= it.x + it.w + 2 && b[1] >= it.y - 2 && b[3] <= it.y + it.h + 2) set.add(x.id); }
    }
    for (const it of D) if (it.k === 's' && it.on && set.has(it.on)) set.add(it.id);
    return set;
  }
  _beginDrag(e, kind) {
    const s = this.selection, sh = s.sh, ids = this._moving(sh, s.ids);
    const items = sh.doc.items.filter(it => ids.has(it.id) || (it.k === 'arrow' && (ids.has(it.a.o) || ids.has(it.b.o))));
    this.act = { type: 'drag', pid: e.pointerId, touch: e.pointerType === 'touch', sh, kind, ids, items, start: this.local(e), dx: 0, dy: 0, k: 1, box: s.box.slice() };
    this.hidden = new Set(items.map(i => i.id));
    this.menu.hidden = true;
    this.invalidate(sh, unionBox(items.map(it => itemBox(it, sh.lookup))));
  }
  _moveDrag(e) {
    const a = this.act, [sx, sy] = this.local(e);
    if (a.kind === 'move') { a.dx = (sx - a.start[0]) / this.v.s; a.dy = (sy - a.start[1]) / this.v.s; }
    else {
      const b = a.box, w0 = Math.max(1, b[2] - b[0]), h0 = Math.max(1, b[3] - b[1]);
      const nx = (sx - a.start[0]) / this.v.s, ny = (sy - a.start[1]) / this.v.s;
      a.k = Math.max(.15, Math.min(8, ((w0 + nx) / w0 + (h0 + ny) / h0) / 2));
    }
    this._drawSelection();
  }
  _xf(it, a) {
    const mv = a.kind === 'move', b = a.box;
    const T = mv ? (x, y) => [x + a.dx, y + a.dy] : (x, y) => [b[0] + (x - b[0]) * a.k, b[1] + (y - b[1]) * a.k];
    const r1 = v => Math.round(v * 10) / 10;
    switch (it.k) {
      case 's': {
        const z = mv ? it.z : Math.round((it.z > 0 ? it.z : 1) / a.k * 1000) / 1000, m = prec(z || 1), r = v => Math.round(v * m) / m;
        const n = { ...it, p: it.p.map(q => { const [x, y] = T(q[0], q[1]); return [r(x), r(y), q[2], q[3]]; }), w: mv ? it.w : Math.round(it.w * a.k * 100) / 100 };
        if (z > 0) n.z = z;
        return n;
      }
      case 'arrow': { const n = { ...it, a: { ...it.a }, b: { ...it.b } }; if (a.ids.has(it.id)) { [n.a.x, n.a.y] = T(n.a.x, n.a.y); [n.b.x, n.b.y] = T(n.b.x, n.b.y); if (!mv) n.w = it.w * a.k; } return n; }
      default: { const [x, y] = T(it.x, it.y); return { ...it, x: r1(x), y: r1(y), w: mv ? it.w : r1(it.w * a.k), h: mv ? it.h : r1(it.h * a.k) }; }
    }
  }
  _endDrag() {
    const a = this.act; this.act = null;
    const sh = a.sh, before = sh.doc.items.slice();
    this.hidden = new Set();
    if (a.dx || a.dy || a.k !== 1) {
      const D = sh.doc.items;
      for (let i = 0; i < D.length; i++) if (a.ids.has(D[i].id)) D[i] = this._xf(D[i], a);
      this._record(sh, before);
    } else this.invalidate(sh, unionBox(a.items.map(it => itemBox(it, sh.lookup))));
    if (this.selection) { this._selBox(); this._showMenu(); this._drawSelection(); }
  }
  recolor(col) {
    const s = this.selection; if (!s) return;
    const sh = s.sh, before = sh.doc.items.slice(), D = sh.doc.items, isNote = NOTE_COLORS.includes(col);
    for (let i = 0; i < D.length; i++) {
      const it = D[i]; if (!s.ids.has(it.id)) continue;
      if (it.k === 'note' && isNote) D[i] = { ...it, c: col };
      else if ((it.k === 's' || it.k === 'arrow') && !isNote) D[i] = { ...it, c: it.t === 'marcador' ? it.c : col };
    }
    this._record(sh, before); this._selBox(); this._drawSelection();
  }
  duplicate() {
    const s = this.selection; if (!s) return;
    const sh = s.sh, ids = this._moving(sh, s.ids), before = sh.doc.items.slice(), map = new Map(), off = 28;
    const src = sh.doc.items.filter(it => ids.has(it.id));
    for (const it of src) map.set(it.id, uid());
    const copies = src.map(it => {
      const c = JSON.parse(JSON.stringify(it)); c.id = map.get(it.id);
      if (c.k === 's') { const m = prec(c.z || 1); c.p = c.p.map(q => [Math.round((q[0] + off) * m) / m, Math.round((q[1] + off) * m) / m, q[2], q[3]]); if (c.on) c.on = map.get(c.on) || c.on; }
      else if (c.k === 'arrow') { for (const e of [c.a, c.b]) { if (e.o && map.has(e.o)) e.o = map.get(e.o); else if (e.o) { /* sigue pegada al original */ } e.x += off; e.y += off; } }
      else { c.x += off; c.y += off; }
      return c;
    });
    sh.doc.items.push(...copies);
    this._record(sh, before);
    this.setSelection(sh, copies.filter(c => s.ids.has([...map.entries()].find(([, v]) => v === c.id)[0])).map(c => c.id));
    this.o.toast && this.o.toast('Duplicado');
  }
  deleteSelection() {
    const s = this.selection; if (!s) return;
    const sh = s.sh, sel = new Set(s.ids);
    for (const it of sh.doc.items) if (it.k === 's' && it.on && sel.has(it.on)) sel.add(it.id);
    for (const it of sh.doc.items) if (it.k === 'arrow' && (sel.has(it.a.o) || sel.has(it.b.o))) sel.add(it.id);
    const before = sh.doc.items.slice();
    sh.doc.items = sh.doc.items.filter(it => !sel.has(it.id));
    this.clearSelection();
    this._record(sh, before);
    this.o.toast && this.o.toast('Borrado. Deshacer lo recupera');
  }
  async renameFrame() {
    const it = this._selItems()[0]; if (!it || it.k !== 'frame') return;
    const name = await this.o.ask('Nombre de la zona', it.name || '');
    if (name == null) return;
    const sh = this.selection.sh, before = sh.doc.items.slice(), D = sh.doc.items, i = D.indexOf(it);
    D[i] = { ...it, name: name.trim() || it.name };
    this._record(sh, before); this._selBox(); this._drawSelection();
  }
  frames() { return this.mode === 'board' ? this.sheets[0].doc.items.filter(i => i.k === 'frame') : []; }

  /* ---------- notas, zonas y flechas ---------- */
  _beginCreate(e, sh, kind, lx, ly) { this.act = { type: 'create', kind, pid: e.pointerId, touch: e.pointerType === 'touch', sh, a: [lx, ly], b: [lx, ly] }; }
  _moveCreate(e) {
    const a = this.act, [sx, sy] = this.local(e), w = this.toWorld(sx, sy);
    a.b = [w[0] - a.sh.x, w[1] - a.sh.y];
    const c = this.live; this._clear(c); this._setT(c, a.sh);
    const x = Math.min(a.a[0], a.b[0]), y = Math.min(a.a[1], a.b[1]), W = Math.abs(a.b[0] - a.a[0]), H = Math.abs(a.b[1] - a.a[1]);
    if (a.kind === 'note') { c.fillStyle = this.tools.cfg.nota.c; c.globalAlpha = .8; c.fillRect(x, y, W, H); c.globalAlpha = 1; }
    else { c.setLineDash([8 / this.v.s, 6 / this.v.s]); c.strokeStyle = '#2346d8'; c.lineWidth = 1.5 / this.v.s; c.strokeRect(x, y, W, H); c.setLineDash([]); }
  }
  async _endCreate() {
    const a = this.act; this.act = null; this._clear(this.live);
    const sh = a.sh, s = this.v.s;
    let x = Math.min(a.a[0], a.b[0]), y = Math.min(a.a[1], a.b[1]), w = Math.abs(a.b[0] - a.a[0]), h = Math.abs(a.b[1] - a.a[1]);
    let item;
    if (a.kind === 'note') {
      if (w * s < 30 && h * s < 30) { w = h = 200; x = a.a[0] - 100; y = a.a[1] - 100; }
      w = Math.max(80, w); h = Math.max(80, h);
      item = { k: 'note', id: uid(), x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), c: this.tools.cfg.nota.c };
    } else {
      if (w * s < 40 || h * s < 40) { w = 600; h = 400; x = a.a[0] - 300; y = a.a[1] - 200; }
      const n = sh.doc.items.filter(i => i.k === 'frame').length + 1;
      const name = await this.o.ask('Nombre de la zona', 'Zona ' + n);
      if (name == null) return;
      item = { k: 'frame', id: uid(), x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), name: name.trim() || 'Zona ' + n };
    }
    const before = sh.doc.items.slice();
    if (item.k === 'frame') sh.doc.items.unshift(item); else sh.doc.items.push(item);
    this._record(sh, before);
    this.o.onCreated && this.o.onCreated(item.k);
  }
  _beginArrow(e, sh, lx, ly) {
    const o = this._objAt(sh, lx, ly, true);
    this.act = { type: 'arrow', pid: e.pointerId, touch: e.pointerType === 'touch', sh, a: { x: lx, y: ly, o: o ? o.id : undefined }, b: { x: lx, y: ly } };
  }
  _moveArrow(e) {
    const a = this.act, [sx, sy] = this.local(e), w = this.toWorld(sx, sy);
    a.b = { x: w[0] - a.sh.x, y: w[1] - a.sh.y };
    const o = this._objAt(a.sh, a.b.x, a.b.y, true); if (o && o.id !== a.a.o) a.b.o = o.id; else delete a.b.o;
    const c = this.live; this._clear(c); this._setT(c, a.sh);
    drawItem(c, { k: 'arrow', a: a.a, b: a.b, c: this.tools.cfg.flecha.c, w: this.tools.cfg.flecha.w }, a.sh.lookup, this.v.s);
    if (a.b.o) { const t = a.sh.lookup.get(a.b.o); c.strokeStyle = '#2346d8'; c.lineWidth = 2 / this.v.s; c.strokeRect(t.x - 4, t.y - 4, t.w + 8, t.h + 8); }
  }
  _endArrow() {
    const a = this.act; this.act = null; this._clear(this.live);
    if (Math.hypot(a.b.x - a.a.x, a.b.y - a.a.y) * this.v.s < 24 && !(a.b.o && a.b.o !== a.a.o)) return;
    const sh = a.sh, before = sh.doc.items.slice();
    sh.doc.items.push({ k: 'arrow', id: uid(), a: a.a.o ? { o: a.a.o, x: a.a.x, y: a.a.y } : { x: a.a.x, y: a.a.y }, b: a.b.o ? { o: a.b.o, x: a.b.x, y: a.b.y } : { x: a.b.x, y: a.b.y }, c: this.tools.cfg.flecha.c, w: this.tools.cfg.flecha.w });
    this._record(sh, before);
  }

  /* ---------- fotos ---------- */
  async insertImage(file) {
    const img = await addImage(file);
    let sh, cx, cy;
    const [wx, wy] = this.toWorld(this.W / 2, this.H / 2);
    const board = this.mode === 'board';
    const maxW = board ? this.W / this.v.s * .5 : 560, maxH = board ? this.H / this.v.s * .5 : 640;
    const k = Math.min(1, maxW / img.w, maxH / img.h), w = Math.round(img.w * k), h = Math.round(img.h * k);
    if (board) { sh = this.sheets[0]; cx = wx; cy = wy; }
    else { sh = this.sheetAt(500, wy) || this.sheets[this.currentSheet()]; cx = 500; cy = Math.max(180 + h / 2, Math.min(sh.h - 40 - h / 2, wy - sh.y)); }
    const item = { k: 'img', id: uid(), f: img.id, x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w, h };
    const before = sh.doc.items.slice();
    sh.doc.items.push(item);
    this._record(sh, before);
    this.setSelection(sh, [item.id]);
  }

  /* ---------- mapa pequeño del tablero ---------- */
  _mmSoon() { if (!this.mm) return; clearTimeout(this._mmT); this._mmT = setTimeout(() => this._mmRender(), 450); }
  _mmRender() {
    if (!this.mm || this.dead) return;
    const doc = this.sheets[0].doc, b = contentBox(doc);
    this._mmContent = null;
    if (!b || doc.items.length < 2) { this.mm.hidden = true; this._mmMap = null; return; }
    const m = 80, B = [b[0] - m, b[1] - m, b[2] + m, b[3] + m], MW = 180, MH = 120;
    const k = Math.min(MW / (B[2] - B[0]), MH / (B[3] - B[1]));
    const D = this.DPR, cv = document.createElement('canvas'); cv.width = MW * D; cv.height = MH * D;
    const c = cv.getContext('2d'); c.setTransform(k * D, 0, 0, k * D, -B[0] * k * D, -B[1] * k * D);
    const sh = this.sheets[0];
    for (const it of sh.ord) drawItem(c, it, sh.lookup, k, true);
    this._mmContent = cv; this._mmMap = { b: B, k };
    this._mmDraw();
  }
  _mmDraw() {
    if (!this._mmMap) return;
    const [wx0, wy0] = this.toWorld(0, 0), [wx1, wy1] = this.toWorld(this.W, this.H), m = this._mmMap;
    const fits = wx0 <= m.b[0] + 80 && wy0 <= m.b[1] + 80 && wx1 >= m.b[2] - 80 && wy1 >= m.b[3] - 80;
    this.mm.hidden = fits;
    if (fits) return;
    const D = this.DPR, MW = 180, MH = 120;
    if (this.mm.width !== MW * D) { this.mm.width = MW * D; this.mm.height = MH * D; }
    const c = this.mmCtx; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = 'rgba(253,252,248,.96)'; c.fillRect(0, 0, MW * D, MH * D);
    if (this._mmContent) c.drawImage(this._mmContent, 0, 0);
    c.setTransform(D, 0, 0, D, 0, 0);
    c.strokeStyle = '#2346d8'; c.lineWidth = 1.5; c.fillStyle = 'rgba(35,70,216,.08)';
    const x = (wx0 - m.b[0]) * m.k, y = (wy0 - m.b[1]) * m.k, w = (wx1 - wx0) * m.k, h = (wy1 - wy0) * m.k;
    c.fillRect(x, y, w, h); c.strokeRect(x, y, w, h);
  }
}
