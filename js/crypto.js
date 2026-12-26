/* Cifrado. Todo sale del iPad ya cifrado con tu contraseña: GitHub y la copia de seguridad
   solo guardan datos ilegibles. AES-256-GCM con la llave del cuaderno; esa llave se guarda
   envuelta con tu contraseña (PBKDF2-SHA256), con el código de recuperación y, en este iPad,
   con Touch ID / Face ID o con tu código de 6 números. El mismo formato lo leen las herramientas de Claude
   en el Mac y en la nube. */

const te = new TextEncoder(), td = new TextDecoder();
const S = crypto.subtle;

export const ITER_PW = 600000, ITER_REC = 100000, ITER_PIN = 300000;

export function concat(...parts) {
  let n = 0; for (const p of parts) n += p.length;
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
export const rand = n => crypto.getRandomValues(new Uint8Array(n));
export const hex = u8 => Array.from(u8, b => b.toString(16).padStart(2, '0')).join('');
export const b64 = {
  enc(u8) { let s = ''; const C = 0x8000; for (let i = 0; i < u8.length; i += C) s += String.fromCharCode.apply(null, u8.subarray(i, i + C)); return btoa(s); },
  dec(s) { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
};
export const utf8 = { enc: s => te.encode(s), dec: u => td.decode(u) };

/* ---- llaves ---- */
async function pbkdf2(secret, salt, iter) {
  const base = await S.importKey('raw', te.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return S.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const WRAP_AAD = te.encode('cuaderno-llave-v1');
async function wrapRaw(kek, raw) {
  const iv = rand(12);
  const ct = new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv, additionalData: WRAP_AAD }, kek, raw));
  return { iv: b64.enc(iv), ct: b64.enc(ct) };
}
async function unwrapRaw(kek, w) {
  return new Uint8Array(await S.decrypt({ name: 'AES-GCM', iv: b64.dec(w.iv), additionalData: WRAP_AAD }, kek, b64.dec(w.ct)));
}
export async function wrapWithSecret(raw, secret, iter) {
  const salt = rand(16);
  const kek = await pbkdf2(secret, salt, iter);
  return { kdf: 'PBKDF2-SHA256', iter, salt: b64.enc(salt), ...(await wrapRaw(kek, raw)) };
}
/* lanza un error si la contraseña no es la correcta (la etiqueta de AES-GCM no cuadra) */
export async function unwrapWithSecret(w, secret) {
  const kek = await pbkdf2(secret, b64.dec(w.salt), w.iter);
  return unwrapRaw(kek, w);
}
export const newDek = () => rand(32);
export const importDek = raw => S.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

/* código de recuperación: 25 caracteres (125 bits) en base32 de Crockford, en grupos de 5 */
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function newRecoveryCode() {
  return Array.from(rand(25), x => B32[x & 31]).join('').replace(/(.{5})(?=.)/g, '$1-');
}
export function normRecovery(s) {
  return String(s).toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
}

/* llave.json: lo único que viaja sin cifrar. No sirve sin la contraseña o el código. */
export async function makeKeyfile(raw, password, recovery) {
  return {
    v: 1, app: 'cuaderno', creada: new Date().toISOString(),
    pw: await wrapWithSecret(raw, password, ITER_PW),
    rec: await wrapWithSecret(raw, normRecovery(recovery), ITER_REC)
  };
}
/* nube.json: la llave del cuaderno envuelta con una llave aparte, solo para Claude en la nube.
   Si la quitas en Ajustes, esa llave deja de abrir el cuaderno. No sirve para abrir la app. */
export async function makeCloudKey(raw, code) {
  return { v: 1, app: 'cuaderno', tipo: 'nube', creada: new Date().toISOString(), w: await wrapWithSecret(raw, normRecovery(code), ITER_REC) };
}
export async function openKeyfile(kf, secret) {
  try { return await unwrapWithSecret(kf.pw, secret); } catch (e) { /* quizá es el código de recuperación */ }
  if (kf.rec) {
    const n = normRecovery(secret);
    if (n.length === 25) { try { return await unwrapWithSecret(kf.rec, n); } catch (e) {} }
  }
  return null;
}

/* ---- archivos cifrados ----
   cabecera 'CDN' + versión 1 + tipo (1 = JSON comprimido, 2 = bytes tal cual) + iv (12) + cifrado.
   La ruta del archivo va como dato autenticado: no se puede cambiar un archivo de sitio. */
const MAGIC = [67, 68, 78, 1];
export async function sealBytes(dek, path, type, plain) {
  const head = new Uint8Array([...MAGIC, type]);
  const iv = rand(12);
  const ct = new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv, additionalData: concat(head, te.encode(path)) }, dek, plain));
  return concat(head, iv, ct);
}
export async function openBytes(dek, path, data) {
  if (data[0] !== 67 || data[1] !== 68 || data[2] !== 78) throw new Error('No es un archivo del cuaderno');
  const head = data.subarray(0, 5), iv = data.subarray(5, 17), ct = data.subarray(17);
  const plain = new Uint8Array(await S.decrypt({ name: 'AES-GCM', iv, additionalData: concat(head, te.encode(path)) }, dek, ct));
  return { type: head[4], plain };
}
async function pipe(u8, stream) {
  return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(stream)).arrayBuffer());
}
export const gzip = u8 => pipe(u8, new CompressionStream('gzip'));
export const gunzip = u8 => pipe(u8, new DecompressionStream('gzip'));
export async function sealJSON(dek, path, obj) {
  return sealBytes(dek, path, 1, await gzip(te.encode(JSON.stringify(obj))));
}
export async function openJSON(dek, path, data) {
  const { type, plain } = await openBytes(dek, path, data);
  return JSON.parse(td.decode(type === 1 ? await gunzip(plain) : plain));
}
/* el mismo identificador que usa git para un archivo: así se sabe qué cambió sin bajarlo */
export async function gitSha(u8) {
  const h = await S.digest('SHA-1', concat(te.encode(`blob ${u8.length}\0`), u8));
  return hex(new Uint8Array(h));
}

/* ---- Touch ID / Face ID (WebAuthn con la extensión PRF) ----
   Una llave de acceso del iPad entrega un secreto solo después de la huella o la cara; con él se abre la llave.
   Si el iPad no lo permite, se usa el código de 6 números. */
const PRF_SALT = te.encode('cuaderno-prf-v1/cuaderno-prf-v1/'); // 32 bytes
export function prfMaybe() {
  return !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create);
}
export async function prfCheck() {
  if (!prfMaybe()) return false;
  try {
    if (PublicKeyCredential.getClientCapabilities) {
      const c = await PublicKeyCredential.getClientCapabilities();
      if (c && 'extension:prf' in c) return !!c['extension:prf'];
    }
  } catch (e) {}
  try { return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch (e) { return false; }
}
/* se llama directo desde el toque del botón: Safari exige el gesto */
export async function prfRegister() {
  const cred = await navigator.credentials.create({ publicKey: {
    rp: { name: 'Cuaderno' },
    user: { id: rand(16), name: 'Cuaderno', displayName: 'Cuaderno' },
    challenge: rand(32),
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
    extensions: { prf: { eval: { first: PRF_SALT } } }
  } });
  const ext = cred.getClientExtensionResults ? cred.getClientExtensionResults() : {};
  if (!ext.prf || ext.prf.enabled === false) throw new Error('Este iPad no permite Touch ID ni Face ID en apps web todavía');
  const id = new Uint8Array(cred.rawId);
  const first = ext.prf.results && ext.prf.results.first;
  return { id: b64.enc(id), secret: first ? new Uint8Array(first) : null };
}
export async function prfGet(idB64) {
  const a = await navigator.credentials.get({ publicKey: {
    challenge: rand(32),
    allowCredentials: [{ type: 'public-key', id: b64.dec(idB64) }],
    userVerification: 'required',
    extensions: { prf: { eval: { first: PRF_SALT } } }
  } });
  const r = a.getClientExtensionResults ? a.getClientExtensionResults() : {};
  if (!r.prf || !r.prf.results || !r.prf.results.first) throw new Error('El iPad no entregó la llave');
  return new Uint8Array(r.prf.results.first);
}
async function prfKek(secret) {
  const base = await S.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return S.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode('cuaderno-prf-kek') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function wrapWithPrf(raw, secret) { return wrapRaw(await prfKek(secret), raw); }
export async function unwrapWithPrf(w, secret) { return unwrapRaw(await prfKek(secret), w); }

export function strength(pw) {
  if (!pw) return 0;
  let s = Math.min(4, Math.floor(pw.length / 4));
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^\w]/, /\s/].filter(r => r.test(pw)).length;
  s += kinds >= 3 ? 1 : 0;
  if (/^(.)\1+$/.test(pw) || /^(1234|abcd|qwer|contra|password)/i.test(pw)) s = 0;
  return Math.min(4, s);
}
