/* Arranque: bloqueo, rutas entre pantallas, bloqueo automático y versión nueva. */
import { st, on, openDB, lockNow, flush, pref, setPref } from './store.js';
import * as M from './model.js';
import * as lock from './lock.js';
import * as sync from './sync.js';
import { loadTools } from './toolbar.js';
import { clearThumbs } from './thumbs.js';
import { toast, modal, closePop, $, sleep, bio } from './ui.js';
import * as V from './views.js';

const VERSION = '1.2.0';
const NEWS = '1.2.0'; /* sube este número para mostrar «Novedades» una vez */
const app = $('#app');
const ctx = { T: null, version: VERSION, go, reload: () => render(), lock: () => doLock(), prefsChanged: loadPrefs };
let cur = null, seq = 0, lockAfter = 0, idleLock = 5, curtain = true, hiddenAt = 0, lastAct = Date.now(), lockTok = 0;
const isOpen = () => !!st.dek && document.body.classList.contains('open');

const routes = [
  [/^$/, V.diaryView],
  [/^inicio$/, V.homeView],
  [/^diario\/(\d{4}-\d{2}-\d{2})$/, V.diaryView],
  [/^calendario(?:\/(\d{4}-\d{2}))?$/, V.calendarView],
  [/^cuaderno\/(\w+)(?:\/(\w+))?$/, V.notebookView],
  [/^pagina\/(\w+)$/, V.pageView],
  [/^proyecto\/(\w+)(?:\/(\w+))?$/, V.projectView],
  [/^claude(?:\/([\w-]+))?$/, V.claudeView],
  [/^ajustes$/, V.settingsView],
  [/^papelera$/, V.trashView]
];

function go(hash, replace) {
  if (replace) { history.replaceState(null, '', hash); render(); }
  else if (location.hash === hash) render();
  else location.hash = hash;
}
async function render() {
  if (!st.dek) return;
  const n = ++seq;
  closePop();
  if (cur) { try { cur.destroy && cur.destroy(); } catch (e) { console.error(e); } cur = null; }
  const box = document.createElement('div'); box.className = 'view';
  app.replaceChildren(box);
  const h = location.hash.replace(/^#\/?/, '');
  for (const [re, fn] of routes) {
    const m = h.match(re); if (!m) continue;
    let v = null;
    try { v = await fn(box, m, ctx); } catch (e) { console.error(e); toast('Algo falló al abrir esto'); }
    if (n !== seq || !st.dek) { try { v && v.destroy && v.destroy(); } catch (e) {} box.remove(); return; }
    cur = v || null;
    return;
  }
  go('#/inicio', true);
}
addEventListener('hashchange', render);

async function loadPrefs() {
  /* 1.2: al salir de la app o bloquear el iPad se bloquea enseguida; abierta sin tocarla, a los 5 minutos */
  if (!(await pref('lock12', false))) { await setPref('lockAfter', 0); await setPref('idleLock', 5); await setPref('lock12', true); }
  lockAfter = await pref('lockAfter', 0); idleLock = await pref('idleLock', 5); curtain = await pref('curtain', true);
}

async function opened(info = {}) {
  lockTok++; lastAct = Date.now();
  ctx.T = await loadTools();
  await loadPrefs();
  document.body.classList.add('open');
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
  await sync.init();
  await render();
  if (info.viaRec) {
    await modal({ title: 'Abriste con el código de recuperación', body: '<p>Ahora crea una contraseña nueva. El código sigue sirviendo.</p>', actions: [{ label: 'Crear contraseña', primary: true, value: true }], dismiss: false });
    await lock.changePassword(true);
  } else if (info.first) {
    await modal({
      title: 'Así se usa', wide: true,
      body: `<ul class="tips">
        <li><b>El Pencil escribe; los dedos mueven la hoja y hacen zoom.</b> Puedes apoyar la mano. Para escribir con el dedo, toca la mano de la barra.</li>
        <li><b>Toca con dos dedos para deshacer</b> y con tres para rehacer.</li>
        <li><b>Al terminar una línea, una caja o una flecha, deja la punta quieta</b> un momento y se endereza.</li>
        <li><b>Tu página de hoy aparece sola.</b> En Inicio están el calendario, tus cuadernos y tus proyectos.</li>
        <li><b>Para que Claude lo lea desde el Mac,</b> conecta GitHub en Ajustes.</li></ul>`,
      actions: [{ label: 'Empezar a escribir', primary: true, value: true }]
    });
    setPref('news', NEWS);
  } else if (await pref('news', '') !== NEWS) {
    setPref('news', NEWS);
    await modal({
      title: 'Novedades', wide: true,
      body: `<ul class="tips">
        <li><b>Tinta nueva:</b> el lápiz tiene textura de grafito y los bordes salen lisos, también en lo que ya habías escrito.</li>
        <li><b>El resaltador ya no deja huecos,</b> aunque lo pases rápido.</li>
        <li><b>Más privado:</b> al cambiar de app o bloquear el iPad se cierra enseguida, y si lo dejas abierto sin tocarlo, a los 5 minutos. Se abre con ${bio().name} o con la contraseña. Los tiempos se cambian en Ajustes.</li>
        <li><b>Otra hoja:</b> al final de la hoja, súbela un poco más y suelta, o toca «Agregar hoja». En los cuadernos funciona igual.</li></ul>`,
      actions: [{ label: 'Entendido', primary: true, value: true }]
    });
  }
}

/* la pantalla se bloquea al instante; la llave se borra de la memoria después de subir a GitHub
   lo último que escribiste (como mucho 15 s). Si la vuelves a abrir antes, no se borra nada. */
async function doLock(msg) {
  if (!isOpen()) return;
  const tok = ++lockTok, raw = st.raw;
  closePop();
  document.querySelectorAll('.modal').forEach(m => m.remove());
  if (cur) { try { cur.destroy && cur.destroy(); } catch (e) { console.error(e); } cur = null; }
  seq++;
  app.replaceChildren();
  document.body.classList.remove('open');
  lock.lockScreen(msg);
  /* si ya iba una subida, puede no llevar lo último: entonces se sube otra vez */
  const upload = async () => { await sync.syncNow(); if (sync.state.pending && tok === lockTok) await sync.syncNow(); };
  if (sync.state.on) { try { await Promise.race([upload(), sleep(15000)]); } catch (e) { console.warn(e); } }
  if (tok !== lockTok || st.raw !== raw) return;
  sync.stop();
  await lockNow();
  clearThumbs();
}

/* bloqueo automático y cortina al salir de la app (también cuando se bloquea el iPad) */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    if (!isOpen()) return;
    if (curtain) document.body.classList.add('curtain');
    flush().catch(() => {});
    if (lockAfter === 0) { doLock(); return; }
    if (sync.state.on) sync.syncNow();
  } else {
    document.body.classList.remove('curtain');
    if (!isOpen()) return;
    if (hiddenAt && Date.now() - hiddenAt >= lockAfter * 60000) { doLock(); return; }
    lastAct = Date.now();
    if (cur && cur.today && cur.day !== M.dayKey()) render();
    sync.syncSoon(1500);
  }
});
addEventListener('pagehide', () => { if (st.dek) flush().catch(() => {}); });
/* abierta en la pantalla pero sin tocarla: también se bloquea */
for (const k of ['pointerdown', 'pointermove', 'keydown', 'wheel']) document.addEventListener(k, () => { lastAct = Date.now(); }, { capture: true, passive: true });
setInterval(() => { if (idleLock > 0 && !document.hidden && isOpen() && Date.now() - lastAct >= idleLock * 60000) doLock(); }, 10000);

/* cambios que llegan de GitHub (otro iPad o Claude desde el Mac) */
on('index-replaced', () => { if (cur && !cur.editor) render(); });
on('claude', () => { if (cur && (cur.home || cur.claude)) render(); });
on('sync', () => { document.querySelectorAll('[data-sync]').forEach(x => { x.innerHTML = V.syncLine(); }); });

/* sin zoom de página en Safari: el zoom es de la hoja */
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => { if (!e.target.closest('input,textarea')) e.preventDefault(); }, { passive: false });

/* versión nueva de la app */
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (local && !/[?&]sw=1/.test(location.search)) return;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(e => console.warn('sw', e));
  /* el iPad deja la app abierta días: al volver a ella, mira si hay versión nueva (máximo cada 30 min) */
  let checked = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - checked < 30 * 60e3) return;
    checked = Date.now();
    navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {});
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) return;
    toast('Hay una versión nueva de la app', { action: 'Actualizar', ms: 12000, onAction: async () => { if (st.dek) await flush(); location.reload(); } });
  });
}

(async function boot() {
  try {
    await openDB();
  } catch (e) {
    app.innerHTML = '<p class="fatal">Este navegador no deja guardar datos. Abre la app desde Safari, sin modo privado.</p>';
    return;
  }
  registerSW();
  await lock.start($('#lock'), opened);
})();
