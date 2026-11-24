import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadActivePatterns } from './patternSync.js';

// 2026-10-12 (P4b): ningún patrón ACTIVO puede contradecir las reglas de la
// plantilla ni la arquitectura Nebu. Antes 7 creaban su propio cliente de
// Supabase y nadie lo notó porque nunca llegaban a la IA.

const patterns = await loadActivePatterns();
const text = (p) => [p.triggerDescription, p.codeContext, ...p.rules].join('\n');
const isEdgeFunction = (p) => /Deno\.serve\(/.test(p.codeContext);

test('el catálogo activo tiene los 17 de Nebu y no los retirados', () => {
  const ids = new Set(patterns.map((p) => p.id));
  for (const id of ['nebu-roles-has-role', 'nebu-client-owned-rows', 'nebu-public-form-safe', 'nebu-admin-user-management',
    'nebu-public-form-function', 'nebu-server-priced-order', 'nebu-password-recovery', 'nebu-audit-log', 'nebu-private-files',
    'supabase-react-auth-context', 'saas-protected-dashboard-shell', 'react-context-rbac', 'supabase-entity-crm-pattern',
    'supabase-tanstack-query-setup', 'supabase-realtime-subscription', 'supabase-ecommerce-subscription',
    'stripe-checkout-webhook', 'mercadopago-checkout', 'serverless-ai-integration-flow']) {
    assert.ok(ids.has(id), `falta ${id}`);
  }
  assert.ok(!ids.has('shopify-storefront-cart-flow'));
  assert.ok(!ids.has('supabase-pgvector-rag-storage'));
});

test('cada patrón tiene 3 reglas y una estimación de tamaño', () => {
  for (const p of patterns) {
    assert.equal(p.rules.length, 3, p.id);
    assert.ok(p.maxTokenEstimate > 0, p.id);
  }
});

test('código del navegador: nunca su propio cliente de Supabase ni otra ruta', () => {
  for (const p of patterns) {
    if (isEdgeFunction(p)) continue;
    assert.doesNotMatch(p.codeContext, /createClient\(/, `${p.id} crea su propio cliente`);
    assert.doesNotMatch(p.codeContext, /integrations\/supabase\/client/, `${p.id} usa la ruta de Lovable`);
    assert.doesNotMatch(p.codeContext, /import\.meta\.env\.VITE_[A-Z_]*(SECRET|SERVICE|TOKEN|API_KEY)/, `${p.id} pone una llave en el navegador`);
  }
});

test('funciones de servidor: imports npm:, y si usan service_role verifican quién llama', () => {
  for (const p of patterns.filter(isEdgeFunction)) {
    assert.doesNotMatch(p.codeContext, /from\s+['"]https?:\/\//, `${p.id} importa por URL`);
    if (/SUPABASE_SERVICE_ROLE_KEY/.test(p.codeContext)) {
      assert.match(p.codeContext, /auth\.getUser\(/, `${p.id} usa service_role sin verificar al que llama`);
    }
  }
});

test('SQL: nunca políticas abiertas (using/with check true)', () => {
  for (const p of patterns) {
    assert.doesNotMatch(p.codeContext, /(using|with check)\s*\(\s*true\s*\)/i, `${p.id} abre una política`);
  }
});

test('el rol nunca lo decide el navegador', () => {
  for (const p of patterns) {
    assert.doesNotMatch(p.codeContext, /setRole\(|user_metadata\.role|localStorage\.[a-z]+\(['"]role/i, `${p.id} rol en el navegador`);
    if (!isEdgeFunction(p)) {
      assert.doesNotMatch(p.codeContext, /from\(['"]user_roles['"]\)\.(insert|update|upsert|delete)/, `${p.id} escribe roles desde el navegador`);
    }
  }
});

test('el formulario público fija el estado y no pide de vuelta la fila', () => {
  const p = patterns.find((x) => x.id === 'nebu-public-form-safe');
  assert.match(p.codeContext, /with check \(\s*estado = 'nuevo'/);
  assert.doesNotMatch(p.codeContext, /\.insert\([^)]*\)\s*\.select\(/);
});

test('el pedido calcula el total en el servidor con precios de la base', () => {
  const p = patterns.find((x) => x.id === 'nebu-server-priced-order');
  assert.match(p.codeContext, /from\('products'\)\.select\('id, precio, activo'\)/);
  assert.doesNotMatch(p.codeContext, /parsed\.data\.(total|price|precio)/);
});

test('Mercado Pago: llave sólo del entorno, monto del pedido, confirma buscando el pago de ESE pedido', () => {
  const p = patterns.find((x) => x.id === 'mercadopago-checkout');
  assert.match(p.codeContext, /Deno\.env\.get\('MERCADOPAGO_ACCESS_TOKEN'\)/);
  assert.doesNotMatch(p.codeContext, /APP_USR-|TEST-[0-9]/);
  assert.match(p.codeContext, /currency_id: 'MXN'/);
  assert.match(p.codeContext, /unit_price: Number\(Number\(order\.total\)/);
  assert.doesNotMatch(p.codeContext, /body\.(total|amount|price|monto|payment_id|status)/);
  assert.match(p.codeContext, /order\.user_id !== caller\.user\.id/);
  assert.match(p.codeContext, /p\.status === 'approved' && p\.external_reference === order\.id/);
  assert.match(p.codeContext, /startsWith\('https:\/\/'\)/);
});

// 2026-10-13: en la clínica, "patient updates own pending appointments" dejaba
// al paciente cambiar el estado y la fecha. RLS no limita columnas.
test('ningún patrón da UPDATE/DELETE a clientes; sus acciones van por función', () => {
  for (const p of patterns) {
    const policies = p.codeContext.match(/create policy "[^"]*"[^;]*;/g) ?? [];
    for (const pol of policies) {
      if (/has_role\(auth\.uid\(\), 'admin'\)/.test(pol)) continue;
      assert.doesNotMatch(pol, /for (update|delete|all)\b/, `${p.id}: ${pol.slice(0, 60)}`);
    }
  }
  const owned = patterns.find((p) => p.id === 'nebu-client-owned-rows');
  assert.match(owned.codeContext, /security definer[\s\S]*estado = 'pendiente'[\s\S]*user_id = auth\.uid\(\)\)/);
});

// 2026-10-20: el módulo de cuentas lo escribe Wyrd. Ninguna receta puede pedirle a la IA
// que cree sus archivos ni su SQL (AuthProvider, RequireAuth, RequireRole, login, roles).
test('ninguna receta le pide a la IA escribir los archivos ni el SQL del módulo de cuentas', async () => {
  const { MODULES } = await import('../src/services/modules/catalog.js');
  for (const p of patterns) {
    const ctx = p.codeContext;
    for (const m of MODULES) {
      for (const f of m.files) {
        // Una línea de encabezado "// <ruta> — …" o "-- <ruta>" = la receta define ese archivo.
        const heading = ctx.split('\n').some((l) => l.trim().replace(/^(\/\/|--)\s*/, '').startsWith(f.path) && /^\s*(\/\/|--)/.test(l));
        assert.ok(!heading, `${p.id} define ${f.path}`);
      }
    }
    assert.doesNotMatch(ctx, /^\s*\/\/\s*src\/contexts\/AuthContext\.tsx/m, `${p.id} define AuthContext`);
    assert.doesNotMatch(ctx, /^\s*\/\/\s*src\/components\/admin\/(RequireRole|LoginForm)\.tsx/m, `${p.id} define la guardia o el login`);
    assert.doesNotMatch(ctx, /export (default )?function (AuthProvider|RequireRole|RequireAuth|LoginForm|ResetPassword)\b/, `${p.id} escribe un componente del módulo`);
    assert.doesNotMatch(ctx, /create type public\.app_role|create table public\.user_roles|create (or replace )?function public\.has_role/i, `${p.id} crea los roles`);
  }
  // Y el contrato de uso sí está: dónde importar useAuth y que no se escribe a mano.
  const ctx = patterns.find((p) => p.id === 'supabase-react-auth-context');
  assert.match(ctx.codeContext, /from '@\/modules\/accounts\/AuthContext'/);
  assert.match(ctx.rules[0], /NEVER create an AuthContext/);
});
