import test from 'node:test';
import assert from 'node:assert/strict';
import { auditSeo, robotsBlocksAll, pageUrl, sitemapXml, robotsTxt, SEO_FIX_REQUEST, SEO_REVIEW_REQUEST } from '../src/utils/seoAudit.js';
import { seoFixText, seoSitemap, seoReviewText } from './staticSeo.js';

const GOOD = (path, title, desc, url) => `<!doctype html><html lang="es"><head><title>${title}</title>
<meta name="description" content="${desc}"><link rel="canonical" href="${url}">
<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:type" content="website"><meta property="og:url" content="${url}">
<meta name="twitter:card" content="summary"><link rel="icon" href="favicon.png"><link rel="manifest" href="site.webmanifest">
${path === 'index.html' ? '<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"Berry","url":"https://berry.mx/"},{"@type":"Store","name":"Berry"}]}</script>' : ''}
</head><body><img src="a.jpg" alt="Fresas"><img src="sep.png" alt=""><p>${'fresas '.repeat(260)}</p></body></html>`;

test('sitio completo y publicado: nada que arreglar', () => {
  const base = 'https://berry.mx';
  const files = new Map([
    ['index.html', GOOD('index.html', 'Berry Munch | Fresas con chocolate', 'Fresas cubiertas de chocolate belga, hechas a mano en Monterrey.', `${base}/`)],
    ['menu.html', GOOD('menu.html', 'Menú de fresas | Berry Munch', 'Todas nuestras cajas de fresas con chocolate y sus precios.', `${base}/menu.html`)],
    ['404.html', '<html><head><title>404</title><meta name="robots" content="noindex"></head></html>'],
    ['vendor/x.html', '<html></html>'],
    ['robots.txt', robotsTxt(base)],
    ['sitemap.xml', sitemapXml([`${base}/`, `${base}/menu.html`])],
  ]);
  const a = auditSeo(files, 'berry.mx/');
  assert.equal(a.base, base);
  assert.deepEqual(a.pages.map((p) => p.path), ['index.html', 'menu.html']);   // sin 404 ni vendor
  assert.deepEqual(a.site, []);
  assert.deepEqual(a.pages.map((p) => p.issues), [[], []]);
  assert.equal(a.fixable, 0);
  assert.equal(seoFixText(a), '');
});

test('sitio de Juul (forma real): noindex solo se avisa fuera del inicio; favicon SVG avisa; sin publicar quedan pendientes', () => {
  const files = new Map([
    ['index.html', '<html lang="en"><head><title>JUULS</title><meta name="description" content="Corto"><link rel="icon" href="data:image/svg+xml,%3Csvg"></head><body><img src="a.png"><img src="b.png"></body></html>'],
    ['prueba-equipo.html', '<html lang="es"><head><title>Equipo | Slate Supply Co.</title><meta name="robots" content="noindex, nofollow"></head></html>'],
  ]);
  const a = auditSeo(files, null);
  const [home, team] = a.pages;
  assert.deepEqual(home.issues.sort(), ['business_missing', 'canonical_pending', 'desc_weak', 'favicon_svg', 'img_alt', 'manifest_missing', 'share_missing', 'site_name_missing', 'thin_text', 'title_weak', 'twitter_missing'].sort());
  assert.equal(home.imgs, 2);
  assert.ok(team.issues.includes('noindex_page'));
  assert.ok(!team.issues.includes('noindex_home'));
  assert.deepEqual(a.site.sort(), ['robots_missing', 'sitemap_pending']);
  const text = seoFixText(a);
  assert.match(text, /2 <img> have no alt/);
  assert.match(text, /not published yet/);
  assert.doesNotMatch(text, /noindex/);              // el de prueba-equipo es del dueño
  assert.doesNotMatch(text, /sitemap\.xml with/);    // sin dirección no hay sitemap
});

test('publicado: canonical, og:url y sitemap usan las direcciones de Wyrd; el noindex del inicio se quita; la página oculta no va al sitemap', () => {
  const files = new Map([
    ['index.html', '<html><head><title>Inicio</title><meta name="robots" content="noindex"><link rel="canonical" href="/"></head></html>'],
    ['blog/index.html', '<html lang="es"><head><title>Inicio</title></head></html>'],
    ['oculta.html', '<html lang="es"><head><title>Página oculta del equipo</title><meta name="robots" content="noindex"></head></html>'],
    ['robots.txt', 'User-agent: Googlebot\nUser-agent: *\nDisallow: /\n'],
    ['sitemap.xml', sitemapXml(['https://viejo.vercel.app/'])],
  ]);
  const a = auditSeo(files, 'https://nuevo.mx');
  assert.deepEqual(a.pages.find((p) => p.path === 'index.html').issues.filter((k) => /noindex|canonical|title|lang/.test(k)).sort(), ['canonical_wrong', 'lang_missing', 'noindex_home', 'title_weak']);
  assert.equal(a.pages.find((p) => p.path === 'blog/index.html').url, 'https://nuevo.mx/blog/');
  assert.deepEqual(a.site.sort(), ['robots_blocks_all', 'sitemap_stale']);
  const text = seoFixText(a);
  assert.match(text, /set href to exactly https:\/\/nuevo\.mx\/\./);
  assert.match(text, /REMOVE the noindex/);
  assert.match(text, /sitemap\.xml: Wyrd already wrote it with the 2 page addresses/);   // A+: el sitemap lo escribe Wyrd, no el modelo
  const map = seoSitemap(a);
  assert.match(map, /<loc>https:\/\/nuevo\.mx\/<\/loc>/);
  assert.match(map, /<loc>https:\/\/nuevo\.mx\/blog\/<\/loc>/);
  assert.doesNotMatch(map, /oculta\.html<\/loc>/);
  assert.match(text, /Sitemap: https:\/\/nuevo\.mx\/sitemap\.xml/);
});

test('títulos y descripciones repetidos se marcan; robots con otra regla no cuenta como bloqueo total', () => {
  const page = '<html lang="es"><head><title>Berry Munch fresas con chocolate</title><meta name="description" content="La misma descripción larga para todas las páginas del sitio entero."></head></html>';
  const a = auditSeo(new Map([['index.html', page], ['menu.html', page]]), null);
  for (const p of a.pages) assert.ok(p.issues.includes('title_duplicate') && p.issues.includes('desc_duplicate'));
  assert.equal(robotsBlocksAll('User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin\n'), false);
  assert.equal(robotsBlocksAll('User-agent: *\nDisallow: /   # todo\n'), true);
  assert.equal(pageUrl('https://a.mx', 'x/y.html'), 'https://a.mx/x/y.html');
});

test('el pedido del botón se reconoce en los dos idiomas', () => {
  assert.ok(SEO_FIX_REQUEST.test('Arreglo de SEO: arregla lo que falta'));
  assert.ok(SEO_FIX_REQUEST.test('SEO fix: fix what is missing'));
  assert.ok(!SEO_FIX_REQUEST.test('arregla el SEO'));
});

test('SEO1 sitio de NEBU (forma real): 404 sin noindex, solo WebSite, pocas palabras y sin manifest', () => {
  const home = `<!doctype html><html lang="es"><head><title>NEBU Studio · Tu tienda en línea, operada por nosotros</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"NEBU Studio","url":"https://nebustudio.com/"}</script>
<script>!function(f){f.fbq=1}(window)</script></head><body><h1>Tu tienda en línea, operada por nosotros</h1>
<div class="solo-lectores" data-resumen-servicios></div><script>document.write('${'servicio '.repeat(300)}')</script>
<a href="https://wa.me/522213497090">WhatsApp</a><footer>Puebla, México</footer></body></html>`;
  const a = auditSeo(new Map([['index.html', home], ['404.html', '<html lang="es"><head><title>No encontrado</title></head></html>'], ['robots.txt', 'User-agent: *\nAllow: /\n']]), null);
  const p = a.pages[0];
  assert.deepEqual(a.pages.map((x) => x.path), ['index.html']);
  assert.ok(a.site.includes('notfound_index'));
  assert.ok(p.issues.includes('business_missing') && p.issues.includes('thin_text') && p.issues.includes('manifest_missing'));
  assert.ok(!p.issues.includes('site_name_missing'));
  assert.equal(p.words, 10);   // lo que pone el JavaScript no cuenta
  const text = seoFixText(a);
  assert.match(text, /404\.html: add <meta name="robots" content="noindex">/);
  assert.match(text, /NEVER invent street, postal code/);
  assert.match(text, /✅ \(done\) or ❌/);
  assert.doesNotMatch(text, /manifest|few written words/);   // solo avisos: el botón no los toca
  assert.match(text, /no url \(the site is not published yet\)/);   // sin dirección no se escribe url "/"
  assert.match(seoFixText(auditSeo(new Map([['index.html', home]]), 'nebustudio.com')), /url "https:\/\/nebustudio\.com\/"/);

  // Con la ficha y el noindex puestos, esos dos avisos se van; los de solo aviso siguen.
  const fixed = home.replace('"@type":"WebSite","name":"NEBU Studio","url":"https://nebustudio.com/"}', '"@graph":[{"@type":"WebSite","name":"NEBU Studio"},{"@type":["ProfessionalService"],"name":"NEBU Studio"}]}');
  const b = auditSeo(new Map([['index.html', fixed], ['404.html', '<html><head><meta name="robots" content="noindex"></head></html>']]), null);
  assert.ok(!b.site.includes('notfound_index'));
  assert.ok(!b.pages[0].issues.includes('business_missing') && !b.pages[0].issues.includes('site_name_missing'));
  assert.ok(b.pages[0].issues.includes('thin_text'));
});

test('SEO2: el pedido de revisión se reconoce y el texto lleva lo medido, el formato y lo que no debe recomendar', () => {
  assert.ok(SEO_REVIEW_REQUEST.test('Revisión de SEO: revisa a fondo'));
  assert.ok(SEO_REVIEW_REQUEST.test('SEO review: review in depth'));
  assert.ok(!SEO_FIX_REQUEST.test('Revisión de SEO: revisa a fondo'));
  const audit = auditSeo(new Map([['index.html', '<html lang="es"><head><title>NEBU Studio · Tu tienda</title></head><body>hola</body></html>']]), null);
  const text = seoReviewText({ audit, images: [{ path: 'assets/img/buho.webp', bytes: 184320, width: 1185 }, { path: 'a.webp', bytes: 2048 }], perf: [{ title: 'Reduce unused JavaScript', display: '120 KiB' }] });
  assert.match(text, /assets\/img\/buho\.webp 180 KB 1185px wide/);
  assert.match(text, /index\.html: .*thin_text.*visible words in the HTML before JavaScript runs: 1\)/);
  assert.match(text, /Reduce unused JavaScript \(120 KiB\)/);
  assert.match(text, /\*\*Esto lo decides tú\*\*/);
  assert.match(text, /Never recommend what Wyrd already does by itself: creating sitemap\.xml/);
  assert.match(text, /not published yet/);
  assert.match(seoReviewText({ audit, images: [], perf: null }), /none yet/);
});

test('A+: con más de 5 canonical equivocados va UNA instrucción con replace_everywhere y {url_path}; sin dirección no hay sitemap de Wyrd', () => {
  const page = (n) => `<html lang="es"><head><title>Artículo número ${n} del blog</title><link rel="canonical" href="https://www.viejo.mx/a${n}.html"></head></html>`;
  const files = new Map(Array.from({ length: 7 }, (_, n) => [`a${n}.html`, page(n)]));
  const text = seoFixText(auditSeo(files, 'https://nuevo.mx'));
  assert.match(text, /7 pages have a canonical pointing to another address[\s\S]*https:\/\/nuevo\.mx\/\{url_path\}[\s\S]*replace_everywhere/);
  assert.doesNotMatch(text, /set href to exactly/);
  assert.equal(seoSitemap(auditSeo(files, null)), null);
});
