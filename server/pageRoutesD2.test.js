import { test } from 'node:test';
import assert from 'node:assert/strict';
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

test('el router de la vista previa respeta la ruta inicial de la copia', async () => {
  const main = "import React from 'react';\nimport ReactDOM from 'react-dom/client';\nimport App from './App';\nReactDOM.createRoot(document.getElementById('root')).render(<App />);\n";
  const app = "import { BrowserRouter, Routes, Route } from 'react-router-dom';\nexport default function App() { return <BrowserRouter><Routes><Route path='/' element={<p>a</p>} /></Routes></BrowserRouter>; }";
  const r = await compileFiles({ 'src/main.tsx': main, 'src/App.tsx': app });
  assert.equal(r.error, undefined, r.error);
  assert.match(r.html, /__WYRD_INITIAL_PATH__/);
});
