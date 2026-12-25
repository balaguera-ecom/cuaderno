/* Curvas de la tinta (desde la 1.3; es la tinta «B» de la prueba de tinta, la que eligió Andrés).

   El recorrido de la pluma y del bolígrafo ya no se dibuja punto por punto: se ajustan curvas suaves
   (Bézier cúbicas, como en los programas de dibujo) que pasan a menos de medio píxel de donde estuvo
   el Pencil. Si Safari entrega la posición redondeada a píxeles enteros o medios, esos escalones
   quedan dentro de la tolerancia y la curva sale lisa. Las curvas se van fijando mientras escribes:
   lo ya escrito no se mueve.

   Cada trazo se pinta como UNA sola silueta («contorno») y no como cientos de cápsulas encimadas:
   Safari suaviza el borde de cada figura por separado y, donde se enciman, suma esos bordes, que
   quedan duros y escalonados (se veía pixelado, sobre todo en las curvas). */

/* Math.hypot es muy lento en Safari: con esto el ajuste es ~10 veces más rápido */
const hyp = (x, y) => Math.sqrt(x * x + y * y);
const COS_CORNER = Math.cos(70 * Math.PI / 180);   /* giro mayor a 70°: es una esquina, no una curva */
/* con escalones, cuánto más se le permite alejarse a la curva de un punto de una tirada y de un punto
   redondeado suelto, comparado con el borde preciso entre dos filas de píxeles */
const TIRADA = 1.6, IMPRECISO = 1.6;

/* ---------- el trazo como una sola silueta ----------
   S = [x, y, radio, x, y, radio, …]. La silueta es la misma figura que dejarían círculos unidos por
   sus tangentes (las cápsulas), pero dibujada de una vez: por el lado de afuera de cada giro, un arco
   del círculo; por el de adentro, la línea pasa por el centro del círculo (como hace Skia, el motor de
   Chrome) y la regla de relleno «nonzero» cubre bien los giros cerrados, los rizos y los cruces. Así
   cada píxel del borde se suaviza una sola vez, como en las apps nativas. */
const PI = Math.PI, TAU = 2 * PI;
const ang = a => a > PI ? a - TAU : a <= -PI ? a + TAU : a;
export function contorno(c, S) {
  /* fuera los puntos cuyo círculo queda dentro del de al lado (no aportan nada a la silueta) */
  const X = [], Y = [], Rr = [];
  for (let i = 0; i < S.length; i += 3) {
    const x = S[i], y = S[i + 1], r = S[i + 2];
    let dentro = false;
    while (X.length) {
      const j = X.length - 1, d = hyp(x - X[j], y - Y[j]);
      if (d > Math.abs(r - Rr[j]) + 1e-6) break;
      if (r <= Rr[j]) { dentro = true; break; }
      X.pop(); Y.pop(); Rr.pop();
    }
    if (!dentro) { X.push(x); Y.push(y); Rr.push(r); }
  }
  const n = X.length;
  if (n === 1) { c.moveTo(X[0] + Rr[0], Y[0]); c.arc(X[0], Y[0], Rr[0], 0, TAU); return; }
  /* por cada tramo: la dirección y dónde tocan las tangentes a cada lado */
  const m = n - 1, AL = new Float64Array(m), AR = new Float64Array(m), TH = new Float64Array(m);
  for (let k = 0; k < m; k++) {
    const dx = X[k + 1] - X[k], dy = Y[k + 1] - Y[k], th = Math.atan2(dy, dx);
    const ph = Math.acos(Math.max(-1, Math.min(1, (Rr[k] - Rr[k + 1]) / hyp(dx, dy))));
    TH[k] = th; AL[k] = th + ph; AR[k] = th - ph;
  }
  const at = (i, a) => [X[i] + Rr[i] * Math.cos(a), Y[i] + Rr[i] * Math.sin(a)];
  /* unión en el punto i entre el ángulo a1 (tramo que llega) y a2 (tramo que sale) de un lado.
     El arco va siempre con el ángulo bajando; si así fuera el camino largo, ese es el lado de adentro
     y se pasa por el centro. En un giro de casi 180° decide hacia dónde gira el trazo. */
  const unir = (i, a1, a2, afuera) => {
    let d = ang(a2 - a1);
    if (Math.abs(d) > PI - .05) d = afuera ? -Math.abs(d) : Math.abs(d);
    if (d < -1e-4) c.arc(X[i], Y[i], Rr[i], a1, a1 + d, true);
    else if (d > 1e-4) { c.lineTo(X[i], Y[i]); const q = at(i, a2); c.lineTo(q[0], q[1]); }
  };
  let q = at(0, AL[0]); c.moveTo(q[0], q[1]);
  for (let k = 0; k < m; k++) {          /* un lado, de ida */
    q = at(k + 1, AL[k]); c.lineTo(q[0], q[1]);
    if (k < m - 1) unir(k + 1, AL[k], AL[k + 1], ang(TH[k + 1] - TH[k]) < 0);
  }
  c.arc(X[m], Y[m], Rr[m], AL[m - 1], AR[m - 1], true);   /* punta redonda del final */
  for (let k = m - 1; k >= 0; k--) {     /* el otro lado, de vuelta */
    q = at(k, AR[k]); c.lineTo(q[0], q[1]);
    if (k > 0) unir(k, AR[k], AR[k - 1], ang(TH[k] - TH[k - 1]) > 0);
  }
  c.arc(X[0], Y[0], Rr[0], AR[0], AL[0], true);           /* punta redonda del principio */
  c.closePath();
}

/* ---------- Bézier cúbica: c = [x0, y0, x1, y1, x2, y2, x3, y3] ---------- */
function bzAt(c, t, o) {
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, d = 3 * u * t * t, e = t * t * t;
  o[0] = a * c[0] + b * c[2] + d * c[4] + e * c[6]; o[1] = a * c[1] + b * c[3] + d * c[5] + e * c[7];
  return o;
}
function bzD(c, t, o) {
  const u = 1 - t, a = u * u, b = 2 * u * t, d = t * t;
  o[0] = a * (c[2] - c[0]) + b * (c[4] - c[2]) + d * (c[6] - c[4]);
  o[1] = a * (c[3] - c[1]) + b * (c[5] - c[3]) + d * (c[7] - c[5]);
  return o;
}
/* Cómo va el trazo en el punto i: se ajusta una parábola (mínimos cuadrados, con más peso cerca de
   i) a los puntos que están a menos de «w» de recorrido, antes y/o después. Devuelve la dirección
   [tx, ty] y el punto de la parábola en i [px, py]: así los escalones de un píxel no tuercen la
   dirección ni dejan un bache donde se unen dos curvas, y una curva cerrada no se aplana. */
function local(X, Y, Wt, i, n, w, side) {
  /* la ventana mide al menos «w» de recorrido y crece (hasta 5w) hasta juntar puntos precisos
     suficientes: en una tirada larga de píxeles casi todos cuentan poco */
  const WMIN = 3, wmax = 5 * w;
  let jb = i, jf = i, L = 0, sw = 0, Lb = 0, Lf = 0;
  if (side <= 0) { while (jb > 0 && (L < w || sw < WMIN) && L < wmax) { L += hyp(X[jb] - X[jb - 1], Y[jb] - Y[jb - 1]); jb--; sw += Wt[jb]; } Lb = L; }
  L = 0; sw = 0;
  if (side >= 0) { while (jf < n - 1 && (L < w || sw < WMIN) && L < wmax) { L += hyp(X[jf + 1] - X[jf], Y[jf + 1] - Y[jf]); jf++; sw += Wt[jf]; } Lf = L; }
  const x0 = X[i], y0 = Y[i];
  if (jf === jb) return [NaN, NaN, x0, y0];
  const W = Math.max(w, Lb, Lf, 1e-6) * 1.15;
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, bx0 = 0, bx1 = 0, bx2 = 0, by0 = 0, by1 = 0, by2 = 0, m = 0;
  for (let j = jb, t = 0; j <= jf; j++) {
    if (j === jb) { t = 0; for (let q = i; q > jb; q--) t -= hyp(X[q] - X[q - 1], Y[q] - Y[q - 1]); }
    else t += hyp(X[j] - X[j - 1], Y[j] - Y[j - 1]);
    const u = t / W, k = u >= 1 || u <= -1 ? 0 : (1 - u * u) * (1 - u * u) * Wt[j];
    if (!k) continue;
    const x = X[j] - x0, y = Y[j] - y0, t2 = t * t;
    s0 += k; s1 += k * t; s2 += k * t2; s3 += k * t2 * t; s4 += k * t2 * t2;
    bx0 += k * x; bx1 += k * t * x; bx2 += k * t2 * x; by0 += k * y; by1 += k * t * y; by2 += k * t2 * y; m++;
  }
  let dx = NaN, dy = NaN, px = 0, py = 0;
  if (m >= 4) {
    /* x(t) = a + b t + c t²: a y b por la regla de Cramer */
    const det = s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s3 * s2) + s2 * (s1 * s3 - s2 * s2);
    if (Math.abs(det) > 1e-12 * (s0 * s2 * s4 + 1e-30)) {
      const ca = (b0, b1, b2) => (b0 * (s2 * s4 - s3 * s3) - s1 * (b1 * s4 - s3 * b2) + s2 * (b1 * s3 - s2 * b2)) / det;
      const cb = (b0, b1, b2) => (s0 * (b1 * s4 - s3 * b2) - b0 * (s1 * s4 - s3 * s2) + s2 * (s1 * b2 - b1 * s2)) / det;
      dx = cb(bx0, bx1, bx2); dy = cb(by0, by1, by2); px = ca(bx0, bx1, bx2); py = ca(by0, by1, by2);
    }
  }
  if (!(hyp(dx, dy) > 1e-9) && m >= 2) {   /* pocos puntos: una recta */
    const det = s0 * s2 - s1 * s1;
    if (Math.abs(det) > 1e-12) { dx = (s0 * bx1 - s1 * bx0) / det; dy = (s0 * by1 - s1 * by0) / det; px = (s2 * bx0 - s1 * bx1) / det; py = (s2 * by0 - s1 * by1) / det; }
  }
  if (!(hyp(dx, dy) > 1e-9)) { dx = X[jf] - X[jb]; dy = Y[jf] - Y[jb]; px = py = 0; }
  /* el punto suavizado no se va lejos del original (por si la parábola sale rara) */
  if (!(hyp(px, py) < w * .5)) px = py = 0;
  const l = hyp(dx, dy);
  return l < 1e-9 ? [NaN, NaN, x0, y0] : [dx / l, dy / l, x0 + px, y0 + py];
}
/* ¿La posición llega en escalones (píxeles enteros o medios)? Devuelve el tamaño del escalón en
   unidades de la hoja, o 0. Es la misma prueba de la tinta 1.2.2, pero mide en px de la pantalla:
   «z» son los px por unidad de la hoja con que se escribió (con zoom, un píxel es más chico en la hoja). */
export function escalon(X, Y, n, z = 1) {
  const D = [];
  for (let i = 1; i < n; i++) {
    const dx = Math.abs(X[i] - X[i - 1]) * z, dy = Math.abs(Y[i] - Y[i - 1]) * z;
    if (dx > .05) D.push(dx);
    if (dy > .05) D.push(dy);
  }
  const nd = D.length; if (nd < 12) return 0;
  D.sort((a, b) => a - b);
  let q = D[nd * .05 | 0], sq = 0, nq = 0;
  for (let i = 0; i < nd && D[i] <= q + .12; i++) if (D[i] >= q - .12) { sq += D[i]; nq++; }
  q = sq / nq;
  if (q < .3) return 0;
  let ok = 0, tot = 0;
  for (let i = 0; i < nd; i++) { const v = D[i], m = Math.round(v / q); if (m > 8) break; tot++; if (m >= 1 && Math.abs(v - m * q) <= .1 + .02 * m) ok++; }
  return tot >= 12 && ok >= tot * .85 ? q / z : 0;
}
/* dirección de la cuerda hasta el punto que está a «w» de recorrido (para reconocer esquinas: con
   escalones de un píxel, a 3 px de distancia la cuerda ya no se tuerce más de ~13°) */
function chordAt(X, Y, i, n, w, side) {
  let j = i, L = 0;
  if (side < 0) while (j > 0 && L < w) { L += hyp(X[j] - X[j - 1], Y[j] - Y[j - 1]); j--; }
  else while (j < n - 1 && L < w) { L += hyp(X[j + 1] - X[j], Y[j + 1] - Y[j]); j++; }
  const dx = side < 0 ? X[i] - X[j] : X[j] - X[i], dy = side < 0 ? Y[i] - Y[j] : Y[j] - Y[i], l = hyp(dx, dy);
  return l < 1e-9 ? null : [dx / l, dy / l];
}
function arcLen(X, Y, a, b) { let L = 0; for (let i = a + 1; i <= b; i++) L += hyp(X[i] - X[i - 1], Y[i] - Y[i - 1]); return L; }

/* Ajusta UNA cúbica a los puntos a..b (Schneider, «An Algorithm for Automatically Fitting
   Digitized Curves», 1990). En cada punta la dirección puede venir dada (T = [tx, ty], para que la
   curva siga sin quiebre desde la anterior) o quedar libre (T = null: inicio y fin del trazo, y
   esquinas). Mínimos cuadrados para los brazos y corrección de Newton de dónde cae cada punto.
   (Va en funciones chicas y sin arreglos en los ciclos: así Safari lo compila bien y es rápido.) */
function sums(X, Y, U, Wt, a, b, c, S) {
  const x0 = c[0], y0 = c[1], x3 = c[6], y3 = c[7];
  let s11 = 0, s12 = 0, s22 = 0, b1x = 0, b1y = 0, b2x = 0, b2y = 0;
  for (let i = a; i <= b; i++) {
    const t = U[i], u = 1 - t, B0 = u * u * u, B1 = 3 * u * u * t, B2 = 3 * u * t * t, B3 = t * t * t, w = Wt[i];
    const ex = X[i] - B0 * x0 - B3 * x3, ey = Y[i] - B0 * y0 - B3 * y3, wB1 = w * B1, wB2 = w * B2;
    s11 += wB1 * B1; s12 += wB1 * B2; s22 += wB2 * B2; b1x += wB1 * ex; b1y += wB1 * ey; b2x += wB2 * ex; b2y += wB2 * ey;
  }
  S[0] = s11; S[1] = s12; S[2] = s22; S[3] = b1x; S[4] = b1y; S[5] = b2x; S[6] = b2y;
}
/* los brazos que mejor ajustan, según qué puntas tienen dirección fija; false si salen absurdos */
function handles(S, c, T1, T2, ch, tot) {
  const x0 = c[0], y0 = c[1], x3 = c[6], y3 = c[7], s11 = S[0], s12 = S[1], s22 = S[2];
  const rid = 1e-9 * (s11 + s22) + 1e-15;
  if (T1 && T2) {
    const r1x = S[3] - s11 * x0 - s12 * x3, r1y = S[4] - s11 * y0 - s12 * y3, r2x = S[5] - s12 * x0 - s22 * x3, r2y = S[6] - s12 * y0 - s22 * y3;
    const d = T1[0] * T2[0] + T1[1] * T2[1], a11 = s11 + rid, a12 = -s12 * d, a22 = s22 + rid;
    const r1 = T1[0] * r1x + T1[1] * r1y, r2 = -(T2[0] * r2x + T2[1] * r2y), det = a11 * a22 - a12 * a12;
    if (!(Math.abs(det) > 1e-14)) return false;
    const al1 = (r1 * a22 - a12 * r2) / det, al2 = (a11 * r2 - a12 * r1) / det;
    if (!(al1 > 1e-6 * ch && al2 > 1e-6 * ch && al1 < 1.5 * tot && al2 < 1.5 * tot)) return false;
    c[2] = x0 + T1[0] * al1; c[3] = y0 + T1[1] * al1; c[4] = x3 - T2[0] * al2; c[5] = y3 - T2[1] * al2;
  } else if (T1) {
    const r1x = S[3] - s11 * x0, r1y = S[4] - s11 * y0, r2x = S[5] - s12 * x0, r2y = S[6] - s12 * y0;
    const den = s11 + rid - s12 * s12 / (s22 + rid);
    if (!(Math.abs(den) > 1e-14)) return false;
    const al1 = (T1[0] * r1x + T1[1] * r1y - s12 * (T1[0] * r2x + T1[1] * r2y) / (s22 + rid)) / den;
    if (!(al1 > 1e-6 * ch && al1 < 1.5 * tot)) return false;
    c[2] = x0 + T1[0] * al1; c[3] = y0 + T1[1] * al1;
    c[4] = (r2x - al1 * s12 * T1[0]) / (s22 + rid); c[5] = (r2y - al1 * s12 * T1[1]) / (s22 + rid);
    if (!(hyp(c[4] - x3, c[5] - y3) < 1.5 * tot)) return false;
  } else if (T2) {
    const r1x = S[3] - s12 * x3, r1y = S[4] - s12 * y3, r2x = S[5] - s22 * x3, r2y = S[6] - s22 * y3;
    const den = s22 + rid - s12 * s12 / (s11 + rid);
    if (!(Math.abs(den) > 1e-14)) return false;
    const al2 = (-(T2[0] * r2x + T2[1] * r2y) + s12 * (T2[0] * r1x + T2[1] * r1y) / (s11 + rid)) / den;
    if (!(al2 > 1e-6 * ch && al2 < 1.5 * tot)) return false;
    c[4] = x3 - T2[0] * al2; c[5] = y3 - T2[1] * al2;
    c[2] = (r1x + al2 * s12 * T2[0]) / (s11 + rid); c[3] = (r1y + al2 * s12 * T2[1]) / (s11 + rid);
    if (!(hyp(c[2] - x0, c[3] - y0) < 1.5 * tot)) return false;
  } else {
    const a11 = s11 + rid, a22 = s22 + rid, det = a11 * a22 - s12 * s12;
    if (!(Math.abs(det) > 1e-14)) return false;
    c[2] = (a22 * S[3] - s12 * S[5]) / det; c[3] = (a22 * S[4] - s12 * S[6]) / det;
    c[4] = (a11 * S[5] - s12 * S[3]) / det; c[5] = (a11 * S[6] - s12 * S[4]) / det;
    if (!(hyp(c[2] - x0, c[3] - y0) < 1.5 * tot && hyp(c[4] - x3, c[5] - y3) < 1.5 * tot)) return false;
  }
  /* brazos que se cruzan: la curva haría un rulo que no está en los puntos */
  return ((c[2] - x0) + (x3 - c[4])) * (x3 - x0) + ((c[3] - y0) + (y3 - c[5])) * (y3 - y0) <= ch * ch * 1.0001 + 1e-9;
}
/* Newton: el punto de la curva más cercano a cada punto del Pencil */
function newton(X, Y, U, a, b, c) {
  const x0 = c[0], y0 = c[1], p1x = c[2], p1y = c[3], p2x = c[4], p2y = c[5], x3 = c[6], y3 = c[7];
  for (let i = a + 1; i < b; i++) {
    const t = U[i], u = 1 - t, B0 = u * u * u, B1 = 3 * u * u * t, B2 = 3 * u * t * t, B3 = t * t * t;
    const qx = B0 * x0 + B1 * p1x + B2 * p2x + B3 * x3 - X[i], qy = B0 * y0 + B1 * p1y + B2 * p2y + B3 * y3 - Y[i];
    const q1x = 3 * (u * u * (p1x - x0) + 2 * u * t * (p2x - p1x) + t * t * (x3 - p2x)), q1y = 3 * (u * u * (p1y - y0) + 2 * u * t * (p2y - p1y) + t * t * (y3 - p2y));
    const q2x = 6 * (u * (p2x - 2 * p1x + x0) + t * (x3 - 2 * p2x + p1x)), q2y = 6 * (u * (p2y - 2 * p1y + y0) + t * (y3 - 2 * p2y + p1y));
    const den = q1x * q1x + q1y * q1y + qx * q2x + qy * q2y;
    if (Math.abs(den) > 1e-12) { const nt = t - (qx * q1x + qy * q1y) / den; U[i] = nt < 0 ? 0 : nt > 1 ? 1 : nt; }
  }
}
/* el punto que más se aleja de la curva (en proporción a lo que a él se le permite): S[7] = esa
   distancia ya dividida; devuelve su índice */
function worst(X, Y, U, Ft, a, b, c, S) {
  const x0 = c[0], y0 = c[1], p1x = c[2], p1y = c[3], p2x = c[4], p2y = c[5], x3 = c[6], y3 = c[7];
  let e2 = 0, mi = a;
  for (let i = a + 1; i < b; i++) {
    const t = U[i], u = 1 - t, B0 = u * u * u, B1 = 3 * u * u * t, B2 = 3 * u * t * t, B3 = t * t * t;
    const dx = B0 * x0 + B1 * p1x + B2 * p2x + B3 * x3 - X[i], dy = B0 * y0 + B1 * p1y + B2 * p2y + B3 * y3 - Y[i], f = Ft[i], d = (dx * dx + dy * dy) / (f * f);
    if (d > e2) { e2 = d; mi = i; }
  }
  S[7] = Math.sqrt(e2);
  return mi;
}
function fitSeg(X, Y, U, Wt, Ft, a, b, T1, T2, A0, A3) {
  const x0 = A0 ? A0[0] : X[a], y0 = A0 ? A0[1] : Y[a], x3 = A3 ? A3[0] : X[b], y3 = A3 ? A3[1] : Y[b], c = new Float64Array(8), S = new Float64Array(8);
  c[0] = x0; c[1] = y0; c[6] = x3; c[7] = y3;
  let tot = 0; U[a] = 0;
  for (let i = a + 1; i <= b; i++) { const dx = (i === b ? x3 : X[i]) - (i === a + 1 ? x0 : X[i - 1]), dy = (i === b ? y3 : Y[i]) - (i === a + 1 ? y0 : Y[i - 1]); tot += Math.sqrt(dx * dx + dy * dy); U[i] = tot; }
  const ch = hyp(x3 - x0, y3 - y0), cx = ch > 1e-9 ? (x3 - x0) / ch : 1, cy = ch > 1e-9 ? (y3 - y0) / ch : 0;
  const d1x = T1 ? T1[0] : cx, d1y = T1 ? T1[1] : cy, d2x = T2 ? T2[0] : cx, d2y = T2 ? T2[1] : cy, h = Math.max(ch, tot * .5) / 3;
  c[2] = x0 + d1x * h; c[3] = y0 + d1y * h; c[4] = x3 - d2x * h; c[5] = y3 - d2y * h;
  if (tot < 1e-9 || b - a < 2) return { c, err: 0, mi: a };
  for (let i = a + 1; i < b; i++) U[i] /= tot;
  U[b] = 1;
  for (let it = 0; it < 5; it++) {
    sums(X, Y, U, Wt, a, b, c, S);
    if (!handles(S, c, T1, T2, ch, tot)) { c[2] = x0 + d1x * h; c[3] = y0 + d1y * h; c[4] = x3 - d2x * h; c[5] = y3 - d2y * h; }
    if (it < 4) newton(X, Y, U, a, b, c);
  }
  const mi = worst(X, Y, U, Ft, a, b, c, S);
  return { c, err: S[7], mi };
}
function mkSeg(f, U, a, b) {
  const u = new Float64Array(b - a + 1);
  for (let i = a, m = 0; i <= b; i++) { const v = U[i]; u[i - a] = v > m ? (m = v) : m; }
  u[0] = 0; u[u.length - 1] = 1;
  return { c: f.c, a, b, u };
}
/* en el punto m: dirección con que llega la curva, con que sale (la misma; en una esquina, libres)
   y por dónde pasa (en una curva, el punto suavizado; en una esquina, el del Pencil) */
function joint(F, m, n) {
  const X = F.X, Y = F.Y, tb = chordAt(X, Y, m, n, F.o.wc, -1), tf = chordAt(X, Y, m, n, F.o.wc, 1);
  if (tb && tf && tb[0] * tf[0] + tb[1] * tf[1] < COS_CORNER) return [null, null, null];
  const g = local(X, Y, F.W, m, n, F.wc, 0);
  return g[0] === g[0] ? [[g[0], g[1]], [g[0], g[1]], [g[2], g[3]]] : [null, null, null];
}
/* dónde partir los puntos a..b: cerca del que más se aleja, en un punto preciso (no en medio de una
   tirada de píxeles) y sin dejar pedazos de menos de «minL» de recorrido. -1: no conviene partir */
function corte(F, a, b, mi) {
  const X = F.X, Y = F.Y, Wt = F.W, minL = F.o.wc * .35;
  let lo = a + 1, hi = b - 1, L = 0;
  for (let i = a + 1; i <= b && L < minL; i++) { L += hyp(X[i] - X[i - 1], Y[i] - Y[i - 1]); lo = Math.max(lo, i); }
  L = 0;
  for (let i = b - 1; i >= a && L < minL; i--) { L += hyp(X[i + 1] - X[i], Y[i + 1] - Y[i]); hi = Math.min(hi, i); }
  if (lo > hi) return b - a >= 2 ? Math.min(b - 1, Math.max(a + 1, mi)) : -1;
  let m = Math.min(hi, Math.max(lo, mi));
  if (Wt[m] < 1) for (let d = 1; d < 40; d++) {
    if (m - d >= lo && Wt[m - d] >= 1) { m -= d; break; }
    if (m + d <= hi && Wt[m + d] >= 1) { m += d; break; }
  }
  return m;
}
/* si una curva no alcanza, se parte donde más se aleja y se ajustan las dos partes */
function fitRec(F, a, b, n, t1, t2, out, depth, A0, A3) {
  const f = fitSeg(F.X, F.Y, F.U, F.W, F.F, a, b, t1, t2, A0, A3);
  const m = f.err <= F.tol || b - a < 2 || depth > 14 ? -1 : corte(F, a, b, f.mi);
  if (m < 0) { out.push(mkSeg(f, F.U, a, b)); return; }
  const [ti, to, pm] = joint(F, m, n);
  fitRec(F, a, m, n, t1, ti, out, depth + 1, A0, pm);
  fitRec(F, m, b, n, to, t2, out, depth + 1, pm, A3);
}

/* El recorrido de un trazo, ajustado a medida que llegan los puntos (unidades de la hoja).
   o.tol: cuánto se puede alejar la curva de los puntos del Pencil si llegan con decimales;
   o.gk: si llegan en escalones, la tolerancia sube a gk × escalón;
   o.wc: la ventana mínima para medir la dirección; o.q: escalón ya conocido (de trazos anteriores);
   o.z: los px de la pantalla por unidad de la hoja con que se escribe. tol y wc vienen ya divididos
   por z: con zoom la mano se mueve igual sobre el vidrio pero recorre menos hoja, y la curva debe
   seguirla igual de cerca.
   Una curva se fija cuando ya no le caben los puntos nuevos y hay recorrido de sobra después del
   corte para saber con qué dirección seguir: desde ahí no se mueve más.

   Escalones: si la posición llega redondeada a píxeles, los puntos de una «tirada» (varios seguidos
   en la misma fila de píxeles) solo dicen que la línea pasa por esa fila, no a qué altura. Lo que sí
   es preciso es el salto de una fila a la siguiente: ahí la línea cruza el borde del píxel. Por eso
   en vez de los puntos de las tiradas se usan los puntos medios de los saltos, y la curva sale lisa
   aunque el Pencil llegue en escalones. */
export class Recorrido {
  constructor(o) {
    this.o = o; this.X = []; this.Y = []; this.P = []; this.U = []; this.W = []; this.F = []; this.segs = []; this.k = 0; this.t = null; this.a0 = null;
    this.rX = []; this.rY = []; this.rP = []; this.ri = 0;
    this.vis = []; this.rep = 0;
    this.q = 0; this._tol(o.q || 0);
  }
  /* el escalón (unidades de la hoja) que se midió a mitad del trazo, si aún no tenía */
  setQ(q) { if (q > 0 && !this.q) this._tol(q); }
  _tol(q) {
    const o = this.o; this.q = q;
    this.tol = Math.max(o.tol, q ? o.gk * q : 0);
    this.wc = Math.max(o.wc, 4 * this.tol);
    this.ri = Math.max(0, this.rX.length - 1);   /* desde aquí, los saltos se miran uno por uno */
  }
  add(x, y, p) {
    const rX = this.rX, rY = this.rY, rP = this.rP, n = rX.length;
    /* Safari a veces vuelve a entregar muestras que ya habían llegado (error 316105 de WebKit): la
       tinta retrocedería y haría un rulito. Una muestra idéntica (posición y presión) a una de las
       últimas 12 no se vuelve a usar. */
    const G = this.vis;
    for (let j = G.length - 3; j >= 0; j -= 3) if (G[j] === x && G[j + 1] === y && G[j + 2] === p) { this.rep++; return; }
    G.push(x, y, p); if (G.length > 36) G.splice(0, 3);
    if (n && x === rX[n - 1] && y === rY[n - 1]) { if (p > rP[n - 1]) rP[n - 1] = p; return; }
    rX.push(x); rY.push(y); rP.push(p);
    /* a los 16, 40 y 100 puntos se mira si la posición llega en escalones */
    if (!this.q && this.o.auto !== false && (n + 1 === 16 || n + 1 === 40 || n + 1 === 100)) { const q = escalon(rX, rY, n + 1, this.o.z || 1); if (q) this._tol(q); }
    if (!this.q) { this._put(x, y, p, 1, 1); return; }
    if (n === 0) this._put(x, y, p, 1, IMPRECISO);
    /* con escalones: cada salto se decide cuando ya se conoce el siguiente */
    while (this.ri + 2 < rX.length) this._salto(this.ri++);
  }
  _mv(i) { const q = this.q; return [Math.round((this.rX[i + 1] - this.rX[i]) / q), Math.round((this.rY[i + 1] - this.rY[i]) / q)]; }
  _salto(i) {
    const [mx, my] = this._mv(i), rX = this.rX, rY = this.rY, rP = this.rP;
    if (!mx && !my) return;
    if (Math.abs(mx) <= 1 && Math.abs(my) <= 1) {
      /* un paso de un píxel: si sigue o viene de otro igual, es parte de una tirada (la línea va por
         esa fila, a una altura que no se sabe): cuenta poco y se le permite más. Si no, es el salto
         entre dos filas: ahí la línea cruza el borde del píxel, y eso es preciso. */
      const a = i > 0 ? this._mv(i - 1) : null, b = this._mv(i + 1);
      const tirada = !(mx && my) && ((a && a[0] === mx && a[1] === my) || (b[0] === mx && b[1] === my));
      this._put((rX[i] + rX[i + 1]) / 2, (rY[i] + rY[i + 1]) / 2, (rP[i] + rP[i + 1]) / 2, tirada ? .1 : 1, tirada ? TIRADA : 1);
    } else {   /* un salto largo (Pencil rápido): valen los puntos mismos, redondeados */
      this._put(rX[i], rY[i], rP[i], 1, IMPRECISO); this._put(rX[i + 1], rY[i + 1], rP[i + 1], 1, IMPRECISO);
    }
  }
  _put(x, y, p, w, f) {
    const n = this.X.length;
    if (n && Math.abs(x - this.X[n - 1]) < 1e-9 && Math.abs(y - this.Y[n - 1]) < 1e-9) return;
    this.X.push(x); this.Y.push(y); this.P.push(p); this.U.push(0); this.W.push(w); this.F.push(f);
    this._step();
  }
  _step() {
    const X = this.X, Y = this.Y, n = X.length, k = this.k;
    if (n - 1 - k < 3) return;
    const t1 = this.t, f = fitSeg(X, Y, this.U, this.W, this.F, k, n - 1, t1, null, this.a0, null);
    if (f.err <= this.tol) return;
    const m = corte(this, k, n - 1, f.mi);
    if (m < 0 || arcLen(X, Y, m, n - 1) < this.wc * 1.05) return;   /* falta ver hacia dónde sigue */
    const [ti, to, pm] = joint(this, m, n), out = [];
    fitRec(this, k, m, n, t1, ti, out, 0, this.a0, pm);
    for (const s of out) this.segs.push(s);
    this.k = m; this.t = to; this.a0 = pm;
  }
  /* curvas para dibujar ahora: las fijas + el final hasta la punta (con el pedacito predicho) */
  curvas(pred) {
    const X = this.X, Y = this.Y, P = this.P, n = X.length;
    let m = 0;
    const tmp = (x, y, p) => { const l = X.length - 1; if (l >= 0 && x === X[l] && y === Y[l]) return; X.push(x); Y.push(y); P.push(p); this.U.push(0); this.W.push(1); this.F.push(this.q ? IMPRECISO : 1); m++; };
    const rn = this.rX.length;
    if (this.q && rn) tmp(this.rX[rn - 1], this.rY[rn - 1], this.rP[rn - 1]);   /* la punta, que aún no se decidía */
    if (pred) for (const q of pred) tmp(q[0], q[1], q[2]);
    const N = n + m, out = this.segs.slice();
    if (N - 1 - this.k >= 1) fitRec(this, this.k, N - 1, N, this.t, null, out, 0, this.a0, null);
    const Ps = smoothP(X, Y, P, 1.5 / (this.o.z || 1));
    const r = { segs: out, Ps, x: X[0], y: Y[0], p: P[0], n: N };
    if (m) { X.length = n; Y.length = n; P.length = n; this.U.length = n; this.W.length = n; this.F.length = n; }
    return r;
  }
}
/* la presión, suavizada a lo largo del trazo */
export function smoothP(X, Y, P, r) {
  const n = P.length, L = new Float64Array(n), out = new Float32Array(n);
  for (let i = 1; i < n; i++) L[i] = L[i - 1] + hyp(X[i] - X[i - 1], Y[i] - Y[i - 1]);
  for (let i = 0, a = 0, b = 0; i < n; i++) {
    while (L[a] < L[i] - r) a++;
    if (b < i) b = i;
    while (b + 1 < n && L[b + 1] <= L[i] + r) b++;
    let s = 0, w = 0;
    for (let j = a; j <= b; j++) { const u = (L[j] - L[i]) / r, k = 1 - u * u; s += P[j] * k; w += k; }
    out[i] = w > 0 ? s / w : P[i];
  }
  return out;
}

/* ---------- de curvas a puntos muy juntos (más juntos donde la curva se dobla) ---------- */
export function muestras(R, k) {
  const flat = .08 / k, maxL = 4 / k;
  const X = [], Y = [], Pr = [], TX = [], TY = [];
  const o = [0, 0], d = [0, 0];
  let ltx = 1, lty = 0;
  const emit = (g, t) => {
    bzAt(g.c, t, o); bzD(g.c, t, d);
    let l = hyp(d[0], d[1]);
    if (l < 1e-9) { d[0] = g.c[6] - g.c[0]; d[1] = g.c[7] - g.c[1]; l = hyp(d[0], d[1]); }
    if (l > 1e-9) { ltx = d[0] / l; lty = d[1] / l; }
    /* presión del punto del Pencil que cae en ese lugar de la curva */
    const u = g.u; let lo = 0, hi = u.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (u[mid] <= t) lo = mid; else hi = mid; }
    const f = u[hi] > u[lo] ? (t - u[lo]) / (u[hi] - u[lo]) : 0, i = g.a + lo;
    const p = R.Ps[i] + ((R.Ps[Math.min(i + 1, R.Ps.length - 1)]) - R.Ps[i]) * Math.max(0, Math.min(1, f));
    X.push(o[0]); Y.push(o[1]); Pr.push(p); TX.push(ltx); TY.push(lty);
  };
  const st = [];
  R.segs.forEach((g, si) => {
    if (si === 0) emit(g, 0);
    st.push(g.c, 0, 1);
    while (st.length) {
      const t1 = st.pop(), t0 = st.pop(), c = st.pop();
      const dx = c[6] - c[0], dy = c[7] - c[1], L = hyp(dx, dy);
      let e;
      if (L < 1e-9) e = Math.max(hyp(c[2] - c[0], c[3] - c[1]), hyp(c[4] - c[0], c[5] - c[1]));
      else e = Math.max(Math.abs((c[2] - c[0]) * dy - (c[3] - c[1]) * dx), Math.abs((c[4] - c[0]) * dy - (c[5] - c[1]) * dx)) / L;
      const len = hyp(c[2] - c[0], c[3] - c[1]) + hyp(c[4] - c[2], c[5] - c[3]) + hyp(c[6] - c[4], c[7] - c[5]);
      if ((e <= flat && len <= maxL) || t1 - t0 < 1e-4) { emit(g, t1); continue; }
      /* de Casteljau: se parte en dos */
      const ax = (c[0] + c[2]) / 2, ay = (c[1] + c[3]) / 2, bx = (c[2] + c[4]) / 2, by = (c[3] + c[5]) / 2, cx = (c[4] + c[6]) / 2, cy = (c[5] + c[7]) / 2;
      const ex = (ax + bx) / 2, ey = (ay + by) / 2, fx = (bx + cx) / 2, fy = (by + cy) / 2, mx = (ex + fx) / 2, my = (ey + fy) / 2, tm = (t0 + t1) / 2;
      st.push(new Float64Array([mx, my, fx, fy, cx, cy, c[6], c[7]]), tm, t1);
      st.push(new Float64Array([c[0], c[1], ax, ay, ex, ey, mx, my]), t0, tm);
    }
  });
  return { X, Y, P: Pr, TX, TY };
}
