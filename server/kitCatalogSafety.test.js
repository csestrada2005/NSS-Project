import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KIT_PIECES, FIRMA_BY_DIRECTION, KIT_MANIFEST_PATH } from '../src/services/kits/catalog.js';
import { materializeKits } from '../src/utils/kitMaterialize.js';
import { compileFiles } from './compiler.js';

// Kits (2026-10-14, punto 8 de Samuel): las piezas las escribimos nosotros y se
// validan aquí, en CI; al copiar, Wyrd sólo compara la huella.

test('cada pieza: ruta propia, contrato completo, dependencias que existen', () => {
  const ids = new Set(KIT_PIECES.map((p) => p.id));
  for (const p of KIT_PIECES) {
    assert.match(p.path, /^src\/kits\/[a-z-]+\/[A-Za-z]+\.tsx?$/, p.id);
    assert.equal(p.importPath, p.path.replace(/^src\//, '@/').replace(/\.tsx?$/, ''), p.id);
    for (const k of ['what', 'props', 'where', 'whenNot']) assert.ok(p.contract[k]?.length > 10, `${p.id}.${k}`);
    for (const dep of p.requires) assert.ok(ids.has(dep), `${p.id} requiere ${dep}`);
    assert.match(p.version, /^\d+\.\d+\.\d+$/);
  }
  for (const list of Object.values(FIRMA_BY_DIRECTION)) for (const id of list) assert.ok(ids.has(id), id);
});

test('ninguna pieza carga scripts externos, usa HTML crudo, lee variables de entorno ni crea su cliente de base', () => {
  for (const p of KIT_PIECES) {
    assert.doesNotMatch(p.content, /<script/i, p.id);
    assert.doesNotMatch(p.content, /dangerouslySetInnerHTML/, p.id);
    assert.doesNotMatch(p.content, /import\.meta\.env|process\.env/, p.id);
    assert.doesNotMatch(p.content, /createClient|supabase/i, p.id);
    assert.doesNotMatch(p.content, /\bfetch\(|XMLHttpRequest|eval\(|new Function/, p.id);
    for (const m of p.content.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      // Otra carpeta de kits sólo si esa pieza es una dependencia declarada (escena → firma, 2026-10-15).
      const crossKit = /^\.\.\/([\w-]+\/[\w-]+)$/.exec(m[1])?.[1];
      assert.ok(['react', 'lucide-react'].includes(m[1]) || m[1].startsWith('./') || (crossKit && p.requires.includes(crossKit)),
        `${p.id} importa ${m[1]}`);
    }
  }
});

test('todo lo que se mueve respeta "movimiento reducido"; el cursor se apaga en táctil; la intro una vez por sesión', () => {
  for (const id of ['firma/Grain', 'firma/Cursor', 'firma/Intro', 'firma/GiantHeadline']) {
    assert.match(KIT_PIECES.find((p) => p.id === id).content, /usePrefersReducedMotion\(\)/, id);
  }
  const cursor = KIT_PIECES.find((p) => p.id === 'firma/Cursor').content;
  assert.match(cursor, /\(pointer: fine\)/);
  // El cursor normal se oculta sólo después de montarse.
  assert.ok(cursor.indexOf("classList.add('kit-cursor-on')") > cursor.indexOf('requestAnimationFrame(tick)'));
  const intro = KIT_PIECES.find((p) => p.id === 'firma/Intro').content;
  assert.match(intro, /sessionStorage/);
  assert.match(intro, /'Escape'/);
});

test('un sitio que usa todas las piezas compila con el compilador real del preview', async () => {
  const main = "import React from 'react';\nimport ReactDOM from 'react-dom/client';\nimport App from './App';\n" +
    "ReactDOM.createRoot(document.getElementById('root')).render(<App />);\n";
  const app = [
    "import { Grain } from '@/kits/firma/Grain';",
    "import { Cursor } from '@/kits/firma/Cursor';",
    "import { Intro } from '@/kits/firma/Intro';",
    "import { GiantHeadline } from '@/kits/firma/GiantHeadline';",
    "import { MonoLabel } from '@/kits/firma/MonoLabel';",
    "import { WhatsAppButton } from '@/kits/whatsapp/WhatsAppButton';",
    "import { BrandPhoto } from '@/kits/escena/BrandPhoto';",
    "import { DeviceFrame } from '@/kits/escena/DeviceFrame';",
    "import { Notice } from '@/kits/escena/Notice';",
    "import { ScrollScenes } from '@/kits/escena/ScrollScenes';",
    "import { ProductIllustration } from '@/kits/escena/ProductIllustration';",
    "import { Gallery } from '@/kits/escena/Gallery';",
    "import { CardGrid } from '@/kits/escena/CardGrid';",
    "import { ProductPhoto } from '@/kits/escena/ProductPhoto';",
    "import { LineReveal } from '@/kits/firma/LineReveal';",
    "import { StrokeDraw } from '@/kits/firma/StrokeDraw';",
    "import { LeadForm } from '@/kits/funcion/LeadForm';",
    "import { ChoiceChips } from '@/kits/funcion/ChoiceChips';",
    "import { PreselectLink } from '@/kits/funcion/PreselectLink';",
    "import { StickyCta } from '@/kits/funcion/StickyCta';",
    "import { useUtm } from '@/kits/funcion/useUtm';",
    'export function Utm() { return <i>{useUtm().utm_source}</i>; }',
    'export default function App() {',
    '  return (<main><Grain /><Cursor variant="glow" /><Intro><p>Hola</p></Intro>',
    "    <GiantHeadline lines={['ESTUDIO', 'AGASTACHE']} /><MonoLabel>Scroll</MonoLabel>",
    "    <BrandPhoto src='https://images.unsplash.com/photo-1?w=1080' alt='calle' className='aspect-video' />",
    "    <DeviceFrame src='https://example.com/captura.png' alt='app' device='browser' tilt={[-8, 4]} />",
    "    <Notice title='Barrera abriendo' detail='Nivel 2' />",
    "    <ScrollScenes skipTo='x' scenes={[{ title: 'Escanea', label: 'QR', visual: <ProductIllustration piece='scan' title='Escanea' /> },",
    "      { title: 'Paga', visual: (p) => <ProductIllustration piece='payment' title='Pago automático' phone={p > 0.5} /> }]} />",
    "    <Gallery layout='asym' photos={[1, 2, 3, 4, 5].map((i) => ({ src: 'https://images.unsplash.com/photo-' + i + '?w=1080', alt: 'pan', credit: { name: 'Ana' } }))} />",
    "    <CardGrid feature><article><BrandPhoto src='https://images.unsplash.com/photo-9?w=1080' alt='pan' /><h3>Hogaza</h3></article><article><h3>Concha</h3></article><article><h3>Baguette</h3></article></CardGrid>",
    "    <ProductPhoto product={{ name: 'Concha', photo: 'https://images.unsplash.com/photo-7?w=1080', photoAlt: 'concha' }} className='aspect-square' />",
    "    <BrandPhoto src={{ src: 'https://images.unsplash.com/photo-8?w=1080', alt: 'pan' }} />",
    "    <LineReveal src='https://x/linea.webp' alt='linea' points={[{ x: 10, y: 50, label: 'Salud', href: '#a' }]} /><StrokeDraw><svg viewBox='0 0 10 10'><path d='M0 0L10 10' stroke='red' /></svg></StrokeDraw>",
    "    <LeadForm interests={['Salud', 'Auto']} need='ambos' onSubmit={async () => {}} privacyUrl='https://example.com/aviso' />",
    "    <ChoiceChips legend='Me interesa' options={['A', 'B']} value='A' onChange={() => {}} />",
    "    <PreselectLink interest='Salud'>Hablemos</PreselectLink><StickyCta href='#contacto'>Cuéntanos</StickyCta><Utm />",
    '    <WhatsAppButton phone="+52 222 123 4567" /></main>);',
    '}',
    '',
  ].join('\n');
  const { files, added } = materializeKits(new Map([['src/main.tsx', main], ['src/App.tsx', app]]), KIT_PIECES, KIT_MANIFEST_PATH);
  assert.equal(added.length, KIT_PIECES.length);
  const result = await compileFiles(Object.fromEntries(files));
  assert.equal(result.error, undefined, result.error);
});

test('E-A: las piezas de función respetan «movimiento reducido», no traen <select> y su texto es de 16 px o más', () => {
  const by = (id) => KIT_PIECES.find((p) => p.id === id).content;
  assert.match(by('funcion/StickyCta'), /usePrefersReducedMotion\(\)/);
  assert.match(by('funcion/PreselectLink'), /usePrefersReducedMotion\(\)/);
  assert.match(by('funcion/StickyCta'), /env\(safe-area-inset-bottom\)/);
  assert.match(by('funcion/StickyCta'), /md:hidden/);
  for (const id of ['funcion/LeadForm', 'funcion/ChoiceChips']) {
    const c = by(id);
    assert.doesNotMatch(c, /<select/i, id);
    assert.doesNotMatch(c, /text-(xs|sm)/, id); // nada de texto menor a 16 px
    assert.match(c, /text-base/, id);
  }
  assert.match(by('funcion/ChoiceChips'), /role="radiogroup"/);
  assert.ok(by('funcion/useUtm').includes('sessionStorage') && /catch/.test(by('funcion/useUtm'))); // el almacenamiento nunca rompe la página (try/catch)
  assert.doesNotMatch(by('funcion/LeadForm'), /supabase|fetch\(/); // sin cliente de base de datos: recibe onSubmit
});

test('E-D: LineReveal y StrokeDraw respetan «movimiento reducido», se animan una vez (se desconectan) y no bloquean el scroll', () => {
  for (const id of ['firma/LineReveal', 'firma/StrokeDraw']) {
    const c = KIT_PIECES.find((p) => p.id === id).content;
    assert.match(c, /usePrefersReducedMotion\(\)/, id);
    assert.match(c, /io\.disconnect\(\)/, id); // una sola vez
    assert.doesNotMatch(c, /iteration|infinite|setInterval|addEventListener\('(scroll|wheel|touchmove)'/, id); // sin bucles ni escuchar el scroll
    assert.doesNotMatch(c, /preventDefault|overflow\s*:\s*['"]hidden/, id);
  }
  assert.match(KIT_PIECES.find((p) => p.id === 'firma/LineReveal').content, /clipPath/);
  assert.match(KIT_PIECES.find((p) => p.id === 'firma/StrokeDraw').content, /strokeDashoffset/);
});
