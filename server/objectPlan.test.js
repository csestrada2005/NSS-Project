import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MEDIA, mediaFor, MAX_OBJECT_SEARCHES } from '../src/services/design/media.js';
import { parseObjects, resolveObjects, matchPhotos, objectsNote, objectPlanInstruction, objectPhotosBlock } from '../src/utils/objectPlan.js';
import { heroWarning, clientPhotosBlock, parseClientPhotos, clientPhotosWithRole, MAX_UNTAGGED_READS } from '../src/utils/clientPhotos.js';
import { buildUploads } from './pendingGeneration.js';
import { lintFiles, lintCounts } from '../src/utils/directionLint.js';
import { buildThemeFile, buildDirectionNote } from '../src/utils/directionTheme.js';
import { offeredKitPieces } from '../src/utils/kitMaterialize.js';
import { KIT_PIECES, FIRMA_BY_DIRECTION } from '../src/services/kits/catalog.js';

// Objetos visuales (2026-10-15, diseño revisado por Samuel).
const obj = (o) => ({ name: 'x', scene: '', medium: 'tell', photo_query: '', photo_match: [], ...o });

test('la lista de medios es un dato: orden, condiciones, SVG trazado apagado, ilustración no en suiza', () => {
  assert.deepEqual(MEDIA.map((m) => m.id), ['photo', 'device-frame', 'product-illustration', 'tell', 'icon', 'svg-trace', 'svg-illustration']);
  assert.equal(MEDIA.find((m) => m.id === 'svg-trace').available, false);
  assert.ok(!mediaFor('minimal-swiss').some((m) => m.id === 'svg-illustration'));
  assert.ok(mediaFor('dark-cinematic').some((m) => m.id === 'svg-illustration'));
  assert.ok(!mediaFor('dark-cinematic').some((m) => m.id === 'svg-trace'));
});

test('marco sin capturas del cliente → baja a "contar"; con capturas se queda', () => {
  const objects = parseObjects([obj({ name: 'teléfono', medium: 'device-frame' })]);
  const none = resolveObjects(objects, { direction: 'dark-cinematic', screenshots: 0 }).resolved[0];
  assert.equal(none.medium, 'tell');
  assert.equal(none.downgradedFrom, 'device-frame');
  assert.match(none.reason, /sin capturas/);
  assert.equal(resolveObjects(objects, { direction: 'dark-cinematic', screenshots: 2 }).resolved[0].medium, 'device-frame');
});

test(`fotos de objeto: tope de ${MAX_OBJECT_SEARCHES} búsquedas y sin palabras de comprobación no se busca`, () => {
  const many = parseObjects(Array.from({ length: 6 }, (_, i) => obj({ name: `o${i}`, medium: 'photo', photo_query: 'q', photo_match: ['q'] })));
  const r = resolveObjects(many, { direction: 'editorial-serif', screenshots: 0 });
  assert.equal(r.searches.length, MAX_OBJECT_SEARCHES);
  assert.equal(r.resolved.filter((o) => /tope/.test(o.reason ?? '')).length, 2);
  const noWords = resolveObjects(parseObjects([obj({ medium: 'photo', photo_query: 'barrier' })]), { direction: 'editorial-serif', screenshots: 0 });
  assert.equal(noWords.searches.length, 0);
  assert.notEqual(noWords.resolved[0].medium, 'photo');
});

test('una foto sólo sirve si su descripción confirma el objeto; orgánica descarta personas de banco', () => {
  const imgs = [
    { url: 'a', description: 'a red and white parking barrier at night' },
    { url: 'b', description: 'a car parked on the side of a road' },
    { url: 'c', description: '' },
    { url: 'd', description: 'gates of an old garden' },
  ];
  assert.deepEqual(matchPhotos(imgs, ['barrier', 'gate'], 'dark-cinematic').map((i) => i.url), ['a', 'd']);
  const people = [{ url: 'p', description: 'woman smiling next to a coffee cup' }, { url: 'c', description: 'coffee cup on a wooden table' }];
  assert.deepEqual(matchPhotos(people, ['cup'], 'soft-organic').map((i) => i.url), ['c']);
  assert.deepEqual(matchPhotos(people, ['cup'], 'editorial-serif').map((i) => i.url), ['p', 'c']);
});

test('el plan decidido llega al constructor y las fotos de objeto quedan en DESIGN.md con su papel', () => {
  const resolved = resolveObjects(parseObjects([obj({ name: 'barrera', scene: 'escena 4', medium: 'tell', persist: true })]), { direction: 'dark-cinematic', screenshots: 0 }).resolved;
  const note = objectsNote(resolved, new Map());
  assert.match(note, /barrera \(escena 4\): TELL/);
  assert.match(note, /CONTINUES across scenes/);
  assert.match(note, /never present an invented interface as a screenshot/);
  assert.match(objectPhotosBlock([{ name: 'barrera', photos: [{ url: 'https://x/1', description: 'gate', author_name: 'Ana' }] }]), /\| https:\/\/x\/1 \| gate \| Ana \| OBJETO: barrera \|/);
  const instr = objectPlanInstruction('dark-cinematic', 0);
  assert.match(instr, /device-frame \(NOT available: the client uploaded no screenshots\)/);
  assert.doesNotMatch(objectPlanInstruction('dark-cinematic', 1), /device-frame \(NOT available/);
});

test('portada: avisa si es pequeña o vertical (aunque mida más de 1600 px)', () => {
  assert.equal(heroWarning({ width: 1200, height: 800 }), 'small');
  assert.equal(heroWarning({ width: 2000, height: 3000 }), 'portrait');
  assert.equal(heroWarning({ width: 2400, height: 1600 }), null);
  assert.equal(heroWarning({ width: null, height: null }), null);
});

test('fotos del cliente en DESIGN.md: papel, nota y origen; galería con 1–2 fotos no se arma (y se avisa)', () => {
  const uploads = [
    { assetId: '1', url: 'https://cdn/x/hero.jpg', name: 'hero.jpg', width: 2400, height: 1600, roles: ['hero'], note: 'esta va en la portada' },
    { assetId: '2', url: 'https://cdn/x/app.png', name: 'app.png', width: 1170, height: 2532, roles: ['screenshot'], note: '' },
    { assetId: '3', url: 'https://cdn/x/g1.jpg', name: 'g1.jpg', width: 1, height: 1, roles: ['gallery'], note: '' },
    { assetId: '4', url: 'https://cdn/x/sin.jpg', name: 'sin.jpg', width: 1, height: 1, roles: [], note: '', reading: 'terraza con mesas' },
  ];
  const md = clientPhotosBlock(uploads);
  assert.match(md, /\| https:\/\/cdn\/x\/hero\.jpg \| hero \| esta va en la portada \| CLIENTE \|/);
  assert.match(md, /\| https:\/\/cdn\/x\/sin\.jpg \| general \| terraza con mesas \| CLIENTE \|/);
  assert.match(md, /Only 1 gallery photo\(s\): fewer than 3, so NO gallery section \(Wyrd tells the client\)/);
  // 2026-10-18: con 3–4 fotos, forma reducida (antes: nada y en silencio).
  const three = clientPhotosBlock([1, 2, 3].map((i) => ({ assetId: String(i), url: `https://cdn/x/g${i}.jpg`, roles: ['gallery'], note: '' })));
  assert.match(three, /3 gallery photo\(s\): the gallery section uses <Gallery>/);
  const parsed = parseClientPhotos(`# x\n\n${md}\n## Imagery\n`);
  assert.equal(parsed.length, 4);
  assert.deepEqual(clientPhotosWithRole(`${md}`, 'screenshot').map((p) => p.url), ['https://cdn/x/app.png']);
  assert.equal(MAX_UNTAGGED_READS, 12);
});

test('las fotos de la espera se validan antes de guardarse', () => {
  const ok = buildUploads({ uploads: [{ assetId: 'a1', url: 'https://cdn/x.jpg', roles: ['hero', 'nope', 'hero'], note: 'x'.repeat(400), width: 10, height: 10 }] });
  assert.deepEqual(ok.uploads[0].roles, ['hero']);
  assert.equal(ok.uploads[0].note.length, 300);
  assert.equal(buildUploads({ uploads: [{ assetId: 'a1', url: 'javascript:alert(1)' }] }).error, 'bad_uploads');
  assert.equal(buildUploads({ uploads: Array.from({ length: 61 }, (_, i) => ({ assetId: `a${i}`, url: 'https://x' })) }).error, 'bad_uploads');
});

test('revisor: <img> sin BrandPhoto (salvo logos) y DeviceFrame sólo con capturas del cliente', () => {
  const design = `- **Art direction:** dark-cinematic@1\n\n${clientPhotosBlock([{ assetId: '1', url: 'https://cdn/app.png', name: 'a', width: 1, height: 1, roles: ['screenshot'], note: '' }])}`;
  const code = `export default () => <div>
    <img src="https://images.unsplash.com/a" alt="calle" />
    <img src="/logo.svg" alt="Parkeame logo" />
    <DeviceFrame src="https://cdn/app.png" alt="app" />
    <DeviceFrame src="https://images.unsplash.com/phone.jpg" alt="x" />
    <DeviceFrame src="https://cdn/app.png" alt="x"><p>pantalla inventada</p></DeviceFrame>
  </div>;`;
  const r = lintCounts(lintFiles(new Map([['DESIGN.md', design], ['src/Hero.tsx', code]])).violations);
  assert.equal(r['photo-treatment'], 1);
  assert.equal(r['device-frame-src'], 2);
});

test('tema: tratamiento de foto del catálogo (geométrica con duotono de marca); reglas con el plan de objetos', () => {
  const md = (id, heading) => [`- **Art direction:** ${id}@1`, `- **Headings:** ${heading}`,
    '| `--brand-bg` | `40 30% 96%` |', '| `--brand-fg` | `30 20% 10%` |', '| `--brand-primary` | `12 70% 48%` |',
    '| `--brand-accent` | `160 40% 30%` |', '| `--brand-muted` | `30 10% 40%` |'].join('\n');
  const geo = buildThemeFile(md('bold-geometric', 'Anton'));
  // R8a (2026-10-28): la geométrica ya no vuelve gris la foto del cliente.
  assert.match(geo, /--photo-filter: saturate\(0\.7\) contrast\(1\.12\);/);
  assert.match(geo, /--photo-duotone: 0\.3;/);
  assert.match(buildThemeFile(md('minimal-swiss', 'Geist')), /--photo-filter: none;/);
  const note = buildDirectionNote(new Map([['DESIGN.md', md('dark-cinematic', 'Unbounded')]]));
  assert.match(note, /OBJECT PLAN \(planner\)/);
  assert.match(note, /EVERY photo goes through BrandPhoto/);
});

test('kit escena: BrandPhoto/Notice/GlowBehind siempre; DeviceFrame sólo con capturas', () => {
  const base = { direction: 'dark-cinematic', request: '', catalog: KIT_PIECES, byDirection: FIRMA_BY_DIRECTION };
  const without = offeredKitPieces({ ...base, designMd: '- **Art direction:** dark-cinematic@1' }).map((p) => p.id);
  assert.ok(['escena/BrandPhoto', 'escena/Notice', 'escena/GlowBehind'].every((id) => without.includes(id)));
  assert.ok(!without.includes('escena/DeviceFrame'));
  const shot = clientPhotosBlock([{ assetId: '1', url: 'https://cdn/app.png', name: 'a', width: 1, height: 1, roles: ['screenshot'], note: '' }]);
  const withShots = offeredKitPieces({ ...base, designMd: `- **Art direction:** dark-cinematic@1\n\n${shot}` }).map((p) => p.id);
  assert.ok(withShots.includes('escena/DeviceFrame'));
  // Proyectos sin dirección fijada: nada nuevo.
  assert.ok(!offeredKitPieces({ ...base, designMd: '' }).some((p) => p.kit === 'escena'));
});

import { withoutPeople, NO_PEOPLE_TEXT, NO_STOCK_PEOPLE_DIRECTIONS } from '../src/utils/objectPlan.js';
test('6D-L/3: el banco sin gente: quita las de personas, pero nunca deja menos de 3 fotos', () => {
  const img = (d) => ({ url: `https://x/${d}`, description: d });
  const pool = [img('a pizza on a wooden board'), img('smiling woman holding a pizza'), img('oven with fire'), img('dough on a table'), img('crowd at a restaurant')];
  assert.deepEqual(withoutPeople(pool).map((i) => i.description), ['a pizza on a wooden board', 'oven with fire', 'dough on a table']);
  assert.equal(withoutPeople([img('a pizza'), img('two people eating'), img('oven')]).length, 3, 'quedarían 2: se deja como estaba');
  assert.ok(NO_PEOPLE_TEXT.test('Pizzería en Puebla, sin gente de stock') && NO_PEOPLE_TEXT.test('please, no stock people') && !NO_PEOPLE_TEXT.test('pizzería para gente joven'));
  assert.ok(NO_STOCK_PEOPLE_DIRECTIONS.has('soft-organic') && !NO_STOCK_PEOPLE_DIRECTIONS.has('dark-cinematic'));
});
