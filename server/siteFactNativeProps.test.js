import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { SITE_FACT_TSX, buildSiteData, renderSiteTs } from '../src/utils/siteData.js';

// 2026-10-18 (check de 8815b525): la IA escribió
//   <SiteFactBlock field="whatsapp" className="hidden md:flex items-center">
// SiteFactBlock no aceptaba className → TS2322 en Vercel, y "Arreglar ahora" no
// podía arreglarlo (SiteFact.tsx es de Wyrd: el plan quita ese paso). Mismo
// patrón que los kits (server/kitNativeProps.test.js): las piezas de Wyrd
// aceptan los atributos nativos. TypeScript de verdad, no regex.

const FIELDS = ['name', 'tagline', 'phone', 'whatsapp', 'email', 'address', 'city', 'hours', 'social', 'instagram', 'map', 'logo'];

function typecheck(siteFactTsx, usage) {
  const repo = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
  // Dentro de node_modules para que 'react' se resuelva solo.
  const root = join(repo, 'node_modules', `.sitefact-typecheck-${process.pid}`);
  try {
    const write = (rel, content) => {
      const p = join(root, rel);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, content);
      return p;
    };
    const files = [
      write('src/components/SiteFact.tsx', siteFactTsx),
      write('src/data/site.ts', renderSiteTs(buildSiteData({ name: 'Pan de Casa', tagline: 't', lang: 'es' }))),
      write('src/components/ui/button.tsx', "export const buttonVariants = (_o: { variant?: string }) => '';\n"),
      write('src/lib/utils.ts', 'export const cn = (...a: unknown[]) => a.filter(Boolean).join(" ");\n'),
      write('src/usage.tsx', usage),
    ];
    const program = ts.createProgram(files, {
      jsx: ts.JsxEmit.ReactJSX, strict: true, noEmit: true, skipLibCheck: true,
      module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ES2020, lib: ['lib.dom.d.ts', 'lib.es2020.d.ts'], types: [], esModuleInterop: true,
      baseUrl: root, paths: { '@/*': ['./src/*'] },
    });
    return ts.getPreEmitDiagnostics(program).map((d) =>
      `${d.file ? d.file.fileName.slice(root.length) : ''}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const USAGE = [
  "import type { ReactElement } from 'react';",
  "import { SiteFact, SiteFactBlock } from './components/SiteFact';",
  'export const all: ReactElement[] = [',
  // La línea REAL del Header de 8815b525.
  '  <SiteFactBlock field="whatsapp" className="hidden md:flex items-center"><SiteFact field="whatsapp" variant="button" label="Escríbenos" /></SiteFactBlock>,',
  '  <SiteFactBlock field="phone"><span>Teléfono</span></SiteFactBlock>,',
  '  <SiteFactBlock field="email" style={{ gap: 8 }} id="b" aria-label="correo" data-x="1" onClick={() => {}}><span /></SiteFactBlock>,',
  ...FIELDS.map((f, i) => `  <SiteFact field="${f}" className="c" style={{ color: 'red' }} id="f${i}" aria-label="f${i}" data-fact="${f}" title="t" />,`),
  '];',
].join('\n');

test('SiteFact y SiteFactBlock aceptan className, style, id, aria-* y data-* (lo que tronó en Vercel)', () => {
  assert.deepEqual(typecheck(SITE_FACT_TSX, USAGE), []);
});

test('la prueba sí detecta el problema: la versión sin atributos nativos falla', () => {
  const old = SITE_FACT_TSX.replace(
    /export function SiteFactBlock\([\s\S]*?\n\}\n/,
    'export function SiteFactBlock({ field, children }: { field: SiteFactField; children: ReactNode }) {\n  return siteFactApplies(field) ? <>{children}</> : null;\n}\n',
  );
  assert.notEqual(old, SITE_FACT_TSX);
  const diags = typecheck(old, USAGE);
  assert.ok(diags.some((d) => /Property 'className' does not exist/.test(d)), diags.join('\n'));
});
