import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintFiles, lintRepairMessage } from '../src/utils/directionLint.js';
import { compositionMarkdown, parseComposition } from '../src/utils/briefComposition.js';
import { heroFormLine } from '../src/utils/heroForms.js';
import { buildDirectionNote } from '../src/utils/directionTheme.js';

// 2026-10-28 — 6D-4b-1: el lint revisa que la portada construida corresponda a la forma elegida; la nota del constructor usa ESA regla.
const comp = parseComposition({
  protagonist: { kind: 'big_text', why: 'sin material' }, signature: null, function: { kind: 'contact_only', area: null }, later: [], sections: [],
});
const designMd = (form) => `# Design Brief\n- **Art direction:** editorial-serif@1\n${compositionMarkdown(comp, form ? heroFormLine(form) : '')}`;
const HERO = 'src/components/sections/HeroSection.tsx';
const textHero = 'export default function Hero(){ return (<section><h1>Pan</h1><a className="bg-primary px-6 py-3">Pedir</a></section>); }';
const photoHero = 'export default function Hero(){ return (<section className="relative"><BrandPhoto src="a" className="absolute inset-0 object-cover" /><h1>Pan</h1></section>); }';
const run = (md, hero) => lintFiles(new Map([['DESIGN.md', md], [HERO, hero]]), {}).violations.filter((v) => v.rule === 'hero-form');

test('hero-form: la portada construida coincide con la elegida → sin desajuste', () => {
  assert.equal(run(designMd('big_text'), textHero).length, 0);
});

test('hero-form: otra forma → desajuste con esperada y detectada', () => {
  const v = run(designMd('color_block'), textHero);
  assert.equal(v.length, 1);
  assert.equal(v[0].expected, 'color_block');
  assert.equal(v[0].detected, 'big_text');
  assert.match(lintRepairMessage(v[0]), /rebuild ONLY the hero in that exact form/);
  assert.equal(run(designMd('big_text'), photoHero)[0].detected, 'full_bleed');
});

test('hero-form: proyecto viejo (DESIGN.md sin Hero form) o portada que no se puede clasificar → nada', () => {
  assert.equal(run(designMd(''), photoHero).length, 0);
  assert.equal(run(designMd('big_text'), 'export default function Hero(){ return (<section><BrandPhoto src="a" /><h1>Pan</h1></section>); }').length, 0);
});

test('hero-form: solo mira las secciones Hero*; otro archivo no cuenta', () => {
  const files = new Map([['DESIGN.md', designMd('color_block')], ['src/components/sections/AboutSection.tsx', textHero]]);
  assert.equal(lintFiles(files, {}).violations.filter((v) => v.rule === 'hero-form').length, 0);
});

test('nota del constructor: con Hero form manda ESA regla; sin él, la fija de la dirección (proyectos viejos igual que antes)', () => {
  const withForm = buildDirectionNote(new Map([['DESIGN.md', designMd('color_block')]]));
  assert.match(withForm, /build EXACTLY the hero form chosen in DESIGN\.md/);
  assert.match(withForm, /brand primary color/);
  assert.doesNotMatch(withForm, /Giant headline in 2-3 lines/);
  const old = buildDirectionNote(new Map([['DESIGN.md', designMd('')]]));
  assert.match(old, /Giant headline in 2-3 lines/);
  assert.doesNotMatch(old, /chosen in DESIGN\.md/);
});
