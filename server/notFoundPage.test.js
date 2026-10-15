import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectLanguage, notFoundPage } from '../src/utils/notFoundPage.js';
import { compileFiles } from './compiler.js';

// 404 sin IA (N-C, 2026-10-15): tokens del tema + idioma del brief.
test('el idioma sale de los textos del brief', () => {
  assert.equal(detectLanguage('Entra. Sal. Sin fricción. Directo, técnico y con actitud'), 'es');
  assert.equal(detectLanguage('Coffee, slower. Warm and unhurried for your mornings'), 'en');
  assert.equal(detectLanguage(''), 'es');
});

test('la 404 usa los tokens del tema, no los grises de la plantilla, y compila', async () => {
  const es = notFoundPage('es');
  assert.match(es, /Esta página no existe/);
  assert.match(es, /Volver al inicio/);
  assert.match(notFoundPage('en'), /This page does not exist/);
  assert.match(es, /--brand-primary/);
  assert.match(es, /font-display/);
  assert.doesNotMatch(es, /gray-|blue-|Oops/);
  const r = await compileFiles({
    'src/main.tsx': "import React from 'react';\nimport ReactDOM from 'react-dom/client';\nimport { BrowserRouter } from 'react-router-dom';\nimport NotFound from './pages/NotFound';\nReactDOM.createRoot(document.getElementById('root')).render(<BrowserRouter><NotFound /></BrowserRouter>);\n",
    'src/pages/NotFound.tsx': es,
  });
  assert.ok(!r.error, r.error);
});
