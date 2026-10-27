import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hexToHsl, normalizeBrandSheet, pickBrandColors, applyBrandColors, resolveBrandFonts, fontOverrideLine, parseFontOverride,
  brandSheetMarkdown, BRAND_FONTS, FONT_EQUIVALENTS,
} from '../src/utils/brandSheet.js';
import { buildThemeFile, parseUserOverrides, applyFontOverride, directionFontHrefs, pairWeightCount } from '../src/utils/directionTheme.js';
import { DIRECTIONS } from '../src/services/design/directions.js';

// 2026-10-27 — 6D-1: la ficha de marca del material del cliente. Todo lo que no es IA, verificable.
const NOTE = 'Manual Priority. Azul marino 081F2C y cian #59CBE8. Titulares: Gotham Black. Texto: Avenir Next. Claim: «Bienestar para tu futuro».';

test('hexToHsl: canales HSL sin envoltorio, como la paleta del sitio; lo que no es un HEX de 6 dígitos es null', () => {
  assert.equal(hexToHsl('#ff0000'), '0 100% 50%');
  assert.equal(hexToHsl('00FF00'), '120 100% 50%');
  assert.equal(hexToHsl('#ffffff'), '0 0% 100%');
  assert.equal(hexToHsl('#000000'), '0 0% 0%');
  assert.match(hexToHsl('#081F2C'), /^20[12] \d+% \d+%$/);
  for (const bad of ['#fff', 'azul', '', null, '#GGGGGG', '#12345']) assert.equal(hexToHsl(bad), null, String(bad));
});

test('normalizeBrandSheet: un color, una letra o un claim sólo existen si el MATERIAL los escribe', () => {
  const sheet = normalizeBrandSheet({
    colors: [{ hex: '#081F2C', role: 'primary' }, { hex: '#59cbe8', role: 'accent', name: 'Cian' }, { hex: '#FF0000', role: 'primary' }, { hex: 'azul' }, { hex: '#081f2c' }],
    fonts: [{ name: 'gotham black', role: 'heading', weight: 900 }, { name: 'Papyrus', role: 'body' }],
    claim: 'bienestar para tu futuro',
    audience: 'Familias', sections: ['Áreas', '', 'Contacto'], form_fields: ['nombre'], logo_rules: '  no sobre fondos libres ', avoid: ['stock'],
  }, NOTE);
  assert.deepEqual(sheet.colors.map((c) => [c.hex, c.role]), [['#081f2c', 'primary'], ['#59cbe8', 'accent']], 'sin "#" en el material también cuenta; el repetido y el inventado, no');
  assert.deepEqual(sheet.fonts.map((f) => f.name), ['gotham black']);
  assert.equal(sheet.claim, 'bienestar para tu futuro');
  assert.deepEqual(sheet.sections, ['Áreas', 'Contacto']);
  assert.equal(sheet.logo_rules, 'no sobre fondos libres');
  assert.deepEqual(sheet.dropped.sort(), ['#ff0000', 'Papyrus']);
  // un claim que el material no escribe se descarta
  assert.equal(normalizeBrandSheet({ claim: 'Seguros para lo que más importa', colors: [{ hex: '#081f2c' }] }, NOTE).claim, '');
});

test('normalizeBrandSheet: nada utilizable → null; formas raras no truenan; roles desconocidos son «other»', () => {
  for (const raw of [null, undefined, [], 'x', 3, {}, { colors: [{ hex: '#123456' }] }]) assert.equal(normalizeBrandSheet(raw, NOTE), null, JSON.stringify(raw));
  assert.equal(normalizeBrandSheet({ colors: [{ hex: '#081f2c', role: 'rey' }] }, NOTE).colors[0].role, 'other');
  assert.equal(normalizeBrandSheet({ colors: 'rojo', fonts: 7, sections: 'a' , claim: 4 }, NOTE), null);
  // tope de longitudes y de cantidad
  const many = normalizeBrandSheet({ sections: Array.from({ length: 30 }, (_, i) => `sección ${i}`), avoid: ['x'.repeat(500)] }, NOTE);
  assert.equal(many.sections.length, 12);
  assert.equal(many.avoid[0].length, 100);
});

test('pickBrandColors: el rol que dijo la IA; sin rol, los más vivos (un gris o un blanco no es «el color de la marca»)', () => {
  const sheet = (colors) => ({ colors: colors.map(([hex, role = 'other']) => ({ hex, role, name: '' })) });
  assert.deepEqual(pickBrandColors(sheet([['#081f2c', 'primary'], ['#59cbe8', 'accent']])), { primary: '#081f2c', accent: '#59cbe8' });
  // VSMX: negro, lima y blanco roto → el lima manda; no se inventa un acento con un neutro
  assert.deepEqual(pickBrandColors(sheet([['#000000'], ['#d4ff3a'], ['#f2f3f0']])), { primary: '#d4ff3a', accent: null });
  assert.deepEqual(pickBrandColors(sheet([['#d4ff3a'], ['#aa3c71'], ['#f5cd3d']])).primary.length, 7);
  assert.deepEqual(pickBrandColors(sheet([])), { primary: null, accent: null });
  assert.deepEqual(pickBrandColors(null), { primary: null, accent: null });
});

test('applyBrandColors: sólo cambia el principal y el acento; el fondo, el texto y el apagado siguen siendo de la dirección', () => {
  const palette = [
    { var: '--brand-bg', hsl: '40 30% 96%' }, { var: '--brand-fg', hsl: '30 20% 10%' }, { var: '--brand-primary', hsl: '12 70% 48%' },
    { var: '--brand-accent', hsl: '160 40% 30%' }, { var: '--brand-muted', hsl: '30 10% 40%' },
  ];
  const r = applyBrandColors(palette, { colors: [{ hex: '#081f2c', role: 'primary' }, { hex: '#59cbe8', role: 'accent' }] });
  assert.equal(r.palette.find((c) => c.var === '--brand-primary').hsl, hexToHsl('#081f2c'));
  assert.equal(r.palette.find((c) => c.var === '--brand-accent').hsl, hexToHsl('#59cbe8'));
  for (const v of ['--brand-bg', '--brand-fg', '--brand-muted']) assert.equal(r.palette.find((c) => c.var === v).hsl, palette.find((c) => c.var === v).hsl);
  // sin acento claro, el acento de la IA se queda
  const one = applyBrandColors(palette, { colors: [{ hex: '#d4ff3a', role: 'other' }] });
  assert.equal(one.palette.find((c) => c.var === '--brand-accent').hsl, '160 40% 30%');
  assert.equal(palette[2].hsl, '12 70% 48%', 'no muta la paleta original');
});

test('resolveBrandFonts: la de paga se sustituye (Gotham→Montserrat, Avenir Next→Nunito Sans), la gratis conocida se usa, la desconocida NO se inventa', () => {
  const r = resolveBrandFonts([{ name: 'Gotham Black', role: 'heading', weight: null }, { name: 'Avenir Next LT Pro', role: 'body', weight: null }]);
  assert.deepEqual(r.override, { heading: { family: 'Montserrat', weight: 900 }, body: { family: 'Nunito Sans', weight: 400 } });
  assert.deepEqual(r.substitutions, [{ from: 'Gotham Black', to: 'Montserrat' }, { from: 'Avenir Next LT Pro', to: 'Nunito Sans' }]);
  const free = resolveBrandFonts([{ name: 'montserrat', role: 'heading', weight: 700 }]);
  assert.deepEqual([free.override.heading, free.substitutions], [{ family: 'Montserrat', weight: 700 }, []]);
  const unknown = resolveBrandFonts([{ name: 'Zapfino', role: 'heading', weight: null }, { name: 'Lato', role: 'body', weight: null }]);
  assert.deepEqual([unknown.override, unknown.unknown], [{ body: { family: 'Lato', weight: 400 } }, ['Zapfino']]);
  assert.deepEqual(resolveBrandFonts([{ name: 'Zapfino', role: 'heading', weight: null }]), { override: null, substitutions: [], unknown: ['Zapfino'] });
  assert.deepEqual(resolveBrandFonts([]), { override: null, substitutions: [], unknown: [] });
  // el peso cae en uno que EXISTE (Lato no tiene 800; Anton sólo 400)
  assert.ok(BRAND_FONTS.Lato.includes(resolveBrandFonts([{ name: 'Lato', role: 'heading', weight: 800 }]).override.heading.weight));
  assert.equal(resolveBrandFonts([{ name: 'Anton', role: 'heading', weight: 900 }]).override.heading.weight, 400);
  // ninguna equivalente apunta a una familia que Wyrd no sirve
  for (const family of Object.values(FONT_EQUIVALENTS)) assert.ok(BRAND_FONTS[family], family);
});

test('la línea «fonts:» de DESIGN.md va y viene; un peso o una familia que no existen se ignoran, no se aceptan', () => {
  const o = { heading: { family: 'Montserrat', weight: 900 }, body: { family: 'Nunito Sans', weight: 400 } };
  assert.equal(fontOverrideLine(o), '- fonts: Montserrat 900 / Nunito Sans 400');
  assert.deepEqual(parseFontOverride(fontOverrideLine(o)), o);
  assert.deepEqual(parseFontOverride('- fonts: - / Lato 400'), { body: { family: 'Lato', weight: 400 } });
  assert.equal(fontOverrideLine(null), '');
  for (const bad of ['- fonts: Gotham 900 / Avenir 400', '- fonts: Montserrat 850 / -', '- fonts: - / -', '- radius: 4px', '']) assert.equal(parseFontOverride(bad), null, bad);
});

test('brandSheetMarkdown: la sección que leen todos los carriles; vacía sin ficha', () => {
  assert.equal(brandSheetMarkdown(null), '');
  const sheet = normalizeBrandSheet({ colors: [{ hex: '#081f2c', role: 'primary', name: 'Marino' }], fonts: [{ name: 'Gotham Black', role: 'heading' }], claim: 'Bienestar para tu futuro', avoid: ['fotos de stock'] }, NOTE);
  const md = brandSheetMarkdown(sheet, { substitutions: [{ from: 'Gotham Black', to: 'Montserrat' }], unknown: ['Zapfino'] });
  assert.match(md, /^## Brand sheet/);
  assert.match(md, /#081F2C Marino \(primary\)/);
  assert.match(md, /Font used instead of Gotham Black \(paid\): Montserrat\. Tell the owner they can upload the web license/);
  assert.match(md, /No free equivalent known for Zapfino/);
  assert.match(md, /\*\*Claim:\*\* Bienestar para tu futuro/);
  assert.match(md, /Avoid \(the client forbids it\):\*\* fotos de stock/);
});

// --- el tema se regenera desde DESIGN.md con las letras de la marca ---
const DESIGN = (extra = '') => `# Design Brief

- **Art direction:** minimal-swiss@1
- **Design direction:** minimal-swiss

## Palette

| Variable | HSL |
| --- | --- |
| \`--brand-bg\` | \`0 0% 100%\` |
| \`--brand-fg\` | \`0 0% 10%\` |
| \`--brand-primary\` | \`202 69% 10%\` |
| \`--brand-accent\` | \`191 74% 62%\` |
| \`--brand-muted\` | \`0 0% 40%\` |

## Typography

- **Headings:** Montserrat
- **Body:** Nunito Sans

## User overrides

Changes the user explicitly asked for.

${extra || '- (none yet)'}
`;

test('el tema usa las letras de la marca (override), y sin override es exactamente el de la dirección', () => {
  const plain = buildThemeFile(DESIGN());
  const branded = buildThemeFile(DESIGN('- fonts: Montserrat 900 / Nunito Sans 400'));
  assert.ok(plain && branded);
  assert.notEqual(plain, branded);
  assert.match(branded, /--font-display: 'Montserrat'/);
  assert.match(branded, /--font-sans: 'Nunito Sans'/);
  assert.match(branded, /font-family: 'Nunito Sans'/, 'el body');
  assert.doesNotMatch(plain, /Montserrat|Nunito/);
  assert.deepEqual(parseUserOverrides(DESIGN('- fonts: Montserrat 900 / -')).fonts, { heading: { family: 'Montserrat', weight: 900 } });
  assert.deepEqual(parseUserOverrides(DESIGN()).fonts, undefined);
});

test('applyFontOverride: titular de un peso, texto 400+600, nunca más de 3 pesos; el enlace de Google Fonts pide sólo esos', () => {
  const pair = DIRECTIONS['minimal-swiss'].versions[1].fonts[0];
  const out = applyFontOverride(pair, { heading: { family: 'Montserrat', weight: 900 }, body: { family: 'Nunito Sans', weight: 400 } });
  assert.deepEqual(out.heading.weights, [900]);
  assert.deepEqual(out.body.weights, [400, 600]);
  assert.ok(pairWeightCount(out) <= 3);
  assert.equal(out.mono, pair.mono, 'la mono de las etiquetas no cambia');
  assert.equal(applyFontOverride(pair, null), pair);
  assert.equal(applyFontOverride(pair, {}), pair);
  const hrefs = directionFontHrefs(out);
  assert.match(hrefs.main, /family=Montserrat:wght@900/);
  assert.match(hrefs.main, /family=Nunito\+Sans:wght@400;600/);
  // misma familia en titular y texto: los pesos se juntan sin pasar de 3
  const same = applyFontOverride(pair, { heading: { family: 'Montserrat', weight: 900 }, body: { family: 'Montserrat', weight: 400 } });
  assert.ok(pairWeightCount(same) <= 3);
  assert.match(directionFontHrefs(same).main, /family=Montserrat:wght@400;600;900/);
});
