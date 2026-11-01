import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { enforceSheet, sheetSystem, sheetUser } from '../src/utils/sheetRefiner.js';
import { fontSubstitutions, resolveBrandFonts } from '../src/utils/brandSheet.js';
import { tidyLabelValue } from '../src/utils/repeatedBlocks.js';
import { parseQuestions } from '../src/utils/briefQuestions.js';

// Bloque 3a (qa/WYRD_REFINADOR_Y_GENERADOR.md · A1–A3, A6–A9). Los casos son los de la ronda 3 de Priority.
const L = (t, o = 'cliente') => ({ t, o });
const base = (extra = {}) => ({ what: [], facts: [], rules: [], exact: [], structure: [], invented: [], never: [], pending: [], ...extra });
const run = (sheet, material = 'Brief de Priority. Botón de envío. Aseguradoras. Diseño.') => enforceSheet(sheet, { prompt: 'Sitio de Priority', answers: [], material });
const texts = (arr) => arr.map((l) => l.t);

test('A7: letras y colores no se quedan en Hechos (caso Priority), y lo demás sí', () => {
  const { sheet, report } = run(base({ facts: [
    L('Tipografía titulares: Gotham Black', 'archivo:m.pdf'),
    L('Tipografía cuerpo: Avenir Next', 'archivo:m.pdf'),
    L('Color principal: Azul marino Pantone 289C', 'archivo:m.pdf'),
    L('Color secundario: Cian #00B5E2', 'archivo:m.pdf'),
    L('Colores disponibles del producto: rojo y azul', 'cliente'),
  ] }), 'Tipografía titulares: Gotham Black Tipografía cuerpo: Avenir Next Color principal: Azul marino Pantone 289C Color secundario: Cian #00B5E2 Colores disponibles del producto: rojo y azul');
  assert.deepEqual(texts(sheet.facts), ['Colores disponibles del producto: rojo y azul']);
  assert.equal(report.removed.filter((r) => r.rule === 'A7').length, 4);
});

test('A1: un valor por definir que no es de la experiencia sale y queda la pregunta', () => {
  const { sheet } = run(base({ structure: [{ section: 'Evento', lines: [L('Fecha del evento: por definir', 'propuesta'), L('Botón de envío: «Iniciar la conversación»', 'propuesta')] }] }));
  assert.deepEqual(texts(sheet.structure[0].lines), ['Botón de envío: «Iniciar la conversación»']);
  assert.ok(sheet.pending.some((p) => /Quedó sin definir: «Fecha del evento: por definir/.test(p.t)));
});

test('A1/A8 con el caso real de Priority: el botón de envío «a definir» termina como valor concreto, ni pregunta ni vacío', () => {
  const { sheet, report } = run(base({ structure: [{ section: 'Contacto', lines: [L('Botón de envío: texto a definir en diseño, tono cálido y sin presión', 'propuesta')] }] }));
  assert.deepEqual(sheet.structure[0].lines, [{ t: 'Botón de envío: Iniciar la conversación', o: 'propuesta' }]);
  assert.deepEqual(sheet.pending, []);
  assert.equal(report.removed.length, 0);
  // sin el tono cálido, el genérico bueno; en inglés, en inglés
  assert.equal(run(base({ structure: [{ section: 'C', lines: [L('Botón de envío: a definir', 'propuesta')] }] })).sheet.structure[0].lines[0].t, 'Botón de envío: Enviar mensaje');
  assert.equal(run(base({ structure: [{ section: 'C', lines: [L('Submit button: TBD', 'propuesta')] }] })).sheet.structure[0].lines[0].t, 'Submit button: Send message');
  assert.equal(run(base({ structure: [{ section: 'C', lines: [L('Confirmación del formulario: por definir', 'propuesta')] }] })).sheet.structure[0].lines[0].t, 'Confirmación del formulario: Gracias, recibimos tu mensaje.');
});

test('A4: el refinador recibe la lista de archivos subidos con papel y medidas; sin archivos no hay sección', () => {
  const user = sheetUser({ prompt: 'x', answers: [], material: 'm', uploads: [
    { name: 'iam-direccion.webp', roles: ['illustration'], width: 1600, height: 2000 }, { name: 'logo.webp', roles: ['logo'], width: null, height: null }, { name: 'raro.png', roles: [] },
  ] });
  assert.match(user, /UPLOADED FILES/);
  assert.match(user, /- iam-direccion\.webp · illustration · 1600x2000 px/);
  assert.match(user, /- logo\.webp · logo\n/);
  assert.match(user, /- raro\.png · no role$/);
  assert.doesNotMatch(sheetUser({ prompt: 'x', answers: [], material: 'm' }), /UPLOADED FILES/);
});

test('A2: una pregunta de Falta saber no pide archivos; si solo pedía eso, desaparece', () => {
  const { sheet, report } = run(base({ pending: [
    { t: '¿Cuáles son las aseguradoras con las que trabajas? Por favor proporciona sus logotipos en archivo.' },
    { t: 'Sube tu logo en PNG.' },
    { t: '¿Cuál es tu dirección?' },
  ] }));
  assert.deepEqual(sheet.pending.map((p) => p.t), ['¿Cuáles son las aseguradoras con las que trabajas?', '¿Cuál es tu dirección?']);
  assert.equal(report.removed.filter((r) => r.rule === 'A2').length, 2);
});

test('A2: las preguntas propias de Wyrd (link ilegible) conservan su «súbelo como archivo»', () => {
  const { sheet } = run(base(), 'mira https://claude.ai/chat/abc123');
  assert.ok(sheet.pending.some((p) => /súbelo como archivo/.test(p.t)));
});

test('A3: ninguna línea de Estructura describe un hueco o un «próximamente»', () => {
  const { sheet } = run(base({ structure: [{ section: 'Aseguradoras', lines: [
    L('Espacio reservado para logotipos (pendiente de provisión por el cliente)', 'propuesta'),
    L('Próximamente: más aseguradoras', 'propuesta'),
    L('Logos de aseguradoras: solo si hay archivos; si no, la franja muestra únicamente los dos textos legales', 'propuesta'),
  ] }] }));
  assert.deepEqual(texts(sheet.structure[0].lines), ['Logos de aseguradoras: solo si hay archivos; si no, la franja muestra únicamente los dos textos legales']);
});

test('A9: una línea «archivo» de Estructura que el archivo no dice pasa a «propuesta»', () => {
  const { sheet } = run(base({ structure: [{ section: 'Inicio', lines: [L('Presentar una sola página con menú lateral deslizable plegable', 'archivo:brief.pdf')] }] }), 'Brief. Una sola página.');
  assert.equal(sheet.structure[0].lines[0].o, 'propuesta');
});

test('el prompt del refinador trae A1–A4, A7–A9', () => {
  const p = sheetSystem();
  for (const needle of ['to be defined', 'TYPE', 'NOTHING on the site', 'Place every image', 'No usado', 'none / do not show', 'must be true', 'Pantone']) assert.ok(p.includes(needle), needle);
});

test('A6: mayúscula inicial y punto final solo en etiquetas cortas', () => {
  assert.equal(tidyLabelValue('seguro de gastos médicos mayores.'), 'Seguro de gastos médicos mayores');
  assert.equal(tidyLabelValue('Seguro de vida.'), 'Seguro de vida');
  assert.equal(tidyLabelValue('Sabes qué cuidas y qué queda fuera, y cuál es el siguiente paso aquí.'), 'Sabes qué cuidas y qué queda fuera, y cuál es el siguiente paso aquí.');
  assert.equal(tidyLabelValue('cuando necesitas atención médica, no tienes que descifrar solo tu seguro. Tienes claridad.'), 'Cuando necesitas atención médica, no tienes que descifrar solo tu seguro. Tienes claridad.');
  assert.equal(tidyLabelValue('S.A. de C.V.'), 'S.A. de C.V.'); // otro punto adentro: se conserva
  assert.equal(tidyLabelValue('¿Qué cuidas?'), '¿Qué cuidas?'); // nada más: ni signos ni comillas
  assert.equal(tidyLabelValue('«hola»'), '«hola»');
});

test('A7: fuentes comerciales → libres, y lo que se avisa al dueño es lo que se aplica', () => {
  const subs = fontSubstitutions('Titulares: Gotham Black. Cuerpo: Avenir Next. Alterna: Proxima Nova Bold, Helvetica Neue, Montserrat.');
  assert.deepEqual(subs.map((s) => [s.from, s.to, s.weight]), [
    ['Gotham Black', 'Montserrat', 900], ['Avenir Next', 'Nunito Sans', null], ['Proxima Nova Bold', 'Montserrat', 700], ['Helvetica Neue', 'Archivo', null],
  ]);
  const real = resolveBrandFonts([{ name: 'Gotham Black', role: 'heading', weight: null }, { name: 'Avenir Next', role: 'body', weight: null }]);
  assert.deepEqual(real.override.heading, { family: 'Montserrat', weight: 900 });
  assert.equal(real.override.body.family, 'Nunito Sans');
});

test('A8: una pregunta de dato sobre algo que la experiencia necesita no llega a la pantalla', () => {
  const raw = JSON.stringify({ questions: [
    { q: '¿Qué mensaje de confirmación quieres tras enviar el formulario?', kind: 'data' },
    { q: '¿Cuál es el precio de la consulta inicial?', kind: 'data' },
  ] });
  assert.deepEqual(parseQuestions(raw).map((q) => q.q), ['¿Cuál es el precio de la consulta inicial?']);
});

test('A1 (regresión de la ficha real de Priority): «ayudamos a definir…» del cliente no se toca, ni en Estructura ni en Textos exactos', () => {
  const vida = 'Te ayudamos a definir a quién deseas proteger y a comprender si la suma asegurada y los beneficiarios siguen siendo congruentes con tu vida.';
  const card = 'Tarjeta 4 — Vida. Título: «Vida». Frase: «Cuidar la continuidad de quienes amas». Cuerpo: «' + vida + '»';
  const src = 'Tarjeta 4 — Vida. Título: Vida. Cuidar la continuidad de quienes amas. ' + vida;
  const { sheet, report } = run(base({
    exact: [L('Cuidar la continuidad de quienes amas', 'archivo:Servicios.pdf'), L(vida, 'archivo:Servicios.pdf')],
    structure: [{ section: 'Cinco áreas', lines: [L(card, 'archivo:Servicios.pdf'), L('Resumen: ayudamos a definir tu protección', 'propuesta')] }],
  }), src);
  assert.equal(sheet.exact.length, 2);
  assert.equal(sheet.structure[0].lines.length, 2);
  assert.deepEqual(sheet.pending, []);
  assert.equal(report.removed.filter((r) => r.rule === 'A1').length, 0);
  // y un marcador real que la IA propuso sí sale, aunque no sea de los que tienen valor genérico
  const m = run(base({ structure: [{ section: 'X', lines: [L('Título de la franja: por definir', 'propuesta')] }] }));
  assert.equal(m.sheet.structure[0].lines.length, 0);
  assert.equal(m.sheet.pending.length, 1);
});

test('A4: el logo que la ficha escribe .png se corrige al .webp que de verdad se subió; lo ambiguo o ajeno no se toca', async () => {
  const { fixAssetNames } = await import('../src/utils/sheetRefiner.js');
  const uploads = [{ name: 'priority-logo-horizontal-clear.webp' }, { name: 'priority-logo-horizontal-dark-bg.webp' }, { name: 'salud.webp' }, { name: 'salud.png' }];
  assert.equal(fixAssetNames('Logo: priority-logo-horizontal-clear.png, centrado', uploads), 'Logo: priority-logo-horizontal-clear.webp, centrado');
  assert.equal(fixAssetNames('Footer: priority-logo-horizontal-dark-bg.png', uploads), 'Footer: priority-logo-horizontal-dark-bg.webp');
  assert.equal(fixAssetNames('Ilustración: salud.jpg', uploads), 'Ilustración: salud.jpg'); // dos archivos con ese nombre: ambiguo
  assert.equal(fixAssetNames('foto: otra.png', uploads), 'foto: otra.png'); // no existe: no se inventa
  assert.equal(fixAssetNames('Logo: salud.webp', uploads), 'Logo: salud.webp'); // ya es el real
  const { sheet, report } = enforceSheet(base({ structure: [{ section: 'Hero', lines: [L('Logo: priority-logo-horizontal-clear.png sobre fondo claro', 'archivo:m.pdf')] }] }),
    { prompt: 'x', answers: [], material: 'Logo: priority-logo-horizontal-clear.png sobre fondo claro', uploads });
  assert.equal(sheet.structure[0].lines[0].t, 'Logo: priority-logo-horizontal-clear.webp sobre fondo claro');
  assert.equal(report.renamed, 1);
});

test('A7: una sola línea por familia de paga (Avenir Next con y sin peso es el mismo aviso)', () => {
  const subs = fontSubstitutions('Cuerpo: Avenir Next Regular. Navegación: Avenir Next. Titulares: Gotham Black. Alterna: Helvetica.');
  assert.deepEqual(subs.map((s) => [s.paid, s.to]), [['Avenir Next', 'Nunito Sans'], ['Gotham', 'Montserrat'], ['Helvetica', 'Archivo']]);
  const w = fontSubstitutions('Avenir Next. Avenir Next Bold.');
  assert.deepEqual(w.map((s) => [s.from, s.weight]), [['Avenir Next Bold', 700]]);
});

test('A2 con tildes (4.ª ficha real): «Si los tienes, súbelos como archivos.» sale y la pregunta se queda', () => {
  const q = '¿Hay logotipos de aseguradoras con relación vigente y uso de marca autorizado para incluir en la franja de respaldo? Si los tienes, súbelos como archivos.';
  const { sheet } = run(base({ pending: [{ t: q }, { t: '¿El formulario debe conectarse a alguna plataforma de CRM o correo específico para recibir los leads?' }] }));
  assert.deepEqual(sheet.pending.map((p) => p.t), [
    '¿Hay logotipos de aseguradoras con relación vigente y uso de marca autorizado para incluir en la franja de respaldo?',
    '¿El formulario debe conectarse a alguna plataforma de CRM o correo específico para recibir los leads?', // las preguntas de CRM se quedan: el dueño aclara que va dentro de la página
  ]);
});

test('nota interna propuesta sobre la ficha («los define el equipo de diseño fuera de esta hoja») no llega a las reglas; la del cliente sí', () => {
  const { sheet } = run(base({ rules: [
    L('No usar colores, Pantone ni valores HEX en el contenido del sitio (los colores los define el equipo de diseño fuera de esta hoja)', 'propuesta'),
    L('Nuestro equipo de diseño firma cada pieza', 'cliente'),
  ] }), 'Nuestro equipo de diseño firma cada pieza');
  assert.deepEqual(texts(sheet.rules), ['Nuestro equipo de diseño firma cada pieza']);
});

test('4.ª ficha real (consola): la numeración «TARJETA 1» no es una cifra; las 5 tarjetas del archivo sobreviven aunque alguna se degrade', () => {
  const cards = ['Salud', 'Ahorro y retiro', 'Auto', 'Vida', 'Hogar'].map((n, i) => L(`TARJETA ${i + 1} — ${n} | Título: «${n}» | Ilustración: ${n.toLowerCase().split(' ')[0]}.webp`, 'archivo:Servicios.pdf'));
  // el material no trae ningún «1»…«5» suelto: antes la línea se degradaba a «propuesta» por «número 1» y la regla 3 la borraba por el mismo dígito
  const material = 'Salud. Ahorro y retiro. Auto. Vida. Hogar. Título. Ilustración.';
  const { sheet, report } = run(base({ structure: [{ section: 'Cinco áreas', lines: cards }] }), material);
  assert.equal(sheet.structure[0].lines.length, 5);
  assert.equal(report.removed.filter((r) => r.rule === 3).length, 0);
  assert.equal(report.demoted.length, 0);
  // un número que SÍ es dato sigue sin pasar
  const bad = run(base({ structure: [{ section: 'X', lines: [L('TARJETA 1 — Salud, desde 1998 contigo', 'archivo:Servicios.pdf')] }] }), material);
  assert.equal(bad.sheet.structure[0].lines.length, 0);
});

test('4.ª ficha real: las etiquetas de la tarjeta tras «|» (Título, Subtítulo, Texto ampliado) no son nombres propios; la tarjeta de archivo sobrevive entera', () => {
  const card = 'TARJETA 1 — Salud | Título: «Salud» | Subtítulo: «Poder concentrarte en lo importante» | Herramienta: «Seguro de gastos médicos mayores» | Texto ampliado: «Te ayudamos a comprender tu cobertura.» | Ilustración: salud.webp; alt: Ilustración de flujo de salud integral';
  const material = 'Salud. Poder concentrarte en lo importante. Seguro de gastos médicos mayores. Te ayudamos a comprender tu cobertura. salud.webp';
  const { sheet, report } = run(base({ structure: [{ section: 'Cinco áreas', lines: [L(card, 'archivo:Servicios.pdf')] }] }), material);
  assert.equal(sheet.structure[0].lines.length, 1);
  assert.equal(report.demoted.length + report.removed.length, 0);
  // un nombre propio de verdad, tras «|», sigue sin pasar
  const bad = run(base({ structure: [{ section: 'X', lines: [L('TARJETA 1 — Salud | Respaldo: Quálitas y Zurich', 'archivo:Servicios.pdf')] }] }), material);
  assert.equal(bad.sheet.structure[0].lines.length, 0);
});

test('A10 (4.ª generación de Priority): «Esta sección refuerza que Priority no es una aseguradora…» no llega a la ficha; el contenido real de esa sección sí', () => {
  const { sheet, report } = run(base({ structure: [{ section: 'Introducción a Priority', lines: [
    L('Párrafo: «En Priority comenzamos por entender qué significa cada uno para ti.»', 'archivo:Brief.pdf'),
    L('Esta sección refuerza que Priority no es una aseguradora sino un acompañante en la elección y comprensión de la protección.', 'archivo:Brief.pdf'),
    L('The section reinforces trust', 'propuesta'),
  ] }] }), 'Priority comenzamos por entender qué significa cada uno para ti.');
  assert.deepEqual(texts(sheet.structure[0].lines), ['Párrafo: «En Priority comenzamos por entender qué significa cada uno para ti.»']);
  assert.equal(report.removed.filter((r) => r.rule === 'A10').length, 2);
});

test('el refinador y el generador prohíben convertir un tono en «lo que el negocio es o no es»', () => {
  assert.match(sheetSystem(), /not just another insurer/);
  assert.match(sheetSystem(), /never means "it is not an insurer"/);
  const rules = readFileSync(join(process.cwd(), 'src', 'services', 'promptRules.ts'), 'utf8');
  assert.match(rules, /Never state what the business IS or IS NOT/);
});
