import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enforceSheet, parseSheet, approveSheet, unlabel } from '../src/utils/sheetRefiner.js';
import { sheetChrome, layoutWithoutHeader, chromePathsSkipped } from '../src/utils/clientSheet.js';
import { answeredByMaterial } from '../src/utils/briefQuestions.js';

// 6D-Z/Z6 (2026-10-31): la red del refinador, segunda vuelta. Los 7 textos son los que la regla 1 quitó por error en el check de Priority.
const TEXTS = [
  ['Salud — lo que cambia', 'cuando necesitas atención médica, no tienes que descifrar solo el funcionamiento de tu seguro. Tienes mayor claridad sobre qué preguntar, qué esperar y cuál es el siguiente paso.'],
  ['Ahorro — lo que cambia', 'el futuro deja de ser únicamente una cifra lejana. Puedes reconocer dónde estás, cuánto has avanzado y qué estás construyendo.'],
  ['Auto — descripción', 'Revisamos que la protección tenga sentido para el uso que das a tu auto. Te explicamos sus coberturas, deducibles y asistencias, y te orientamos sobre cómo proceder ante un incidente o al llegar la renovación.'],
  ['Auto — lo que cambia', 'si un trayecto se interrumpe, sabes por dónde comenzar y quién interviene en el proceso. No partes de cero frente a una póliza que nunca habías necesitado usar.'],
  ['Bloque de continuidad', 'Priority no toma las decisiones por ti ni promete que nada inesperado ocurrirá. Te aporta contexto para elegir y claridad para comprender la protección que construyes, utilizas y revisas a lo largo del tiempo.'],
  ['CTA de formulario', 'Cuéntanos qué necesitas proteger, revisar o construir. Empezaremos por entender tu situación.'],
  ['Texto legal de footer', 'Los seguros son emitidos por sus respectivas aseguradoras y se rigen por las condiciones de cada póliza. Priority te acompaña en su elección, comprensión y seguimiento, conforme al alcance del servicio acordado.'],
];
const labeled = TEXTS.map(([label, body]) => `${label}: '${body}'`);
// El PDF parte cada texto en renglones de ~50 letras y pierde la «fi» («de nimos»).
const wrap = (s) => s.replace(/(.{1,50})(\s|$)/g, '$1\n');
const PDF = TEXTS.map(([, body]) => wrap(body)).join('\n');
const INPUT = { projectName: 'Priority', prompt: 'Sitio de Priority, seguros.', answers: [], material: PDF };
const L = (t, o = 'archivo:Servicios.pdf') => ({ t, o });
const base = (extra = {}) => ({ what: [], facts: [], rules: [], exact: [], structure: [], invented: [], never: [], pending: [], ...extra });

test('A: los 7 textos con etiqueta y partidos en renglones se quedan, sin la etiqueta', () => {
  const { sheet, report } = enforceSheet(base({ exact: labeled.map((t) => L(t)) }), INPUT);
  assert.equal(sheet.exact.length, 7);
  assert.deepEqual(sheet.exact.map((l) => l.t), TEXTS.map(([, b]) => b));
  assert.equal(report.removed.filter((r) => r.rule === 1).length, 0);
  assert.equal(sheet.pending.some((p) => /texto/i.test(p.t)), false);
});

test('A: unlabel solo separa «etiqueta: \'texto\'»; lo demás no se toca', () => {
  assert.equal(unlabel("CTA de formulario: 'Cuéntanos qué necesitas.'"), 'Cuéntanos qué necesitas.');
  assert.equal(unlabel('Bienestar para tu futuro'), null);
  assert.equal(unlabel('Contacto: hola'), null);
});

test('A: restituir nunca deja medio texto: si la IA cambió una palabra de un texto de dos frases, vuelve completo', () => {
  const two = TEXTS[5][1];
  const changed = two.replace('Empezaremos', 'Comenzaremos');
  const { sheet, report } = enforceSheet(base({ exact: [L(changed)] }), INPUT);
  assert.equal(report.restored, 1);
  assert.equal(sheet.exact[0].t, two);
});

test('A: si lo único parecido es la mitad del texto, se quita y se pregunta (no se deja la mitad)', () => {
  const half = 'Revisamos que la protección tenga sentido para el uso que das a tu auto.';
  const longer = `${half} Además ofrecemos asesoría legal gratuita permanente todos los días del año para cualquier trámite imaginable.`;
  const { sheet } = enforceSheet(base({ exact: [L(longer)] }), { ...INPUT, material: half });
  assert.equal(sheet.exact.length, 0);
  assert.ok(sheet.pending.some((p) => /texto/i.test(p.t)));
});

test('B: la numeración de una lista no es cifra: «7. No usar colores…» se queda', () => {
  const rule = '7. No usar colores fuera de la paleta oficial de la marca.';
  const { sheet, report } = enforceSheet(base({ rules: [L(rule)] }), { ...INPUT, material: `${PDF}\nNo usar colores fuera de la paleta oficial de la marca.` });
  assert.deepEqual(sheet.rules.map((l) => l.t), [rule]);
  assert.equal(report.removed.length, 0);
  assert.equal(report.demoted.length, 0);
});

test('B: una cifra real que no está en la entrada sigue sin pasar aunque la línea esté numerada', () => {
  const { sheet } = enforceSheet(base({ rules: [L('3. Más de 20 años de experiencia.')] }), INPUT);
  assert.equal(sheet.rules.length, 0);
});

test('D: sin markdown (**) en la ficha', () => {
  const sheet = parseSheet(JSON.stringify({ exact: [{ t: '**Lo que cambia:** sabes qué parte de tu patrimonio está protegida', o: 'archivo:a.pdf' }], what: [{ t: 'Agencia', o: 'cliente' }] }));
  assert.equal(sheet.exact[0].t, 'Lo que cambia: sabes qué parte de tu patrimonio está protegida');
});

const fichaConRegla = (regla) => `## Ficha del cliente\n\n### Reglas obligatorias\n- ${regla} (archivo:brief.pdf)\n`;

test('E: «sin menú de navegación interno complejo» NO quita el encabezado', () => {
  const md = fichaConRegla('Landing page de una sola página (single scroll), sin menú de navegación interno complejo.');
  assert.equal(sheetChrome(md).noHeader, false);
  assert.deepEqual(chromePathsSkipped(md), []);
});

test('E: «sin menú» como regla completa sí lo quita (español e inglés)', () => {
  for (const r of ['Una sola página, sin menú.', 'Sin menú', '1. Sin menú de navegación.', 'Whole page with no menu.', 'Single page without a menu']) {
    assert.equal(sheetChrome(fichaConRegla(r)).noHeader, true, r);
  }
});

test('E: Layout sin paso de Header no dibuja el encabezado de la plantilla («App Name»)', () => {
  const layout = [
    "import { Outlet } from 'react-router-dom';", "import Header from './Header';", "import Footer from './Footer';", '',
    'const Layout = () => {', '  return (', '    <div className="flex flex-col min-h-screen">', '      <Header />', '      <main className="flex-grow w-full">',
    '        <Outlet />', '      </main>', '      <Footer />', '    </div>', '  );', '};', 'export default Layout;',
  ].join('\n');
  const out = layoutWithoutHeader(layout);
  assert.doesNotMatch(out, /Header/);
  assert.match(out, /<Footer \/>/);
  assert.match(out, /<Outlet \/>/);
});

test('F: «no sé», «no entendí» o «no» en un Pendiente cuentan como vacío; una respuesta real entra a Hechos', () => {
  const draft = { ...base(), pending: [{ t: '¿Cuál es tu dirección?' }, { t: '¿Tienes un URL?' }, { t: '¿Cuál es tu horario?' }, { t: '¿Un correo?' }, { t: '¿Un teléfono?' }] };
  const out = approveSheet(draft, ['no sé', 'No entendí.', 'no', 'dueno@priority.mx', '  ']);
  assert.deepEqual(out.pending.map((p) => p.t), ['¿Cuál es tu dirección?', '¿Tienes un URL?', '¿Cuál es tu horario?', '¿Un teléfono?']);
  assert.equal(out.facts.length, 1);
  assert.match(out.facts[0].t, /dueno@priority\.mx/);
});

test('E1: la pregunta del formulario que el brief ya responde se descarta; una sin relación se queda', () => {
  const material = [
    'Formulario de captación de lead: debe captar nombre, datos de contacto y área de interés.',
    'El formulario segmenta por área de interés con 5 opciones (Salud, Ahorro, Auto, Vida, Hogar).',
    'Tono cálido pero profesional.',
  ].join('\n');
  const q = '¿Cuál es el objetivo principal del formulario: solo captar leads con datos de contacto, o también calificarlos por área de interés?';
  assert.equal(answeredByMaterial(q, material), true);
  assert.equal(answeredByMaterial('¿Hay una promoción de lanzamiento que deba destacarse en la portada?', material), false);
  assert.equal(answeredByMaterial(q, ''), false);
  assert.equal(answeredByMaterial('¿Qué tono?', material), false);
});
