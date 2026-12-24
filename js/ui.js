/* Piezas de interfaz: íconos, avisos, ventanas, menús y un lector de texto sencillo. */

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
export const sleep = ms => new Promise(r => setTimeout(r, ms));

const S = d => `<svg viewBox="0 0 24 24" class="i" aria-hidden="true">${d}</svg>`;
export const I = {
  back: S('<path d="M15 5l-7 7 7 7"/>'),
  left: S('<path d="M14.5 6l-6 6 6 6"/>'),
  right: S('<path d="M9.5 6l6 6-6 6"/>'),
  down: S('<path d="M6 9.5l6 6 6-6"/>'),
  cal: S('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  gear: S('<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8"/>'),
  lock: S('<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 018 0v2.5"/>'),
  undo: S('<path d="M9.5 6.5L5 11l4.5 4.5"/><path d="M5.5 11H15a4.5 4.5 0 010 9h-3"/>'),
  redo: S('<path d="M14.5 6.5L19 11l-4.5 4.5"/><path d="M18.5 11H9a4.5 4.5 0 000 9h3"/>'),
  expand: S('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  shrink: S('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
  more: S('<circle cx="5.5" cy="12" r="1.5" class="f"/><circle cx="12" cy="12" r="1.5" class="f"/><circle cx="18.5" cy="12" r="1.5" class="f"/>'),
  plus: S('<path d="M12 5v14M5 12h14"/>'),
  trash: S('<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>'),
  photo: S('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5L7 19.5"/>'),
  text: S('<path d="M5 6h14M5 10h14M5 14h9M5 18h6"/>'),
  cloud: S('<path d="M7.5 18.5h9.5a4 4 0 00.5-7.97A6 6 0 006.3 9.6a4.5 4.5 0 001.2 8.9z"/>'),
  check: S('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  x: S('<path d="M6 6l12 12M18 6L6 18"/>'),
  share: S('<path d="M12 3.5v11M7.5 8L12 3.5 16.5 8"/><path d="M5.5 12v8h13v-8"/>'),
  book: S('<path d="M5 4.5h11a3 3 0 013 3v13H8a3 3 0 01-3-3z"/><path d="M5 17.5a3 3 0 013-3h11"/>'),
  board: S('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><rect x="6.5" y="7.5" width="5" height="5" rx="1"/><path d="M14 16l2.5-2.5M13.5 9h4"/>'),
  spark: S('<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9z"/>'),
  history: S('<path d="M4 12a8 8 0 102.4-5.7"/><path d="M4 4.5v3.8h3.8M12 8v4.5l3 2"/>'),
  home: S('<path d="M4 11l8-6.5 8 6.5"/><path d="M6.5 9.5v10h11v-10"/>'),
  pdf: S('<path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4M9 13h6M9 16.5h4"/>'),
  move: S('<path d="M4 7.5h11M11.5 4L15 7.5 11.5 11M20 16.5H9M12.5 13L9 16.5l3.5 3.5"/>'),
  copy: S('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0014.5 4h-9A1.5 1.5 0 004 5.5v9A1.5 1.5 0 005.5 16H8"/>'),
  paper: S('<rect x="5" y="3.5" width="14" height="17" rx="1.5"/><path d="M8 8h8M8 11.5h8M8 15h5"/>'),
  edit: S('<path d="M4.5 19.5l1-4L16 5l3 3L8.5 18.5z"/><path d="M13.5 7.5l3 3"/>'),
  finger: S('<path d="M9 12V5.5a1.5 1.5 0 013 0V11l5.2 1.2a2 2 0 011.5 2.3l-.9 4.5H10l-3.6-4a1.6 1.6 0 012.3-2.2z"/>'),
  zones: S('<rect x="3.5" y="5" width="8" height="6" rx="1.5"/><rect x="12.5" y="13" width="8" height="6" rx="1.5"/><path d="M3.5 15h5M3.5 18.5h5M15 6h5M15 9.5h5"/>'),
  fit: S('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="8.5" y="8.5" width="7" height="7" rx="1"/>'),
  star: S('<path d="M12 4l2.4 5 5.3.6-4 3.6 1.1 5.3L12 15.8l-4.8 2.7 1.1-5.3-4-3.6 5.3-.6z"/>'),
  search: S('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>'),
  key: S('<circle cx="8" cy="12" r="3.5"/><path d="M11.5 12H20M17 12v3M20 12v2.5"/>'),
  huella: S('<path d="M5 15.5V12a7 7 0 0112.6-4.2"/><path d="M19 12v1.2c0 2.3-.5 4.5-1.4 6.5"/><path d="M8.6 18.8c.4-1.2.6-2.5.6-3.8v-3a2.8 2.8 0 015.6 0v1.6"/><path d="M14.8 16.6c-.2 1.4-.6 2.8-1.2 4"/><path d="M12 12v2.8c0 2-.5 3.9-1.4 5.7"/>'),
  face: S('<path d="M4 8V6a2 2 0 012-2h2M16 4h2a2 2 0 012 2v2M20 16v2a2 2 0 01-2 2h-2M8 20H6a2 2 0 01-2-2v-2"/><path d="M9 9.5v1.5M15 9.5v1.5M12 9.5V13h-1M9.5 15.5a3.5 3.5 0 005 0"/>'),
  download: S('<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19.5h14"/>'),
  upload: S('<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5"/><path d="M5 19.5h14"/>'),
  sync: S('<path d="M19.5 9.5A7.5 7.5 0 006 7.2M4.5 14.5A7.5 7.5 0 0018 16.8"/><path d="M5.5 3.5v4h4M18.5 20.5v-4h-4"/>'),
  /* herramientas: la punta toma el color del lápiz */
  pluma: S('<path d="M8.6 15.4L17.8 6.2a1.9 1.9 0 012.7 2.7l-9.2 9.2"/><path class="tip" d="M8.6 15.4l2.7 2.7-6.8 2.4z"/>'),
  boli: S('<path d="M8 16l10-10a1.6 1.6 0 012.3 2.3L10.3 18.3"/><path class="tip" d="M8 16l2.3 2.3-5.6 1.6z"/>'),
  lapiz: S('<path d="M7.6 14.6L16.5 5.7l3.3 3.3-8.9 8.9M14.8 7.4l3.3 3.3"/><path class="tip" d="M7.6 14.6l3.3 3.3-6.4 2.2z"/>'),
  marcador: S('<path d="M9 12.5l7-7a2 2 0 012.8 0l1.2 1.2a2 2 0 010 2.8l-7 7"/><path class="tip" d="M9 12.5l4 4-2.6 2.6-6-1.2z"/>'),
  pincel: S('<path d="M11.5 12.5L19.2 4.8a1.6 1.6 0 012.2 2.2l-7.7 7.7"/><path class="tip" d="M11.5 12.5l2.2 2.2c-.4 3.6-4.5 6-9.4 5.2 1.6-1.4 1.8-3 2.2-4.4.6-2 2.9-3.4 5-3z"/>'),
  goma: S('<path d="M14.8 4.6l4.6 4.6a1.8 1.8 0 010 2.5L11.6 19.5H7.4l-2.8-2.8a1.8 1.8 0 010-2.5L12.3 4.6a1.8 1.8 0 012.5 0z"/><path d="M8.5 10.5l5 5M11.6 19.5h8"/>'),
  lazo: S('<path d="M7.2 15.8C4.6 14.6 3.5 12.6 4 10.5 4.9 6.6 10 4.4 14.8 5.6c4.2 1.1 6.4 4.3 5.1 7.3-1.1 2.6-4.6 4-8.4 3.6" stroke-dasharray="2.6 2.4"/><circle cx="8.6" cy="17.6" r="1.8"/><path d="M8 19.4c-.4 1-1.2 1.6-2.4 1.7"/>'),
  nota: S('<path class="tipf" d="M5 4.5h14v9.5l-5 5.5H5z"/><path d="M19 14h-5v5.5"/>'),
  flecha: S('<path d="M5 19L18.5 5.5M11 5.5h7.5V13"/>'),
  zona: S('<rect x="3.5" y="7" width="17" height="13" rx="2" stroke-dasharray="3 2.4"/><path d="M3.5 4h7"/>'),
  mano: S('<path d="M8 12.5V6.8a1.4 1.4 0 012.8 0V11M10.8 10.5V5.3a1.4 1.4 0 012.8 0v5.2M13.6 10.5V6.3a1.4 1.4 0 012.8 0V12M16.4 9.8a1.4 1.4 0 012.8 0v4.7a6 6 0 01-6 6h-1.5a6 6 0 01-4.9-2.6L4 14.2a1.5 1.5 0 012.3-1.9L8 14.2"/>'),
  dedo: S('<path d="M9.4 13.2V4.9a1.45 1.45 0 012.9 0v6.6M12.3 10.9a1.45 1.45 0 012.9 0v1.3M15.2 11.7a1.45 1.45 0 012.9 0v3.1a6 6 0 01-6 6h-1.2a6 6 0 01-4.9-2.6L3.9 15.3a1.5 1.5 0 012.3-1.9l3.2 2.9"/><path d="M14.6 6.1c.9-1.3 1.8-1.3 2.4 0s1.5 1.3 2.4 0"/>')
};

/* cómo se abre este aparato con el cuerpo. La web no lo dice: se deduce del tamaño de la pantalla.
   iPad Pro con Face ID: 834×1194, 834×1210 y 1032×1376; 1024×1366 lo comparten modelos con huella y con cara. */
export function bio() {
  const w = Math.min(screen.width, screen.height), h = Math.max(screen.width, screen.height), ua = navigator.userAgent;
  let n = 'Touch ID';
  if (/iPhone|iPod/.test(ua)) n = (w === 375 && h === 667) || (w === 414 && h === 736) || w === 320 ? 'Touch ID' : 'Face ID';
  else if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) {
    const k = w + 'x' + h;
    n = ['834x1194', '834x1210', '1032x1376'].includes(k) ? 'Face ID' : k === '1024x1366' ? 'Touch ID o Face ID' : 'Touch ID';
  }
  return { name: n, icon: n === 'Face ID' ? I.face : I.huella, sub: n === 'Face ID' ? 'Con tu cara' : n === 'Touch ID' ? 'Con tu huella' : 'Con tu huella o tu cara' };
}

/* ---- avisos cortos ---- */
let toastEl = null, toastT = 0;
export function toast(msg, opt = {}) {
  if (!toastEl) { toastEl = el('<div class="toast" role="status" aria-live="polite"></div>'); document.body.appendChild(toastEl); }
  toastEl.innerHTML = `<span>${esc(msg)}</span>${opt.action ? `<button type="button">${esc(opt.action)}</button>` : ''}`;
  if (opt.action) toastEl.querySelector('button').onclick = () => { toastEl.classList.remove('on'); opt.onAction && opt.onAction(); };
  toastEl.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), opt.ms || (opt.action ? 5000 : 1700));
}

/* ---- ventanas ---- */
export function modal({ title, body = '', actions = [{ label: 'Listo', value: true, primary: true }], dismiss = true, wide = false, onOpen }) {
  return new Promise(resolve => {
    const box = el(`<div class="modal" role="dialog" aria-modal="true"><div class="mcard${wide ? ' wide' : ''}">
      ${title ? `<h2>${esc(title)}</h2>` : ''}<div class="mbody"></div>
      <div class="mact">${actions.map((a, i) => `<button type="button" data-i="${i}" class="btn${a.primary ? ' pri' : ''}${a.danger ? ' dng' : ''}">${esc(a.label)}</button>`).join('')}</div></div></div>`);
    const bodyEl = box.querySelector('.mbody');
    if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.appendChild(body);
    const close = v => { box.classList.remove('on'); setTimeout(() => box.remove(), 180); document.removeEventListener('keydown', key); resolve(v); };
    const key = e => { if (e.key === 'Escape' && dismiss) close(null); };
    document.addEventListener('keydown', key);
    box.addEventListener('pointerdown', e => { if (e.target === box && dismiss) close(null); });
    box.querySelectorAll('.mact button').forEach(b => b.onclick = async () => {
      const a = actions[+b.dataset.i];
      if (a.check) { const ok = await a.check(bodyEl); if (!ok) return; }
      close(typeof a.value === 'function' ? a.value(bodyEl) : a.value);
    });
    box.close = close;
    document.body.appendChild(box);
    requestAnimationFrame(() => box.classList.add('on'));
    onOpen && onOpen(bodyEl, close);
  });
}
export function ask(title, value = '', opt = {}) {
  return modal({
    title, body: `${opt.text ? `<p>${esc(opt.text)}</p>` : ''}<input class="inp" type="text" value="${esc(value)}" placeholder="${esc(opt.placeholder || '')}" autocomplete="off" autocapitalize="sentences">`,
    actions: [{ label: 'Cancelar', value: null }, { label: opt.ok || 'Guardar', primary: true, value: b => b.querySelector('input').value }],
    onOpen: (b, close) => { const i = b.querySelector('input'); setTimeout(() => { i.focus(); i.select(); }, 60); i.onkeydown = e => { if (e.key === 'Enter') close(i.value); }; }
  });
}
export function confirmBox(title, text, ok = 'Aceptar', danger = false) {
  return modal({ title, body: text ? `<p>${esc(text)}</p>` : '', actions: [{ label: 'Cancelar', value: false }, { label: ok, primary: !danger, danger, value: true }] });
}
export function choose(title, options, opt = {}) {
  return modal({
    title, body: `${opt.text ? `<p>${esc(opt.text)}</p>` : ''}<div class="opts">${options.map((o, i) => `<button type="button" class="opt" data-i="${i}">${o.icon || ''}<span><b>${esc(o.label)}</b>${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span></button>`).join('')}</div>`,
    actions: [{ label: 'Cancelar', value: null }],
    onOpen: (b, close) => b.querySelectorAll('.opt').forEach(x => x.onclick = () => close(options[+x.dataset.i].value))
  });
}

/* ---- menús que salen de un botón ---- */
let openPop = null;
export function closePop() { if (openPop) { openPop.close(); openPop = null; } }
export function popover(anchor, content, opt = {}) {
  closePop();
  const pop = el(`<div class="pop${opt.cls ? ' ' + opt.cls : ''}"></div>`);
  if (typeof content === 'string') pop.innerHTML = content; else pop.appendChild(content);
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  const pw = pop.offsetWidth, ph = pop.offsetHeight;
  let x = opt.align === 'right' ? r.right - pw : opt.align === 'left' ? r.left : r.left + r.width / 2 - pw / 2;
  x = Math.max(8, Math.min(W - pw - 8, x));
  let y = r.bottom + 8; if (y + ph > H - 8) y = Math.max(8, r.top - ph - 8);
  pop.style.left = x + 'px'; pop.style.top = y + 'px';
  requestAnimationFrame(() => pop.classList.add('on'));
  const outside = e => { if (!pop.contains(e.target) && !anchor.contains(e.target)) closePop(); };
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  const handle = { el: pop, close() { document.removeEventListener('pointerdown', outside, true); pop.remove(); opt.onClose && opt.onClose(); } };
  openPop = handle;
  return handle;
}
export function menu(anchor, items, opt = {}) {
  const box = el(`<div class="menu">${items.map((it, i) => it === '-' ? '<hr>' : it.head ? `<div class="mh">${esc(it.head)}</div>` :
    `<button type="button" data-i="${i}" class="${it.danger ? 'dng' : ''}${it.on ? ' on' : ''}"${it.disabled ? ' disabled' : ''}>${it.icon || ''}<span>${esc(it.label)}</span>${it.check != null ? `<i class="ck${it.check ? ' y' : ''}">${it.check ? I.check : ''}</i>` : ''}</button>`).join('')}</div>`);
  box.onclick = e => { const b = e.target.closest('button'); if (!b) return; const it = items[+b.dataset.i]; closePop(); it.action && it.action(); };
  return popover(anchor, box, { align: opt.align || 'right' });
}

/* ---- fechas ---- */
export function ago(t) {
  if (!t) return 'nunca';
  const s = (Date.now() - t) / 1000;
  if (s < 50) return 'hace un momento';
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return new Date(t).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' });
}

/* ---- texto de Claude: markdown sencillo, siempre escapado ---- */
export function md(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n'), out = [];
  let list = null, para = [];
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const flushP = () => { if (para.length) { out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; } };
  const flushL = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of lines) {
    const l = raw.trimEnd();
    let m;
    if (!l.trim()) { flushP(); flushL(); continue; }
    if ((m = l.match(/^(#{1,4})\s+(.*)$/))) { flushP(); flushL(); const n = Math.min(4, m[1].length + 1); out.push(`<h${n}>${inline(m[2])}</h${n}>`); continue; }
    if ((m = l.match(/^\s*[-*]\s+\[([ xX])\]\s+(.*)$/))) { flushP(); if (list !== 'ul') { flushL(); out.push('<ul class="tasks">'); list = 'ul'; } out.push(`<li class="${m[1] === ' ' ? '' : 'done'}"><i class="box">${m[1] === ' ' ? '' : I.check}</i>${inline(m[2])}</li>`); continue; }
    if ((m = l.match(/^\s*[-*•]\s+(.*)$/))) { flushP(); if (list !== 'ul') { flushL(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    if ((m = l.match(/^\s*\d+[.)]\s+(.*)$/))) { flushP(); if (list !== 'ol') { flushL(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    if ((m = l.match(/^>\s?(.*)$/))) { flushP(); flushL(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); continue; }
    flushL(); para.push(l.trim());
  }
  flushP(); flushL();
  return out.join('');
}

/* ---- guardar o compartir un archivo (Safari pide que sea dentro de un toque) ---- */
export async function shareFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return true; }
    catch (e) { if (e && e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return true;
}
export function offerFile(blob, name, title, text) {
  return modal({
    title, body: `<p>${esc(text)}</p>`,
    actions: [{ label: 'Cerrar', value: false }, { label: 'Guardar o compartir', primary: true, check: async () => { await shareFile(blob, name); return true; }, value: true }]
  });
}
