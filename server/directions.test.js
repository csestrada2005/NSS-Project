import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIRECTIONS, ALLOWED_FAMILIES, LABEL_MONO, MONO_TEXT } from '../src/services/design/directions.js';
import {
  currentDirection, parseArtDirection, ensureContrast, contrastRatio, directionFontHrefs, pairWeightCount,
  buildThemeCss, injectThemeCss, extractThemeForPreview, buildDirectionNote, SHADCN_COLORS,
} from '../src/utils/directionTheme.js';
import { compile } from '@tailwindcss/node';

// Direcciones de arte v1 (2026-10-14, bloque 2a): catálogo revisado por Samuel (v4).
const IDS = Object.keys(DIRECTIONS);
const hsl = (s) => { const [h, sat, l] = s.match(/[\d.]+/g).map(Number); return { h, s: sat, l }; };

test('8 direcciones, sin Pop; cada una con lo medible, las 8 secciones, prohibidos, material y plan B', () => {
  assert.deepEqual(IDS.sort(), ['bold-geometric', 'dark-cinematic', 'editorial-serif', 'handmade-tender', 'minimal-swiss', 'soft-organic', 'street-maximalist', 'warm-institutional']);
  for (const id of IDS) {
    const v = DIRECTIONS[id].versions[1];
    assert.deepEqual(Object.keys(v.sections).sort(), ['about', 'contact', 'footer', 'gallery', 'nav', 'pricing', 'services', 'testimonials'], id);
    assert.ok(v.never.length >= 3 && v.assets.needs && v.assets.planB, id);
    assert.deepEqual(Object.keys(v.axes).sort(), ['density', 'price', 'tone', 'visitor'], id);
    // La IA no debe recibir giros: los ejes no nombran negocios.
    assert.doesNotMatch(JSON.stringify(v.axes), /clínica|clinic|cafeter|dentist|restaurant|salud|health/i, id);
  }
  assert.ok(DIRECTIONS['dark-cinematic'].versions[1].performance && DIRECTIONS['dark-cinematic'].versions[1].mobile);
});

test('letras: Google Fonts con latino, 2 familias + mono opcional, máximo 3 pesos, sin Inter ni Space Grotesk', () => {
  const headings = new Map();
  for (const id of IDS) {
    for (const pair of DIRECTIONS[id].versions[2].fonts) {
      for (const f of [pair.heading.family, pair.body.family, pair.mono?.family].filter(Boolean)) {
        assert.ok(ALLOWED_FAMILIES.has(f), `${id}: ${f}`);
        assert.doesNotMatch(f, /^(Inter|Space Grotesk)$/);
      }
      assert.ok(new Set([pair.heading.family, pair.body.family]).size <= 2);
      assert.ok(pairWeightCount(pair) <= 3, `${id} ${pair.heading.family}: ${pairWeightCount(pair)} pesos`);
      // Dos direcciones no comparten la letra de titulares (Samuel: Big Shoulders sólo en cinematográfica).
      const prev = headings.get(pair.heading.family);
      assert.ok(!prev || prev === id, `${pair.heading.family} en ${prev} y ${id}`);
      headings.set(pair.heading.family, id);
    }
  }
  assert.ok(ALLOWED_FAMILIES.has(LABEL_MONO.family));
});

test('la mono de etiquetas se carga sólo con sus caracteres (incluye acentos y Ñ)', () => {
  const { mono, main, monoFamily } = directionFontHrefs(DIRECTIONS['editorial-serif'].versions[1].fonts[0]);
  assert.equal(monoFamily, 'JetBrains Mono');
  assert.match(mono, /&text=/);
  assert.ok(decodeURIComponent(mono).includes('ÁÉÍÓÚÜÑ'));
  assert.match(main, /Instrument\+Serif:wght@400/);
  // Suiza usa la mono de su pareja, no JetBrains encima.
  assert.equal(directionFontHrefs(DIRECTIONS['minimal-swiss'].versions[1].fonts[0]).monoFamily, 'Geist Mono');
  // Geométrica B: una sola familia variable en dos anchos.
  assert.match(directionFontHrefs(DIRECTIONS['bold-geometric'].versions[1].fonts[1]).main, /Archivo:wdth,wght@100,400;62,800/);
  assert.ok(MONO_TEXT.length < 80);
});

test('contraste AA: los neutros se ajustan; los colores de la marca NUNCA se tocan', () => {
  const palette = [
    { var: '--brand-bg', hsl: '30 30% 96%' },
    { var: '--brand-fg', hsl: '30 10% 70%' },          // gris claro sobre claro: no pasa
    { var: '--brand-primary', hsl: '16 65% 52%' },      // terracota de la marca
    { var: '--brand-accent', hsl: '60 100% 50%' },      // amarillo: sólo texto oscuro encima
    { var: '--brand-muted', hsl: '30 8% 80%' },
  ];
  const r = ensureContrast(palette);
  const get = (v) => hsl(r.palette.find((p) => p.var === v).hsl);
  assert.ok(contrastRatio(get('--brand-fg'), get('--brand-bg')) >= 4.5);
  assert.ok(contrastRatio(get('--brand-muted'), get('--brand-bg')) >= 4.5);
  assert.equal(r.palette.find((p) => p.var === '--brand-primary').hsl, '16 65% 52%');
  assert.equal(r.palette.find((p) => p.var === '--brand-accent').hsl, '60 100% 50%');
  assert.ok(contrastRatio(hsl(r.onAccent), hsl('60 100% 50%')) >= 4.5, 'sobre el amarillo, texto oscuro');
  // Cinematográfica: texto "casi blanco" sobre fondo "casi negro".
  const dark = ensureContrast([
    { var: '--brand-bg', hsl: '159 35% 8%' }, { var: '--brand-fg', hsl: '200 9% 96%' },
    { var: '--brand-primary', hsl: '132 100% 58%' }, { var: '--brand-accent', hsl: '132 100% 58%' }, { var: '--brand-muted', hsl: '200 6% 58%' },
  ]);
  assert.ok(contrastRatio(hsl(dark.palette.find((p) => p.var === '--brand-muted').hsl), hsl('159 35% 8%')) >= 4.5);
});

test('un color de marca que no pasa con ningún texto queda para superficies y texto grande', () => {
  const r = ensureContrast([
    { var: '--brand-bg', hsl: '0 0% 100%' }, { var: '--brand-fg', hsl: '0 0% 10%' },
    { var: '--brand-primary', hsl: '0 0% 46%' }, { var: '--brand-accent', hsl: '0 0% 10%' }, { var: '--brand-muted', hsl: '0 0% 40%' },
  ]);
  assert.match(r.notes.join(' '), /--brand-primary .* only for surfaces/);
});

test('el tema de cada dirección compila con Tailwind 4: radios y sombras siguen a la dirección', async () => {
  const cases = {
    'editorial-serif': { lg: '0px', shadow: false },
    'soft-organic': { lg: '24px', shadow: true },
    'bold-geometric': { lg: '0px', shadow: false },
    'minimal-swiss': { lg: '2px', shadow: false },
    'dark-cinematic': { lg: '16px', shadow: true },
  };
  for (const [id, exp] of Object.entries(cases)) {
    const theme = buildThemeCss(currentDirection(id), 0, { onPrimary: '0 0% 98%', onAccent: '0 0% 9%' });
    assert.match(theme, new RegExp(`--radius-lg: ${exp.lg};`), id);
    const compiler = await compile(`@import "tailwindcss";\n${theme}`, { base: process.cwd(), onDependency() {} });
    const out = compiler.build(['rounded-lg', 'rounded-3xl', 'shadow-md', 'font-display']);
    assert.match(out, /\.rounded-lg\s*\{\s*border-radius: var\(--radius-lg\)/, id);
    assert.match(out, new RegExp(`--radius-lg: ${exp.lg}`), id);
    assert.equal(/\.shadow-md\s*\{/.test(out), exp.shadow, `${id} shadow-md`);
  }
});

test('mayúsculas: interlínea .95 siempre; geométrica las pone en todos los titulares', () => {
  const geo = buildThemeCss(currentDirection('bold-geometric'), 1, { onPrimary: 'x', onAccent: 'y' });
  assert.match(geo, /text-transform: uppercase;\s*line-height: 0\.95;/);
  assert.match(geo, /font-stretch: 62%/);
  const ed = buildThemeCss(currentDirection('editorial-serif'), 0, { onPrimary: 'x', onAccent: 'y' });
  assert.match(ed, /\.uppercase.*line-height: 0\.95/);
  assert.match(ed, /hyphens: manual/);
});

test('el tema se reemplaza sin duplicarse y el preview lo puede separar', () => {
  const theme = buildThemeCss(currentDirection('editorial-serif'), 0, { onPrimary: 'x', onAccent: 'y' });
  const once = injectThemeCss(':root { --x: 1; }', theme);
  const twice = injectThemeCss(once, theme);
  assert.equal(twice, once);
  const { theme: t, rest } = extractThemeForPreview(twice);
  assert.match(t, /@theme \{/);
  assert.doesNotMatch(rest, /@theme/);
});

test('reglas al pedido sólo con versión fijada; incluyen secciones, prohibidos y cambios del usuario', () => {
  assert.equal(buildDirectionNote(new Map([['DESIGN.md', '- **Design direction:** editorial-serif']])), '');
  const md = '- **Art direction:** editorial-serif@1\n\n## User overrides\n\n- Corners: 12px (asked by the user)\n';
  const note = buildDirectionNote(new Map([['DESIGN.md', md]]));
  assert.equal(parseArtDirection(md).id, 'editorial-serif');
  assert.match(note, /ART DIRECTION editorial-serif@1/);
  assert.match(note, /- gallery: Asymmetric/);
  assert.match(note, /Bienvenidos a/);
  assert.match(note, /User overrides \(win over the direction\):\n- Corners: 12px/);
  assert.match(note, /an explicit user request > the brand's real identity/);
});

// La palabra más larga del brief cabe a 360 px sin partirse (revisión de Samuel).
import { KIT_PIECES } from '../src/services/kits/catalog.js';
test('titular gigante 1.1.0: ODONTOLOGÍA cabe a 360 px; mayúsculas con interlínea .95', () => {
  const piece = KIT_PIECES.find((p) => p.id === 'firma/GiantHeadline');
  // 1.2.0 (2026-10-18): + atributos nativos de <h1>; el ajuste de tamaño es el de 1.1.0.
  // 1.3.0 (R3, 2026-10-28): + tope de alto (el titular entero cabe en ~60 % de la pantalla).
  assert.equal(piece.version, '1.3.0');
  assert.deepEqual(piece.history.map((h) => h.version), ['1.2.0', '1.1.0', '1.0.0']);
  assert.ok(piece.content.includes("cap.toFixed(0) + 'px)'"));
  assert.match(piece.content, /lineHeight: uppercase \? 0\.95 : 0\.85/);
  assert.match(piece.content, /hyphens: 'manual'/);
  // Misma cuenta que la pieza: min(clamp, (100vw - 2.5rem) / (largo × 0.62)).
  const vw = 360, rem = 16, word = 'ODONTOLOGÍA';
  const clampMin = 3 * rem, clampPref = 0.14 * vw;
  const size = Math.min(Math.max(clampMin, clampPref), (vw - 2.5 * rem) / (word.length * 0.62));
  assert.ok(word.length * 0.62 * size <= vw - 2.5 * rem + 0.01, `ocupa ${word.length * 0.62 * size}px`);
});

// El preview mete el @theme en <style type="text/tailwindcss"> (el motor del
// navegador ignora @theme en un <style> normal); el publicado lo compila tal cual.
import { splitThemeBlocks } from './compiler.js';
test('el preview separa los bloques @theme del CSS normal', () => {
  const { theme, rest } = splitThemeBlocks(':root{--a:1}\n@theme { --radius-*: initial; --radius-lg: 0px; }\nh1{color:red}');
  assert.equal(theme, '@theme { --radius-*: initial; --radius-lg: 0px; }');
  assert.doesNotMatch(rest, /@theme/);
  assert.match(rest, /h1\{color:red\}/);
});

// ---------------------------------------------------------------------------
// Una sola fuente de verdad (check de Parkeame, 2026-10-15): DESIGN.md manda y
// src/theme.css se genera de ahí; index.css no declara nada de marca.
import { buildThemeFile, cleanIndexCss, parseDesignPalette, THEME_IMPORT } from '../src/utils/directionTheme.js';
import { toTailwindV4Css } from '../src/utils/deployTailwind.js';

const designMd = (primary) => [
  '- **Art direction:** dark-cinematic@1',
  '- **Headings:** Big Shoulders Display',
  '| Variable | HSL |', '| --- | --- |',
  '| `--brand-bg` | `160 40% 5%` |', '| `--brand-fg` | `150 15% 93%` |',
  `| \`--brand-primary\` | \`${primary}\` |`, '| `--brand-accent` | `0 72% 51%` |', '| `--brand-muted` | `150 12% 50%` |',
].join('\n');

test('theme.css sale de DESIGN.md: colores, texto sobre la marca recalculado y tema de la dirección', () => {
  const blue = buildThemeFile(designMd('221 83% 53%'));
  const neon = buildThemeFile(designMd('142 100% 50%'));
  assert.match(neon, /--brand-primary: 142 100% 50%;/);
  assert.match(neon, /@theme \{/);
  assert.match(neon, /--font-display: 'Big Shoulders Display'/);
  // Sobre verde neón, texto oscuro; sobre azul, claro: se recalcula al cambiar el color.
  const onOf = (css) => css.match(/--brand-on-primary: ([^;]+);/)[1];
  assert.ok(Number(onOf(neon).split(' ')[2].replace('%', '')) < 30, onOf(neon));
  assert.ok(Number(onOf(blue).split(' ')[2].replace('%', '')) > 90, onOf(blue));
  // Sin dirección fijada o sin paleta legible: no se genera (no se toca nada).
  assert.equal(buildThemeFile('- **Design direction:** editorial-serif'), null);
  assert.equal(buildThemeFile('- **Art direction:** editorial-serif@1\nsin tabla'), null);
  assert.equal(parseDesignPalette(designMd('1 1% 1%')).length, 5);
});

test('index.css pierde variables de marca, @theme y bloques del tema; importa theme.css una vez', () => {
  const dirty = [
    '@tailwind base;',
    ':root {', '  --brand-primary: 142 100% 50%;', '  --brand-on-primary: 160 40% 4%;', '  --background: 0 0% 100%;', '}',
    '/* design-brief:base:start */', 'body { color: red; }', '/* design-brief:base:end */',
    '@theme { --radius-lg: 0px; }',
    'h1 { color: blue; }',
  ].join('\n');
  const { css, removed } = cleanIndexCss(dirty);
  assert.doesNotMatch(css, /--brand-/);
  assert.doesNotMatch(css, /@theme/);
  assert.doesNotMatch(css, /design-brief:base/);
  assert.match(css, /--background: 0 0% 100%/);
  assert.match(css, /h1 \{ color: blue; \}/);
  assert.equal(css.split(THEME_IMPORT).length - 1, 1);
  assert.ok(css.startsWith(THEME_IMPORT));
  assert.ok(removed.includes('2 variables de marca'));
  assert.equal(cleanIndexCss(css).css, css, 'limpiar dos veces no cambia nada');
  // Publicado: Tailwind 4 primero, luego el tema.
  assert.ok(toTailwindV4Css(css).startsWith(`@import "tailwindcss";\n${THEME_IMPORT}`));
});

test('la portada de cada dirección es UNA definición: la regla para la IA la cita tal cual', () => {
  for (const id of Object.keys(DIRECTIONS)) {
    const v = DIRECTIONS[id].versions[1];
    assert.ok(['bottom-left-shifted', 'center-scene', 'split-soft-media', 'color-block-uppercase', 'grid-data'].includes(v.hero.layout), id);
    assert.doesNotMatch(v.composition.join(' '), /^Hero:|Full-screen hero/, `${id}: la portada sólo vive en hero`);
    const note = buildDirectionNote(new Map([['DESIGN.md', `- **Art direction:** ${id}@1`]]));
    assert.ok(note.includes(`Hero: ${v.hero.rule}`), id);
    assert.match(note, /never write src\/theme\.css/);
  }
  assert.equal(DIRECTIONS['dark-cinematic'].versions[1].hero.layout, 'center-scene');
});

// P1 (2026-10-17, Pan de Casa): el Button de la plantilla salía azul marino
// (--primary de shadcn); el tema lo conecta a la marca y gana al :root de index.css.
// Y el velo para texto sobre foto: tono oscuro de la marca, texto encima el claro.
test('theme.css: --primary es la marca y define el velo', () => {
  const theme = buildThemeFile(designMd('221 83% 53%').replace('dark-cinematic@1', 'soft-organic@1')) ?? '';
  assert.match(theme, /:root:root \{\n  --primary: var\(--brand-primary\);\n  --primary-foreground: var\(--brand-on-primary\);/);
  assert.match(theme, /--veil-color: var\(--brand-fg\);/);
  assert.match(theme, /--on-veil: var\(--brand-bg\);/);
  const dark = buildThemeFile(designMd('221 83% 53%')) ?? '';
  assert.match(dark, /--veil-color: var\(--brand-bg\);/);
});

test('2026-10-19: los nombres cortos de shadcn existen en Tailwind 4 y son los colores de la marca', async () => {
  const { CART_TSX } = await import('../src/utils/cart.js');
  const theme = buildThemeCss(currentDirection('soft-organic'), 0, { onPrimary: '0 0% 98%', onAccent: '0 0% 9%' });
  const compiler = await compile(`@import "tailwindcss";\n${theme}`, { base: process.cwd(), onDependency() {} });
  const out = compiler.build(['bg-primary', 'bg-background', 'text-foreground', 'border-border', 'text-muted-foreground', 'bg-muted', 'text-primary-foreground']);
  assert.match(out, /\.bg-primary\s*\{\s*background-color: hsl\(var\(--primary\)\)/);
  assert.match(out, /\.bg-background\s*\{\s*background-color: hsl\(var\(--background\)\)/);
  assert.match(out, /\.border-border\s*\{/);
  assert.match(theme, /--background: var\(--brand-bg\);/);
  assert.match(theme, /--muted-foreground: var\(--brand-muted\);/);
  // Cada color con nombre corto que usa el carrito de Wyrd existe (el panel ya no sale transparente).
  const used = [...new Set([...CART_TSX.matchAll(/\b(?:bg|text|border)-([a-z]+(?:-foreground)?)\b/g)].map((m) => m[1]))]
    .filter((c) => SHADCN_COLORS.includes(c));
  assert.ok(used.includes('background') && used.includes('primary'));
  for (const c of used) assert.ok(theme.includes(`--color-${c}: hsl(var(--${c}));`), c);
});

test('4c-1/4c-2c/6D-L1: la v2 trae 51 parejas (29 nuestras + 22 de Taste), la v1 sigue con 2 por dirección', () => {
  const n = (v) => IDS.reduce((a, id) => a + DIRECTIONS[id].versions[v].fonts.length, 0);
  assert.equal(n(1), 16);
  assert.equal(n(2), 51);
  // una sola lista: ninguna pareja titular+cuerpo repetida entre direcciones
  const keys = IDS.flatMap((id) => DIRECTIONS[id].versions[2].fonts.map((p) => `${p.heading.family}|${p.body.family}`));
  assert.equal(new Set(keys).size, keys.length);
});

test('4c-2a: el fondo sale del pedido, luego de la marca, luego de la dirección', async () => {
  const { buildDirectionOptions, brandBackgroundOf } = await import('../src/utils/directionProposal.js');
  const dark = (o) => Number(o.palette.find((c) => c.var === '--brand-bg').hsl.split(/\s+/)[2].replace('%', '')) < 50;
  const pal = [{ var: '--brand-primary', hsl: '80 90% 55%' }, { var: '--brand-accent', hsl: '80 90% 55%' }];
  const ed = (input) => buildDirectionOptions({ palette: pal, ...input }).find((o) => o.id === 'editorial-serif');
  assert.equal(dark(ed({})), false);
  assert.equal(dark(ed({ brandBackground: 'dark' })), true);
  assert.equal(dark(ed({ background: 'light', brandBackground: 'dark' })), false);
  assert.equal(brandBackgroundOf({ colors: [{ hex: '#050505', role: 'background' }] }), 'dark');
  assert.equal(brandBackgroundOf({ colors: [{ hex: '#ffffff', role: 'background' }] }), 'light');
  assert.equal(brandBackgroundOf({ colors: [{ hex: '#ffffff', role: 'primary' }] }), null);
});

test('6D-L/tokens: el constructor sabe desde el inicio que no inventa promesas; las reparaciones de dirección van a Haiku', async () => {
  const { GLOBAL_NEVER } = await import('../src/services/design/directions.js');
  assert.ok(GLOBAL_NEVER.some((l) => /Claims the client never stated/.test(l)));
  const src = (await import('node:fs')).readFileSync(new URL('../src/services/Verifier.ts', import.meta.url), 'utf8');
  assert.match(src, /HAIKU_REPAIR_CLASSES = new Set<string>\(\[[^\]]*DIRECTION_REPAIR_LABEL/);
});

test('6D-L/2: el texto suave y el principal pasan 4,5:1 también sobre la superficie teñida (fondo ±6)', async () => {
  const { ensureContrast, contrastRatio } = await import('../src/utils/directionTheme.js');
  const parse = (s) => { const [h, sp, lp] = s.split(/\s+/); return { h: +h, s: +sp.replace('%', ''), l: +lp.replace('%', '') }; };
  for (const bg of ['40 30% 92%', '30 20% 85%', '220 20% 12%']) {
    const r = ensureContrast([{ var: '--brand-bg', hsl: bg }, { var: '--brand-fg', hsl: '0 0% 25%' }, { var: '--brand-muted', hsl: '0 0% 52%' }, { var: '--brand-primary', hsl: '10 70% 45%' }, { var: '--brand-accent', hsl: '30 80% 50%' }]);
    const get = (v) => parse(r.palette.find((p) => p.var === v).hsl);
    const b = get('--brand-bg');
    const surface = { ...b, l: b.l + (b.l < 50 ? 6 : -6) };
    for (const v of ['--brand-muted', '--brand-fg']) assert.ok(contrastRatio(get(v), surface) >= 4.5, `${bg} ${v}`);
  }
});
test('6D-L/2: los créditos de foto del pie salen en una sola línea que envuelve (no se encima en celular)', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../src/services/promptRules.ts', import.meta.url), 'utf8');
  assert.match(src, /flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs leading-normal/);
});
test('6D-L/2: BrandPhoto 1.4.0 deja un bloque del color de la marca si la foto no carga', async () => {
  const { KIT_PIECES } = await import('../src/services/kits/catalog.js');
  const bp = KIT_PIECES.find((k) => k.id === 'escena/BrandPhoto');
  assert.equal(bp.version, '1.4.0');
  assert.match(bp.content, /onError=\{\(\) => setFailed\(true\)\}/);
  assert.match(bp.content, /\{!failed && \(/);
  const { transform } = await import('esbuild');
  await transform(bp.content, { loader: 'tsx' });
});

test('theme.css: un párrafo con tope de ancho dentro de un bloque centrado se centra (caso Priority: texto corrido a la izquierda)', () => {
  const css = buildThemeCss(currentDirection('warm-institutional'), 0, { onPrimary: '0 0% 98%', onAccent: '0 0% 9%' });
  assert.match(css, /p \{ max-width: var\(--direction-text-width\); \}/);
  assert.match(css, /:is\(\.text-center, \[class\*="text-center"\]\) p, p:is\(\.text-center, \[class\*="text-center"\]\) \{ margin-inline: auto; \}/);
});
