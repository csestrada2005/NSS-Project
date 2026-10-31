import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { KIT_PIECES } from '../src/services/kits/catalog.js';

// 2026-10-18 (K3c, Samuel): BrandPhoto y MonoLabel rechazaban atributos nativos
// (style) y Vercel no compilaba (Pan de Casa 305c013a, TS2322). Regla para TODO
// kit del catálogo: sus props extienden las nativas de su elemento raíz y pasan
// el resto con {...rest}. Esta prueba lo comprueba con TypeScript de verdad.

// Uso mínimo de cada kit (sus props obligatorias). Un kit nuevo sin entrada aquí
// rompe la prueba a propósito: así nace bien.
const MINIMAL = {
  'firma/Grain': '',
  'firma/Cursor': '',
  'firma/Intro': '',
  'firma/GiantHeadline': "lines={['Pan de Casa']}",
  'firma/MonoLabel': 'tone="on-veil"',
  'whatsapp/WhatsAppButton': 'phone="3312345678"',
  'escena/GlowBehind': '',
  'escena/BrandPhoto': 'src="https://images.unsplash.com/x" alt="pan"',
  'escena/Notice': 'title="Listo"',
  'escena/DeviceFrame': 'src="/captura.webp" alt="app"',
  'escena/ScrollScenes': "scenes={[{ title: 'Uno' }]}",
  'escena/ProductIllustration': 'piece="scan" title="Escanea"',
  'escena/Gallery': "photos={[{ src: 'https://images.unsplash.com/x', alt: 'pan' }]}",
  'escena/CardGrid': 'columns={3} feature',
  'firma/LineReveal': 'src="/linea.webp" alt="linea"',
  'firma/StrokeDraw': '',
  'funcion/useUtm': '',
  'funcion/ChoiceChips': "legend=\"x\" options={['a']} value=\"a\" onChange={() => {}}",
  'funcion/PreselectLink': 'interest="a"',
  'funcion/StickyCta': 'href="#c"',
  'funcion/LeadForm': "interests={['a']} onSubmit={async () => {}}",
  'escena/ProductPhoto': "product={{ name: 'Concha', photo: 'https://images.unsplash.com/x', photoAlt: 'concha' }}",
};
const WITH_CHILDREN = new Set(['firma/Intro', 'firma/MonoLabel', 'escena/CardGrid', 'funcion/PreselectLink', 'funcion/StickyCta', 'firma/StrokeDraw']);
const components = KIT_PIECES.filter((k) => /\.tsx$/.test(k.path));

test('cada kit declara las props nativas de su elemento raíz y pasa el resto con {...rest}', () => {
  for (const k of components) {
    assert.match(k.content, /extends (Omit<)?ComponentPropsWithoutRef<'[a-z0-9]+'>/, `${k.id}: sus props no extienden las nativas`);
    assert.match(k.content, /\.\.\.rest\s*\}\s*:/, `${k.id}: no separa ...rest`);
    assert.match(k.content, /\{\.\.\.rest\}/, `${k.id}: no pasa {...rest} al elemento`);
    assert.ok(k.id in MINIMAL, `${k.id}: kit nuevo — agrega su uso mínimo en MINIMAL`);
  }
});

test('TypeScript acepta style, id, aria-* y data-* en todos los kits (lo que tronó en Vercel)', () => {
  const repo = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
  // Dentro de node_modules para que 'react' y 'lucide-react' se resuelvan solos.
  const root = join(repo, 'node_modules', `.kit-typecheck-${process.pid}`);
  try {
    const files = [];
    for (const k of KIT_PIECES) {
      const p = join(root, k.path);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, k.content);
      files.push(p);
    }
    const usage = [
      "import type { ReactElement } from 'react';",
      ...components.map((k, i) => `import { ${k.id.split('/')[1]} as K${i} } from './${k.path.replace(/^src\//, '').replace(/\.tsx$/, '')}';`),
      'export const all: ReactElement[] = [',
      ...components.map((k, i) => {
        const attrs = `${MINIMAL[k.id] ?? ''} style={{ color: 'hsl(var(--on-veil))' }} id="k${i}" aria-label="k${i}" data-kit="k${i}"`;
        return WITH_CHILDREN.has(k.id) ? `  <K${i} ${attrs}>Texto</K${i}>,` : `  <K${i} ${attrs} />,`;
      }),
      '];',
    ].join('\n');
    const usagePath = join(root, 'src', 'usage.tsx');
    writeFileSync(usagePath, usage);
    files.push(usagePath);
    const program = ts.createProgram(files, {
      jsx: ts.JsxEmit.ReactJSX, strict: true, noEmit: true, skipLibCheck: true,
      module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ES2020, lib: ['lib.dom.d.ts', 'lib.es2020.d.ts'], types: [], esModuleInterop: true,
    });
    const diags = ts.getPreEmitDiagnostics(program).map((d) =>
      `${d.file ? d.file.fileName.slice(root.length) : ''}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
    assert.deepEqual(diags, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('MonoLabel tone="on-veil" toma el color del tema (la IA no tiene que inventarlo)', () => {
  const k = KIT_PIECES.find((p) => p.id === 'firma/MonoLabel');
  assert.equal(k.version, '1.3.0');
  assert.match(k.content, /'on-veil': \{ color: 'hsl\(var\(--on-veil\)\)' \}/);
  assert.match(k.contract.props, /tone\?='inherit'\|'on-veil'/);
  assert.match(k.contract.where, /tone="on-veil"/);
  // style del usuario se MEZCLA (no pisa el tono ni la escritura vertical).
  assert.match(k.content, /style=\{\{ \.\.\.TONE\[tone\], \.\.\.\(vertical \? \{ writingMode: 'vertical-rl' \} : null\), \.\.\.style \}\}/);
});

test('las versiones anteriores quedan en la historia (los proyectos que las tienen se reconocen)', () => {
  const versions = Object.fromEntries(KIT_PIECES.map((k) => [k.id, [k.version, ...(k.history ?? []).map((h) => h.version)]]));
  assert.deepEqual(versions['firma/MonoLabel'], ['1.3.0', '1.2.0', '1.1.0', '1.0.0']);
  assert.deepEqual(versions['escena/BrandPhoto'], ['1.4.0', '1.3.0', '1.2.0', '1.1.0', '1.0.0']);
  assert.deepEqual(versions['firma/Grain'], ['1.1.0', '1.0.0']);
  for (const k of KIT_PIECES) for (const h of k.history ?? []) assert.ok(h.content && h.contract, `${k.id}@${h.version} sin contenido o contrato`);
});
