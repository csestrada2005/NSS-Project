import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SECTION_FORMS, SECTION_FORM_IDS, declaredSectionForm, sectionFormsNote, sectionFormLine, rhythmRuns, rhythmRepairNote, isSectionPath, MAX_RUN,
} from '../src/utils/sectionForms.js';
import { DIRECTIONS, CURRENT_VERSION } from '../src/services/design/directions.js';
import { buildDirectionNote } from '../src/utils/directionTheme.js';

// 2026-10-28 — 6D-4b-2a: caja común de formas de sección, dirección v2 (solo ordena la preferencia) y ritmo del plan.
const sec = (n, order, form, action = 'create') => ({ order, file_path: `src/components/sections/${n}.tsx`, action, form });

test('la caja trae las 17 formas de Samuel, cada una con su condición de contenido', () => {
  assert.equal(SECTION_FORM_IDS.length, 17);
  for (const id of ['bands', 'numbered_list', 'uneven_blocks', 'equal_cards', 'steps_inline', 'table', 'plans', 'gallery', 'photo_text', 'big_phrase', 'big_quote', 'logo_strip', 'accordion', 'map_data', 'timeline', 'form', 'tool']) {
    assert.ok(SECTION_FORMS[id].length > 40, id);
  }
  // Priority: las 5 áreas con su ilustración caben en bandas (de 2 a 6 elementos).
  assert.match(SECTION_FORMS.bands, /2-6 items/);
  // Las verdades no cambian: citas, logos, preguntas y fechas solo reales.
  for (const id of ['big_quote', 'logo_strip', 'accordion', 'timeline']) assert.match(SECTION_FORMS[id], /ONLY/);
});

test('v2: CURRENT_VERSION = 2; cada dirección conserva identidad, pierde la forma fija de sección y trae un orden de preferencia completo', () => {
  assert.equal(CURRENT_VERSION, 2);
  for (const [id, d] of Object.entries(DIRECTIONS)) {
    const v1 = d.versions[1];
    const v2 = d.versions[2];
    assert.ok(v1.sections.services, `${id} v1 intacta`);
    assert.equal(v2.sections, undefined, `${id} v2 sin secciones fijas`);
    assert.deepEqual(v2.chrome, { nav: v1.sections.nav, footer: v1.sections.footer });
    assert.deepEqual([...v2.sectionPrefs].sort(), [...SECTION_FORM_IDS].sort(), `${id}: el orden es una permutación de la caja`);
    for (const k of ['fonts', 'theme', 'hero', 'lint', 'never', 'grids', 'recipes', 'signature']) assert.deepEqual(v2[k], v1[k], `${id}.${k}`);
  }
});

test('la preferencia cambia entre direcciones (tono), no las formas posibles', () => {
  assert.equal(DIRECTIONS['editorial-serif'].versions[2].sectionPrefs[0], 'numbered_list');
  assert.equal(DIRECTIONS['dark-cinematic'].versions[2].sectionPrefs[0], 'bands');
  assert.equal(DIRECTIONS['minimal-swiss'].versions[2].sectionPrefs[0], 'table');
});

test('declaredSectionForm: un id de la caja, «free» (con o sin texto) o nada', () => {
  assert.equal(declaredSectionForm('steps_inline'), 'steps_inline');
  assert.equal(declaredSectionForm(' bands '), 'bands');
  assert.equal(declaredSectionForm('free'), 'free');
  assert.equal(declaredSectionForm('free — mapa de sucursales'), 'free');
  for (const bad of ['carrusel', '', 7, null, undefined, 'FREEDOM']) assert.equal(declaredSectionForm(bad), undefined);
});

test('nota del constructor: v2 lleva la caja con el orden de la dirección, el ritmo y la forma libre; v1 sigue con su texto fijo', () => {
  const md = (v) => `# x\n- **Art direction:** editorial-serif@${v}\n`;
  const v2 = buildDirectionNote(new Map([['DESIGN.md', md(2)]]));
  assert.match(v2, /SECTION FORMS — the shape of a section is chosen by the SHAPE OF ITS CONTENT/);
  assert.match(v2, /Never more than 2 consecutive sections/);
  assert.match(v2, /form is "free"/);
  assert.match(v2, /Preference order of this direction: numbered_list > photo_text/);
  assert.match(v2, /- steps_inline: /);
  assert.match(v2, /Menu and footer of this direction:/);
  assert.doesNotMatch(v2, /Numbered list with a rule between rows/);
  const v1 = buildDirectionNote(new Map([['DESIGN.md', md(1)]]));
  assert.match(v1, /Sections:/);
  assert.match(v1, /services: Numbered list with a rule between rows/);
  assert.doesNotMatch(v1, /SECTION FORMS/);
});

test('sectionFormLine: la forma asignada al paso del constructor, con su marca de archivo', () => {
  assert.match(sectionFormLine('steps_inline'), /^SECTION FORM: steps_inline — .*\/\* form: steps_inline \*\//);
  assert.match(sectionFormLine('free'), /^SECTION FORM: free — .*\/\* form: free — what it is \*\//);
  assert.equal(sectionFormLine(undefined), '');
  assert.equal(sectionFormLine('inventada'), '');
});

test('ritmo: más de 2 seguidas con la misma forma es racha; la forma libre y los pasos sin forma la rompen', () => {
  assert.equal(MAX_RUN, 2);
  assert.deepEqual(rhythmRuns([sec('A', 1, 'bands'), sec('B', 2, 'bands'), sec('C', 3, 'table')]), []);
  const runs = rhythmRuns([sec('A', 1, 'bands'), sec('B', 2, 'bands'), sec('C', 3, 'bands'), sec('D', 4, 'table')]);
  assert.deepEqual(runs, [{ form: 'bands', paths: ['src/components/sections/A.tsx', 'src/components/sections/B.tsx', 'src/components/sections/C.tsx'] }]);
  assert.deepEqual(rhythmRuns([sec('A', 1, 'bands'), sec('B', 2, 'bands'), sec('C', 3, 'free'), sec('D', 4, 'bands')]), []);
  assert.deepEqual(rhythmRuns([sec('A', 1, 'bands'), sec('B', 2, 'bands'), sec('C', 3, undefined), sec('D', 4, 'bands')]), []);
  // Los pasos de otros archivos no cuentan, y el orden es el del plan aunque lleguen desordenados.
  const mixed = [sec('C', 3, 'plans'), { order: 2, file_path: 'src/data/x.ts', action: 'create' }, sec('A', 1, 'plans'), sec('B', 2, 'plans')];
  assert.equal(rhythmRuns(mixed).length, 1);
  assert.equal(rhythmRuns([sec('A', 1, 'plans'), sec('B', 2, 'plans'), sec('C', 3, 'plans', 'delete')]).length, 0);
  assert.equal(rhythmRuns([sec('A', 1, 'plans'), sec('B', 2, 'plans'), sec('C', 3, 'plans'), sec('D', 4, 'plans'), sec('E', 5, 'plans'), sec('F', 6, 'plans')]).length, 1);
});

test('rhythmRepairNote nombra las rachas y pide cambiar SOLO la forma', () => {
  const note = rhythmRepairNote([{ form: 'bands', paths: ['a', 'b', 'c'] }]);
  assert.match(note, /3× "bands": a, b, c/);
  assert.match(note, /ONLY change the "form"/);
});

test('isSectionPath: solo archivos de src/components/sections/', () => {
  assert.equal(isSectionPath('src/components/sections/Hero.tsx'), true);
  assert.equal(isSectionPath('src/components/sections/ui/Deep.tsx'), false);
  assert.equal(isSectionPath('src/pages/Index.tsx'), false);
});
