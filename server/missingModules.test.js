import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  findMissingModules,
  stepForMissing,
  targetPathFor,
  missingBuiltTelemetry,
} from '../src/utils/missingModules.js';

// ---------------------------------------------------------------------------
// missingModules — CUARTOS SIN CONSTRUIR (2026-10-12, clínica dental ae73ed0b).
// El plan de 8 pasos modificó App.tsx (4 páginas) e Index.tsx (5 secciones) y
// ningún paso creó esos 9 archivos. Aquí se fija qué cuenta como faltante y
// qué NO, sin modelo ni red.
// ---------------------------------------------------------------------------

const ORIGINAL = {
  'src/App.tsx': "import Index from './pages/Index';\nexport default function App() { return <Index />; }",
  'src/pages/Index.tsx': 'export default function Index() { return null; }',
  'src/data/site.ts': "export const siteInfo = { name: 'App Name' };",
  'src/components/layout/Header.tsx': 'export default function Header() { return null; }',
};

const APP_AFTER = [
  "import { BrowserRouter, Routes, Route } from 'react-router-dom';",
  "import Index from './pages/Index';",
  "import LoginPage from './pages/auth/LoginPage';",
  "import ResetPasswordPage from './pages/auth/ResetPasswordPage';",
  "import AdminDashboardPage from '@/pages/admin/AdminDashboardPage';",
  "import PatientDashboardPage from './pages/patient/PatientDashboardPage';",
  'export default function App() {',
  '  return <Routes>',
  '    <Route path="/login" element={<LoginPage onDone={() => {}} />} />',
  '    <Route path="/admin" element={<AdminDashboardPage />} />',
  '  </Routes>;',
  '}',
].join('\n');

const INDEX_AFTER = [
  "import HeroSection from '@/components/sections/HeroSection';",
  "import { ContactSection } from '../components/sections/ContactSection';",
  "import Header from '@/components/layout/Header';",
  "import './Index.css';",
  'export default function Index() { return <><HeroSection /><ContactSection id="contacto" /></>; }',
].join('\n');

const clinicAfter = () => ({
  ...ORIGINAL,
  'src/App.tsx': APP_AFTER,
  'src/pages/Index.tsx': INDEX_AFTER,
  'src/data/site.ts': "export const siteInfo = { name: 'Sonríe Dental', address: { street: 'x' } };",
});

test('clínica dental: encuentra las 4 páginas y las secciones que nadie creó', () => {
  const missing = findMissingModules(clinicAfter(), ORIGINAL).map((m) => m.path);
  assert.deepEqual(missing, [
    'src/components/sections/ContactSection.tsx',
    'src/components/sections/HeroSection.tsx',
    'src/pages/admin/AdminDashboardPage.tsx',
    'src/pages/auth/LoginPage.tsx',
    'src/pages/auth/ResetPasswordPage.tsx',
    'src/pages/patient/PatientDashboardPage.tsx',
  ]);
});

test('lo que existe, paquetes npm y CSS no cuentan como faltantes', () => {
  const missing = findMissingModules(clinicAfter(), ORIGINAL).map((m) => m.path);
  assert.ok(!missing.some((p) => p.includes('Header') || p.includes('react-router') || p.endsWith('.css')));
});

test('un archivo que existía antes (borrado de más) no se genera: lo repone el Verifier', () => {
  const after = clinicAfter();
  delete after['src/components/layout/Header.tsx'];
  const missing = findMissingModules(after, ORIGINAL).map((m) => m.path);
  assert.ok(!missing.includes('src/components/layout/Header.tsx'));
});

test('sólo mira archivos que este pedido escribió: un import roto viejo no es suyo', () => {
  const original = { ...ORIGINAL, 'src/Old.tsx': "import Ghost from './Ghost';" };
  const after = { ...original }; // nada cambió
  assert.deepEqual(findMissingModules(after, original), []);
});

test('un archivo nuevo que importa otro inexistente también cuenta (segunda vuelta)', () => {
  const after = {
    ...ORIGINAL,
    'src/pages/admin/AdminDashboardPage.tsx':
      "import { useRequests } from '@/hooks/useRequests';\nexport default function A() { return null; }",
  };
  assert.deepEqual(findMissingModules(after, ORIGINAL).map((m) => m.path), ['src/hooks/useRequests.ts']);
});

test('extensión: .tsx para pantallas y componentes, .ts para hooks/lib/data', () => {
  assert.equal(targetPathFor('./pages/auth/LoginPage', 'src/App.tsx'), 'src/pages/auth/LoginPage.tsx');
  assert.equal(targetPathFor('@/context/AuthContext', 'src/App.tsx'), 'src/context/AuthContext.tsx');
  assert.equal(targetPathFor('@/hooks/useAuth', 'src/App.tsx'), 'src/hooks/useAuth.ts');
  assert.equal(targetPathFor('@/lib/format', 'src/App.tsx'), 'src/lib/format.ts');
  assert.equal(targetPathFor('./Index.css', 'src/pages/Index.tsx'), null);
  assert.equal(targetPathFor('react', 'src/App.tsx'), null);
});

test('el paso dice cómo lo importan y lo usan, en texto plano de una línea', () => {
  const login = findMissingModules(clinicAfter(), ORIGINAL).find((m) => m.path.endsWith('LoginPage.tsx'));
  const step = stepForMissing(login, 9);
  assert.equal(step.action, 'create');
  assert.equal(step.order, 9);
  assert.equal(step.file_path, 'src/pages/auth/LoginPage.tsx');
  assert.match(step.description, /^LoginPage \(src\/pages\/auth\/LoginPage\.tsx\)/);
  assert.match(step.description, /import LoginPage from '\.\/pages\/auth\/LoginPage'/);
  assert.match(step.description, /<LoginPage onDone=/);
  assert.match(step.description, /export default LoginPage;/);
  assert.match(step.description, /SiteFact from @\/components\/SiteFact \(never invented, never a literal\)/);
  assert.ok(!/[\n`]/.test(step.description));
});

test('named import: el paso lo nombra y no exige export default', () => {
  const contact = findMissingModules(clinicAfter(), ORIGINAL).find((m) => m.path.endsWith('ContactSection.tsx'));
  const step = stepForMissing(contact, 10);
  assert.match(step.description, /import \{ ContactSection \} from/);
  assert.match(step.description, /<ContactSection id="contacto"/);
  assert.ok(!/export default ContactSection/.test(step.description));
});

test('telemetría: ordenada, sin duplicados, vacía si no hubo nada', () => {
  assert.equal(missingBuiltTelemetry([]), '');
  assert.equal(missingBuiltTelemetry(['b.tsx', 'a.tsx', 'b.tsx']), ' [MISSING_BUILT:a.tsx,b.tsx]');
});
