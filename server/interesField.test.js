import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formOptions, interestFor, withInterests, blocksTs, blocksMarkdown, parseBlocks, imageForItem } from '../src/utils/repeatedBlocks.js';
import { checkProject, errorsOf } from '../src/utils/wyrdChecks.js';

// Bloque 3b · A5: el campo `interes` de cada área, con el texto EXACTO de la opción del formulario.
// La línea del selector y los títulos son los de la ficha real de Priority (corrida del 1 de noviembre).
const L = (t, o = 'propuesta') => ({ t, o });
const SELECTOR = 'Campo selector: Área de interés — opciones: Salud / Ahorro y retiro / Auto / Vida / Hogar / Más de una';
const sheet = (lines = [L(SELECTOR)]) => ({ what: [], facts: [], rules: [], exact: [], invented: [], never: [], pending: [], structure: [{ section: 'Formulario de contacto', lines }] });
const TITLES = ['Salud', 'Ahorro, inversión y retiro', 'Auto', 'Vida', 'Hogar'];
const FIELDS = [{ key: 'titulo', label: 'Título', kind: 'head' }, { key: 'frase', label: 'Frase', kind: 'head' }, { key: 'herramienta', label: 'Herramienta', kind: 'label' }];
const block = (titles = TITLES) => ({
  name: 'Áreas', slug: 'areas', source: 'Servicios.pdf', fields: FIELDS,
  items: titles.map((t) => ({ titulo: t, frase: `Frase de ${t}`, herramienta: 'seguro de vida.' })),
});
const OPTIONS = ['Salud', 'Ahorro y retiro', 'Auto', 'Vida', 'Hogar', 'Más de una'];

test('formOptions: lee las opciones de la línea del selector de la ficha; sin esa línea, nada', () => {
  assert.deepEqual(formOptions(sheet()), OPTIONS);
  assert.deepEqual(formOptions(sheet([L('Campo selector: Tipo — opciones: Uno, Dos, Tres.')])), ['Uno', 'Dos', 'Tres']);
  assert.deepEqual(formOptions(sheet([L('Campo obligatorio: Nombre completo')])), []);
  assert.deepEqual(formOptions(undefined), []);
});

test('interestFor: exacta, o la opción cuyas palabras están todas en el título; sin empate ni invento', () => {
  assert.equal(interestFor('Salud', OPTIONS), 'Salud');
  assert.equal(interestFor('Ahorro, inversión y retiro', OPTIONS), 'Ahorro y retiro');
  assert.equal(interestFor('Auto', OPTIONS), 'Auto');
  assert.equal(interestFor('Cuidado de mascotas', OPTIONS), null); // ninguna opción
  assert.equal(interestFor('Salud y vida', ['Salud', 'Vida']), null); // empate: no se adivina
  assert.equal(interestFor('Salud y vida', ['Salud', 'Salud y vida']), 'Salud y vida'); // exacta gana
});

test('mundo 1 · con el selector: cada área lleva su opción exacta y areas.ts declara el campo sin pintarlo como texto', () => {
  const b = withInterests(block(), OPTIONS);
  assert.deepEqual(b.items.map((i) => i.interes), ['Salud', 'Ahorro y retiro', 'Auto', 'Vida', 'Hogar']);
  const { content } = blocksTs(b);
  assert.match(content, /interes\?: string;/);
  assert.match(content, /"interes": "Ahorro y retiro"/);
  assert.doesNotMatch(content, /areasFields[\s\S]*interes[\s\S]*\] as const/); // no está en la lista de campos que se pintan
  const md = blocksMarkdown([b]);
  assert.match(md, /NOT painted as text: `interes`/);
  assert.match(md, /interest=\{item\.interes\}/);
  assert.deepEqual(parseBlocks(md)[0].fields, ['titulo', 'frase', 'herramienta']); // parseBlocks no ve el campo extra como uno de texto
});

test('mundo 2 · sin selector en la ficha: areas.ts es idéntico al de antes (ni campo ni línea nueva)', () => {
  const plain = block();
  assert.strictEqual(withInterests(plain, formOptions(sheet([L('Campo obligatorio: Nombre completo')]))), plain);
  assert.equal(blocksTs(withInterests(plain, [])).content, blocksTs(plain).content);
  assert.doesNotMatch(blocksTs(plain).content, /interes/);
  assert.doesNotMatch(blocksMarkdown([plain]), /`interes`/); // el contrato de siempre sigue diciendo «form interests» con el título
});

test('mundo 3 · un área sin opción clara no lleva interes; las demás sí', () => {
  const b = withInterests(block(['Salud', 'Cuidado de mascotas']), OPTIONS);
  assert.equal(b.items[0].interes, 'Salud');
  assert.equal('interes' in b.items[1], false);
});

test('mundo 4 · de punta a punta: lo que escribe Wyrd pasa el revisor (interes-invalido y campo-inexistente) con el LEAD_INTERESTS real', () => {
  const leadInterests = readFileSync(join(process.cwd(), 'server', 'fixtures', 'priority', 'p3', 'src', 'data', 'leadInterests.ts'), 'utf8');
  const areas = blocksTs(withInterests(block(), OPTIONS)).content;
  const section = "import { areas } from '@/data/areas';\nimport { PreselectLink } from '@/components/funcion';\n"
    + 'export const S = () => (<div>{areas.map((area) => (<PreselectLink key={area.id} interest={area.interes}>{area.titulo}</PreselectLink>))}</div>);\n';
  const found = checkProject({ 'src/data/leadInterests.ts': leadInterests, 'src/data/areas.ts': areas, 'src/components/sections/S.tsx': section });
  assert.deepEqual(errorsOf(found).filter((x) => x.rule === 'interes-invalido' || x.rule === 'campo-inexistente'), []);
  // control: con el título como valor (lo que hacía la 3.ª generación), el revisor sí lo marca
  const bad = section.replace('area.interes', 'area.titulo');
  const control = checkProject({ 'src/data/leadInterests.ts': leadInterests, 'src/data/areas.ts': areas, 'src/components/sections/S.tsx': bad });
  assert.ok(errorsOf(control).some((x) => x.rule === 'interes-invalido'));
});

test('el contrato: con interes manda ese campo y ya no dice «PreselectLink interest={title}»; sin interes sigue igual que siempre', () => {
  const withField = blocksMarkdown([withInterests(block(), OPTIONS)]);
  assert.doesNotMatch(withField, /interest=\{title\}/);
  assert.match(blocksMarkdown([block()]), /interest=\{title\}/);
});

test('4.ª ficha real de Priority: «selector o botones de opción: … / Más de una (obligatorio)» da las 6 opciones y el interes llega a las áreas', () => {
  const real = 'Campo: Área de interés — selector o botones de opción: Salud / Ahorro y retiro / Auto / Vida / Hogar / Más de una (obligatorio)';
  const opts = formOptions(sheet([L(real, 'archivo:Brief.pdf')]));
  assert.deepEqual(opts, OPTIONS);
  assert.deepEqual(withInterests(block(), opts).items.map((i) => i.interes), ['Salud', 'Ahorro y retiro', 'Auto', 'Vida', 'Hogar']);
  assert.deepEqual(formOptions(sheet([L('Selector: Tipo — opciones: Uno / Dos (opcional)')])), ['Uno', 'Dos']);
});

test('las TRES redacciones reales del selector (corridas 2, 3 y 4 de Priority) dan sus opciones', () => {
  const lines = [
    'Campo selector: Área de interés — opciones: Salud / Ahorro y retiro / Auto / Vida / Hogar / Más de una',
    'Campo: Área de interés — selector o botones de opción: Salud / Ahorro y retiro / Auto / Vida / Hogar / Más de una (obligatorio)',
    'Campo 3: Área de interés (selector o botones: Salud / Ahorro y retiro / Auto / Vida / Hogar / No sé aún)',
  ];
  const tails = ['Más de una', 'Más de una', 'No sé aún'];
  lines.forEach((t, i) => assert.deepEqual(formOptions(sheet([L(t)])), [...OPTIONS.slice(0, 5), tails[i]], t));
  // y con cualquiera de ellas, "Ahorro, inversión y retiro" llega a "Ahorro y retiro" y "No sé aún" no se asigna a nadie
  assert.deepEqual(withInterests(block(), formOptions(sheet([L(lines[2])]))).items.map((i) => i.interes), ['Salud', 'Ahorro y retiro', 'Auto', 'Vida', 'Hogar']);
  // lo que no es un selector no se lee como uno
  assert.deepEqual(formOptions(sheet([L('Estética: botones / tarjetas / bordes suaves')])), []);
  assert.deepEqual(formOptions(sheet([L('Campo obligatorio: Nombre completo')])), []);
});

test('imagen de cada área: «vida.webp» para Vida aunque «linea-de-vida.webp» venga primero; el empate lo gana el nombre más específico', () => {
  const up = (n, roles = ['illustration']) => ({ name: n, url: `https://x/${n}`, roles });
  const all = [up('linea-de-vida.webp'), up('priority-logo-clear.webp', ['logo']), up('salud.webp'), up('ahorro-retiro.webp'), up('vida.webp'), up('auto.webp'), up('hogar.webp')];
  assert.equal(imageForItem('Vida', all), 'https://x/vida.webp');
  assert.equal(imageForItem('Vida', [...all].reverse()), 'https://x/vida.webp');
  assert.equal(imageForItem('Ahorro, inversión y retiro', all), 'https://x/ahorro-retiro.webp');
  assert.equal(imageForItem('Salud', all), 'https://x/salud.webp');
  assert.equal(imageForItem('Cuidado de mascotas', all), null);
  assert.equal(imageForItem('Vida', [up('linea-de-vida.webp')]), 'https://x/linea-de-vida.webp'); // sin otro candidato, el único que coincide
});
