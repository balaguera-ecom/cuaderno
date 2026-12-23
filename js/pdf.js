/* PDF sin librerías: cada hoja va como una imagen. Las hojas del cuaderno salen en tamaño carta/A4. */

const enc = new TextEncoder();
function utf16hex(s) {
  let h = 'FEFF';
  for (const ch of String(s)) { const c = ch.codePointAt(0); if (c > 0xffff) { const v = c - 0x10000; h += (0xd800 + (v >> 10)).toString(16).padStart(4, '0') + (0xdc00 + (v & 1023)).toString(16).padStart(4, '0'); } else h += c.toString(16).padStart(4, '0'); }
  return `<${h.toUpperCase()}>`;
}
/* items: [{ cv: canvas o función que lo dibuja, page: true|false }]. Se dibuja y se suelta una hoja a la vez. */
export async function makePdf(items, title = 'Cuaderno', progress = () => {}) {
  const parts = [], offs = [];
  let pos = 0;
  const add = x => { const u = typeof x === 'string' ? enc.encode(x) : x; parts.push(u); pos += u.length; };
  const obj = n => { offs[n] = pos; add(`${n} 0 obj\n`); };
  add(new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 37, 226, 227, 207, 211, 10]));
  const n = items.length, kids = items.map((_, i) => `${3 + i * 3} 0 R`).join(' '), info = 3 + n * 3;
  obj(1); add('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  obj(2); add(`<< /Type /Pages /Kids [${kids}] /Count ${n} >>\nendobj\n`);
  for (let i = 0; i < n; i++) {
    const it = items[i], page = it.page;
    const cv = typeof it.cv === 'function' ? await it.cv() : it.cv;
    const blob = await new Promise(ok => cv.toBlob(ok, 'image/jpeg', .9));
    const jpg = new Uint8Array(await blob.arrayBuffer());
    const W = cv.width, H = cv.height;
    let pw, ph;
    if (page) { pw = 595.28; ph = 841.89; } else { const k = 841.89 / Math.max(W, H); pw = W * k; ph = H * k; }
    pw = Math.round(pw * 100) / 100; ph = Math.round(ph * 100) / 100;
    const p = 3 + i * 3;
    obj(p); add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im${i} ${p + 1} 0 R >> >> /Contents ${p + 2} 0 R >>\nendobj\n`);
    obj(p + 1); add(`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`); add(jpg); add('\nendstream\nendobj\n');
    const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im${i} Do Q`;
    obj(p + 2); add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`);
    cv.width = cv.height = 0;
    progress(i + 1, n);
  }
  obj(info); add(`<< /Title ${utf16hex(title)} /Producer (Cuaderno) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}) >>\nendobj\n`);
  const xref = pos, size = info + 1;
  let x = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let k = 1; k < size; k++) x += `${String(offs[k]).padStart(10, '0')} 00000 n \n`;
  add(x + `trailer\n<< /Size ${size} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
