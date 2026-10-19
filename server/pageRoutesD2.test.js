import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureRoutes, measureHead, MAX_EXTRA_ROUTES } from '../src/utils/visualMeasure.js';
import { compileFiles } from './compiler.js';

// D2 (2026-10-19, Samuel): además de "/", cada página del sitio se revisa por
// caída. Probado de punta a punta en Chrome (compilador real + copia de medición):
// /nosotros caída → page-crash; /contacto con una promesa rota → "error sin caída";
// /producto/concha (slug real) sana; /admin saltada por protegida.

const files = (app, products = [{ id: 'concha', name: 'Concha' }]) =>
  new Map([['src/App.tsx', app], ['src/data/site.json', JSON.stringify({ products })]]);

const APP = `
  <Route path="/" element={<Home />} />
  <Route path="/nosotros" element={<Nosotros />} />
  <Route path="contacto" element={<Contacto />} />
  <Route path="/producto/:slug" element={<Producto />} />
  <Route path="/blog/:id" element={<Post />} />
  <Route path="/admin" element={<Admin />} />
  <Route path="/mi-cuenta" element={<ProtectedRoute><Cuenta /></ProtectedRoute>} />
  <Route path="/pedidos" element={<RequireAuth><Pedidos /></RequireAuth>} />
  <Route path="*" element={<NotFound />} />`;

test('rutas a medir: sin "/" ni "*"; las relativas con "/"; la de producto con un slug real', () => {
  const r = measureRoutes(files(APP));
  assert.deepEqual(r.routes, ['/nosotros', '/contacto', '/producto/concha']);
  assert.deepEqual(r.skipped, [
    { path: '/blog/:id', reason: 'sin valor real' },
    { path: '/admin', reason: 'protegida' },
    { path: '/mi-cuenta', reason: 'protegida' },
    { path: '/pedidos', reason: 'protegida' },
  ]);
});

test('sin productos reales, la página de producto no se mide (no hay valor real)', () => {
  const r = measureRoutes(files(APP, []));
  assert.ok(r.skipped.some((s) => s.path === '/producto/:slug' && s.reason === 'sin valor real'));
});

test('tope de páginas', () => {
  const many = Array.from({ length: 9 }, (_, i) => `<Route path="/p${i}" element={<P />} />`).join('\n');
  const r = measureRoutes(files(many));
  assert.equal(r.routes.length, MAX_EXTRA_ROUTES);
  assert.equal(r.skipped.filter((s) => s.reason === 'tope').length, 9 - MAX_EXTRA_ROUTES);
});

test('la copia de otra página arranca en esa ruta y sólo mira si se cayó', () => {
  const h = measureHead('laptop', 'x', '/nosotros');
  assert.match(h, /window\.__WYRD_INITIAL_PATH__="\/nosotros"/);
  assert.match(h, /"crashOnly":true/);
  assert.doesNotMatch(measureHead('laptop', 'x'), /__WYRD_INITIAL_PATH__/);
});

test('el router de la vista previa respeta la ruta inicial de la copia', async () => {
  const main = "import React from 'react';\nimport ReactDOM from 'react-dom/client';\nimport App from './App';\nReactDOM.createRoot(document.getElementById('root')).render(<App />);\n";
  const app = "import { BrowserRouter, Routes, Route } from 'react-router-dom';\nexport default function App() { return <BrowserRouter><Routes><Route path='/' element={<p>a</p>} /></Routes></BrowserRouter>; }";
  const r = await compileFiles({ 'src/main.tsx': main, 'src/App.tsx': app });
  assert.equal(r.error, undefined, r.error);
  assert.match(r.html, /__WYRD_INITIAL_PATH__/);
});
