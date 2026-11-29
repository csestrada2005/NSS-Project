import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditSite } from './siteAudit.js';

const html = (body, head = '<title>Panadería Sol en Mérida</title><meta name="description" content="Pan dulce y salado hecho cada mañana en el centro de Mérida."><meta property="og:image" content="https://x/og.jpg"><link rel="icon" href="/favicon.png">') =>
  `<!doctype html><html lang="es"><head>${head}</head><body>${body}</body></html>`;
const page = (path, text) => ({ path, size: text.length, text });
const kinds = (r) => r.findings.map((f) => `${f.gravedad}:${f.tipo}:${f.donde}:${f.detalle}`).sort();

test('sitio limpio: sin hallazgos, con pesos', () => {
  const r = auditSite([
    page('index.html', html('<a href="contacto.html">c</a><a href="/contacto">c</a><a href="#arriba">a</a><a href="https://x.com">x</a><img src="img/a.jpg" alt="pan">')),
    page('contacto.html', html('<a href="./">inicio</a>', '<title>Contacto | Panadería Sol</title><meta name="description" content="Teléfono, horario y dirección de la Panadería Sol en Mérida.">')),
    { path: 'img/a.jpg', size: 1000, width: 800 },
    { path: 'favicon.png', size: 10 },
  ]);
  assert.deepEqual(r.findings, []);
  assert.ok(r.peso.inicio > 1000 && r.peso.inicio < r.peso.total);   // inicio = index + foto + favicon, sin contacto.html
});

test('checks 1-3: pendiente con su página, enlace roto y foto de 2 MB', () => {
  const r = auditSite([
    page('index.html', html('<p>Horario: [PENDIENTE: horario]</p><a href="borrada.html">x</a><img src="falta.png" alt=""><img src="big.jpg">')),
    page('app.js', '// WYRD: conectar envío\nconst h = "[PENDIENTE: teléfono]";'),
    page('vendor/lib.js', '[PENDIENTE: no cuenta]'),
    { path: 'big.jpg', size: 2 * 1024 * 1024, width: 3200 },
    { path: 'favicon.png', size: 10 },
  ]);
  assert.deepEqual(kinds(r), [
    'antes:enlace_roto:index.html:borrada.html',
    'antes:imagen_rota:index.html:falta.png',
    'antes:pendiente:app.js:[PENDIENTE: teléfono]',
    'antes:pendiente:index.html:[PENDIENTE: horario]',
    'antes:wyrd_conectar:app.js:// WYRD: conectar envío',
    'espera:imagen_grande:big.jpg:2.0 MB · 3200 px',
    'espera:sin_alt:index.html:1',
  ]);
});

test('SEO: sin título, noindex en inicio vs otra página, repetidos, favicon e imagen para compartir', () => {
  const r = auditSite([
    page('index.html', '<html><head><meta name="robots" content="noindex"></head><body><a href="a.html">a</a></body></html>'),
    page('a.html', html('', '<title>Igual igual igual</title><meta name="robots" content="noindex">')),
    page('b.html', html('', '<title>Igual igual igual</title>')),
    page('comentado.html', html('<!-- <a href="viejo.html">x</a> --><script>const a = "<a href=\'no.html\'>";</script>')),
  ]);
  const k = kinds(r);
  for (const want of ['antes:noindex_inicio:index.html:', 'antes:sin_titulo:index.html:', 'espera:noindex:a.html:', 'espera:titulo_repetido:a.html:', 'espera:sin_favicon:index.html:', 'espera:sin_imagen_compartir:index.html:', 'espera:sin_descripcion:index.html:']) assert.ok(k.includes(want), want);
  assert.ok(!k.some((x) => /viejo|no\.html/.test(x)), 'comentarios y scripts no cuentan como enlaces');
});

test('favicon.ico en la raíz cuenta como favicon', () => {
  const r = auditSite([page('index.html', html('', '<title>Panadería Sol en Mérida</title><meta property="og:image" content="x">')), { path: 'favicon.ico', size: 5 }]);
  assert.ok(!r.findings.some((f) => f.tipo === 'sin_favicon'));
});
