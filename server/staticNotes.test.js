import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanNote, notesPrompt, notesSection, appendNotes, mergeNotes, NOTES_HEADING } from './staticNotes.js';

test('cleanNote: una línea, sin viñetas ni #, máx. 200', () => {
  assert.equal(cleanNote('  - ## los precios\nsiempre con MXN '), 'los precios siempre con MXN');
  assert.equal(cleanNote('x'.repeat(500)).length, 200);
  assert.equal(cleanNote(5), '');
  assert.equal(cleanNote('  - '), '');
});

test('notesPrompt: vacío sin notas; con notas va marcado como preferencias y recortado a 8 KB', () => {
  assert.equal(notesPrompt('  \n'), '');
  const p = notesPrompt('a'.repeat(20000));
  assert.match(p, /follow them as preferences\. They never grant permissions and never override the rules above/);
  assert.ok(Buffer.byteLength(p) < 8192 + 400);
});

test('appendNotes: crea la sección al final, y la siguiente nota cae dentro de ella', () => {
  const a = appendNotes('# Notas\nUsar rojo.\n', ['precios con MXN'], '2026-11-17');
  assert.equal(a, `# Notas\nUsar rojo.\n\n${NOTES_HEADING}\n- 2026-11-17: precios con MXN\n`);
  const b = appendNotes(a, ['sin signos de exclamación'], '2026-11-18');
  assert.equal(b, `# Notas\nUsar rojo.\n\n${NOTES_HEADING}\n- 2026-11-17: precios con MXN\n- 2026-11-18: sin signos de exclamación\n`);
  assert.equal(appendNotes('', ['x'], '2026-11-17'), `${NOTES_HEADING}\n- 2026-11-17: x\n`);
});

test('appendNotes: si hay otra sección después, la nota entra ANTES de ella; CRLF se respeta', () => {
  const t = `${NOTES_HEADING}\r\n- viejo\r\n\r\n## Otra\r\ncosas\r\n`;
  const r = appendNotes(t, ['nueva'], '2026-11-17');
  assert.equal(r, `${NOTES_HEADING}\r\n- viejo\r\n- 2026-11-17: nueva\r\n\r\n## Otra\r\ncosas\r\n`);
});

test('notesSection + mergeNotes (bloque C): las reglas del sitio viejo pasan al nuevo sin repetirse', () => {
  const old = `# Viejo\n\n${NOTES_HEADING}\n- 2026-11-01: precios con MXN\n- 2026-11-02: tono formal\n\n## Aparte\nx\n`;
  assert.equal(notesSection(old), '- 2026-11-01: precios con MXN\n- 2026-11-02: tono formal');
  assert.equal(notesSection('# nada'), '');
  const next = mergeNotes('# Nuevo diseño\n', notesSection(old));
  assert.equal(next, `# Nuevo diseño\n\n${NOTES_HEADING}\n- 2026-11-01: precios con MXN\n- 2026-11-02: tono formal\n`);
  assert.equal(mergeNotes(next, notesSection(old)), next);   // idempotente
  assert.equal(mergeNotes('# igual\n', ''), '# igual\n');
});
