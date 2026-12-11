import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATIC_LIMITS, chooseStore, classifyPath, contentTypeFor, normalizePath, planAddZip, planZip } from '../src/utils/staticSite.js';

// Carril estático, reglas puras (2026-11-10). La lista de entradas imita tienda-juul.zip real (36 entradas, una carpeta raíz).
const e = (name, size = 100) => ({ name, dir: name.endsWith('/'), size: name.endsWith('/') ? 0 : size });
const juul = () => [
  e('tienda-juul/'), e('tienda-juul/index.html', 83170), e('tienda-juul/LEEME.md', 2445), e('tienda-juul/iniciar-mac.command', 323), e('tienda-juul/iniciar-windows.bat', 203),
  e('tienda-juul/fonts/'), e('tienda-juul/fonts/montserrat-variable-latin.woff2', 35508), e('tienda-juul/fonts/OFL-Montserrat.txt', 4400),
  e('tienda-juul/assets/juul/Juul.fbx', 1196880), e('tienda-juul/assets/device.png', 113370),
  e('tienda-juul/vendor/three/LICENSE', 1081), e('tienda-juul/vendor/three/build/three.module.js', 1272972),
  e('tienda-juul/vendor/three/examples/jsm/loaders/FBXLoader.js', 101466),
  e('__MACOSX/tienda-juul/._index.html', 10), e('tienda-juul/.DS_Store', 6),
];

test('tienda-juul: quita la carpeta raíz, descarta .command/.bat con aviso y calla __MACOSX/.DS_Store', () => {
  const r = planZip(juul());
  assert.equal(r.ok, true);
  assert.ok(r.files.some((f) => f.path === 'index.html'));
  assert.ok(r.files.some((f) => f.path === 'vendor/three/build/three.module.js'));
  assert.deepEqual(r.discarded.map((d) => d.path).sort(), ['iniciar-mac.command', 'iniciar-windows.bat']);
  assert.equal(r.files.some((f) => f.path.includes('MACOSX') || f.path.includes('DS_Store')), false);
});

test('reparto: index.html y texto chico a forge_files; three.module.js, fbx, fuentes e imágenes al almacén', () => {
  const store = (p, s) => chooseStore(p, s);
  assert.equal(store('index.html', 83170), 'files');
  assert.equal(store('index.html', 1_900_000), 'files');           // .html hasta 2 MB siempre a forge_files
  assert.equal(store('index.html', 2_100_000), 'bucket');
  assert.equal(store('LEEME.md', 2445), 'files');
  assert.equal(store('vendor/three/LICENSE', 1081), 'files');
  assert.equal(store('vendor/three/examples/jsm/loaders/FBXLoader.js', 101466), 'files');
  assert.equal(store('vendor/three/build/three.module.js', 1272972), 'bucket');   // texto grande
  assert.equal(store('assets/juul/Juul.fbx', 1196880), 'bucket');
  assert.equal(store('assets/device.png', 113370), 'bucket');
  assert.equal(store('fonts/x.woff2', 35508), 'bucket');
  assert.equal(chooseStore('a.js', 10, { utf8: false }), 'bucket');                 // «texto» que no es UTF-8 válido
});

test('rutas peligrosas se rechazan: "..", absolutas, "\\", control, codificadas', () => {
  for (const bad of ['../x', 'a/../../x', '/etc/passwd', 'C:/x', 'a\\b.js', 'a\u0000b.js', 'a/%2e%2e/x', 'a/%2E%2E/x', '', './', 'x/..']) {
    assert.ok(normalizePath(bad).error, `debía rechazar ${JSON.stringify(bad)}`);
  }
  assert.equal(normalizePath('./a//b.js').path, 'a/b.js');
  assert.equal(planZip([e('index.html'), e('../x.js')]).ok, false);
  assert.match(planZip([e('index.html'), e('a/../../x.js')]).error, /sale de la carpeta/);
});

test('package.json en la raíz: se rechaza el zip entero (proyecto con código por compilar)', () => {
  const r = planZip([e('package.json'), e('index.html'), e('src/main.tsx')]);
  assert.equal(r.ok, false);
  assert.match(r.error, /código por compilar/);
  const wrapped = planZip([e('velvet/package.json'), e('velvet/index.html')]);          // también con carpeta raíz
  assert.match(wrapped.error, /código por compilar/);
  assert.equal(planZip([e('index.html'), e('vendor/x/package.json')]).ok, true);          // uno anidado no cuenta
});

test('sin index.html en la raíz: error claro; con index.html sólo en una subcarpeta también', () => {
  assert.match(planZip([e('a.css')]).error, /index\.html/);
  assert.equal(planZip([e('index.html'), e('b/index.html'), e('c.css')]).ok, true);   // sí hay index en la raíz → ok
  assert.match(planZip([e('x.css'), e('site/index.html')]).error, /index\.html/);
});

test('extensiones fuera de la lista rechazan el zip y nombran el archivo; los archivos con punto se descartan con aviso', () => {
  const r = planZip([e('index.html'), e('app.php')]);
  assert.equal(r.ok, false);
  assert.match(r.error, /app\.php/);
  const dot = planZip([e('index.html'), e('.env'), e('.gitignore'), e('.lovable/plan/x.md')]);
  assert.equal(dot.ok, true);
  assert.deepEqual(dot.discarded.map((d) => d.path).sort(), ['.env', '.gitignore', '.lovable/plan/x.md']);
  assert.equal(dot.files.length, 1);
  assert.equal(classifyPath('x.exe').action, 'warn');
  assert.equal(classifyPath('x.dmg').action, 'warn');
  assert.equal(classifyPath('Makefile').action, 'reject');
});

test('topes: más de 3000 archivos, más de 80 MB, un archivo de más de 10 MB, vacíos descartados', () => {
  const many = [e('index.html'), ...Array.from({ length: 3000 }, (_, i) => e(`a/${i}.css`))];
  assert.match(planZip(many).error, /3001 archivos/);
  assert.equal(planZip([e('index.html'), ...Array.from({ length: 2999 }, (_, i) => e(`a/${i}.css`))]).ok, true);
  assert.match(planZip([e('index.html'), e('a.mp4', 11 * 1024 * 1024)]).error, /a\.mp4/);
  assert.match(planZip([e('index.html'), ...Array.from({ length: 9 }, (_, i) => e(`v${i}.mp4`, 9.5 * 1024 * 1024))]).error, /máximo es 80 MB/);
  const empty = planZip([e('index.html'), e('lucy.webp', 0)]);
  assert.equal(empty.ok, true);
  assert.deepEqual(empty.discarded, [{ path: 'lucy.webp', reason: 'archivo vacío' }]);
  assert.equal(planZip([]).ok, false);
  assert.equal(planZip(Array.from({ length: STATIC_LIMITS.rawEntries + 1 }, (_, i) => e(`a${i}.css`))).ok, false);
});

test('tipos de contenido por extensión', () => {
  assert.equal(contentTypeFor('a/b.WOFF2'), 'font/woff2');
  assert.equal(contentTypeFor('x.fbx'), 'application/octet-stream');
  assert.equal(contentTypeFor('x.mjs'), 'text/javascript');
  assert.equal(contentTypeFor('vendor/three/LICENSE'), 'text/plain');
});

test('A5: vendor/supabase.js y todo wyrd/ del zip se descartan con aviso «nombre reservado por Wyrd» (también dentro de la carpeta raíz)', () => {
  for (const root of ['', 'tienda/']) {
    const r = planZip([e(`${root}index.html`), e(`${root}vendor/supabase.js`), e(`${root}wyrd/db.js`), e(`${root}wyrd/config.js`), e(`${root}vendor/otra.js`)]);
    assert.equal(r.ok, true, root);
    assert.deepEqual(r.files.map((f) => f.path).sort(), ['index.html', 'vendor/otra.js']);
    assert.deepEqual(r.discarded.map((d) => [d.path, d.reason]).sort(), [['vendor/supabase.js', 'nombre reservado por Wyrd'], ['wyrd/config.js', 'nombre reservado por Wyrd'], ['wyrd/db.js', 'nombre reservado por Wyrd']]);
  }
});

test('A5: sitemap.xml, feeds y .webmanifest entran como texto (editable por chat NO: no cambia ningún tope)', () => {
  for (const p of ['sitemap.xml', 'feed/rss.XML', 'site.webmanifest']) assert.deepEqual(classifyPath(p), { action: 'ok', type: 'text' }, p);
  assert.equal(contentTypeFor('sitemap.xml'), 'application/xml');
  assert.equal(contentTypeFor('site.webmanifest'), 'application/manifest+json');
  assert.equal(chooseStore('sitemap.xml', 2000), 'files');
  assert.equal(chooseStore('sitemap.xml', STATIC_LIMITS.textBytes + 1), 'bucket');
  const r = planZip([e('index.html'), e('sitemap.xml'), e('site.webmanifest'), e('robots.txt')]);
  assert.equal(r.ok, true);
  assert.equal(r.files.length, 4);
});

test('A5: una carpeta raíz con un README.md / .txt / LICENSE suelto al lado: se quita la carpeta y los sueltos se quedan en la raíz', () => {
  const r = planZip([e('tienda/index.html'), e('tienda/assets/a.png'), e('README.md'), e('LEEME.txt'), e('LICENSE')]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.files.map((f) => f.path).sort(), ['LEEME.txt', 'LICENSE', 'README.md', 'assets/a.png', 'index.html']);
  // un suelto de otro tipo (o un index.html suelto) sigue sin quitar la carpeta
  const bad = planZip([e('tienda/index.html'), e('extra.css')]);
  assert.equal(bad.ok, false);
  assert.match(bad.error, /index\.html/);
  const two = planZip([e('a/index.html'), e('b/x.css'), e('README.md')]);
  assert.equal(two.ok, false);
  // sin sueltos, igual que antes
  assert.deepEqual(planZip([e('tienda/index.html')]).files.map((f) => f.path), ['index.html']);
});

test('CLIP2 planAddZip: agrega con su ruta, salta lo que no sirve con motivo, y un sitio completo va a «Reemplazar diseño»', () => {
  const seo = planAddZip([e('favicon.ico'), e('site.webmanifest'), e('assets/'), e('assets/img/'), e('assets/img/icono-192.png'), e('assets/img/buho.webp')]);
  assert.deepEqual(seo.files.map((f) => f.path), ['favicon.ico', 'site.webmanifest', 'assets/img/icono-192.png', 'assets/img/buho.webp']);
  const mixed = planAddZip([e('pack/assets/a.webp'), e('pack/otra.html'), e('pack/x.exe'), e('pack/logo.psd'), e('pack/wyrd/db.js')]);
  assert.deepEqual(mixed.files.map((f) => f.path), ['assets/a.webp']);                                // carpeta raíz única quitada
  assert.deepEqual(mixed.discarded.map((d) => d.path).sort(), ['logo.psd', 'otra.html', 'wyrd/db.js', 'x.exe']);
  assert.match(planAddZip([e('index.html'), e('a.css')]).error, /sitio completo/);
  assert.match(planAddZip([e('otra.html')]).error, /no trae archivos/);
  assert.match(planAddZip([e('v.mp4', 11 * 1024 * 1024)]).error, /v\.mp4/);
  assert.equal(planAddZip([]).ok, false);
});
