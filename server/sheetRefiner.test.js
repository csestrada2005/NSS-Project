import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSheet, enforceSheet, sheetMarkdown, sheetSystem, sheetUser, proposedCount, canon } from '../src/utils/sheetRefiner.js';
import { exactTexts, sheetChrome, clientSheetText } from '../src/utils/clientSheet.js';

// 2026-10-29 — 6D-P/P2b: el refinador de prompt (la parte sin IA). Los extractos son MÍNIMOS y escritos a mano para reproducir los residuos
// que lista el doc de diseño (no son los PDFs reales de Priority).
const PROMPT = 'Sitio de Priority, aseguradora. Una sola página.';
const MATERIAL = [
  'BRIEF — Fase 2A del proyecto. Herramienta: NEBU Studio. Alcance: instalación de Claude como motor de atención.',
  'Claim: «Bienestar para tu futuro». Esto es lo que de nimos como promesa de marca.',
  'Servicios: Seguros de vida, gastos médicos y retiro para bene ciarios de toda la familia.',
  'Contacto (papelería 2017): Av. Reforma 120, Ciudad de México. Tel. 55 1234 5678. contacto@prioritygroup.mx. Web priority.mx',
  'Manual de identidad diseñado por Buró. Contacto de la agencia: hola@somosburo.mx',
  'Colocar aquí únicamente los logotipos de aseguradoras con relación vigente.',
  'Pregunta de cierre: «¿Qué necesitas proteger, revisar o construir?»',
  'Texto legal: Priority Group opera como agente de seguros conforme a la ley, sin garantizar ningún resultado.',
  'Referencia: https://claude.ai/chat/abc123 (conversación previa).',
].join('\n');
const INPUT = { prompt: PROMPT, answers: [{ question: '¿Tienes oficina?', answer: 'Sí, en Reforma 120' }], material: MATERIAL };

const L = (t, o = 'cliente') => ({ t, o });
const base = (extra = {}) => ({ what: [], facts: [], rules: [], exact: [], structure: [], invented: [], never: [], pending: [], ...extra });
const run = (sheet) => enforceSheet(sheet, INPUT);
const allText = (s) => JSON.stringify(s);

test('parseSheet: lo ilegible da null; un origen raro cae a «propuesta»; invented siempre es propuesta', () => {
  for (const bad of ['', 'no es json', '{"what": "x"}', '{}', undefined]) assert.equal(parseSheet(bad), null);
  const s = parseSheet(JSON.stringify({ what: [{ t: 'Una aseguradora', o: 'inventado por mí' }, { t: 'Sirve a familias', o: 'archivo:brief.pdf' }], invented: [{ t: 'Ejemplo', o: 'cliente' }], pending: ['¿Dirección?'] }));
  assert.deepEqual(s.what.map((l) => l.o), ['propuesta', 'archivo:brief.pdf']);
  assert.equal(s.invented[0].o, 'propuesta');
  assert.deepEqual(s.pending, [{ t: '¿Dirección?' }]);
});

test('regla 1: la «fi» perdida no estorba; una palabra cambiada se restituye; lo que no está se quita', () => {
  const { sheet, report } = run(base({ exact: [
    L('Esto es lo que definimos como promesa de marca.', 'archivo:brief.pdf'), // «de nimos» en el PDF
    L('Bienestar para tu futuro', 'archivo:brief.pdf'),
    L('¿Qué necesitas proteger, revisar o construir hoy?', 'archivo:brief.pdf'), // la IA agregó «hoy»
    L('Somos los mejores del mundo en todo', 'propuesta'),
    L('Una frase que nadie dijo jamás en ningún lado', 'cliente'),
  ] }));
  assert.equal(sheet.exact[0].t, 'Esto es lo que definimos como promesa de marca.');
  assert.equal(sheet.exact[1].t, 'Bienestar para tu futuro');
  assert.match(sheet.exact[2].t, /^Pregunta de cierre: «¿Qué necesitas proteger, revisar o construir\?»$/); // restituido del original
  assert.equal(sheet.exact.length, 3);
  assert.equal(report.restored, 1);
  assert.ok(report.removed.some((r) => r.rule === 1 && /propuesta/.test(r.why)));
  assert.ok(sheet.pending.some((p) => /texto/i.test(p.t)));
  assert.equal(canon('de nimos'), canon('definimos'));
});

test('regla 2: un hecho con número, correo o nombre que no está en la entrada se quita; los reales se quedan', () => {
  const { sheet, report } = run(base({ facts: [
    L('Teléfono 55 1234 5678', 'archivo:brief.pdf'),
    L('Correo contacto@prioritygroup.mx', 'archivo:brief.pdf'),
    L('Fundada en 1998', 'archivo:brief.pdf'),
    L('Correo ventas@otraempresa.com', 'archivo:brief.pdf'),
    L('Oficina en Monterrey', 'archivo:brief.pdf'),
    L('Atiende a más familias', 'propuesta'),
  ] }));
  assert.deepEqual(sheet.facts.map((l) => l.t), ['Teléfono 55 1234 5678', 'Correo contacto@prioritygroup.mx']);
  assert.equal(report.removed.filter((r) => r.rule === 2).length, 4);
});

test('regla 3: una línea propuesta no trae números, correos, precios, fechas ni nombres nuevos', () => {
  const { sheet } = run(base({
    what: [L('Una aseguradora para familias', 'propuesta'), L('Atendemos desde 1998', 'propuesta'), L('Escríbenos a hola@x.com', 'propuesta'), L('Asesoría en Lisboa', 'propuesta')],
    structure: [{ section: 'Hero', lines: [L('Protege lo que más quieres', 'propuesta'), L('Desde $299 al mes', 'propuesta'), L('Abierto desde enero', 'propuesta')] }],
  }));
  assert.deepEqual(sheet.what.map((l) => l.t), ['Una aseguradora para familias']);
  assert.deepEqual(sheet.structure[0].lines.map((l) => l.t), ['Protege lo que más quieres']);
  assert.equal(proposedCount(sheet), 2);
});

test('regla 4: el correo de la agencia sale, la pregunta no lo repite, y el de prioritygroup.mx se queda', () => {
  const { sheet } = run(base({ facts: [L('hola@somosburo.mx', 'archivo:manual.pdf'), L('contacto@prioritygroup.mx', 'archivo:manual.pdf')] }));
  assert.deepEqual(sheet.facts.map((l) => l.t), ['contacto@prioritygroup.mx']);
  assert.ok(sheet.pending.some((p) => /quien hizo tu material/.test(p.t)));
  assert.doesNotMatch(allText(sheet), /somosburo/);
});

test('regla 5: Fase 2A, NEBU y Claude no llegan a la ficha', () => {
  const { sheet, report } = run(base({
    what: [L('Aseguradora', 'cliente'), L('Fase 2A del proyecto', 'archivo:brief.pdf')],
    facts: [L('Herramienta: NEBU Studio', 'archivo:brief.pdf'), L('Instalación de Claude como motor de atención', 'archivo:brief.pdf')],
  }));
  assert.deepEqual(sheet.what.map((l) => l.t), ['Aseguradora']);
  assert.equal(sheet.facts.length, 0);
  assert.equal(report.removed.filter((r) => r.rule === 5).length, 3);
  assert.doesNotMatch(allText(sheet), /nebu|claude|fase 2a/i);
});

test('regla 6: la instrucción de los logos no es contenido; si la IA ya la hizo regla, se queda', () => {
  const { sheet } = run(base({
    rules: [L('No mostrar logos ni nombres de aseguradoras hasta confirmarlas', 'archivo:brief.pdf')],
    structure: [{ section: 'Respaldo', lines: [L('Colocar aquí únicamente los logotipos de aseguradoras con relación vigente.', 'archivo:brief.pdf')] }],
  }));
  assert.equal(sheet.rules.length, 1);
  assert.equal(sheet.structure[0].lines.length, 0);
  assert.ok(sheet.pending.some((p) => /instrucción/.test(p.t) && /logotipos/.test(p.t)));
});

test('regla 7: un link de claude.ai va a Pendientes, una sola vez, sin hacer como que se leyó', () => {
  const { sheet } = run(base({ what: [L('Aseguradora', 'cliente')] }));
  const asks = (s) => s.pending.filter((p) => /súbelo como archivo/.test(p.t));
  assert.equal(asks(sheet).length, 1);
  assert.doesNotMatch(allText(sheet), /claude/i); // el sitio no se nombra en la ficha
  assert.equal(asks(enforceSheet(sheet, INPUT).sheet).length, 1);
});

test('la ficha se escribe en DESIGN.md con los títulos que P1 lee; los textos exactos van sin etiqueta', () => {
  const { sheet } = run(base({
    what: [L('Aseguradora para familias', 'cliente')],
    rules: [L('Una sola página, sin menú', 'cliente')],
    exact: [L('Bienestar para tu futuro', 'archivo:brief.pdf')],
    structure: [{ section: 'Hero', lines: [L('Protege lo que más quieres', 'propuesta')] }],
    never: [L('Sin testimonios inventados', 'cliente')],
  }));
  const md = `# Design Brief\n\n## Brand\n\n- x\n\n${sheetMarkdown(sheet)}\n## Palette\n\n- y\n`;
  assert.match(md, /^### Reglas obligatorias$/m);
  assert.deepEqual(exactTexts(md), ['Bienestar para tu futuro']);
  assert.deepEqual(sheetChrome(md), { present: true, noHeader: true, noFooter: false });
  assert.match(clientSheetText(md), /#### Hero\n- Protege lo que más quieres \(propuesta\)/);
  assert.doesNotMatch(clientSheetText(md), /## Palette/);
});

test('lo que se le pide: sin colores ni letras, con los tres orígenes y la regla del link; la entrada trae todo el material', () => {
  const sys = sheetSystem();
  for (const w of ['"cliente"', '"archivo:', '"propuesta"', 'claude.ai', 'colors and fonts', 'third parties']) assert.ok(sys.includes(w), w);
  const big = 'x'.repeat(40_000);
  const user = sheetUser({ prompt: 'p', answers: [{ question: 'q', answer: 'a' }], material: big });
  assert.ok(user.includes(big));
  assert.match(user, /q → a/);
});

// --- FIX-P (2026-10-31): la red del refinador ---
// Texto de Priority reproducido a mano: ni «20 años», ni «5,000», ni «Monterrey» ni «GNP» están en la entrada (si estuvieran, esas líneas se quedarían).
const PRIORITY_MATERIAL = [
  'Priority Group — Bienestar para tu futuro.',
  'Primero de nimos para qué quieres construir ese capital.',
  'Contacto: Av. 20 de Noviembre 120, Puebla. Tel. 2227 65 05 27. Correo: raymundoprior@prioritygroup.mx',
  'Manual de identidad. Contacto de la agencia: hola@somosburo.mx',
  'Horario de atención: lunes a viernes.',
].join('\n');
const FIX_INPUT = { projectName: 'Priority', prompt: 'Sitio de Priority, aseguradora.', answers: [], material: PRIORITY_MATERIAL };
const fix = (sheet) => enforceSheet(sheet, FIX_INPUT);

test('FIX-P 2: una cifra suelta debe aparecer junto a su palabra; «20» en otro lado del material no basta', () => {
  const { sheet } = fix(base({ facts: [
    L('Más de 20 años de experiencia', 'archivo:brief.pdf'),
    L('Dirección: Av. 20 de Noviembre 120', 'archivo:brief.pdf'),
  ] }));
  assert.deepEqual(sheet.facts.map((l) => l.t), ['Dirección: Av. 20 de Noviembre 120']);
});

test('FIX-P 1+2: en Estructura una línea «archivo» con cifras inventadas pasa a propuesta y se quita; la regla 2 ya no solo mira Hechos', () => {
  const { sheet, report } = fix(base({ structure: [{ section: 'Inicio', lines: [
    L('Más de 20 años cuidando a 5,000 familias en Puebla', 'archivo:brief.pdf'),
    L('Con Seguros Monterrey y GNP', 'cliente'),
    L('Bienestar para tu futuro', 'archivo:brief.pdf'),
    L('Primero definimos para qué quieres construir ese capital.', 'archivo:brief.pdf'),
  ] }] }));
  assert.deepEqual(sheet.structure[0].lines.map((l) => l.t), ['Bienestar para tu futuro', 'Primero definimos para qué quieres construir ese capital.']);
  assert.equal(report.demoted.length, 2);
  assert.ok(report.removed.filter((r) => r.rule === 3).length >= 2);
});

test('FIX-P 1: en Hechos se sigue quitando directo, sin pasar por propuesta', () => {
  const { sheet, report } = fix(base({ facts: [L('Con 5,000 familias', 'archivo:brief.pdf')] }));
  assert.equal(sheet.facts.length, 0);
  assert.equal(report.demoted.length, 0);
});

test('FIX-P 2: el teléfono se compara por sus dígitos seguidos; otro teléfono no pasa', () => {
  const { sheet } = fix(base({ facts: [
    L('Teléfono 2227 65 05 27', 'archivo:brief.pdf'),
    L('Teléfono 22-27-65-05-27', 'archivo:brief.pdf'),
    L('Teléfono 2227 65 05 99', 'archivo:brief.pdf'),
  ] }));
  assert.deepEqual(sheet.facts.map((l) => l.t), ['Teléfono 2227 65 05 27', 'Teléfono 22-27-65-05-27']);
});

test('FIX-P 3: un correo cuyo dominio no lleva el nombre del negocio va a Pendientes con el dato; el del negocio se queda', () => {
  const { sheet } = fix(base({ facts: [
    L('Correo: hola@somosburo.mx', 'archivo:manual.pdf'),
    L('Correo: raymundoprior@prioritygroup.mx', 'archivo:brief.pdf'),
  ] }));
  assert.deepEqual(sheet.facts.map((l) => l.t), ['Correo: raymundoprior@prioritygroup.mx']);
  assert.ok(sheet.pending.some((p) => p.t === '¿Este contacto es tuyo? hola@somosburo.mx'));
});

test('FIX-P 3: sin nombre de proyecto no se juzga, y un correo que el dueño escribió él mismo se respeta', () => {
  // Material sin la palabra «agencia» cerca: solo la regla del dominio podría juzgarlo, y sin nombre no actúa.
  const noName = enforceSheet(base({ facts: [L('Correo: hola@somosburo.mx', 'archivo:manual.pdf')] }), { prompt: 'Sitio', projectName: '', material: 'Correo: hola@somosburo.mx' });
  assert.equal(noName.sheet.facts.length, 1);
  const own = enforceSheet(base({ facts: [L('Correo: dueno@gmail.com', 'cliente')] }), { ...FIX_INPUT, prompt: 'Mi correo es dueno@gmail.com' });
  assert.deepEqual(own.sheet.facts.map((l) => l.t), ['Correo: dueno@gmail.com']);
  assert.equal(own.sheet.pending.filter((p) => /contacto es tuyo/.test(p.t)).length, 0);
});

test('FIX-P: lo que debe quedarse se queda (correo del negocio, teléfono, claim, frase con la «fi» perdida)', () => {
  const { sheet } = fix(base({
    facts: [L('Correo: raymundoprior@prioritygroup.mx', 'archivo:brief.pdf'), L('Teléfono 2227 65 05 27', 'archivo:brief.pdf')],
    exact: [L('Bienestar para tu futuro', 'archivo:brief.pdf')],
    structure: [{ section: 'Inicio', lines: [L('Primero definimos para qué quieres construir ese capital.', 'archivo:brief.pdf')] }],
  }));
  assert.equal(sheet.facts.length, 2);
  assert.equal(sheet.exact.length, 1);
  assert.equal(sheet.structure[0].lines.length, 1);
});

test('Z3: CTA, FAQ, SEO, URL y PDF no son nombres propios; GNP sí cuenta', () => {
  const { sheet } = fix(base({
    rules: [L('Botón CTA primario que lleva al formulario más abajo en la página.', 'archivo:brief.pdf')],
    structure: [{ section: 'Inicio', lines: [
      L('Con Seguros Monterrey y GNP', 'cliente'),
      L('Sección de FAQ con SEO básico y la URL del PDF.', 'archivo:brief.pdf'),
    ] }],
  }));
  assert.deepEqual(sheet.rules.map((l) => l.t), ['Botón CTA primario que lleva al formulario más abajo en la página.']);
  assert.deepEqual(sheet.structure[0].lines.map((l) => l.t), ['Sección de FAQ con SEO básico y la URL del PDF.']);
});
