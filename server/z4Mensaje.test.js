import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { openDrafts, catalogNamedByUser } from '../src/utils/siteContent.js';
import { parseSiteData } from '../src/utils/siteData.js';
import { logoShown } from '../src/utils/clientPhotos.js';
import { usedDownloadLocations, siteFileContents } from './unsplash.js';

// 6D-Z/Z4 (2026-10-31): el mensaje final dice solo lo que pasó. Archivos: los del check de Priority (server/fixtures/priority).
const ROOT = new URL('./fixtures/priority/', import.meta.url);
const files = new Map();
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files.set(relative(ROOT.pathname.replace(/^\/([A-Za-z]:)/, '$1'), p).split(sep).join('/'), readFileSync(p, 'utf8'));
  }
})(ROOT.pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const data = parseSiteData(files.get('src/data/site.json'));

test('fixture: los archivos del check están completos', () => {
  for (const f of ['DESIGN.md', 'src/data/areas.ts', 'src/data/site.json', 'src/components/layout/Header.tsx']) assert.ok(files.has(f), f);
});

test('productos: las 5 áreas de la ficha ya no son «catálogo de ejemplo»', () => {
  assert.deepEqual(openDrafts(files, data), []);
});

test('productos: sin ficha, el mismo archivo sigue siendo borrador (como hoy)', () => {
  const sinFicha = new Map(files);
  sinFicha.set('DESIGN.md', '# Design\n');
  assert.deepEqual(openDrafts(sinFicha, data).map((s) => s.data), ['src/data/areas.ts']);
});

test('productos: nombres que el dueño no escribió siguen siendo borrador aunque haya ficha', () => {
  const inventado = new Map(files);
  inventado.set('src/data/areas.ts', files.get('src/data/areas.ts').replace("title: 'Salud'", "title: 'Concha de fresa'"));
  assert.equal(catalogNamedByUser(inventado.get('src/data/areas.ts'), 'Salud Auto Vida Hogar'), false);
  assert.equal(openDrafts(inventado, data).length, 1);
});

test('stock: el pool de DESIGN.md no cuenta como «usado»; sí una foto que aparece en el sitio', () => {
  const pool = [...files.get('DESIGN.md').matchAll(/https:\/\/images\.unsplash\.com\/[^\s|"')]+/g)]
    .map((m, i) => ({ url: m[0], download_location: `https://api.unsplash.com/photos/p${i}/download` }));
  assert.equal(pool.length, 4);
  const rows = [...files].map(([path, content]) => ({ path, content }));
  assert.equal(usedDownloadLocations(pool, siteFileContents(rows)).length, 0);
  assert.equal(usedDownloadLocations(pool, rows.map((r) => r.content)).length, 4); // la causa: así contaba antes
  const conUna = [...rows, { path: 'src/components/sections/Hero.tsx', content: `<img src="${pool[0].url}" />` }];
  assert.equal(usedDownloadLocations(pool, siteFileContents(conUna)).length, 1);
});

test('logo: el del encabezado cuenta como puesto aunque site.json no lo traiga', () => {
  assert.equal(data.logo, null);
  assert.equal(logoShown(files, data.logo), true);
});

test('logo: sin logo en ningún lado, sí se pide; el de site.json basta', () => {
  const sinLogo = new Map(files);
  sinLogo.set('src/components/layout/Header.tsx', '<header>Priority</header>');
  sinLogo.set('src/components/layout/Footer.tsx', '<footer>Priority</footer>');
  assert.equal(logoShown(sinLogo, null), false);
  assert.equal(logoShown(sinLogo, 'https://x.test/logo.png'), true);
});
