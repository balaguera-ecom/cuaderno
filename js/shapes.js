/* Formas perfectas: al dejar el lápiz quieto al final de un trazo, se vuelve línea, flecha,
   óvalo, triángulo o rectángulo. Solo con trazos grandes y una pausa clara, para no tocar la letra. */

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  if (!L) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
export function simplify(P, tol) {
  if (P.length < 3) return P.slice();
  const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1;
  const st = [[0, P.length - 1]];
  while (st.length) {
    const [i, j] = st.pop(); let md = 0, mi = -1;
    for (let k = i + 1; k < j; k++) { const d = segDist(P[k], P[i], P[j]); if (d > md) { md = d; mi = k; } }
    if (md > tol && mi > 0) { keep[mi] = 1; st.push([i, mi], [mi, j]); }
  }
  return P.filter((_, i) => keep[i]);
}
function densify(V, pr, alt, closed) {
  const out = [], n = V.length, m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const a = V[i], b = V[(i + 1) % n], k = Math.max(2, Math.ceil(dist(a, b) / 12));
    for (let j = 0; j < k; j++) { const t = j / k; out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, pr, alt]); }
  }
  const L = closed ? V[0] : V[n - 1]; out.push([L[0], L[1], pr, alt]);
  return out;
}
export function lineP(a, b, pr) {
  const p = []; for (let i = 0; i <= 24; i++) { const t = i / 24; p.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, pr, a[3] ?? 1.4]); }
  return p;
}
const angleAt = (a, b, c) => {
  const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
  const d = Math.hypot(...v1) * Math.hypot(...v2) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / d))) * 180 / Math.PI;
};

export function recognize(P, scale) {
  if (P.length < 6) return null;
  let len = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, ps = 0;
  for (let i = 0; i < P.length; i++) {
    const q = P[i]; if (i) len += dist(q, P[i - 1]);
    x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); ps += q[2];
  }
  const pr = Math.round(ps / P.length * 100) / 100, alt = P[0][3] ?? 1.4;
  const a = P[0], b = P[P.length - 1], gap = dist(a, b), w = x1 - x0, h = y1 - y0;
  if (len * scale < 90) return null;

  /* cerradas */
  if (gap < len * .2 && len * scale > 200 && w * scale > 40 && h * scale > 40) {
    let V = simplify(P, Math.max(w, h) * .09);
    if (V.length > 2 && dist(V[0], V[V.length - 1]) < Math.max(w, h) * .25) V = V.slice(0, -1);
    if (V.length === 3) {
      const angs = [0, 1, 2].map(i => angleAt(V[(i + 2) % 3], V[i], V[(i + 1) % 3]));
      if (Math.min(...angs) > 18) return { p: densify(V, pr, alt, true), name: 'Triángulo' };
    }
    if (V.length === 4) {
      const angs = [0, 1, 2, 3].map(i => angleAt(V[(i + 3) % 4], V[i], V[(i + 1) % 4]));
      if (angs.every(x => Math.abs(x - 90) < 24)) {
        const e = V[1][0] - V[0][0], f = V[1][1] - V[0][1];
        const rot = Math.abs(Math.atan2(f, e) * 180 / Math.PI) % 90;
        if (rot < 12 || rot > 78) V = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
        return { p: densify(V, pr, alt, true), name: 'Rectángulo' };
      }
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = w / 2, ry = h / 2;
    const a0 = Math.atan2((a[1] - cy) / (ry || 1), (a[0] - cx) / (rx || 1)), out = [];
    for (let i = 0; i <= 72; i++) { const t = a0 + i / 72 * Math.PI * 2; out.push([cx + Math.cos(t) * rx, cy + Math.sin(t) * ry, pr, alt]); }
    return { p: out, name: 'Óvalo' };
  }

  /* abiertas */
  if (gap * scale > 100 && gap > len * .75) return { p: lineP(a, b, pr), name: 'Línea recta', line: true };
  /* flecha de un solo trazo: cuerpo largo y una punta corta al final */
  let far = 0, fi = 0;
  for (let i = 0; i < P.length; i++) { const d = dist(P[i], a); if (d > far) { far = d; fi = i; } }
  if (far * scale > 100 && fi > 2 && fi < P.length - 3) {
    let shaft = 0; for (let i = 1; i <= fi; i++) shaft += dist(P[i], P[i - 1]);
    let head = 0, spread = 0; for (let i = fi + 1; i < P.length; i++) { head += dist(P[i], P[i - 1]); spread = Math.max(spread, dist(P[i], P[fi])); }
    const straightish = far > shaft * .82;
    if (straightish && head < shaft * .7 && spread < far * .4 && spread > far * .06) {
      const tip = P[fi], ang = Math.atan2(tip[1] - a[1], tip[0] - a[0]), hl = Math.max(14, Math.min(48, far * .2));
      const l = lineP(a, tip, pr);
      const b1 = [tip[0] - Math.cos(ang - .5) * hl, tip[1] - Math.sin(ang - .5) * hl];
      const b2 = [tip[0] - Math.cos(ang + .5) * hl, tip[1] - Math.sin(ang + .5) * hl];
      return { p: [...l, ...densify([tip, b1], pr, alt, false).slice(1), ...densify([b1, tip, b2], pr, alt, false).slice(1)], name: 'Flecha' };
    }
  }
  return null;
}
