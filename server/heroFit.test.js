import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KIT_PIECES } from '../src/services/kits/catalog.js';
import { fitsPhotoMood, matchPhotos, DARK_PHOTO_MAX_LUMINANCE } from '../src/utils/objectPlan.js';
import { lintFiles, lintCounts, autoFixFadedPhotos } from '../src/utils/directionLint.js';
import { buildThemeFile, buildDirectionNote } from '../src/utils/directionTheme.js';
import { groupCompileErrors } from '../src/utils/groupCompileErrors.js';

// Check de Parkeame 19a1655f (2026-10-15): la primera pantalla cabe, fotos
// oscuras pero visibles, cifras fuera de las ilustraciones y reparación de a un archivo.
const piece = (id) => KIT_PIECES.find((p) => p.id === id);
const CINE = '- **Art direction:** dark-cinematic@1\n- **Digital product:** yes · **Product features (stated by the client):** notifications, scan, payments\n';

test('primera pantalla: la película ajusta cada visual al escenario; teléfonos y marcos se miden contra el alto', () => {
  const ss = piece('escena/ScrollScenes');
  // 1.2.0 (2026-10-18): + atributos nativos de <section>; FitVisual es de 1.1.0.
  assert.equal(ss.version, '1.2.0');
  assert.match(ss.content, /function FitVisual/);
  assert.match(ss.content, /<FitVisual>\{visualOf\(s, on \? local/);
  assert.match(ss.content, /maxHeight: '55svh' \}\}><FitVisual>\{visualOf\(s, 1\)\}/);
  assert.match(ss.content, /Math\.min\(1, b\.clientHeight \/ h, b\.clientWidth \/ w\)/, 'sólo encoge, nunca agranda');
  const v10 = ss.history.find((h) => h.version === '1.0.0');
  assert.ok(v10);
  assert.doesNotMatch(v10.content, /FitVisual/);

  assert.match(piece('escena/ProductIllustration').content, /calc\(55svh \* 9 \/ 19\)/);
  assert.doesNotMatch(piece('escena/ProductIllustration').contract.props, /\d'/, 'el ejemplo del contrato ya no enseña "Nivel 2"');
  const df = piece('escena/DeviceFrame');
  assert.equal((df.content.match(/calc\(55svh/g) ?? []).length, 4);
  for (const id of ['escena/ScrollScenes', 'escena/ProductIllustration', 'escena/DeviceFrame']) {
    assert.ok(piece(id).history.some((h) => h.version === '1.0.0'), `${id}: los proyectos con 1.0.0 siguen reconociendo su versión`);
  }
});

test('la regla de primera pantalla vale para cualquier hero (nota del constructor)', () => {
  const note = buildDirectionNote(new Map([['DESIGN.md', '- **Art direction:** bold-geometric@1\n- **Headings:** Anton']]));
  assert.match(note, /FIRST SCREEN FITS/);
  assert.match(note, /max-h-\[55svh\]/);
});

test('R-A: el tema no oscurece otra vez y "oscura" ya no es "negra"', () => {
  const md = ['- **Art direction:** dark-cinematic@1', '- **Headings:** Unbounded',
    '| `--brand-bg` | `160 40% 5%` |', '| `--brand-fg` | `150 15% 93%` |', '| `--brand-primary` | `142 72% 42%` |',
    '| `--brand-accent` | `0 72% 51%` |', '| `--brand-muted` | `150 12% 50%` |'].join('\n');
  assert.match(buildThemeFile(md), /--photo-filter: brightness\(0\.9\)/);
  assert.equal(DARK_PHOTO_MAX_LUMINANCE, 0.22);
  assert.equal(fitsPhotoMood({ color: '#1a2026' }, 'dark-cinematic'), true);
  assert.equal(fitsPhotoMood({ color: '#6b7378' }, 'dark-cinematic'), true, 'penumbra: antes quedaba fuera (0.16 > 0.12)');
  assert.equal(fitsPhotoMood({ color: '#f0f0f0' }, 'dark-cinematic'), false, 'estudio blanco: fuera');
  assert.equal(fitsPhotoMood({ color: '#f0f0f0' }, 'editorial-serif'), true);
  assert.equal(fitsPhotoMood({}, 'dark-cinematic'), true, 'sin color conocido se acepta');
  assert.deepEqual(matchPhotos([{ url: 'a', description: 'parking at dusk', color: '#6b7378' }], ['parking'], 'dark-cinematic').map((i) => i.url), ['a']);
});

test('revisor: cifras en ilustraciones y avisos, fotos apagadas y visuales del hero demasiado altos', () => {
  const files = new Map([
    ['DESIGN.md', CINE],
    ['src/components/sections/HeroScrollSection.tsx', `export default () => <section className="min-h-[900px]">
      <ProductIllustration piece="notification" title="Tu lugar confirmado" detail="Nivel 2 · Lugar 14" />
      <ProductIllustration piece="scan" title="Escanea y entra" detail="Acceso inmediato" />
      <Notice title="Barrera abierta" detail={'Sin espera'} />
      <div className="h-[640px] w-full">x</div>
      <div className="h-[480px]">ok</div>
    </section>;`],
    ['src/components/sections/AppShowcaseSection.tsx', `export default () => <div className="h-[700px]">
      <BrandPhoto src="https://images.unsplash.com/a" alt="qr" className="w-full h-full object-cover opacity-20" />
      <BrandPhoto src="https://images.unsplash.com/b" alt="calle" className="opacity-90" />
    </div>;`],
  ]);
  const r = lintFiles(files).violations;
  const c = lintCounts(r);
  assert.equal(c['simulated-data'], 1);
  assert.equal(r.find((v) => v.rule === 'simulated-data').text, 'Nivel 2 · Lugar 14');
  assert.equal(c['photo-faded'], 1);
  assert.equal(c['hero-fit'], 1, 'sólo dentro del hero, y la <section> no cuenta');

  const fixed = autoFixFadedPhotos(files);
  assert.equal(fixed.fixed, 1);
  assert.match(fixed.files.get('src/components/sections/AppShowcaseSection.tsx'), /className="w-full h-full object-cover" \/>/);
  assert.equal(lintCounts(lintFiles(fixed.files).violations)['photo-faded'], undefined);
});

test('la reparación de estilo va de a un archivo por llamada', () => {
  const errs = ['a', 'b', 'c', 'd'].map((f) => ({ message: 'Art direction rule (hand-color)', file: `src/${f}.tsx`, line: 1, lineText: null }));
  const batches = groupCompileErrors(errs, () => 'x', { classify: () => 'direction', label: () => 'dir', maxFiles: 1 });
  assert.equal(batches.length, 4);
  assert.ok(batches.every((b) => b.files.length === 1));
});
