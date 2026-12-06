// ---------------------------------------------------------------------------
// docText — CLIP3 (2026-12-06): el texto de un Word (.docx), un Excel (.xlsx) o un CSV para que la IA lo LEA en un retoque.
// Solo texto y tablas (las imágenes dentro de un Word no se ven). Un PDF no pasa por aquí: Claude lo lee directo.
// Nunca ejecuta nada del archivo: abre el zip y lee el XML como texto.
// ---------------------------------------------------------------------------
import JSZip from 'jszip';

export const DOC_TEXT_CHARS = 100_000;   // ≈ 25-30 mil tokens por documento; lo demás se corta y se avisa

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const CSV_MIME = 'text/csv';

const unescapeXml = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&');

const cut = (text) => {
  const t = text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t.length > DOC_TEXT_CHARS ? { text: t.slice(0, DOC_TEXT_CHARS), truncated: true } : { text: t, truncated: false };
};

const bad = (name) => Object.assign(new Error(`No pude leer «${name}».`), { code: 'DOC_UNREADABLE' });

/** Word: un párrafo por renglón; en una tabla, las celdas van separadas por « | ». */
function docxText(xml) {
  return xml
    .replace(/<w:tc\b[\s\S]*?<\/w:tc>/g, (cell) => cell.replace(/<\/w:p>/g, ' '))   // varios párrafos en una celda: un renglón
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:tc>/g, ' | ')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g, (_, t) => `\u0000${t}\u0001`)
    .replace(/<[^>]+>/g, '')
    .replace(/\u0000([\s\S]*?)\u0001/g, (_, t) => unescapeXml(t))
    .replace(/ +\| +/g, ' | ')
    .replace(/ \| \n/g, '\n');
}

/** Excel: cada hoja con su nombre y sus filas (celdas separadas por « | »). Números y fórmulas: el último valor calculado. */
async function xlsxText(zip) {
  const read = async (p) => (zip.file(p) ? zip.file(p).async('string') : null);
  const shared = [];
  const ss = await read('xl/sharedStrings.xml');
  if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(unescapeXml([...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join('')));
  const wb = (await read('xl/workbook.xml')) ?? '';
  const names = [...wb.matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map((m) => unescapeXml(m[1]));
  const sheets = Object.keys(zip.files).filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/.test(p))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1]));
  const out = [];
  for (const [i, p] of sheets.entries()) {
    const xml = await read(p);
    const rows = [];
    for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const type = /\bt="([^"]+)"/.exec(c[1])?.[1];
        const body = c[2] ?? '';
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        if (type === 's') cells.push(shared[Number(v)] ?? '');
        else if (type === 'inlineStr') cells.push(unescapeXml([...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join('')));
        else cells.push(v === undefined ? '' : unescapeXml(v));
      }
      while (cells.length && cells[cells.length - 1] === '') cells.pop();
      if (cells.length) rows.push(cells.join(' | '));
    }
    out.push(`## ${names[i] ?? `Hoja ${i + 1}`}\n${rows.join('\n')}`);
  }
  return out.join('\n\n');
}

/**
 * @param {{ name: string, mime: string, buf: Buffer }} doc
 * @returns {Promise<{ text: string, truncated: boolean }>} lanza DOC_UNREADABLE (dañado, vacío o sin texto)
 */
export async function documentText({ name, mime, buf }) {
  let text = '';
  if (mime === CSV_MIME) text = buf.toString('utf8').replace(/^﻿/, '');
  else if (mime === DOCX_MIME || mime === XLSX_MIME) {
    let zip;
    try { zip = await JSZip.loadAsync(buf); } catch { throw bad(name); }
    if (mime === DOCX_MIME) {
      const xml = zip.file('word/document.xml');
      if (!xml) throw bad(name);
      text = docxText(await xml.async('string'));
    } else {
      if (!zip.file('xl/workbook.xml')) throw bad(name);
      text = await xlsxText(zip);
    }
  } else throw bad(name);
  const r = cut(text);
  if (!r.text) throw Object.assign(new Error(`«${name}» no tiene texto que leer.`), { code: 'DOC_EMPTY' });
  return r;
}
