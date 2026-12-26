/* Bloqueo: crear la contraseña y el código de recuperación, elegir Touch ID / Face ID o un código de 6 números,
   abrir el cuaderno y recuperarlo desde GitHub o desde una copia. */
import * as C from './crypto.js';
import { files, kv, putFile, delFile, P, unlock, st } from './store.js';
import { el, esc, I, toast, modal, sleep, bio, confirmBox } from './ui.js';
import * as sync from './sync.js';

let root = null, onOpen = null;
const LOGO = `<svg viewBox="0 0 64 64" class="logo" aria-hidden="true"><rect x="4" y="4" width="56" height="56" rx="14" fill="#2346d8"/><path d="M19 14h24a4 4 0 014 4v28a4 4 0 01-4 4H19z" fill="#fdfcf8"/><path d="M24 14v36" stroke="#eeb0b0" stroke-width="1.6"/><path d="M27 24h15M27 30h15M27 36h11" stroke="#c6d3ea" stroke-width="1.6"/><path d="M27.5 41c3-4 5.5-6 7-4.5s-1.5 4 1 4.5 4-3 6.5-4" fill="none" stroke="#1b1b1f" stroke-width="2.2" stroke-linecap="round"/></svg>`;

export async function readKeyfile() { const r = await files.get(P.keyfile); return r && r.data ? JSON.parse(C.utf8.dec(r.data)) : null; }
async function writeKeyfile(kf) { await putFile(P.keyfile, C.utf8.enc(JSON.stringify(kf, null, 1))); }

function show(html, bind) {
  root.innerHTML = `<div class="lk-card">${html}</div>`;
  root.hidden = false; document.body.classList.add('locked');
  bind && bind(root.firstElementChild);
}
function hide() { root.hidden = true; root.innerHTML = ''; document.body.classList.remove('locked'); }
const busy = (card, on, text = 'Un momento…') => {
  let b = card.querySelector('.lk-busy');
  if (on && !b) { b = el(`<div class="lk-busy"><i class="spin"></i><span>${esc(text)}</span></div>`); card.appendChild(b); }
  if (!on && b) b.remove();
};

export async function start(rootEl, opened) {
  root = rootEl; onOpen = opened;
  const kf = await readKeyfile();
  if (kf) return screenUnlock();
  screenWelcome();
}
/* la tarjeta sale en el mismo instante; lo demás (contraseña, código o Touch ID) llega enseguida */
export async function lockScreen(msg) { show(`${LOGO}<h1>Cuaderno</h1>`); await screenUnlock(msg); }

async function opened(raw, info = {}) {
  await unlock(raw);
  await kv.del('pinFails');
  hide();
  onOpen && onOpen(info);
}
/* un cuaderno nuevo o recuperado empieza limpio en este iPad: sin la conexión con GitHub de otro cuaderno
   ni su Touch ID o código de 6 números */
async function freshDevice() {
  await sync.forget();
  for (const k of ['quick', 'quickAsked', 'pinFails']) await kv.del(k);
}

/* ---------- bienvenida ---------- */
function screenWelcome() {
  show(`${LOGO}<h1>Tu cuaderno</h1>
    <p>Escribe a mano con el Pencil. Todo queda cifrado con tu contraseña: ni GitHub ni nadie más puede leerlo.</p>
    <button class="btn pri big" data-a="new">Empezar</button>
    <button class="btn link" data-a="restore">Ya tengo un cuaderno: recuperarlo</button>`, c => {
    c.querySelector('[data-a=new]').onclick = () => screenPassword();
    c.querySelector('[data-a=restore]').onclick = () => screenRestore();
  });
}

/* ---------- contraseña nueva ---------- */
const HINTS = ['Muy corta. Usa una frase de 3 o 4 palabras.', 'Muy corta. Usa una frase de 3 o 4 palabras.', 'Aceptable. Más larga es mejor.', 'Buena.', 'Muy buena.'];
function passwordForm(c, { onOk, label = 'Continuar' }) {
  const p1 = c.querySelector('#p1'), p2 = c.querySelector('#p2'), bar = c.querySelector('.meter i'), hint = c.querySelector('#hint'), ok = c.querySelector('button.pri');
  const upd = () => {
    const s = C.strength(p1.value), long = p1.value.length >= 8;
    bar.style.width = (p1.value ? 12 + s * 22 : 0) + '%'; bar.dataset.s = s;
    hint.textContent = p1.value ? (long ? HINTS[s] : HINTS[0]) : 'Mínimo 8 caracteres. Una frase que recuerdes es lo mejor.';
    const match = p2.value && p2.value === p1.value;
    ok.disabled = !(long && s >= 2 && match);
    p2.classList.toggle('bad', !!p2.value && !match && p2.value.length >= p1.value.length);
  };
  p1.oninput = p2.oninput = upd; upd();
  c.querySelector('form').onsubmit = e => { e.preventDefault(); if (!ok.disabled) onOk(p1.value); };
  ok.textContent = label;
  setTimeout(() => p1.focus(), 80);
}
const PW_FIELDS = `<input type="text" name="username" autocomplete="username" value="Cuaderno" hidden readonly>
  <input class="inp" type="password" id="p1" autocomplete="new-password" placeholder="Contraseña" enterkeyhint="next">
  <div class="meter"><i></i></div><small id="hint" class="hint"></small>
  <input class="inp" type="password" id="p2" autocomplete="new-password" placeholder="Repite la contraseña" enterkeyhint="done">`;
function screenPassword() {
  show(`<button class="ib lk-back" data-a="back" aria-label="Volver">${I.back}</button>
    <h1>Crea tu contraseña</h1>
    <p>Con ella se cifra todo. Nadie puede recuperarla por ti, ni siquiera Claude.</p>
    <form autocomplete="on">${PW_FIELDS}<button class="btn pri big" disabled>Continuar</button></form>`, c => {
    c.querySelector('[data-a=back]').onclick = () => screenWelcome();
    passwordForm(c, { onOk: pw => screenRecovery(pw) });
  });
}
function screenRecovery(pw) {
  const code = C.newRecoveryCode();
  show(`<h1>Tu código de recuperación</h1>
    <p>Si olvidas la contraseña, este código abre tu cuaderno. Anótalo en papel y guárdalo en un lugar seguro. No le tomes foto.</p>
    <div class="code">${code.split('-').map(g => `<span>${g}</span>`).join('')}</div>
    <label class="chk"><input type="checkbox" id="ok"> Ya lo anoté en papel</label>
    <button class="btn pri big" disabled>Continuar</button>`, c => {
    const b = c.querySelector('button.pri');
    c.querySelector('#ok').onchange = e => b.disabled = !e.target.checked;
    b.onclick = async () => {
      busy(c, true, 'Preparando el cifrado…'); await sleep(30);
      const raw = C.newDek();
      await freshDevice(); await files.clear(); /* sin restos de una recuperación que se cortó */
      await writeKeyfile(await C.makeKeyfile(raw, pw, code));
      screenQuick(raw, true);
    };
  });
}

/* ---------- abrir rápido: Touch ID / Face ID o código ---------- */
async function screenQuick(raw, first) {
  const prf = await C.prfCheck(), B = bio();
  show(`<h1>¿Cómo lo abres cada día?</h1>
    <p>La contraseña siempre sirve. Para el día a día, elige algo más rápido.</p>
    <div class="opts">
      ${prf ? `<button type="button" class="opt" data-a="prf">${B.icon}<span><b>${B.name}</b><small>${B.sub}, como el iPad</small></span></button>` : ''}
      <button type="button" class="opt" data-a="pin">${I.key}<span><b>Código de 6 números</b><small>Solo sirve en este iPad</small></span></button>
      <button type="button" class="opt" data-a="none">${I.lock}<span><b>Solo la contraseña</b><small>La más segura, pero más lenta</small></span></button>
    </div><p class="msg" hidden></p>`, c => {
    const msg = t => { const m = c.querySelector('.msg'); m.hidden = false; m.textContent = t; };
    const done = async () => { await kv.set('quickAsked', true); await opened(raw, { first }); };
    c.querySelector('[data-a=none]').onclick = async () => { await kv.del('quick'); done(); };
    c.querySelector('[data-a=pin]').onclick = () => newPin(raw, done, () => screenQuick(raw, first));
    const fb = c.querySelector('[data-a=prf]');
    if (fb) fb.onclick = () => {
      /* sin esperas antes: Safari exige que Touch ID / Face ID salga directo del toque */
      C.prfRegister().then(async r => {
        let secret = r.secret;
        if (!secret) secret = await secondTap(c, () => C.prfGet(r.id));
        await kv.set('quick', { type: 'prf', id: r.id, w: await C.wrapWithPrf(raw, secret) });
        toast(`${B.name} listo`);
        done();
      }).catch(e => { console.warn(e); msg(`Este iPad no dejó usar ${B.name} aquí. Elige el código de 6 números.`); fb.remove(); });
    };
  });
}
function secondTap(c, fn) {
  return new Promise((ok, ko) => {
    const B = bio(), b = el(`<button class="btn pri big">${B.icon} Confirmar con ${B.name}</button>`);
    c.querySelector('.opts').replaceWith(b);
    b.onclick = () => { fn().then(ok, ko); };
  });
}
function pinPad(c, { title, sub, back, onPin }) {
  c.innerHTML = `${back ? `<button class="ib lk-back" aria-label="Volver">${I.back}</button>` : ''}<h1>${esc(title)}</h1><p>${esc(sub || '')}</p>
    <div class="dots">${'<i></i>'.repeat(6)}</div>
    <div class="pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map(k => k ? `<button type="button" data-k="${k}">${k === 'del' ? I.back : k}</button>` : '<span></span>').join('')}</div>
    <div class="lk-extra"></div>`;
  if (back) c.querySelector('.lk-back').onclick = back;
  const dots = [...c.querySelectorAll('.dots i')], dotsEl = c.querySelector('.dots');
  let v = '', lockIn = false;
  const upd = () => dots.forEach((d, i) => d.classList.toggle('on', i < v.length));
  const reset = bad => { v = ''; upd(); lockIn = false; if (bad) { dotsEl.classList.remove('shake'); void dotsEl.offsetWidth; dotsEl.classList.add('shake'); } };
  const press = k => {
    if (lockIn) return;
    if (k === 'del') v = v.slice(0, -1); else if (v.length < 6) v += k;
    upd();
    if (v.length === 6) { lockIn = true; const val = v; setTimeout(() => onPin(val, reset), 90); }
  };
  c.querySelectorAll('.pad button').forEach(b => b.onclick = () => press(b.dataset.k));
  const key = e => { if (!c.isConnected) return document.removeEventListener('keydown', key); if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del'); };
  document.addEventListener('keydown', key);
  return c.querySelector('.lk-extra');
}
function newPin(raw, done, back) {
  const c = root.firstElementChild;
  pinPad(c, {
    title: 'Elige 6 números', sub: 'Evita tu fecha de nacimiento o 123456.', back,
    onPin: (a, reset) => {
      if (/^(\d)\1{5}$/.test(a) || '0123456789012'.includes(a) || '9876543210987'.includes(a)) { toast('Muy fácil de adivinar. Prueba otros'); return reset(true); }
      pinPad(c, {
        title: 'Repítelos', back: () => newPin(raw, done, back),
        onPin: async (b, reset2) => {
          if (a !== b) { toast('No coinciden. Otra vez'); return newPin(raw, done, back); }
          busy(c, true, 'Guardando…');
          await kv.set('quick', { type: 'pin', w: await C.wrapWithSecret(raw, b, C.ITER_PIN) });
          done();
        }
      });
    }
  });
}

/* ---------- abrir ---------- */
async function screenUnlock(message) {
  const quick = await kv.get('quick');
  if (quick && quick.type === 'prf') return unlockPrf(quick, message);
  if (quick && quick.type === 'pin') return unlockPin(quick, message);
  unlockPassword(message);
}
function unlockPrf(quick, message) {
  const B = bio();
  show(`${LOGO}<h1>Cuaderno</h1>${message ? `<p class="msg">${esc(message)}</p>` : '<p>Bloqueado</p>'}
    <button class="btn pri big" data-a="face">${B.icon} Abrir con ${B.name}</button>
    <button class="btn link" data-a="pw">Usar la contraseña</button>`, c => {
    const b = c.querySelector('[data-a=face]');
    b.onclick = () => {
      C.prfGet(quick.id).then(async secret => {
        busy(c, true, 'Abriendo…');
        const raw = await C.unwrapWithPrf(quick.w, secret);
        await opened(raw);
      }).catch(e => { console.warn(e); busy(c, false); toast(`No se pudo con ${B.name}. Usa la contraseña`); });
    };
    c.querySelector('[data-a=pw]').onclick = () => unlockPassword();
  });
}
function unlockPin(quick, message) {
  show('', c => {
    const extra = pinPad(c, {
      title: 'Cuaderno', sub: message || 'Escribe tu código',
      onPin: async (v, reset) => {
        busy(c, true, 'Abriendo…');
        try {
          const raw = await C.unwrapWithSecret(quick.w, v);
          await opened(raw);
        } catch (e) {
          busy(c, false);
          const n = ((await kv.get('pinFails')) || 0) + 1;
          await kv.set('pinFails', n);
          if (n >= 5) { await kv.del('quick'); await kv.del('pinFails'); return unlockPassword('Por seguridad, después de 5 intentos se pide la contraseña.'); }
          toast(`Código incorrecto. Te quedan ${5 - n} intentos`);
          reset(true);
        }
      }
    });
    extra.innerHTML = '<button class="btn link">Usar la contraseña</button>';
    extra.firstElementChild.onclick = () => unlockPassword();
    c.insertAdjacentHTML('afterbegin', LOGO);
  });
}
function unlockPassword(message) {
  show(`${LOGO}<h1>Cuaderno</h1>${message ? `<p class="msg">${esc(message)}</p>` : '<p>Escribe tu contraseña</p>'}
    <form autocomplete="on">
      <input type="text" name="username" autocomplete="username" value="Cuaderno" hidden readonly>
      <input class="inp" type="password" id="pw" autocomplete="current-password" placeholder="Contraseña" enterkeyhint="go">
      <button class="btn pri big">Abrir</button>
    </form>
    <button class="btn link" data-a="rec">Olvidé la contraseña</button>`, c => {
    const i = c.querySelector('#pw');
    setTimeout(() => i.focus(), 80);
    c.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      if (!i.value) return;
      busy(c, true, 'Abriendo…');
      const { raw, viaRec } = await tryOpen(await readKeyfile(), i.value);
      if (!raw) { busy(c, false); i.value = ''; i.classList.add('bad'); toast('Esa contraseña no abre el cuaderno'); return; }
      await afterPassword(raw, viaRec);
    };
    c.querySelector('[data-a=rec]').onclick = recHelp;
  });
}
/* la contraseña, o el código de recuperación escrito en el mismo campo */
async function tryOpen(kf, value) {
  try { return { raw: await C.unwrapWithSecret(kf.pw, value), viaRec: false }; } catch (x) {}
  const n = C.normRecovery(value);
  if (kf.rec && n.length === 25) { try { return { raw: await C.unwrapWithSecret(kf.rec, n), viaRec: true }; } catch (y) {} }
  return { raw: null, viaRec: false };
}
async function afterPassword(raw, viaRec) {
  if (viaRec) return opened(raw, { viaRec: true });
  const quick = await kv.get('quick'), asked = await kv.get('quickAsked');
  if (!quick && !asked) return screenQuick(raw, false);
  await opened(raw);
}
const recHelp = () => modal({
  title: 'Usa tu código de recuperación',
  body: '<p>Escribe en el campo de la contraseña el código de 25 letras y números que anotaste en papel. Luego podrás crear una contraseña nueva.</p><p>Sin la contraseña y sin el código, nadie puede abrir el cuaderno.</p>'
});

/* ---------- recuperar en un iPad nuevo ---------- */
function screenRestore() {
  show(`<button class="ib lk-back" aria-label="Volver">${I.back}</button><h1>Recuperar tu cuaderno</h1>
    <p>Trae tus páginas cifradas. Después te pedirá tu contraseña.</p>
    <div class="opts">
      <button type="button" class="opt" data-a="gh">${I.cloud}<span><b>Desde GitHub</b><small>Con tu llave de acceso de GitHub</small></span></button>
      <button type="button" class="opt" data-a="file">${I.upload}<span><b>Desde un archivo de copia</b><small>El archivo .cuaderno que descargaste</small></span></button>
    </div>`, c => {
    c.querySelector('.lk-back').onclick = () => screenWelcome();
    c.querySelector('[data-a=gh]').onclick = () => screenRestoreGithub();
    c.querySelector('[data-a=file]').onclick = () => {
      const f = el('<input type="file" accept=".cuaderno,application/octet-stream" hidden>');
      document.body.appendChild(f);
      f.onchange = async () => {
        const file = f.files[0]; f.remove(); if (!file) return;
        busy(c, true, 'Leyendo la copia…');
        try { await freshDevice(); const n = await sync.importBackup(file); toast(`${n} archivos recuperados`); unlockPassword('Copia lista. Escribe tu contraseña.'); }
        catch (e) { busy(c, false); toast(e.message || 'No se pudo leer la copia'); }
      };
      f.click();
    };
  });
}
function screenRestoreGithub() {
  const guess = sync.guessRepo();
  show(`<button class="ib lk-back" aria-label="Volver">${I.back}</button><h1>Desde GitHub</h1>
    <form>
      <label class="lbl">Depósito</label><input class="inp" id="repo" value="${esc(guess)}" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="usuario/cuaderno-datos">
      <label class="lbl">Llave de acceso</label><input class="inp" id="tok" type="password" autocomplete="off" placeholder="github_pat_…" spellcheck="false">
      <small class="hint">La misma llave que creaste para este cuaderno.</small>
      <button class="btn pri big">Seguir</button>
    </form><p class="msg" hidden></p>`, c => {
    c.querySelector('.lk-back').onclick = () => screenRestore();
    c.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      const repo = c.querySelector('#repo').value.trim(), token = c.querySelector('#tok').value.trim();
      const m = c.querySelector('.msg');
      busy(c, true, 'Conectando…');
      try { restorePassword(await sync.restoreBegin({ repo, token })); }
      catch (x) { busy(c, false); m.hidden = false; m.textContent = x.message || 'No se pudo conectar'; }
    };
  });
}
/* la contraseña se pide antes de traer las páginas: así la conexión con GitHub queda guardada desde el principio */
function restorePassword(pre) {
  show(`<button class="ib lk-back" aria-label="Volver">${I.back}</button>${LOGO}<h1>Tu contraseña</h1>
    <p>La de ese cuaderno. Después se traen tus páginas.</p>
    <form autocomplete="on">
      <input type="text" name="username" autocomplete="username" value="Cuaderno" hidden readonly>
      <input class="inp" type="password" id="pw" autocomplete="current-password" placeholder="Contraseña" enterkeyhint="go">
      <button class="btn pri big">Traer mis páginas</button>
    </form><p class="msg" hidden></p>
    <button class="btn link" data-a="rec">Olvidé la contraseña</button>`, c => {
    c.querySelector('.lk-back').onclick = () => screenRestoreGithub();
    const i = c.querySelector('#pw'), m = c.querySelector('.msg');
    setTimeout(() => i.focus(), 80);
    c.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      if (!i.value) return;
      busy(c, true, 'Abriendo…'); m.hidden = true;
      const { raw, viaRec } = await tryOpen(pre.kf, i.value);
      if (!raw) { busy(c, false); i.value = ''; i.classList.add('bad'); toast('Esa contraseña no abre ese cuaderno'); return; }
      await freshDevice();
      try { await sync.restoreFinish(pre, raw, t => { const s = c.querySelector('.lk-busy span'); if (s) s.textContent = t; }); }
      catch (x) { busy(c, false); m.hidden = false; m.textContent = x.message || 'No se pudieron traer las páginas. Intenta otra vez.'; return; }
      await afterPassword(raw, viaRec);
    };
    c.querySelector('[data-a=rec]').onclick = recHelp;
  });
}

/* ---------- desde Ajustes ---------- */
async function checkCurrent(title) {
  return modal({
    title, body: `<p>Primero, tu contraseña actual.</p><form><input type="text" autocomplete="username" value="Cuaderno" hidden readonly><input class="inp" type="password" autocomplete="current-password" placeholder="Contraseña actual"></form>`,
    actions: [{ label: 'Cancelar', value: null }, {
      label: 'Seguir', primary: true,
      check: async b => {
        const kf = await readKeyfile(), i = b.querySelector('input[type=password]');
        try { await C.unwrapWithSecret(kf.pw, i.value); return true; } catch (e) { i.classList.add('bad'); toast('No es la contraseña'); return false; }
      }, value: true
    }],
    onOpen: b => {
      b.querySelector('form').addEventListener('submit', e => { e.preventDefault(); b.closest('.mcard').querySelector('.mact .pri').click(); });
      setTimeout(() => b.querySelector('input[type=password]').focus(), 60);
    }
  });
}
export async function changePassword(skipCheck) {
  if (!skipCheck && !(await checkCurrent('Cambiar la contraseña'))) return false;
  const body = el(`<form autocomplete="on">${PW_FIELDS}<button class="btn pri big" disabled>Guardar</button></form>`);
  return new Promise(resolve => {
    modal({ title: 'Contraseña nueva', body, actions: [{ label: 'Cancelar', value: null }], onOpen: (b, close) => {
      passwordForm(b, { label: 'Guardar', onOk: async pw => {
        const kf = await readKeyfile();
        kf.pw = await C.wrapWithSecret(st.raw, pw, C.ITER_PW); kf.cambiada = new Date().toISOString();
        await writeKeyfile(kf);
        close(true); toast('Contraseña cambiada'); resolve(true);
      } });
    } }).then(v => { if (!v) resolve(false); });
  });
}
export async function newRecovery() {
  if (!(await checkCurrent('Código de recuperación nuevo'))) return;
  const code = C.newRecoveryCode();
  const kf = await readKeyfile();
  kf.rec = await C.wrapWithSecret(st.raw, C.normRecovery(code), C.ITER_REC);
  await writeKeyfile(kf);
  await modal({ title: 'Tu código nuevo', body: `<p>El código anterior ya no sirve. Anota este en papel.</p><div class="code">${code.split('-').map(g => `<span>${g}</span>`).join('')}</div>`, dismiss: false, actions: [{ label: 'Ya lo anoté', primary: true, value: true }] });
}
/* ---------- Claude en la nube: una llave aparte, que solo sirve allá ----------
   Se guarda envuelta en nube.json (en GitHub, junto al cuaderno). Quitarla borra ese archivo
   y la llave que pegaste en Claude deja de abrir el cuaderno. */
export async function readCloud() {
  const r = await files.get(P.cloud);
  if (!r || !r.data || r.del) return null;
  try { return JSON.parse(C.utf8.dec(r.data)); } catch (e) { return null; }
}
export async function cloudKey(again) {
  if (!(await checkCurrent(again ? 'Llave nueva para la nube' : 'Llave para Claude en la nube'))) return false;
  const code = C.newRecoveryCode();
  await putFile(P.cloud, C.utf8.enc(JSON.stringify(await C.makeCloudKey(st.raw, code), null, 1)));
  const line = `CUADERNO_NUBE=${code}`;
  await modal({
    title: 'Tu llave para Claude en la nube', dismiss: false,
    body: `<p>Cópiala y pégala en Claude: en <b>claude.ai/code</b>, en las variables del entorno <b>Diario</b>.</p>
      <div class="code">${code.split('-').map(g => `<span>${g}</span>`).join('')}</div>
      <button type="button" class="btn big" data-copy>${I.copy} Copiar la línea</button>
      <p class="mute sm">Solo se muestra esta vez.${again ? ' La llave anterior ya no sirve.' : ''} Si la pierdes, crea otra aquí. No sirve para abrir la app.</p>`,
    actions: [{ label: 'Listo', primary: true, value: true }],
    onOpen: b => {
      b.querySelector('[data-copy]').onclick = async () => {
        try { await navigator.clipboard.writeText(line); toast('Copiada'); }
        catch (e) { toast('No se pudo copiar: escríbela a mano'); }
      };
    }
  });
  return true;
}
export async function cloudOff() {
  if (!(await confirmBox('Quitar a Claude en la nube', 'La llave que pegaste en Claude deja de abrir tu cuaderno. Bórrala también del entorno «Diario» en claude.ai/code.', 'Quitar', true))) return false;
  await delFile(P.cloud);
  toast('Claude en la nube ya no puede abrir tu cuaderno', { ms: 3000 });
  return true;
}

export async function quickOptions() {
  const prf = await C.prfCheck(), quick = await kv.get('quick'), B = bio();
  const box = el(`<div class="opts">
    ${prf ? `<button type="button" class="opt" data-a="prf">${B.icon}<span><b>${B.name}</b><small>${quick?.type === 'prf' ? 'Activo' : B.sub}</small></span></button>` : ''}
    <button type="button" class="opt" data-a="pin">${I.key}<span><b>Código de 6 números</b><small>${quick?.type === 'pin' ? 'Activo' : 'Solo en este iPad'}</small></span></button>
    <button type="button" class="opt" data-a="none">${I.lock}<span><b>Solo la contraseña</b><small>${!quick ? 'Activo' : 'La más segura'}</small></span></button></div>`);
  return modal({ title: 'Cómo abrir cada día', body: box, actions: [{ label: 'Cerrar', value: null }], onOpen: (b, close) => {
    b.querySelector('[data-a=none]').onclick = async () => { await kv.del('quick'); close(); toast('Se pedirá la contraseña'); };
    b.querySelector('[data-a=pin]').onclick = async () => {
      close();
      const raw = st.raw.slice();
      const host = el('<div class="lock"><div class="lk-card"></div></div>'); document.body.appendChild(host);
      const prevRoot = root; root = host;
      newPin(raw, async () => { root = prevRoot; host.remove(); toast('Código listo'); }, () => { root = prevRoot; host.remove(); });
    };
    const f = b.querySelector('[data-a=prf]');
    if (f) f.onclick = () => {
      C.prfRegister().then(async r => {
        let secret = r.secret;
        if (!secret) secret = await new Promise((ok, ko) => { const bt = el(`<button class="btn pri big">${B.icon} Confirmar con ${B.name}</button>`); b.querySelector('.opts').replaceWith(bt); bt.onclick = () => C.prfGet(r.id).then(ok, ko); });
        await kv.set('quick', { type: 'prf', id: r.id, w: await C.wrapWithPrf(st.raw, secret) });
        close(); toast(`${B.name} listo`);
      }).catch(e => { console.warn(e); toast(`Este iPad no dejó usar ${B.name} aquí`); });
    };
  } });
}
