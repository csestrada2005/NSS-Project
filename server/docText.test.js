import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { documentText, DOCX_MIME, XLSX_MIME, CSV_MIME, DOC_TEXT_CHARS } from './docText.js';

// CLIP3: lo que importa es que la IA reciba el texto y las tablas tal cual (precios, nombres), y que un archivo dañado dé un motivo claro.
const zipOf = async (files) => { const z = new JSZip(); for (const [p, c] of Object.entries(files)) z.file(p, c); return z.generateAsync({ type: 'nodebuffer' }); };

test('Word: párrafos por renglón, tabla con « | », entidades y acentos', async () => {
  const xml = '<w:document><w:body><w:p><w:r><w:t>Menú de Juul</w:t></w:r></w:p>'
    + '<w:p><w:r><w:t xml:space="preserve">Café &amp; pan </w:t></w:r><w:r><w:t>$45</w:t></w:r></w:p>'
    + '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Latte</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>$60</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
  const r = await documentText({ name: 'menu.docx', mime: DOCX_MIME, buf: await zipOf({ 'word/document.xml': xml }) });
  assert.equal(r.truncated, false);
  assert.match(r.text, /^Menú de Juul\nCafé & pan \$45\n/);
  assert.match(r.text, /\nLatte \| \$60$/);
  assert.doesNotMatch(r.text, /<|w:t/);
});

test('Excel: hojas con nombre, textos compartidos, números e inline', async () => {
  const buf = await zipOf({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Precios" sheetId="1"/></sheets></workbook>',
    'xl/sharedStrings.xml': '<sst><si><t>Producto</t></si><si><t>Precio</t></si><si><t>Juul &lt;negro&gt;</t></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
      + '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>700</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>Extra</t></is></c></row></sheetData></worksheet>',
  });
  const r = await documentText({ name: 'p.xlsx', mime: XLSX_MIME, buf });
  assert.equal(r.text, '## Precios\nProducto | Precio\nJuul <negro> | 700\nExtra');
});

test('CSV tal cual (sin BOM); largo se corta y avisa', async () => {
  assert.equal((await documentText({ name: 'a.csv', mime: CSV_MIME, buf: Buffer.from('﻿a,b\n1,2') })).text, 'a,b\n1,2');
  const long = await documentText({ name: 'l.csv', mime: CSV_MIME, buf: Buffer.from('x'.repeat(DOC_TEXT_CHARS + 10)) });
  assert.deepEqual([long.text.length, long.truncated], [DOC_TEXT_CHARS, true]);
});

test('dañado, sin la parte esperada, vacío o tipo raro: error con motivo claro', async () => {
  await assert.rejects(documentText({ name: 'x.docx', mime: DOCX_MIME, buf: Buffer.from('no zip') }), (e) => e.code === 'DOC_UNREADABLE' && /x\.docx/.test(e.message));
  await assert.rejects(documentText({ name: 'y.xlsx', mime: XLSX_MIME, buf: await zipOf({ 'a.txt': 'x' }) }), (e) => e.code === 'DOC_UNREADABLE');
  await assert.rejects(documentText({ name: 'v.csv', mime: CSV_MIME, buf: Buffer.from('  \n') }), (e) => e.code === 'DOC_EMPTY');
  await assert.rejects(documentText({ name: 'z.bin', mime: 'application/octet-stream', buf: Buffer.from('x') }), (e) => e.code === 'DOC_UNREADABLE');
});
