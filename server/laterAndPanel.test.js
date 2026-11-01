import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cleanLater, parseComposition } from '../src/utils/briefComposition.js';
import { panelRouteExists, assembleApp } from '../src/utils/appAssembler.js';
import { mountOrphanSections } from '../src/utils/indexMount.js';

// 6E-F · Y5. Las 2 frases reales del mensaje de la 3.ª generación de Priority y los archivos reales de su zip (sin rutas /admin).
const GEN3 = fileURLToPath(new URL('./fixtures/priority/gen3/', import.meta.url));
const read = (n) => readFileSync(GEN3 + n, 'utf8');

const CLAUDE_NOTE = 'Panel de administración de leads con apoyo de Claude (Fase posterior)';
const CRM_NOTE = 'CRM interno de seguimiento de leads (el equipo de desarrollo define la integración)';
const REAL = 'Cotizador en línea con precios de las aseguradoras';

test('Y5: las notas internas y el panel de leads que la función ya trae no llegan al dueño (lead_form)', () => {
  assert.deepEqual(cleanLater([CLAUDE_NOTE, CRM_NOTE, REAL], 'lead_form'), [REAL]);
  // sin lead_form, el panel de leads no lo trae la función, pero las notas internas se van igual
  assert.deepEqual(cleanLater([CLAUDE_NOTE, CRM_NOTE, REAL], 'contact_only'), [REAL]);
  assert.deepEqual(cleanLater(['Panel de leads para tu equipo', REAL], 'contact_only'), ['Panel de leads para tu equipo', REAL]);
  assert.deepEqual(cleanLater(['Panel de leads para tu equipo', REAL], 'lead_form'), [REAL]);
});

test('Y5: nunca se corta a media palabra ni queda un paréntesis abierto', () => {
  const long = 'Asesor virtual con inteligencia artificial que responde dudas de cobertura (disponible cuando el cliente lo apruebe en una fase futura)';
  const [out] = cleanLater([long], 'contact_only');
  assert.ok(out.length <= 100);
  assert.ok(long.startsWith(out), out);
  assert.ok(/\s/.test(long.slice(out.length, out.length + 1)) || out.length === long.length, `corta a media palabra: «${out}»`);
  assert.doesNotMatch(out, /\($|\([^)]*$/);
  assert.doesNotMatch(out, /[\s,;:(-]$/);
});

test('Y5: parseComposition aplica el mismo filtro', () => {
  const raw = {
    protagonist: { kind: 'illustration', why: 'x' }, signature: null, function: { kind: 'lead_form', area: 'Áreas' },
    later: [CLAUDE_NOTE, CRM_NOTE, REAL], sections: ['Hero'],
  };
  assert.deepEqual(parseComposition(raw).later, [REAL]);
});

test('Y5: con los archivos del zip de la 3.ª generación (sin rutas /admin) no hay ruta de panel', () => {
  assert.match(read('App.tsx'), /import \{ RequireRole \}/); // importado, pero sin usar: eso no es un panel
  assert.equal(panelRouteExists(read('App.tsx')), false);
  assert.equal(panelRouteExists(undefined), false);
});

test('Y5: un App.tsx armado con una página de panel sí tiene ruta de panel', () => {
  const files = new Map([
    ['src/pages/Index.tsx', 'export default function Index() { return null; }'],
    ['src/pages/admin/Leads.tsx', 'export default function Leads() { return null; }'],
    ['src/modules/manifest.json', '{}'],
  ]);
  const { code } = assembleApp(files, { accounts: true, routes: { 'src/pages/admin/Leads.tsx': { routes: ['/admin/leads'], access: 'admin' } } });
  assert.equal(panelRouteExists(code), true);
});

test('Y1 (zip real): las 5 secciones del zip de la 3.ª generación quedaban sin montar; Wyrd arma Index con ellas', () => {
  const sections = readdirSync(GEN3).filter((n) => n.endsWith('Section.tsx'));
  assert.equal(sections.length, 5);
  const files = new Map([['src/pages/Index.tsx', read('Index.tsx')], ['src/App.tsx', read('App.tsx')]]);
  const steps = sections.map((n, i) => ({ order: i + 1, action: 'create', file_path: `src/components/sections/${n}`, requires_steps: [] }));
  for (const n of sections) files.set(`src/components/sections/${n}`, read(n));
  const out = mountOrphanSections({ steps, files });
  assert.equal(out.mounted.length, 5);
  const index = out.files.get('src/pages/Index.tsx');
  for (const n of sections) {
    const name = n.replace('.tsx', '');
    assert.match(index, new RegExp(`import ([{] )?${name}( [}])? from '@/components/sections/${name}';`));
    assert.match(index, new RegExp(`<${name} />`));
  }
  assert.doesNotMatch(index, /Welcome to Your New App/);
  // ya montadas, no hay nada más que hacer
  assert.equal(mountOrphanSections({ steps, files: out.files }), null);
});
