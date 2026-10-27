import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyMaterial, addMaterial, MAX_MATERIAL_FILES, MAX_MATERIAL_PDF_BYTES, MAX_MATERIAL_IMAGE_BYTES } from '../src/utils/materialFiles.js';

// 2026-10-27 — 6D-1: qué material puede traer el cliente al crear un proyecto.
const f = (name, type, size = 1000) => ({ name, type, size });

test('PDF e imágenes valen; los topes son los del almacén (PDF 20 MB, imagen 10 MB)', () => {
  assert.deepEqual(classifyMaterial(f('manual.pdf', 'application/pdf')), { ok: true, kind: 'document' });
  for (const t of ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']) assert.deepEqual(classifyMaterial(f('x', t)), { ok: true, kind: 'image' }, t);
  assert.deepEqual(classifyMaterial(f('a.pdf', 'application/pdf', MAX_MATERIAL_PDF_BYTES)), { ok: true, kind: 'document' });
  assert.deepEqual(classifyMaterial(f('a.pdf', 'application/pdf', MAX_MATERIAL_PDF_BYTES + 1)), { ok: false, reason: 'too_large' });
  assert.deepEqual(classifyMaterial(f('a.png', 'image/png', MAX_MATERIAL_IMAGE_BYTES + 1)), { ok: false, reason: 'too_large' });
  assert.deepEqual(classifyMaterial(f('a.png', 'image/png', 0)), { ok: false, reason: 'empty' });
});

test('los archivos de diseño (.ai, .psd, .fig…) se rechazan con su propio motivo, aunque el navegador les ponga un tipo cualquiera', () => {
  for (const name of ['logo.ai', 'LOGO.AI', 'cartel.psd', 'marca.fig', 'kit.sketch', 'arte.eps', 'libro.indd']) {
    assert.deepEqual(classifyMaterial(f(name, 'application/octet-stream')), { ok: false, reason: 'design' }, name);
  }
  assert.deepEqual(classifyMaterial(f('logo.ai', 'application/pdf')), { ok: false, reason: 'design' }, 'un .ai que dice ser PDF tampoco se lee');
});

test('Word, Excel, CSV y demás no se leen todavía: «unsupported»', () => {
  for (const [name, type] of [['datos.xlsx', 'application/vnd.ms-excel'], ['brief.docx', 'application/msword'], ['lista.csv', 'text/csv'], ['a.txt', 'text/plain'], ['a.zip', 'application/zip']]) {
    assert.deepEqual(classifyMaterial(f(name, type)), { ok: false, reason: 'unsupported' }, name);
  }
});

test('addMaterial: suma los que valen, no repite, respeta el tope de archivos y dice por qué rechazó cada uno', () => {
  const first = addMaterial([], [f('a.pdf', 'application/pdf'), f('b.png', 'image/png'), f('logo.ai', 'x'), f('c.csv', 'text/csv')]);
  assert.deepEqual(first.accepted.map((x) => x.name), ['a.pdf', 'b.png']);
  assert.deepEqual(first.rejected, [{ name: 'logo.ai', reason: 'design' }, { name: 'c.csv', reason: 'unsupported' }]);
  const again = addMaterial(first.accepted, [f('a.pdf', 'application/pdf'), f('d.pdf', 'application/pdf')]);
  assert.deepEqual(again.accepted.map((x) => x.name), ['a.pdf', 'b.png', 'd.pdf']);
  assert.deepEqual(again.rejected, [{ name: 'a.pdf', reason: 'duplicate' }]);
  const many = addMaterial([], Array.from({ length: MAX_MATERIAL_FILES + 2 }, (_, i) => f(`f${i}.png`, 'image/png', 100 + i)));
  assert.equal(many.accepted.length, MAX_MATERIAL_FILES);
  assert.deepEqual(many.rejected.map((r) => r.reason), ['too_many', 'too_many']);
  // no muta la lista de entrada
  const base = [f('a.pdf', 'application/pdf')];
  addMaterial(base, [f('z.pdf', 'application/pdf')]);
  assert.equal(base.length, 1);
});
