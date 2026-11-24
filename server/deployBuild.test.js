import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEPLOY_BUILD_COMMAND, TYPES_MARKER, withCurrentSiteFact, describeTypeMetric } from './deployBuild.js';
import { SITE_FACT, SITE_FACT_TSX, siteDataFiles, buildSiteData } from '../src/utils/siteData.js';

// 2026-10-18 (Samuel): se publica lo que se vio en la vista previa; la revisión
// de tipos corre después de construir y NO detiene la publicación.

test('el build construye primero y la revisión de tipos no puede tumbarlo', () => {
  assert.match(DEPLOY_BUILD_COMMAND, /^vite build && /);
  // tsc -b: en estos proyectos `tsc --noEmit` a secas no revisa nada (files: []).
  assert.match(DEPLOY_BUILD_COMMAND, /tsc -b --pretty false \|\| echo "/);
  assert.doesNotMatch(DEPLOY_BUILD_COMMAND, /--noEmit/);
  assert.ok(DEPLOY_BUILD_COMMAND.includes(TYPES_MARKER));
});

test('server.js usa ese build y ya no devuelve 422 por la revisión del servidor', () => {
  const server = readFileSync(new URL('./routes/deploy.js', import.meta.url), 'utf8');
  assert.match(server, /projectSettings: \{ framework: null, buildCommand: DEPLOY_BUILD_COMMAND \}/);
  assert.match(server, /withCurrentSiteFact\(files\)/);
  const pre = server.slice(server.indexOf('if (TYPECHECK_ENABLED) {\n        const typecheck'), server.indexOf('// Agente de seguridad'));
  assert.doesNotMatch(pre, /status\(422\)/);
});

test('un proyecto viejo publica con la pieza SiteFact actual (sin esperar a otra edición)', () => {
  const files = Object.fromEntries(siteDataFiles(buildSiteData({ name: 'Pan de Casa', tagline: 't', lang: 'es' })));
  const old = { ...files, [SITE_FACT]: '// versión vieja' };
  assert.equal(withCurrentSiteFact(old)[SITE_FACT], SITE_FACT_TSX);
  assert.equal(withCurrentSiteFact(files), files); // ya al día: el mismo objeto
  // Sin site.json (proyecto anterior a K2) o sin SiteFact: no se toca.
  const legacy = { [SITE_FACT]: '// mío' };
  assert.equal(withCurrentSiteFact(legacy), legacy);
  const noFact = { 'src/App.tsx': 'x' };
  assert.equal(withCurrentSiteFact(noFact), noFact);
});

test('la línea de Render dice cuántos errores hubo, o que no se pudo leer', () => {
  assert.equal(describeTypeMetric('p', { status: 200, events: 40, typeErrors: [] }), '[deploy] tipos (no bloquea) p: 0 errores');
  assert.equal(describeTypeMetric('p', { status: 200, events: 40, typeErrors: [{ file: 'src/a.tsx', line: 3, code: 2322 }] }),
    '[deploy] tipos (no bloquea) p: 1 errores · src/a.tsx:3 TS2322');
  assert.match(describeTypeMetric('p', { status: 403, events: 0, typeErrors: [] }), /log no disponible \(status 403\)/);
});
