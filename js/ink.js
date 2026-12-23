/* Dibujo: trazos con textura, papel, plantillas, notas adhesivas, fotos, flechas y zonas. */
import { getImage } from './store.js';

export const PI2 = Math.PI * 2;
export const PENS = ['pluma', 'boli', 'lapiz', 'marcador', 'pincel'];
export const TOOL_DEF = {
  pluma: { n: 'Pluma', c: '#1b1b1f', w: 3.5 },
  boli: { n: 'Bolígrafo', c: '#2346d8', w: 2.6 },
  lapiz: { n: 'Lápiz', c: '#4a4d57', w: 5 },
  marcador: { n: 'Marcador', c: '#ffe14d', w: 7 },
  pincel: { n: 'Pincel', c: '#d7263d', w: 6 },
  goma: { n: 'Borrador', w: 10, g: 'trazo' },
  lazo: { n: 'Lazo' },
  nota: { n: 'Adhesiva', c: '#fde68a' },
  flecha: { n: 'Flecha', c: '#3b3f4a', w: 3 },
  zona: { n: 'Zona' },
  mano: { n: 'Mover' }
};
export const COLORS = ['#1b1b1f', '#5b6070', '#2346d8', '#1a2a6c', '#129c9c', '#1f7a4c', '#d7263d', '#e0457b', '#f08a24', '#7a4b2a', '#6b3fa0', '#ffffff'];
export const HL = ['#ffe14d', '#9ef0c0', '#ffb3d1', '#a9d4ff', '#ffc58a', '#d9c2ff'];
export const NOTE_COLORS = ['#fde68a', '#bbf7d0', '#fbcfe8', '#bfdbfe', '#fed7aa', '#ddd6fe'];
export const PAPER_BG = '#fdfcf8', DESK = '#e7e3d9';
export const HAND_FONT = "'Noteworthy', 'Bradley Hand', 'Segoe Print', 'Comic Sans MS', cursive";
export const UI_FONT = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif";
export const LINE0 = 150, LINE_STEP = 36, MARGIN_X = 80;

export function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/* ---- trazos ---- */
export function wAt(s, i) {
  const p = s.p[i], q = s.p[i - 1] || p, pr = p[2];
  switch (s.t) {
    case 'pluma': { const a = Math.atan2(p[1] - q[1], p[0] - q[0]); const nib = .4 + .6 * Math.abs(Math.sin(a - Math.PI / 4)); return s.w * (.45 + .9 * pr) * nib + .5; }
    case 'boli': return s.w * (.72 + .4 * pr);
    case 'pincel': { const tap = Math.min(1, (i + 1 + (s.off || 0)) / 6); return s.w * (.12 + 1.9 * pr ** 1.4) * tap + .4; }
    default: return s.w;
  }
}
function path(c, P) {
  c.beginPath(); c.moveTo(P[0][0], P[0][1]);
  if (P.length === 1) { c.lineTo(P[0][0] + .01, P[0][1]); return; }
  for (let i = 1; i < P.length - 1; i++) { const m = mid(P[i], P[i + 1]); c.quadraticCurveTo(P[i][0], P[i][1], m[0], m[1]); }
  const L = P[P.length - 1]; c.lineTo(L[0], L[1]);
}
function grain(c, s, from, fast) {
  const P = s.p; c.fillStyle = s.c;
  if (fast) { c.globalAlpha = .7; c.strokeStyle = s.c; c.lineWidth = s.w * .8; c.lineCap = 'round'; c.lineJoin = 'round'; path(c, P); c.stroke(); return; }
  const dab = (x, y, b, r, k) => {
    const tilt = 1 + Math.max(0, 1 - (b[3] ?? 1.4) / 1.5708) * 2.4; const rad = s.w * (.35 + .5 * b[2]) * tilt / 2;
    const al = Math.min(.85, (.2 + .6 * b[2]) / tilt * 1.1); const dot = Math.max(.7, s.w * .18);
    for (let j = 0; j < k; j++) { const ang = r() * PI2, d = Math.sqrt(r()) * rad; c.globalAlpha = al * (.35 + r() * .65); c.fillRect(x + Math.cos(ang) * d - dot / 2, y + Math.sin(ang) * d - dot / 2, dot, dot); }
    return rad;
  };
  if (P.length === 1) { dab(P[0][0], P[0][1], P[0], rng(s.seed), 12); return; }
  for (let i = Math.max(1, from); i < P.length; i++) {
    const a = P[i - 1], b = P[i], r = rng(s.seed + i * 7919); const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const tilt = 1 + Math.max(0, 1 - (b[3] ?? 1.4) / 1.5708) * 2.4; const rad = s.w * (.35 + .5 * b[2]) * tilt / 2;
    const n = Math.max(1, Math.ceil(len / Math.max(.6, rad * .35)));
    for (let k = 0; k < n; k++) { const t = k / n; dab(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, b, r, 3); }
  }
}
export function drawStroke(c, s, from = 1, tail = true, fast = false) {
  const P = s.p; if (!P || !P.length) return;
  c.save();
  if (s.t === 'marcador') {
    c.globalCompositeOperation = 'multiply'; c.globalAlpha = .45; c.strokeStyle = s.c;
    c.lineWidth = s.w * 3.2; c.lineCap = 'butt'; c.lineJoin = 'round'; path(c, P); c.stroke(); c.restore(); return;
  }
  if (s.t === 'lapiz') { grain(c, s, from, fast); c.restore(); return; }
  c.fillStyle = c.strokeStyle = s.c; c.lineCap = 'round'; c.lineJoin = 'round';
  if (P.length === 1) { c.beginPath(); c.arc(P[0][0], P[0][1], wAt(s, 0) / 2, 0, PI2); c.fill(); c.restore(); return; }
  if (fast) { c.lineWidth = s.w * (s.t === 'pincel' ? 1.1 : .95); path(c, P); c.stroke(); c.restore(); return; }
  for (let i = Math.max(1, from); i < P.length; i++) {
    const a = P[i - 1], b = P[i]; const st = i === 1 ? a : mid(P[i - 2], a), en = mid(a, b);
    c.lineWidth = (wAt(s, i) + wAt(s, Math.max(1, i - 1))) / 2;
    c.beginPath(); c.moveTo(st[0], st[1]); c.quadraticCurveTo(a[0], a[1], en[0], en[1]); c.stroke();
  }
  if (tail) { const n = P.length, m = mid(P[n - 2], P[n - 1]); c.lineWidth = wAt(s, n - 1); c.beginPath(); c.moveTo(m[0], m[1]); c.lineTo(P[n - 1][0], P[n - 1][1]); c.stroke(); }
  c.restore();
}
export function strokePad(s) { return s.t === 'marcador' ? s.w * 1.7 : s.t === 'pincel' ? s.w * 1.2 : s.t === 'lapiz' ? s.w * 1.8 : s.w * 1.1; }

/* ---- cajas ---- */
const BB = new WeakMap();
export function forgetBox(it) { BB.delete(it); }
export function strokeBox(s) {
  let b = BB.get(s); if (b) return b;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const q of s.p) { if (q[0] < x0) x0 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[0] > x1) x1 = q[0]; if (q[1] > y1) y1 = q[1]; }
  const pd = strokePad(s) + 1;
  b = [x0 - pd, y0 - pd, x1 + pd, y1 + pd]; BB.set(s, b); return b;
}
export function itemBox(it, lookup) {
  switch (it.k) {
    case 's': return strokeBox(it);
    case 'arrow': { const [a, b] = arrowEnds(it, lookup); const pd = it.w * 4 + 8; return [Math.min(a[0], b[0]) - pd, Math.min(a[1], b[1]) - pd, Math.max(a[0], b[0]) + pd, Math.max(a[1], b[1]) + pd]; }
    case 'frame': return [it.x - 2, it.y - 40, it.x + it.w + 2, it.y + it.h + 2];
    case 'note': return [it.x - 4, it.y - 4, it.x + it.w + 8, it.y + it.h + 10];
    default: return [it.x, it.y, it.x + it.w, it.y + it.h];
  }
}
export const boxHit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
export function unionBox(list) {
  let b = null;
  for (const x of list) { if (!x) continue; b = b ? [Math.min(b[0], x[0]), Math.min(b[1], x[1]), Math.max(b[2], x[2]), Math.max(b[3], x[3])] : x.slice(); }
  return b;
}

/* orden de dibujo: zonas, fotos, notas (cada una con lo escrito encima), trazos sueltos y flechas */
export function ordered(items) {
  const frames = [], imgs = [], notes = [], loose = [], arrows = [], onNote = new Map();
  for (const it of items) {
    if (it.k === 'frame') frames.push(it); else if (it.k === 'img') imgs.push(it); else if (it.k === 'note') notes.push(it);
    else if (it.k === 'arrow') arrows.push(it);
    else if (it.on) { let l = onNote.get(it.on); if (!l) onNote.set(it.on, l = []); l.push(it); } else loose.push(it);
  }
  const out = [...frames, ...imgs];
  for (const n of notes) { out.push(n); const l = onNote.get(n.id); if (l) { out.push(...l); onNote.delete(n.id); } }
  for (const l of onNote.values()) out.push(...l);
  out.push(...loose, ...arrows);
  return out;
}

/* ---- flechas que siguen a las ideas ---- */
function edgePoint(box, from) {
  const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2, dx = from[0] - cx, dy = from[1] - cy;
  if (!dx && !dy) return [cx, cy];
  const hw = (box[2] - box[0]) / 2 + 6, hh = (box[3] - box[1]) / 2 + 6;
  const k = 1 / Math.max(Math.abs(dx) / hw, Math.abs(dy) / hh);
  return [cx + dx * k, cy + dy * k];
}
const objBox = o => [o.x, o.y, o.x + o.w, o.y + o.h];
export function arrowEnds(ar, lookup) {
  const A = ar.a.o && lookup ? lookup.get(ar.a.o) : null, B = ar.b.o && lookup ? lookup.get(ar.b.o) : null;
  const ca = A ? [A.x + A.w / 2, A.y + A.h / 2] : [ar.a.x, ar.a.y];
  const cb = B ? [B.x + B.w / 2, B.y + B.h / 2] : [ar.b.x, ar.b.y];
  return [A ? edgePoint(objBox(A), cb) : ca, B ? edgePoint(objBox(B), ca) : cb];
}
function drawArrow(c, ar, lookup) {
  const [a, b] = arrowEnds(ar, lookup);
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), hl = Math.max(14, ar.w * 5);
  c.save(); c.strokeStyle = c.fillStyle = ar.c; c.lineWidth = ar.w; c.lineCap = 'round';
  c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0] - Math.cos(ang) * hl * .6, b[1] - Math.sin(ang) * hl * .6); c.stroke();
  c.beginPath(); c.moveTo(b[0], b[1]);
  c.lineTo(b[0] - Math.cos(ang - .42) * hl, b[1] - Math.sin(ang - .42) * hl);
  c.lineTo(b[0] - Math.cos(ang + .42) * hl, b[1] - Math.sin(ang + .42) * hl);
  c.closePath(); c.fill(); c.restore();
}
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function drawNote(c, n) {
  c.save(); c.fillStyle = 'rgba(40,40,60,.12)'; rr(c, n.x + 3, n.y + 5, n.w, n.h, 6); c.fill();
  c.fillStyle = n.c; rr(c, n.x, n.y, n.w, n.h, 6); c.fill(); c.restore();
}
function drawFrame(c, f, scale) {
  c.save();
  c.fillStyle = 'rgba(35,70,216,.045)'; c.strokeStyle = 'rgba(35,70,216,.32)'; c.lineWidth = 1.5 / Math.max(scale, .2);
  rr(c, f.x, f.y, f.w, f.h, 14); c.fill(); c.stroke();
  c.fillStyle = '#2346d8'; c.font = `700 ${Math.max(18, 22)}px ${UI_FONT}`; c.textBaseline = 'bottom';
  c.fillText(f.name || 'Zona', f.x + 6, f.y - 8);
  c.restore();
}
function drawImg(c, it) {
  const bmp = getImage(it.f);
  if (bmp) c.drawImage(bmp, it.x, it.y, it.w, it.h);
  else { c.save(); c.fillStyle = '#ecebe6'; c.fillRect(it.x, it.y, it.w, it.h); c.fillStyle = '#9a9ea8'; c.font = `600 18px ${UI_FONT}`; c.textAlign = 'center'; c.fillText('Foto', it.x + it.w / 2, it.y + it.h / 2); c.restore(); }
}
export function drawItem(c, it, lookup, scale = 1, fast = false) {
  switch (it.k) {
    case 's': drawStroke(c, it, 1, true, fast); break;
    case 'note': drawNote(c, it); break;
    case 'img': drawImg(c, it); break;
    case 'arrow': drawArrow(c, it, lookup); break;
    case 'frame': drawFrame(c, it, scale); break;
  }
}

/* ---- papel y plantillas ---- */
export const TEMPLATES = { semana: 'Plan de la semana', mes: 'Revisión del mes', compras: 'Lista de compras' };
export const PAPERS = { lineas: 'Líneas', blanco: 'Blanco', cuadros: 'Cuadros', puntos: 'Puntos' };
const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

/* dibuja el papel de una hoja. `view` es la parte visible en coordenadas del mundo; `scale` es px de pantalla por unidad */
export function drawPaper(c, sh, view, scale) {
  const inf = !isFinite(sh.w);
  const x0 = inf ? view[0] : sh.x, y0 = inf ? view[1] : sh.y, x1 = inf ? view[2] : sh.x + sh.w, y1 = inf ? view[3] : sh.y + sh.h;
  c.save();
  if (!inf) { c.fillStyle = 'rgba(40,36,25,.10)'; c.fillRect(sh.x + 2, sh.y + 4, sh.w, sh.h); }
  c.fillStyle = PAPER_BG; c.fillRect(x0, y0, x1 - x0, y1 - y0);
  if (!inf) { c.beginPath(); c.rect(sh.x, sh.y, sh.w, sh.h); c.clip(); }
  const lw = 1 / scale, p = sh.paper || 'lineas';
  const vx0 = Math.max(x0, view[0]), vy0 = Math.max(y0, view[1]), vx1 = Math.min(x1, view[2]), vy1 = Math.min(y1, view[3]);
  let step = LINE_STEP; while (step * scale < 14) step *= 2;
  if (p === 'lineas') {
    c.strokeStyle = '#c6d3ea'; c.lineWidth = lw; c.beginPath();
    const base = inf ? 0 : sh.y + LINE0;
    let ys = base + Math.ceil((vy0 - base) / step) * step; if (!inf) ys = Math.max(ys, base);
    for (let y = ys; y <= vy1; y += step) { c.moveTo(vx0, y); c.lineTo(vx1, y); }
    c.stroke();
    if (!inf) { c.strokeStyle = '#eeb0b0'; c.beginPath(); c.moveTo(sh.x + MARGIN_X, vy0); c.lineTo(sh.x + MARGIN_X, vy1); c.stroke(); }
  } else if (p === 'cuadros') {
    c.strokeStyle = '#dce3ee'; c.lineWidth = lw; c.beginPath();
    for (let x = Math.ceil(vx0 / step) * step; x <= vx1; x += step) { c.moveTo(x, vy0); c.lineTo(x, vy1); }
    for (let y = Math.ceil(vy0 / step) * step; y <= vy1; y += step) { c.moveTo(vx0, y); c.lineTo(vx1, y); }
    c.stroke();
  } else if (p === 'puntos') {
    c.fillStyle = '#bfc4cd'; const r = Math.max(1.4, Math.min(2.6, 1.8 * scale)) / scale;
    const ox = inf ? 0 : sh.x, oy = inf ? 0 : sh.y;
    for (let x = ox + Math.ceil((vx0 - ox) / step) * step; x <= vx1; x += step)
      for (let y = oy + Math.ceil((vy0 - oy) / step) * step; y <= vy1; y += step) c.fillRect(x - r / 2, y - r / 2, r, r);
  }
  if (!inf && sh.tpl) drawTemplate(c, sh);
  if (!inf && sh.header) {
    c.fillStyle = '#2346d8'; c.font = `700 40px ${HAND_FONT}`; c.textBaseline = 'alphabetic';
    c.fillText(sh.header, sh.x + MARGIN_X + 16, sh.y + 100);
    if (sh.sub) { c.font = `600 17px ${UI_FONT}`; c.fillStyle = '#8a90a0'; c.textAlign = 'right'; c.fillText(sh.sub, sh.x + sh.w - 36, sh.y + 96); c.textAlign = 'left'; }
  }
  c.restore();
}
function drawTemplate(c, sh) {
  const X = sh.x, Y = sh.y, t = sh.tpl;
  c.save(); c.strokeStyle = '#b9c3d6'; c.lineWidth = 2; c.fillStyle = '#6a7080'; c.font = `700 30px ${UI_FONT}`;
  if (t !== 'compras') { c.fillStyle = PAPER_BG; c.fillRect(X + 1, Y + LINE0 - 30, sh.w - 2, sh.h - LINE0 + 29); c.fillStyle = '#6a7080'; }
  c.fillText(TEMPLATES[t] || '', X + 60, Y + 84);
  c.font = `600 19px ${UI_FONT}`;
  if (t === 'semana') {
    const cells = [...DAYS, 'Notas'], cw = (sh.w - 120 - 24) / 2, ch = (sh.h - 170 - 60 - 3 * 18) / 4;
    cells.forEach((d, i) => { const cx = X + 60 + (i % 2) * (cw + 24), cy = Y + 140 + Math.floor(i / 2) * (ch + 18); c.strokeRect(cx, cy, cw, ch); c.fillText(d, cx + 14, cy + 30); });
  } else if (t === 'mes') {
    const cells = ['Logros', 'Aprendizajes', 'Lo que no salió', 'Próximo mes', 'Números del mes', 'Notas'];
    const cw = (sh.w - 120 - 24) / 2, ch = (sh.h - 170 - 60 - 2 * 18) / 3;
    cells.forEach((d, i) => { const cx = X + 60 + (i % 2) * (cw + 24), cy = Y + 140 + Math.floor(i / 2) * (ch + 18); c.strokeRect(cx, cy, cw, ch); c.fillText(d, cx + 14, cy + 30); });
  } else if (t === 'compras') {
    c.lineWidth = 1.6;
    for (let y = Y + LINE0 + LINE_STEP; y < Y + sh.h - 30; y += LINE_STEP) {
      for (const cx of [X + MARGIN_X + 22, X + sh.w / 2 + 30]) c.strokeRect(cx, y - 24, 18, 18);
    }
  }
  c.restore();
}

/* ---- dibujar una hoja o tablero completo, para miniaturas, PDF y lo que lee Claude ---- */
export function contentBox(doc) {
  const lookup = new Map(doc.items.filter(i => i.k !== 's' && i.k !== 'arrow').map(i => [i.id, i]));
  return unionBox(doc.items.map(it => itemBox(it, lookup)));
}
export function renderDoc(doc, opts = {}) {
  const page = doc.k === 'p';
  let box = page ? [0, 0, doc.w || 1000, doc.h || 1414] : (opts.box || contentBox(doc) || [0, 0, 1000, 700]);
  if (!page && !opts.box) { const m = 60; box = [box[0] - m, box[1] - m, box[2] + m, box[3] + m]; }
  const bw = box[2] - box[0], bh = box[3] - box[1];
  let scale = opts.width ? opts.width / bw : (opts.scale || 1);
  if (opts.max) scale = Math.min(scale, opts.max / Math.max(bw, bh));
  const W = Math.max(1, Math.round(bw * scale)), H = Math.max(1, Math.round(bh * scale));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.setTransform(scale, 0, 0, scale, -box[0] * scale, -box[1] * scale);
  const sh = page ? { x: 0, y: 0, w: doc.w || 1000, h: doc.h || 1414, paper: doc.paper, tpl: doc.tpl, header: opts.header, sub: opts.sub } : { x: 0, y: 0, w: Infinity, h: Infinity, paper: opts.paper === false ? 'blanco' : (doc.paper || 'puntos') };
  drawPaper(c, sh, box, scale);
  const lookup = new Map(doc.items.filter(i => i.k !== 's' && i.k !== 'arrow').map(i => [i.id, i]));
  const fast = scale < .35;
  if (page) { c.save(); c.beginPath(); c.rect(0, 0, sh.w, sh.h); c.clip(); }
  for (const it of ordered(doc.items)) if (!opts.box || it.k === 'frame' || boxHit(itemBox(it, lookup), box)) drawItem(c, it, lookup, scale, fast);
  if (page) c.restore();
  return cv;
}
