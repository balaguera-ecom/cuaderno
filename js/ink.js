/* Dibujo: trazos con textura, papel, plantillas, notas adhesivas, fotos, flechas y zonas. */
import { getImage } from './store.js';
import { Recorrido, contorno, escalon, muestras, smoothP } from './curvas.js';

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

/* ---- trazos ----
   Cada trazo es UNA sola figura que se rellena de una vez: la silueta de los círculos a lo largo del
   recorrido («contorno», en curvas.js). Así el borde queda liso a cualquier zoom, sin costuras, sin
   huecos en las curvas cerradas y sin partes más oscuras donde el trazo se cruza consigo mismo.
   La pluma y el bolígrafo siguen además curvas ajustadas (desde la 1.3, ver curvas.js); el lápiz,
   el marcador y el pincel, el recorrido de siempre. */
export function wAt(s, i, P = s.p, a = null) {
  const p = P[i], q = P[i - 1] || p, pr = p[2];
  switch (s.t) {
    case 'pluma': { if (a == null) a = Math.atan2(p[1] - q[1], p[0] - q[0]); const nib = .4 + .6 * Math.abs(Math.sin(a - Math.PI / 4)); return s.w * (.45 + .9 * pr) * nib + .5; }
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
/* Safari en el iPad puede entregar la posición del Pencil redondeada a píxeles enteros: la línea
   queda en escalones y la pluma, que cambia de grosor según la dirección, sale dentada (se ve
   «pixelada»). Si los puntos de un trazo vienen en esa cuadrícula, se suaviza el recorrido unos
   dos píxeles; los trazos que llegan con decimales se dibujan igual que siempre. Las puntas no se mueven. */
const CLEAN = new WeakMap();   /* cada trazo se limpia una vez; el que se está escribiendo, en cada cuadro */
function cleanPts(P, s) {
  const n0 = P.length; if (n0 < 4) return P;
  const c = CLEAN.get(P);
  if (c && c.n === n0 && c.last === P[n0 - 1] && c.g === s.g) return c.Q;
  /* desde la 1.3 cada trazo guarda en qué rejilla llegó la posición (g, en px de la pantalla) */
  const Q = clean(P, s.g != null ? s.g / zOf(s) : null);
  CLEAN.set(P, { n: n0, last: P[n0 - 1], g: s.g, Q });
  return Q;
}
function clean(P, q0) {
  /* sin los puntos repetidos (el Pencil quieto en el mismo píxel) */
  const n0 = P.length, A = [P[0]];
  for (let i = 1; i < n0; i++) {
    const p = P[i], l = A[A.length - 1];
    if (p[0] !== l[0] || p[1] !== l[1]) A.push(p);
    else if (p[2] > l[2]) A[A.length - 1] = [l[0], l[1], p[2], p[3]];
  }
  if (q0 != null) return q0 > 0 && A.length >= 4 ? smoothArc(A, Math.min(4, q0 * 3)) : P;
  /* trazos de antes: se busca la rejilla en los puntos */
  /* los saltos de un punto al siguiente, en x y en y (los ejes que no se movieron no cuentan) */
  const n = A.length, D = new Float64Array(2 * n); let nd = 0;
  for (let i = 1; i < n; i++) {
    const dx = Math.abs(A[i][0] - A[i - 1][0]), dy = Math.abs(A[i][1] - A[i - 1][1]);
    if (dx > .05) D[nd++] = dx;
    if (dy > .05) D[nd++] = dy;
  }
  if (nd < 8) return P;
  const d = D.subarray(0, nd).sort();
  /* en escalones, ningún salto es menor que un píxel de pantalla (medido en la hoja) y todos son
     múltiplos de él; con decimales hay saltos chiquitos y de todos los tamaños */
  let q = d[nd * .05 | 0], sq = 0, nq = 0;
  for (let i = 0; i < nd && d[i] <= q + .12; i++) if (d[i] >= q - .12) { sq += d[i]; nq++; }
  q = sq / nq;
  if (q < .45) return P;
  let ok = 0, tot = 0;
  for (let i = 0; i < nd; i++) { const v = d[i], m = Math.round(v / q); if (m > 8) break; tot++; if (m >= 1 && Math.abs(v - m * q) <= .1 + .02 * m) ok++; }
  if (tot < 8 || ok < tot * .85) return P;
  return smoothArc(A, Math.min(4, q * 3));
}
/* promedia cada punto con los que tiene a menos de r a lo largo del trazo (dos veces, para que
   quede bien redondo); cerca de las puntas la ventana se achica, así empieza y termina donde estaba */
function smoothArc(A, r) {
  const n = A.length, L = new Float64Array(n), X = new Float64Array(n), Y = new Float64Array(n), X2 = new Float64Array(n), Y2 = new Float64Array(n);
  for (let i = 0; i < n; i++) { X[i] = A[i][0]; Y[i] = A[i][1]; if (i) L[i] = L[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]); }
  const T = L[n - 1];
  const pass = (sx, sy, ox, oy) => {
    ox[0] = sx[0]; oy[0] = sy[0]; ox[n - 1] = sx[n - 1]; oy[n - 1] = sy[n - 1];
    for (let i = 1, a = 0, b = 0; i < n - 1; i++) {
      const w = Math.min(r, L[i], T - L[i]);
      if (w < 1e-6) { ox[i] = sx[i]; oy[i] = sy[i]; continue; }
      while (L[a] < L[i] - w) a++;
      if (b < i) b = i;
      while (b + 1 < n && L[b + 1] <= L[i] + w) b++;
      let ax = 0, ay = 0, aw = 0; const iw = 1 / w;
      for (let j = a; j <= b; j++) { const u = (L[j] - L[i]) * iw, k = 1 - u * u; ax += sx[j] * k; ay += sy[j] * k; aw += k; }
      ox[i] = ax / aw; oy[i] = ay / aw;
    }
  };
  pass(X, Y, X2, Y2); pass(X2, Y2, X, Y);
  const Q = new Array(n); Q[0] = A[0]; Q[n - 1] = A[n - 1];
  for (let i = 1; i < n - 1; i++) Q[i] = [X[i], Y[i], A[i][2], A[i][3]];
  return Q;
}
/* qué tan acostado va el Pencil: 1 = normal; más = trazo más ancho y más claro, como al sombrear */
const tiltK = q => 1 + Math.max(0, (.8 - (q[3] ?? 1.4)) / .8) * 2.6;
function radii(s, P) {
  const n = P.length, R = new Float32Array(n);
  if (s.t === 'marcador') { R.fill(s.w * 1.6); return R; }
  if (s.t === 'lapiz') for (let i = 0; i < n; i++) R[i] = s.w * (.26 + .34 * P[i][2]) * tiltK(P[i]) / 2 + .25;
  else if (s.t === 'pluma') {
    /* la plumilla sigue la dirección de los últimos 2,5 de recorrido, no la del punto anterior:
       entre dos muestras seguidas la dirección es casi puro ruido */
    for (let i = 0, j = 0; i < n; i++) {
      while (j + 1 < i && Math.hypot(P[i][0] - P[j + 1][0], P[i][1] - P[j + 1][1]) >= 2.5) j++;
      R[i] = wAt(s, i, P, i ? Math.atan2(P[i][1] - P[j][1], P[i][0] - P[j][0]) : 0) / 2;
    }
  }
  else for (let i = 0; i < n; i++) R[i] = wAt(s, i, P) / 2;
  /* suaviza los saltos de presión de un punto al siguiente */
  for (let k = s.t === 'pluma' ? 3 : 2; k > 0 && n > 2; k--) { let prev = R[0]; for (let i = 1; i < n - 1; i++) { const cur = R[i]; R[i] = (prev + 2 * cur + R[i + 1]) / 4; prev = cur; } }
  return R;
}
/* recorrido suavizado (curvas por los puntos medios, como siempre) en pasos cortos: x, y, radio */
function spine(P, R, step, minD, turn) {
  const Q = [P[0]], QR = [R[0]];
  for (let i = 1; i < P.length; i++) {
    const l = Q[Q.length - 1];
    if (i === P.length - 1 || Math.hypot(P[i][0] - l[0], P[i][1] - l[1]) >= minD) { Q.push(P[i]); QR.push(R[i]); }
    else if (R[i] > QR[QR.length - 1]) QR[QR.length - 1] = R[i];
  }
  const n = Q.length, S = [Q[0][0], Q[0][1], QR[0]];
  if (n === 1) return S;
  let ax = Q[0][0], ay = Q[0][1], ar = QR[0];
  for (let i = 1; i < n - 1; i++) {
    const cx = Q[i][0], cy = Q[i][1], cr = QR[i], bx = (cx + Q[i + 1][0]) / 2, by = (cy + Q[i + 1][1]) / 2, br = (cr + QR[i + 1]) / 2;
    const ux = cx - ax, uy = cy - ay, vx = bx - cx, vy = by - cy, ang = Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
    const m = Math.max(1, Math.ceil((Math.hypot(ux, uy) + Math.hypot(vx, vy)) / step), Math.ceil(ang / turn));
    for (let j = 1; j <= m; j++) { const t = j / m, u = 1 - t, a = u * u, b = 2 * u * t, d = t * t; S.push(a * ax + b * cx + d * bx, a * ay + b * cy + d * by, a * ar + b * cr + d * br); }
    ax = bx; ay = by; ar = br;
  }
  const L = Q[n - 1], lr = QR[n - 1], m = Math.max(1, Math.ceil(Math.hypot(L[0] - ax, L[1] - ay) / step));
  for (let j = 1; j <= m; j++) { const t = j / m; S.push(ax + (L[0] - ax) * t, ay + (L[1] - ay) * t, ar + (lr - ar) * t); }
  return S;
}
/* todas las cápsulas giran en el mismo sentido: al rellenar quedan unidas en una sola forma */
function capsules(c, S) {
  c.beginPath();
  const n = S.length / 3;
  if (n === 1) { c.moveTo(S[0] + S[2], S[1]); c.arc(S[0], S[1], S[2], 0, PI2); return; }
  for (let i = 1; i < n; i++) {
    const ax = S[i * 3 - 3], ay = S[i * 3 - 2], ra = S[i * 3 - 1], bx = S[i * 3], by = S[i * 3 + 1], rb = S[i * 3 + 2];
    const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
    if (d <= Math.abs(ra - rb) + 1e-4) { const A = ra >= rb, x = A ? ax : bx, y = A ? ay : by, r = A ? ra : rb; c.moveTo(x + r, y); c.arc(x, y, r, 0, PI2); continue; }
    const th = Math.atan2(dy, dx), ph = Math.acos((ra - rb) / d);
    c.moveTo(ax + ra * Math.cos(th + ph), ay + ra * Math.sin(th + ph));
    c.arc(ax, ay, ra, th + ph, th + PI2 - ph);
    c.arc(bx, by, rb, th - ph, th + ph);
    c.closePath();
  }
}
/* grano del lápiz: ruido fino con manchas suaves, del color del lápiz; un patrón por color */
const GRAIN = new Map();
function grainPattern(c, color) {
  let p = GRAIN.get(color); if (p) return p;
  const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const x = cv.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, 1, 1);
  const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
  const rnd = rng(1234567), lo = 32, L = new Float32Array(lo * lo).map(rnd), F = new Float32Array(N * N).map(rnd);
  const at = (i, j) => L[((j + lo) % lo) * lo + ((i + lo) % lo)], sm = t => t * t * (3 - 2 * t);
  const img = x.createImageData(N, N), D = img.data;
  for (let y = 0; y < N; y++) for (let X = 0; X < N; X++) {
    const u = X / N * lo, v = y / N * lo, i = Math.floor(u), j = Math.floor(v), fu = sm(u - i), fv = sm(v - j);
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * fu, bb = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fu;
    const o = (y * N + X) * 4; D[o] = r; D[o + 1] = g; D[o + 2] = b;
    D[o + 3] = Math.round(Math.max(0, Math.min(1, .1 + .72 * F[y * N + X] + .38 * (a + (bb - a) * fv))) * 255);
  }
  x.putImageData(img, 0, 0);
  p = c.createPattern(cv, 'repeat'); GRAIN.set(color, p); return p;
}
/* ---- pluma y bolígrafo: curvas ajustadas (tinta de la 1.3) ----
   z: px de la pantalla por unidad de la hoja con que se escribió el trazo (se guarda en cada trazo
   desde la 1.3; en los de antes no está y se toma 1). La curva puede alejarse 0,6 px de la pantalla
   de los puntos del Pencil, por el suavizado «poco» que eligió Andrés en la prueba (0,7), y mide la
   dirección en 3 px: con zoom, sigue a la mano igual de cerca. */
const SUAVE = .7;
const zOf = s => s.z > 0 ? s.z : 1;
const opts = s => { const z = zOf(s); return { tol: .6 / z * SUAVE, gk: .825 * SUAVE, wc: 3 / z, z, auto: false }; };
/* cuántos decimales guarda un punto: con mucho zoom, 0,1 de hoja ya es más que medio píxel */
export const prec = z => z > 2 ? 100 : 10;
/* cada trazo se ajusta una vez y se guardan sus curvas (por su lista de puntos: si cambia, se rehace) */
const FIT = new WeakMap();
function fitted(s) {
  const P = s.p, n = P.length, c = FIT.get(P);
  if (c && c.n === n && c.last === P[n - 1] && c.g === s.g && c.z === s.z) return c.C;
  const o = opts(s);
  let q = 0;
  if (s.g != null) q = s.g / o.z;
  else {   /* trazos de antes de la 1.3: se busca la rejilla en los puntos */
    const X = [], Y = [];
    for (const p of P) { const l = X.length - 1; if (l >= 0 && p[0] === X[l] && p[1] === Y[l]) continue; X.push(p[0]); Y.push(p[1]); }
    if (X.length >= 16) q = escalon(X, Y, X.length, o.z);
  }
  const R = new Recorrido({ ...o, q });
  for (const p of P) R.add(p[0], p[1], p[2]);
  const C = R.curvas(null);
  FIT.set(P, { n, last: P[n - 1], g: s.g, z: s.z, C });
  return C;
}
/* el trazo que se está escribiendo arma sus curvas a medida que llegan los puntos */
export function liveInk(s) {
  if (s.t !== 'pluma' && s.t !== 'boli') return null;
  const o = opts(s);
  return new Recorrido({ ...o, q: s.g > 0 ? s.g / o.z : 0 });
}
/* al levantar el Pencil, el trazo se queda con las curvas que se armaron en vivo: así no cambia ni
   un poquito en el momento de soltar */
export function keepInk(s, R) { const P = s.p, n = P.length; if (n) FIT.set(P, { n, last: P[n - 1], g: s.g, z: s.z, C: R.curvas(null) }); }
/* ¿Safari endurece el borde donde se enciman figuras? Se pinta un trazo de prueba como cápsulas (la
   tinta de antes) y como una sola silueta, y se cuentan los píxeles del borde que quedan suavizados.
   Si con cápsulas hay muchos menos (en el iPad de Andrés, 44 %), la tinta de antes se veía más dura y
   algo más gruesa: la nueva se engruesa ¼ de píxel para pesar igual a la vista. */
let EX = null;
function edgeEx() {
  if (EX !== null) return EX;
  EX = 0;
  try {
    const w = 240, h = 120, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const c = cv.getContext('2d'), S = [];
    for (let x = 10; x <= 230; x++) S.push(x, 60 + 25 * Math.sin(x / 30), 3);
    const medir = f => {
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); c.fillStyle = '#000'; c.beginPath(); f(c, S); c.fill();
      const d = c.getImageData(0, 0, w, h).data; let e = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 5 && d[i] < 250) e++;
      return e;
    };
    const caps = medir(capsules), sil = medir(contorno);
    EX = sil > 0 && caps < sil * .75 ? .25 : 0;
  } catch (e) { EX = 0; }
  return EX;
}
function anchoB(s, p, tx, ty) {
  if (s.t === 'pluma') { const nib = .4 + .6 * Math.abs(Math.sin(Math.atan2(ty, tx) - Math.PI / 4)); return s.w * (.45 + .9 * p) * nib + .5; }
  return s.w * (.72 + .4 * p);
}
/* el mismo grosor de siempre (la plumilla según la dirección, el bolígrafo según la presión), sobre las curvas */
function drawB(c, s, k, live) {
  const R = live ? live.rec.curvas(live.pred) : fitted(s), ex = edgeEx() / k;
  c.fillStyle = s.c;
  if (!R.segs.length) {   /* un punto */
    c.beginPath(); c.arc(R.x, R.y, anchoB(s, R.p ?? .5, 1, 0) / 2 + ex, 0, PI2); c.fill(); return;
  }
  const M = muestras(R, k), n = M.X.length, S = new Float64Array(n * 3), W = new Float64Array(n);
  for (let i = 0; i < n; i++) W[i] = anchoB(s, M.P[i], M.TX[i], M.TY[i]) / 2;
  /* el grosor cambia suave a lo largo del trazo (en las esquinas la plumilla gira de golpe) */
  const Ws = smoothP(M.X, M.Y, W, 1.2);
  for (let i = 0; i < n; i++) { S[i * 3] = M.X[i]; S[i * 3 + 1] = M.Y[i]; S[i * 3 + 2] = Ws[i] + ex; }
  c.beginPath(); contorno(c, S); c.fill();
}

/* live: { rec, pred } para el trazo que se está escribiendo con pluma o bolígrafo */
export function drawStroke(c, s, fast = false, live = null) {
  if (!s.p || !s.p.length) return;
  c.save();
  /* muy alejado (miniaturas, vista de lejos): una línea simple basta */
  if (fast && s.t !== 'marcador') {
    c.strokeStyle = s.c; c.lineCap = 'round'; c.lineJoin = 'round';
    if (s.t === 'lapiz') { c.globalAlpha = .7; c.lineWidth = s.w * .8; } else c.lineWidth = s.w * (s.t === 'pincel' ? 1.1 : .95);
    path(c, cleanPts(s.p, s)); c.stroke(); c.restore(); return;
  }
  const t = c.getTransform(), k = Math.hypot(t.a, t.b) || 1;
  if (s.t === 'pluma' || s.t === 'boli') { drawB(c, s, k, live); c.restore(); return; }
  const P = cleanPts(s.p, s), R = radii(s, P);
  if (s.t === 'marcador') {
    c.beginPath(); contorno(c, spine(P, R, Math.max(2 / k, R[0] * .45), Math.max(.9 / k, R[0] * .2), .12));
    c.globalCompositeOperation = 'multiply'; c.globalAlpha = .45; c.fillStyle = s.c;
  } else {
    const S = spine(P, R, Math.max(.12, Math.min(3, 2 / k)), Math.min(1.2, .9 / k), .25), ex = edgeEx() / k;
    if (ex) for (let i = 2; i < S.length; i += 3) S[i] += ex;
    c.beginPath(); contorno(c, S);
    if (s.t === 'lapiz') {
      let a = 0; for (const q of P) a += (.6 + .4 * q[2]) / Math.sqrt(tiltK(q));
      const g = grainPattern(c, s.c), z = 1.15 / k;
      g.setTransform(new DOMMatrix([z, 0, 0, z, 0, 0]));
      c.globalAlpha = Math.min(1, a / P.length); c.fillStyle = g;
    } else c.fillStyle = s.c;
  }
  c.fill(); c.restore();
}
/* cuánto sobresale la tinta de los puntos (la curva de la pluma y del bolígrafo puede pasar hasta ~0,6 px
   de la pantalla de cuando se escribió más allá de ellos) */
export function strokePad(s) { return s.t === 'marcador' ? s.w * 1.7 : s.t === 'pincel' ? s.w * 1.2 : s.t === 'lapiz' ? s.w * 1.8 : s.w * 1.1 + Math.max(0, .6 / zOf(s) - .5); }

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
    case 's': drawStroke(c, it, fast); break;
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
