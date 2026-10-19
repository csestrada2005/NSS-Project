import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '@tailwindcss/node';
import { mapPaletteClasses } from '../src/utils/paletteMap.js';
import { autoFixPalette } from '../src/utils/directionLint.js';
import { buildThemeCss, currentDirection } from '../src/utils/directionTheme.js';
import { dropConfigSteps } from '../src/utils/configStepGuard.js';

// Restricción de paleta (2026-10-19, diseño de Samuel): la paleta genérica de Tailwind se
// apaga en el tema; sus clases pasan a la marca SIN IA, antes, en todo el proyecto.

test('grises por luminosidad; en una dirección oscura se invierten', () => {
  const footer = '<footer className="bg-gray-900 text-gray-300 border-t border-gray-800">';
  assert.equal(mapPaletteClasses(footer).text, '<footer className="bg-foreground text-background border-t border-foreground">');
  assert.equal(mapPaletteClasses(footer, { dark: true }).text, '<footer className="bg-muted text-foreground border-t border-border">');
  assert.equal(mapPaletteClasses('<p className="bg-slate-100 text-zinc-500 hover:text-stone-900 divide-neutral-200">').text,
    '<p className="bg-muted text-muted-foreground hover:text-foreground divide-border">');
});

test('con significado: verde → success, ámbar → warning, rojo → destructive; el acento de la IA → primary', () => {
  const r = mapPaletteClasses(`<span className="bg-green-50 text-green-700 ring-1 ring-green-200 md:bg-red-500/80 fill-amber-400 bg-blue-600 text-white from-indigo-500 placeholder:text-gray-400 bg-black/40">`);
  assert.equal(r.text, `<span className="bg-success/10 text-success ring-1 ring-success/30 md:bg-destructive/80 fill-warning bg-primary text-white from-primary placeholder:text-muted-foreground bg-black/40">`);
  assert.equal(r.count, 8);
});

test('clases en cn(), ternarios y plantillas; nada fuera de clases', () => {
  const src = 'cn("text-gray-600", ok ? "bg-emerald-500" : `border-rose-300`)';
  assert.equal(mapPaletteClasses(src).text, 'cn("text-muted-foreground", ok ? "bg-success" : `border-destructive/30`)');
  assert.equal(mapPaletteClasses('const grayish = "graybox-100";').count, 0);
});

test('autoFixPalette: todo el proyecto, sin kits ni componentes ui; dirección oscura desde DESIGN.md', () => {
  const design = '| `--brand-bg` | `220 15% 7%` |\n| `--brand-fg` | `40 20% 92%` |\n| `--brand-primary` | `20 90% 55%` |\n| `--brand-accent` | `200 80% 50%` |\n| `--brand-muted` | `220 10% 60%` |\n';
  const files = new Map([
    ['DESIGN.md', design],
    ['src/components/layout/Footer.tsx', '<footer className="bg-gray-900">'],
    ['src/kits/escena/X.tsx', '<div className="bg-gray-900">'],
    ['src/components/ui/button.tsx', '<b className="bg-gray-900">'],
  ]);
  const r = autoFixPalette(files, null);
  assert.deepEqual(r.paths, ['src/components/layout/Footer.tsx']);
  assert.equal(r.files.get('src/components/layout/Footer.tsx'), '<footer className="bg-muted">');
  assert.equal(r.files.get('src/kits/escena/X.tsx'), '<div className="bg-gray-900">');
});

test('el tema apaga la paleta genérica (Tailwind 4 real) y conserva marca, shadcn, semánticos, white y black', async () => {
  for (const [id, bg] of [['soft-organic', '30 30% 97%'], ['dark-cinematic', '220 15% 7%']]) {
    const theme = buildThemeCss(currentDirection(id), 0, { onPrimary: '0 0% 98%', onAccent: '0 0% 9%',
      palette: [{ var: '--brand-bg', hsl: bg }, { var: '--brand-primary', hsl: '22 80% 48%' }] });
    const c = await compile(`@import "tailwindcss";\n${theme}`, { base: process.cwd(), onDependency() {} });
    const paints = (k) => c.build([k]).includes(`.${k.replace('/', String.fromCharCode(92) + '/')} {`);
    for (const k of ['bg-gray-100', 'text-blue-600', 'border-slate-200']) assert.equal(paints(k), false, `${id}: ${k} no debe pintar`);
    for (const k of ['bg-success', 'bg-success/10', 'text-warning', 'bg-info', 'bg-destructive', 'bg-muted', 'border-border', 'bg-primary',
      'text-foreground', 'bg-white', 'bg-black/40', 'bg-transparent', 'rounded-lg']) assert.equal(paints(k), true, `${id}: ${k} debe pintar`);
    // muted y border salen de la marca: más oscuros que el fondo en una clara, más claros en una oscura.
    const muted = Number(/--muted: [\d.]+ [\d.]+% ([\d.]+)%/.exec(theme)[1]);
    assert.ok(id === 'dark-cinematic' ? muted > 7 : muted < 97, `${id} muted ${muted}`);
  }
});

test('tailwind.config.* lo escribe nadie: el paso de la IA se descarta', () => {
  const r = dropConfigSteps([{ order: 1, file_path: 'tailwind.config.js', requires_steps: [] }, { order: 2, file_path: 'src/App.tsx', requires_steps: [] }], 'cambia los colores');
  assert.deepEqual(r.dropped, ['tailwind.config.js']);
});
