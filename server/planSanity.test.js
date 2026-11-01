import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRequires, dropOwnedSteps } from '../src/utils/planSanity.js';
import { mountOrphanSections } from '../src/utils/indexMount.js';

// 6E-F · Y1/Y2: el plan real de la 3.ª generación de Priority (paso 7 requires [1,7]; paso 11 requires [5..10]; paso 12 sobre src/data/areas.ts).
const step = (order, file_path, requires_steps = [], action = 'create') => ({ order, file_path, action, requires_steps, description: `x${order}` });
const PRIORITY_PLAN = [
  step(1, 'src/components/layout/Header.tsx', [], 'modify'),
  step(2, 'src/components/layout/Footer.tsx', [], 'modify'),
  step(3, 'src/components/HeroSection.tsx', [1]),
  step(4, 'src/components/EmpathySection.tsx', [1]),
  step(5, 'src/components/MethodSection.tsx', [1]),
  step(6, 'src/components/CompanySection.tsx', [1]),
  step(7, 'src/components/AreasSection.tsx', [1, 7]),
  step(8, 'src/components/LeadSection.tsx', [1]),
  step(9, 'src/components/ContactSection.tsx', [1]),
  step(10, 'src/components/TrustSection.tsx', [1]),
  step(11, 'src/pages/Index.tsx', [5, 6, 7, 8, 9, 10], 'modify'),
  step(12, 'src/data/areas.ts', [7], 'modify'),
];

test('Y1: una dependencia de un paso sobre sí mismo se quita, y se dice cuál', () => {
  const { steps, fixes } = sanitizeRequires(PRIORITY_PLAN);
  assert.deepEqual(steps.find((s) => s.order === 7).requires_steps, [1]);
  assert.deepEqual(fixes, [{ order: 7, dep: 7, why: 'self' }]);
  assert.deepEqual(steps.find((s) => s.order === 11).requires_steps, [5, 6, 7, 8, 9, 10]);
});

test('Y1: un paso que no existe y un ciclo se limpian; un plan sano no cambia', () => {
  const plan = [step(1, 'a.ts', [9]), step(2, 'b.ts', [3]), step(3, 'c.ts', [2]), step(4, 'd.ts', [1])];
  const { steps, fixes } = sanitizeRequires(plan);
  assert.deepEqual(fixes.map((f) => f.why).sort(), ['cycle', 'missing']);
  assert.deepEqual(steps.find((s) => s.order === 1).requires_steps, []);
  assert.equal(steps.filter((s) => s.requires_steps.includes(2) && s.order === 3).length + steps.filter((s) => s.requires_steps.includes(3) && s.order === 2).length, 1);
  const healthy = [step(1, 'a.ts'), step(2, 'b.ts', [1])];
  const same = sanitizeRequires(healthy);
  assert.equal(same.steps, healthy);
  assert.deepEqual(same.fixes, []);
});

test('Y2: el archivo de datos de Wyrd sale del plan y nadie queda esperándolo', () => {
  const { steps, dropped } = dropOwnedSteps(PRIORITY_PLAN, ['src/data/areas.ts']);
  assert.deepEqual(dropped, ['src/data/areas.ts']);
  assert.equal(steps.length, 11);
  assert.equal(dropOwnedSteps(PRIORITY_PLAN, []).steps, PRIORITY_PLAN);
  const withDep = [step(1, 'src/data/areas.ts', [], 'modify'), step(2, 'src/components/AreasSection.tsx', [1])];
  assert.deepEqual(dropOwnedSteps(withDep, ['./src/data/areas.ts']).steps[0].requires_steps, []);
});

const SECTION = (n) => `export default function ${n}() { return <section>${n}</section>; }\n`;
const TEMPLATE_INDEX = 'const Index = () => (<div><h1>Welcome to Your New App</h1></div>);\nexport default Index;\n';

test('Y1: secciones creadas que nadie monta → Index se arma sin IA en el orden del plan', () => {
  const files = new Map([['src/pages/Index.tsx', TEMPLATE_INDEX]]);
  for (const n of ['HeroSection', 'EmpathySection', 'MethodSection', 'CompanySection', 'AreasSection', 'LeadSection', 'ContactSection', 'TrustSection']) {
    files.set(`src/components/${n}.tsx`, SECTION(n));
  }
  files.set('src/components/layout/Header.tsx', SECTION('Header'));
  const out = mountOrphanSections({ steps: PRIORITY_PLAN, files });
  assert.deepEqual(out.mounted.map((p) => p.split('/').pop()), ['HeroSection.tsx', 'EmpathySection.tsx', 'MethodSection.tsx', 'CompanySection.tsx', 'AreasSection.tsx', 'LeadSection.tsx', 'ContactSection.tsx', 'TrustSection.tsx']);
  const index = out.files.get('src/pages/Index.tsx');
  assert.match(index, /import AreasSection from '@\/components\/AreasSection';/);
  assert.ok(index.indexOf('<HeroSection />') < index.indexOf('<AreasSection />'));
  assert.ok(index.indexOf('<AreasSection />') < index.indexOf('<TrustSection />'));
  assert.doesNotMatch(index, /Welcome to Your New App/);
  assert.doesNotMatch(index, /Header/);
});

test('Y1: Index que ya monta otras secciones solo suma las que faltan; sin huérfanas no hace nada', () => {
  const index = "import HeroSection from '@/components/HeroSection';\n\nexport default function Index() {\n  return (\n    <main>\n      <HeroSection />\n    </main>\n  );\n}\n";
  const files = new Map([
    ['src/pages/Index.tsx', index],
    ['src/components/HeroSection.tsx', SECTION('HeroSection')],
    ['src/components/AreasSection.tsx', SECTION('AreasSection')],
  ]);
  const out = mountOrphanSections({ steps: PRIORITY_PLAN, files });
  const next = out.files.get('src/pages/Index.tsx');
  assert.deepEqual(out.mounted, ['src/components/AreasSection.tsx']);
  assert.match(next, /import AreasSection from '@\/components\/AreasSection';/);
  assert.match(next, /<HeroSection \/>\n\s+<AreasSection \/>\n\s+<\/main>/);
  files.set('src/pages/Index.tsx', next);
  assert.equal(mountOrphanSections({ steps: PRIORITY_PLAN, files }), null);
});
