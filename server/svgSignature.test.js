import { test } from 'node:test';
import assert from 'node:assert/strict';
import { svgToJsx, signatureArtFile, hasStrokes, SIGNATURE_ART_PATH, SVG_MAX_BYTES } from '../src/utils/svgSignature.js';
import { chooseSignatureMotion, withSignatureMotion } from '../src/utils/signatureMotion.js';
import { compositionMarkdown } from '../src/utils/briefComposition.js';
import { seedMaterialUploads } from '../src/utils/materialRoles.js';
import { KIT_PIECES, KIT_MANIFEST_PATH } from '../src/services/kits/catalog.js';
import { materializeKits } from '../src/utils/kitMaterialize.js';
import { compileFiles } from './compiler.js';

// 6E · E-D (pendiente cerrado): el SVG con trazos del cliente se vuelve el componente SignatureArt y StrokeDraw lo dibuja.
const LINE_SVG = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<!-- Línea de vida -->',
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 800 100" width="800" height="100">',
  '  <defs><linearGradient id="g1"><stop offset="0" stop-color="#59CBE8"/><stop offset="1" stop-color="#081F2C"/></linearGradient></defs>',
  '  <g fill="none" stroke="url(#g1)" stroke-width="3" stroke-linecap="round" class="line">',
  '    <path d="M0 50 C 100 10, 200 90, 300 50 S 500 20, 800 50"/>',
  '    <circle cx="150" cy="50" r="6" style="stroke-width:2;fill:#fff"/>',
  '  </g>',
  '</svg>',
].join('\n');

test('E-D SVG: se convierte a JSX seguro (atributos en camelCase, class→className, style como objeto, sin tamaño fijo, props en la raíz)', () => {
  const jsx = svgToJsx(LINE_SVG);
  assert.match(jsx, /^<svg viewBox="0 0 800 100" \{\.\.\.props\}>/);
  assert.match(jsx, /strokeWidth="3"/);
  assert.match(jsx, /strokeLinecap="round"/);
  assert.match(jsx, /className="line"/);
  assert.match(jsx, /stopColor="#59CBE8"/);
  assert.match(jsx, /stroke="url\(#g1\)"/); // referencia interna: permitida
  assert.match(jsx, /style=\{\{"strokeWidth":"2","fill":"#fff"\}\}/);
  assert.doesNotMatch(jsx, /xmlns|width="800"|height="100"/);
});

test('E-D SVG: lo que ejecuta o carga algo se rechaza (la firma queda estática)', () => {
  const bad = [
    '<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>',
    '<svg viewBox="0 0 1 1"><path d="M0" onclick="x()"/></svg>',
    '<svg viewBox="0 0 1 1"><image href="https://x/a.png"/></svg>',
    '<svg viewBox="0 0 1 1"><foreignObject><div/></foreignObject></svg>',
    '<svg viewBox="0 0 1 1"><style>*{fill:red}</style></svg>',
    '<svg viewBox="0 0 1 1"><use xlink:href="#a"/></svg>',
    '<svg viewBox="0 0 1 1"><path d="M0" stroke="red" style="fill:url(https://evil/x.svg#a)"/></svg>',
    '<svg viewBox="0 0 1 1"><text>hola</text></svg>',
    '<svg viewBox="0 0 1 1"><g><path d="M0"/></svg>', // mal formado
    'no es un svg',
    '<svg viewBox="0 0 1 1">' + '<path d="M0"/>'.repeat(4000) + '</svg>', // demasiado grande
  ];
  for (const b of bad) assert.equal(svgToJsx(b), null, b.slice(0, 60));
  assert.ok(b4000() > SVG_MAX_BYTES);
  function b4000() { return ('<path d="M0"/>'.repeat(4000)).length; }
});

test('E-D SVG: solo vale con trazos reales (un dibujo solo de rellenos queda estático)', () => {
  assert.equal(hasStrokes(LINE_SVG), true);
  assert.equal(hasStrokes('<svg viewBox="0 0 1 1"><path d="M0" fill="red" stroke="none"/></svg>'), false);
  assert.equal(signatureArtFile('<svg viewBox="0 0 1 1"><path d="M0" fill="red"/></svg>'), null);
  const art = signatureArtFile(LINE_SVG);
  assert.equal(art.path, SIGNATURE_ART_PATH);
  assert.match(art.content, /export function SignatureArt\(props: SVGProps<SVGSVGElement>\)/);
});

test('E-D SVG: la firma en SVG con trazos elige StrokeDraw y declara el componente; sin el texto del SVG o con un SVG no aceptado, estática', () => {
  const sig = { idea: 'La línea de vida que atraviesa las cinco áreas', source: 'ilustración linea-de-vida.svg', kit_piece: null };
  const up = { name: 'linea-de-vida.svg', url: 'https://x/linea-de-vida.svg', svg: LINE_SVG };
  const m = chooseSignatureMotion(sig, [up]);
  assert.equal(m.piece, 'firma/StrokeDraw');
  assert.equal(m.component.path, 'src/components/SignatureArt.tsx');
  assert.equal(chooseSignatureMotion(sig, [{ ...up, svg: undefined }]), null);
  assert.equal(chooseSignatureMotion(sig, [{ ...up, svg: '<svg viewBox="0 0 1 1"><script/></svg>' }]), null);
  const comp = { protagonist: { kind: 'illustration', why: 'x' }, signature: sig, function: { kind: 'contact_only', area: null }, later: [], sections: [] };
  const { composition } = withSignatureMotion(comp, [up]);
  const md = compositionMarkdown(composition);
  assert.match(md, /\*\*Signature kit piece:\*\* firma\/StrokeDraw/);
  assert.match(md, /\*\*Signature art:\*\* .*SignatureArt.*StrokeDraw/);
});

test('E-D SVG: la semilla del paso 2 guarda el texto del SVG (menos en un logo)', () => {
  const material = [
    { id: 's1', kind: 'image', original_name: 'linea-de-vida.svg', public_url: 'https://x/l.svg', mime_type: 'image/svg+xml' },
    { id: 's2', kind: 'image', original_name: 'logo.svg', public_url: 'https://x/logo.svg', mime_type: 'image/svg+xml' },
  ];
  const seeded = seedMaterialUploads(material, { s1: { role: 'auto', svg: LINE_SVG }, s2: { role: 'auto', svg: LINE_SVG } }, new Map());
  const by = Object.fromEntries(seeded.map((u) => [u.assetId, u]));
  assert.equal(by.s1.svg, LINE_SVG);
  assert.equal(by.s2.svg, undefined);
});

test('E-D SVG: el componente generado y StrokeDraw compilan con el compilador real del preview', async () => {
  const art = signatureArtFile(LINE_SVG);
  const main = "import React from 'react';\nimport ReactDOM from 'react-dom/client';\nimport App from './App';\nReactDOM.createRoot(document.getElementById('root')).render(<App />);\n";
  const app = [
    "import { StrokeDraw } from '@/kits/firma/StrokeDraw';",
    "import { SignatureArt } from '@/components/SignatureArt';",
    'export default function App() { return <StrokeDraw className="w-full"><SignatureArt className="h-auto w-full" /></StrokeDraw>; }',
    '',
  ].join('\n');
  const { files } = materializeKits(new Map([['src/main.tsx', main], ['src/App.tsx', app], [art.path, art.content]]), KIT_PIECES, KIT_MANIFEST_PATH);
  const result = await compileFiles(Object.fromEntries(files));
  assert.equal(result.error, undefined, result.error);
});

test('E-D SVG: un nombre de atributo que no cumple /^[a-zA-Z][\w:-]*$/ rechaza el SVG', () => {
  for (const attr of ['d"x', 'a{b}', '1abc', 'a(b)', "a'b", '-x']) {
    assert.equal(svgToJsx(`<svg viewBox="0 0 1 1"><path ${attr}="1" stroke="red"/></svg>`), null, attr);
  }
  assert.ok(svgToJsx('<svg viewBox="0 0 1 1"><path stroke-width="2" data-x="1" d="M0 0" stroke="red"/></svg>'));
});
