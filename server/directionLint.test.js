import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintFiles, lintCounts, autoFixButtons, directionTelemetry } from '../src/utils/directionLint.js';
import { DIRECTIONS, GLOBAL_LINT } from '../src/services/design/directions.js';
import { buildThemeFile, parseUserOverrides } from '../src/utils/directionTheme.js';
import { buildLintRun } from './lintRuns.js';
import { compileFiles } from './compiler.js';

// Revisor por dirección (2c, 2026-10-15): reglas leídas del catálogo.
const md = (id) => `- **Art direction:** ${id}@1\n`;
const run = (id, files) => {
  const m = new Map([['DESIGN.md', md(id)], ...Object.entries(files)]);
  return { map: m, ...lintFiles(m) };
};
const rules = (r) => lintCounts(r.violations);

test('cada dirección declara sus reglas y sus radios de botón en el catálogo', () => {
  for (const [id, d] of Object.entries(DIRECTIONS)) {
    const v = d.versions[1];
    assert.deepEqual(Object.keys(v.lint).filter((k) => !['accentOnly', 'noDrawings'].includes(k)).sort(), ['centeredHeadings', 'gradients', 'pureBW', 'shadows'], id);
    assert.ok(v.theme.buttonRadius && v.theme.iconButtonRadius, id);
  }
  assert.equal(DIRECTIONS['dark-cinematic'].versions[1].lint.pureBW, false);
  assert.equal(DIRECTIONS['bold-geometric'].versions[1].theme.iconButtonRadius, '0px');
  assert.deepEqual(GLOBAL_LINT.forbiddenFonts, ['Inter', 'Space Grotesk']);
});

test('sombras: toda la escala, la arbitraria, drop-shadow y boxShadow; no en las direcciones que sí las usan', () => {
  const code = `export default () => <><div className="shadow-md" /><div className="shadow" /><div className="drop-shadow-lg" /><div className="shadow-[0_0_4px_red]" /><div style={{ boxShadow: '0 0 4px' }} /><div className="shadow-none" /></>;`;
  assert.equal(rules(run('editorial-serif', { 'src/A.tsx': code })).shadows, 5);
  assert.equal(rules(run('dark-cinematic', { 'src/A.tsx': code })).shadows, undefined);
});

test('degradados en clase y en style (geométrica y suiza)', () => {
  const code = `export default () => <><div className="bg-gradient-to-r" /><div className="bg-linear-to-b" /><div style={{ background: 'linear-gradient(red, blue)' }} /></>;`;
  assert.equal(rules(run('minimal-swiss', { 'src/A.tsx': code })).gradients, 3);
  assert.equal(rules(run('soft-organic', { 'src/A.tsx': code })).gradients, undefined);
});

test('letras prohibidas en index.html, @import de CSS, config de Tailwind y código', () => {
  const r = run('soft-organic', {
    'index.html': '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400" rel="stylesheet">',
    'src/index.css': "@import url('https://fonts.googleapis.com/css2?family=Space+Grotesk');",
    'tailwind.config.js': "export default { theme: { extend: { fontFamily: { sans: ['Inter', 'sans-serif'] } } } }",
    'src/A.tsx': `export default () => <p style={{ fontFamily: "'Space Grotesk', sans-serif" }}>x</p>;`,
  });
  assert.equal(rules(r).fonts, 4);
});

test('paleta de Tailwind, blanco/negro por dirección, colores a mano y emojis', () => {
  const code = `export default () => <div className="bg-gray-100 text-blue-600 md:border-rose-500/50 text-white bg-black/70">
    <span className="bg-[hsl(221_30%_10%)]">🚀 hola</span><span style={{ color: '#22c55e' }} />
    <span className="bg-[hsl(var(--brand-bg))]" /><span style={{ boxShadow: '0 20px 40px rgba(0,0,0,0.8)' }} />
  </div>;`;
  const cin = rules(run('dark-cinematic', { 'src/A.tsx': code }));
  assert.equal(cin['palette-class'], 1, 'una etiqueta con varias clases cuenta una vez');
  assert.equal(cin['pure-bw'], 1);
  assert.equal(cin['hand-color'], 2);
  assert.equal(cin.emoji, 1);
  // En editorial el blanco y negro puros están permitidos.
  assert.equal(rules(run('editorial-serif', { 'src/A.tsx': code }))['pure-bw'], undefined);
});

test('fuera de revisión: kits, primitivas ui, main.tsx de la plantilla, theme.css y logos de la marca', () => {
  const dirty = `export default () => <div className="bg-gray-100 shadow-md" style={{ color: '#123456' }} />;`;
  const r = run('editorial-serif', {
    'src/kits/firma/Grain.tsx': dirty,
    'src/components/ui/card.tsx': dirty,
    'src/main.tsx': dirty,
    'src/theme.css': 'body { color: #123456; }',
    'src/components/brand/Logo.tsx': `export default () => <svg><path fill="#123456" /><div style={{ color: '#123456' }} /></svg>;`,
  });
  assert.deepEqual(r.violations, []);
});

test('titulares centrados sólo cuentan donde la dirección lo prohíbe', () => {
  const code = `export default () => <><h1 className="text-center">a</h1><h2 className="md:text-center">b</h2><p className="text-center">c</p></>;`;
  assert.equal(rules(run('minimal-swiss', { 'src/A.tsx': code }))['centered-heading'], 2);
  assert.equal(rules(run('dark-cinematic', { 'src/A.tsx': code }))['centered-heading'], undefined);
});

test('menú fijo: Header sin --header-h y elementos arriba de la portada que lo ignoran', () => {
  const r = run('dark-cinematic', {
    'src/components/layout/Header.tsx': `export default () => <header className="h-16" />;`,
    'src/components/sections/HeroFilmSection.tsx': `export default () => <section>
      <div className="absolute inset-0 top-0" /><p className="absolute top-8 left-8">ALERTA</p>
      <p className="absolute top-[calc(var(--header-h)+1rem)]">ok</p><div className="absolute top-1/2" /></section>;`,
  });
  assert.equal(rules(r)['header-height'], 1);
  assert.equal(rules(r)['header-top'], 1);
});

test('cajitas: sólo aviso, y no en los kits', () => {
  const bars = Array.from({ length: 6 }, () => '<div className="w-8 h-24 bg-red-500" />').join('');
  const r = run('dark-cinematic', { 'src/Scene.tsx': `export default () => <div>${bars}</div>;`, 'src/kits/firma/Grain.tsx': `export default () => <div>${bars}</div>;` });
  const draw = r.violations.filter((v) => v.rule === 'div-drawing');
  assert.equal(draw.length, 1);
  assert.equal(draw[0].warn, true);
  assert.equal(draw[0].path, 'src/Scene.tsx');
});

test('radios de botón: arreglo sin IA — Button pierde la clase, <button>/enlaces van a la variable, íconos a la suya', async () => {
  const code = `import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { X } from 'lucide-react';
const URL = 'https://example.com/a//b';
export default function A() {
  return (<div>
    <Button className="rounded-none px-6">Únete</Button>
    <button className={cn("md:rounded-lg px-4 bg-[hsl(var(--brand-primary))]", URL && "rounded-md")}>Enviar</button>
    <button className="rounded-full size-10" aria-label="cerrar"><X /></button>
    <Link to="/" className="rounded-none px-5 py-2 bg-[hsl(var(--brand-accent))]">Únete</Link>
    <Link to="/" className="rounded-full underline">texto</Link>
  </div>);
}
function cn(...a: unknown[]) { return a.filter(Boolean).join(' '); }`;
  const r = run('dark-cinematic', { 'src/A.tsx': code });
  assert.equal(rules(r)['button-radius'], 4, 'el enlace sin fondo ni relleno no es un botón');
  const { files, fixed } = autoFixButtons(r.map);
  assert.equal(fixed, 4);
  const out = files.get('src/A.tsx');
  assert.match(out, /<Button className="px-6">/);
  assert.match(out, /cn\("rounded-\[var\(--radius-button\)\] px-4 bg-\[hsl\(var\(--brand-primary\)\)\]", URL && ""\)/);
  assert.match(out, /className="rounded-\[var\(--radius-icon-button\)\] size-10"/);
  assert.match(out, /className="rounded-\[var\(--radius-button\)\] px-5 py-2/);
  assert.match(out, /className="rounded-full underline"/);
  assert.match(out, /'https:\/\/example\.com\/a\/\/b'/, 'las URLs no se tocan');
  assert.equal(lintCounts(lintFiles(files).violations)['button-radius'], undefined);
  const c = await compileFiles({
    'src/main.tsx': out.replace('export default function A', 'function A') + '\nexport default A;\n',
    'src/components/ui/button.tsx': 'export const Button = (p: any) => <button {...p} />;\n',
  });
  assert.ok(!c.error, c.error);
});

test('theme.css lleva los radios de botón, el alto del menú y los cambios del usuario', () => {
  const design = (extra = '') => [
    '- **Art direction:** editorial-serif@1', '- **Headings:** Instrument Serif',
    '| `--brand-bg` | `40 30% 96%` |', '| `--brand-fg` | `30 20% 10%` |', '| `--brand-primary` | `12 70% 48%` |',
    '| `--brand-accent` | `160 40% 30%` |', '| `--brand-muted` | `30 10% 40%` |', extra,
  ].join('\n');
  const base = buildThemeFile(design());
  assert.match(base, /--radius-button: 0px;/);
  assert.match(base, /--radius-icon-button: 9999px;/);
  assert.match(base, /--header-h: 4\.5rem;/);
  const over = design('\n## User overrides\n\n- radius: 12px\n- shadows: on\n');
  assert.deepEqual(parseUserOverrides(over), { radius: '12px', shadows: true });
  const t = buildThemeFile(over);
  assert.match(t, /--radius-button: 12px;/);
  assert.match(t, /--radius-lg: 12px;/);
  assert.match(t, /--shadow-md:/);
});

test('métrica: marca del pedido y fila de forge_lint_runs validada', () => {
  const report = { direction: 'dark-cinematic@1', found: { 'button-radius': 1, 'hand-color': 3, 'div-drawing': 1 }, autoFixed: 1, repaired: 2, remaining: { 'hand-color': 1 } };
  assert.equal(directionTelemetry(report), ' [DIRECCIÓN:4->1]');
  assert.equal(directionTelemetry({ found: {}, remaining: {} }), '');
  const ok = buildLintRun('p1', { ...report, lane: 'plan' });
  assert.equal(ok.row.auto_fixed, 1);
  assert.equal(buildLintRun('p1', { ...report, lane: 'x' }).error, 'bad_direction_or_lane');
  assert.equal(buildLintRun('p1', { ...report, lane: 'plan', found: { 'DROP TABLE': 1 } }).error, 'bad_counts');
});

test('esquinas redondeadas: prohibidas en editorial y geométrica v2; los @1, otras direcciones y un radio pedido no cambian', () => {
  const code = `export default () => <><div className="rounded-xl" /><img className="rounded-[12px]" /><div className="rounded-none" /><div className="rounded-full" /><div className="rounded-[var(--radius-button)]" /></>;`;
  const lint = (id, v, extra = '') => lintFiles(new Map([['DESIGN.md', `- **Art direction:** ${id}@${v}\n${extra}`], ['src/A.tsx', code]]));
  assert.equal(rules(lint('editorial-serif', 2)).rounded, 2);
  assert.equal(rules(lint('bold-geometric', 2)).rounded, 2);
  assert.equal(rules(lint('editorial-serif', 1)).rounded, undefined);
  assert.equal(rules(lint('soft-organic', 2)).rounded, undefined);
  assert.equal(rules(lint('editorial-serif', 2, '\n## User overrides\n\n- radius: 12px\n')).rounded, undefined);
});

test('marca > dirección: negro puro que es color real de la marca no marca pure-bw (cinematográfica)', () => {
  const code = `export default () => <><div className="bg-black text-white" /><div className="bg-[#000]" /></>;`;
  const pal = (bg) => `\n| \`--brand-bg\` | \`${bg}\` |\n| \`--brand-fg\` | \`0 0% 96%\` |\n| \`--brand-primary\` | \`80 90% 55%\` |\n| \`--brand-accent\` | \`80 90% 55%\` |\n| \`--brand-muted\` | \`0 0% 60%\` |\n`;
  const lint = (bg) => lintFiles(new Map([['DESIGN.md', `- **Art direction:** dark-cinematic@2\n${pal(bg)}`], ['src/A.tsx', code]]));
  assert.ok((rules(lint('220 30% 7%'))['pure-bw'] ?? 0) > 0);
  assert.equal(rules(lint('0 0% 0%'))['pure-bw'], undefined);
});

test('Hecha a mano: letra manuscrita solo en acentos y sin dibujos inventados; otras direcciones no', () => {
  const long = 'M0 0 ' + 'C10 10 20 20 30 30 '.repeat(10);
  const code = `export default () => <><h1 className="font-mono">Hola</h1><p className="font-mono">texto</p><span className="font-mono">nota</span><svg viewBox="0 0 10 10"><path d="${long}" /></svg><svg aria-label="logo"><path d="${long}" /></svg></>;`;
  const lint = (id) => lintFiles(new Map([['DESIGN.md', `- **Art direction:** ${id}@2\n`], ['src/A.tsx', code]]));
  const r = rules(lint('handmade-tender'));
  assert.equal(r['accent-font'], 2);
  assert.equal(r['invented-drawing'], 1);
  assert.equal(rules(lint('soft-organic'))['accent-font'], undefined);
  assert.equal(rules(lint('soft-organic'))['invented-drawing'], undefined);
});
