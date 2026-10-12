import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPaletteNotes, realAccent, suggestPalettes } from '../src/utils/colorPaletteSuggest.js';

// ---------------------------------------------------------------------------
// Onboarding de proyecto, ítem 2 bucket 5 (mockup D) — "Sugerido por el
// prompt" debe mostrar paletas REALES de la tabla `colors` (DB principal de
// Wyrd), nunca inventadas. Este archivo prueba sólo el ranking puro: qué
// product_type entra y en qué orden, dado un prompt y las filas de
// products/colors ya cargadas (la carga en sí es responsabilidad del
// componente, no de este módulo).
// ---------------------------------------------------------------------------

const PRODUCTS = [
  { product_type: 'SaaS (General)', keywords: 'saas, dashboard, software, subscription' },
  { product_type: 'Coffee Shop', keywords: 'coffee, cafe, espresso, barista, latte' },
  { product_type: 'Subscription Box Service', keywords: 'subscription box, monthly box, curated, unboxing' },
  { product_type: 'Luxury/Premium Brand', keywords: 'luxury, premium, exclusive, high-end' },
];

const COLORS = [
  {
    product_type: 'SaaS (General)',
    primary_color: '#2563EB', secondary_color: '#3B82F6', accent: '#F97316',
    background: '#F8FAFC', foreground: '#1E293B', muted: '#E2E8F0',
    notes: 'Trust blue + orange CTA contrast',
  },
  {
    product_type: 'Coffee Shop',
    primary_color: '#78350F', secondary_color: '#92400E', accent: '#FBBF24',
    background: '#FEF3C7', foreground: '#451A03', muted: '#FDE68A',
    notes: 'Coffee brown + warm gold',
  },
  {
    product_type: 'Subscription Box Service',
    primary_color: '#D946EF', secondary_color: '#E879F9', accent: '#F97316',
    background: '#FDF4FF', foreground: '#86198F', muted: '#F5D0FE',
    notes: 'Excitement purple + urgency orange',
  },
  // Luxury/Premium Brand deliberadamente SIN fila en colors — prueba el
  // caso "product_type sin color correspondiente, se ignora".
];

test('suggestPalettes — un prompt de cafetería ordena Coffee Shop primero, con sus colores reales', () => {
  const result = suggestPalettes(
    'A landing page for a coffee shop, espresso and latte, warm and cozy',
    PRODUCTS,
    COLORS,
    3
  );
  assert.equal(result[0].productType, 'Coffee Shop');
  assert.equal(result[0].colors.primary, '#78350F');
  assert.equal(result[0].notes, 'Coffee brown + warm gold');
});

test('suggestPalettes — un término genérico compartido (ej. "subscription") no basta para ganarle a un match más específico', () => {
  // "coffee" es una señal más específica de Coffee Shop que "subscription" lo
  // es de SaaS (General) — ambos matchean un solo término, pero el bonus de
  // product_type ("coffee shop" en el prompt) debe desempatar a favor del más
  // relevante en vez de caer en el orden de la tabla.
  const result = suggestPalettes(
    'building a coffee shop with a subscription option for regulars',
    PRODUCTS,
    COLORS,
    3
  );
  assert.equal(result[0].productType, 'Coffee Shop');
});

test('suggestPalettes — matchea por keywords ademas del product_type literal', () => {
  const result = suggestPalettes('we need a monthly curated box for pet toys', PRODUCTS, COLORS, 3);
  assert.ok(result.some((p) => p.productType === 'Subscription Box Service'));
});

test('suggestPalettes — un product_type sin fila en colors se ignora, nunca revienta', () => {
  const result = suggestPalettes('a luxury premium exclusive brand', PRODUCTS, COLORS, 3);
  assert.ok(!result.some((p) => p.productType === 'Luxury/Premium Brand'));
});

test('suggestPalettes — respeta el limit', () => {
  const result = suggestPalettes('saas dashboard coffee cafe subscription box monthly curated', PRODUCTS, COLORS, 2);
  assert.equal(result.length, 2);
});

test('suggestPalettes — prompt vacío o sin match devuelve []', () => {
  assert.deepEqual(suggestPalettes('', PRODUCTS, COLORS, 3), []);
  assert.deepEqual(suggestPalettes('xyz completely unrelated zzz', PRODUCTS, COLORS, 3), []);
});

test('suggestPalettes — entradas no-array no revientan', () => {
  assert.deepEqual(suggestPalettes('coffee', null, COLORS, 3), []);
  assert.deepEqual(suggestPalettes('coffee', PRODUCTS, undefined, 3), []);
});

// 2026-10-12 (K1/K+): con el pedido real de la clínica dental salían 3
// dashboards ("admin" y "panel" pesaban más que "dental") y "Spatial
// Computing OS" ("ar"/"os" dentro de otras palabras). Keywords reales.
const NEBU_PRODUCTS = [
  { product_type: 'Financial Dashboard', keywords: 'admin, analytics, dashboard, data, financial, panel' },
  { product_type: 'Analytics Dashboard', keywords: 'admin, analytics, dashboard, data, panel' },
  { product_type: 'Smart Home/IoT Dashboard', keywords: 'admin, analytics, dashboard, data, home, iot, panel, smart' },
  { product_type: 'Spatial Computing OS / App', keywords: 'spatial, vr, ar, vision, os, immersive, mixed-reality' },
  { product_type: 'Dental Practice', keywords: 'dental, practice' },
];
const color = (product_type, extra = {}) => ({
  product_type, primary_color: '#111111', secondary_color: '#222222', accent: '#333333',
  background: '#FFFFFF', foreground: '#000000', muted: '#EEEEEE', notes: 'n', ...extra,
});
const NEBU_COLORS = [
  color('Financial Dashboard'), color('Analytics Dashboard'), color('Smart Home/IoT Dashboard'), color('Spatial Computing OS / App'),
  color('Dental Practice', { primary_color: '#0EA5E9', secondary_color: '#38BDF8', accent: '#0EA5E9',
    notes: 'Fresh blue + smile yellow [Accent adjusted from #FBBF24 for WCAG 3:1]' }),
];
const DENTAL_PROMPT = 'Sitio para una clínica dental en Guadalajara: página pública con servicios, precios y formulario de contacto. ' +
  'Panel de administración con login donde el admin ve y gestiona las solicitudes de contacto y los pacientes, y puede crear ' +
  'cuentas para pacientes. Panel de paciente con login donde cada paciente ve sólo sus citas. Recuperar contraseña.';

test('pedido dental real: "admin"/"panel" ya no ganan, Dental Practice sale primero', () => {
  const result = suggestPalettes(DENTAL_PROMPT, NEBU_PRODUCTS, NEBU_COLORS, 3);
  assert.equal(result[0].productType, 'Dental Practice');
  assert.ok(!result.some((p) => /Dashboard/.test(p.productType)));
});

test('sólo palabras completas: "ar"/"os" dentro de "recuperar"/"los" no cuentan', () => {
  const result = suggestPalettes(DENTAL_PROMPT, NEBU_PRODUCTS, NEBU_COLORS, 3);
  assert.ok(!result.some((p) => p.productType === 'Spatial Computing OS / App'));
});

test('el giro decidido por la IA va primero aunque sus palabras no aparezcan', () => {
  const result = suggestPalettes('consultorio de sonrisas', NEBU_PRODUCTS, NEBU_COLORS, 3, { preferredType: 'Dental Practice' });
  assert.equal(result[0].productType, 'Dental Practice');
});

test('las notas técnicas entre corchetes no se enseñan', () => {
  assert.equal(cleanPaletteNotes('Fresh blue + smile yellow [Accent adjusted from #FBBF24 for WCAG 3:1]'), 'Fresh blue + smile yellow');
  const [dental] = suggestPalettes(DENTAL_PROMPT, NEBU_PRODUCTS, NEBU_COLORS, 1);
  assert.equal(dental.notes, 'Fresh blue + smile yellow');
});

test('acento igual al principal → se usa el secundario; si no, el acento de siempre', () => {
  assert.equal(realAccent({ primary_color: '#0EA5E9', secondary_color: '#38BDF8', accent: '#0ea5e9' }), '#38BDF8');
  assert.equal(realAccent({ primary_color: '#111111', secondary_color: '#222222', accent: '#333333' }), '#333333');
  const [dental] = suggestPalettes(DENTAL_PROMPT, NEBU_PRODUCTS, NEBU_COLORS, 1);
  assert.equal(dental.colors.accent, '#38BDF8');
});
