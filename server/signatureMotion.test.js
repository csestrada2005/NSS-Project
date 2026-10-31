import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseSignatureMotion, withSignatureMotion, pointsFromReading, usablePoints, uploadForSource, MOTION_MIN_RATIO } from '../src/utils/signatureMotion.js';
import { compositionMarkdown, declaredSignaturePiece } from '../src/utils/briefComposition.js';
import { offeredKitPieces } from '../src/utils/kitMaterialize.js';
import { KIT_PIECES, FIRMA_BY_DIRECTION } from '../src/services/kits/catalog.js';
import { seedMaterialUploads } from '../src/utils/materialRoles.js';
import { IMAGE_READER_SYSTEM } from '../src/utils/attachmentsNote.js';

// 6E · E-D: la firma con movimiento la elige el código según la forma del archivo.
const SIGNATURE = { idea: 'La línea de vida que atraviesa las cinco áreas del folleto', source: 'ilustración linea-de-vida.webp', kit_piece: null };
const LINE = { name: 'linea-de-vida.webp', url: 'https://x/linea-de-vida.webp', width: 3200, height: 400, roles: ['illustration'] }; // 8:1
const PHOTO = { name: 'linea-de-vida.webp', url: 'https://x/foto.webp', width: 1500, height: 1000, roles: ['illustration'] }; // 3:2
const BLOCK = { slug: 'areas', items: ['Salud', 'Ahorro, inversión y retiro', 'Auto', 'Vida', 'Hogar'].map((titulo) => ({ titulo })) };

test('E-D: linea-de-vida.webp (unos 8:1) elige LineReveal; una foto 3:2 se queda estática', () => {
  const m = chooseSignatureMotion(SIGNATURE, [LINE]);
  assert.equal(m.piece, 'firma/LineReveal');
  assert.equal(m.ratio, 8);
  assert.equal(m.url, LINE.url);
  assert.equal(chooseSignatureMotion(SIGNATURE, [PHOTO]), null);
  assert.equal(MOTION_MIN_RATIO, 4);
  // justo en el límite
  assert.ok(chooseSignatureMotion(SIGNATURE, [{ ...LINE, width: 1600, height: 400 }]));
  assert.equal(chooseSignatureMotion(SIGNATURE, [{ ...LINE, width: 1590, height: 400 }]), null);
});

test('E-D: sin archivo nombrado, sin medidas, SVG o sin firma → estática (nunca se adivina)', () => {
  assert.equal(chooseSignatureMotion(null, [LINE]), null);
  assert.equal(chooseSignatureMotion({ ...SIGNATURE, source: 'el logo del manual' }, [LINE]), null);
  assert.equal(chooseSignatureMotion(SIGNATURE, [{ ...LINE, width: null }]), null);
  assert.equal(chooseSignatureMotion(SIGNATURE, [{ ...LINE, name: 'linea-de-vida.svg' }]), null);
  assert.equal(uploadForSource('ilustración linea de vida', [LINE]).url, LINE.url); // con espacios en vez de guiones
});

test('E-D: los puntos tocables solo salen si el lector devolvió posiciones Y hay un bloque con los mismos elementos', () => {
  const reading = 'Una línea.\nPOINTS: Salud@12,50; Ahorro@30,48; Auto@50,52; Vida@70,49; Hogar@88,51\nFOR: light\nKIND: illustration\nALT: x';
  const points = pointsFromReading(reading);
  assert.equal(points.length, 5);
  assert.deepEqual(points[0], { label: 'Salud', x: 12, y: 50 });
  const withPoints = chooseSignatureMotion(SIGNATURE, [{ ...LINE, points }], [BLOCK]);
  assert.equal(withPoints.points.length, 5);
  assert.deepEqual(withPoints.points[1], { x: 30, y: 48, label: 'Ahorro, inversión y retiro', href: '#areas-2' });
  // sin lectura con posiciones → sin puntos (la línea se dibuja igual)
  assert.deepEqual(chooseSignatureMotion(SIGNATURE, [LINE], [BLOCK]).points, []);
  // sin bloque repetido → sin puntos
  assert.deepEqual(chooseSignatureMotion(SIGNATURE, [{ ...LINE, points }]).points, []);
  // un punto que no es de ningún elemento → ninguno se usa
  assert.deepEqual(usablePoints([...points.slice(0, 4), { label: 'Mascotas', x: 90, y: 50 }], [BLOCK]), []);
  // menos de 3 → no
  assert.deepEqual(usablePoints(points.slice(0, 2), [BLOCK]), []);
  // fuera de rango o sin formato → descartado
  assert.deepEqual(pointsFromReading('POINTS: A@120,50; B@x,y; C@10,10'), [{ label: 'C', x: 10, y: 10 }]);
  assert.deepEqual(pointsFromReading('sin línea'), []);
});

test('E-D: la composición declara la pieza, el archivo y los puntos; la pieza se ofrece aunque la dirección no la liste', () => {
  const comp = { protagonist: { kind: 'illustration', why: 'x' }, signature: SIGNATURE, function: { kind: 'lead_form', area: null }, later: [], sections: [] };
  const points = pointsFromReading('POINTS: Salud@12,50; Ahorro@30,48; Auto@50,52');
  const { composition } = withSignatureMotion(comp, [{ ...LINE, points }], [BLOCK]);
  assert.equal(composition.signature.kit_piece, 'firma/LineReveal');
  const md = compositionMarkdown(composition);
  assert.match(md, /\*\*Signature kit piece:\*\* firma\/LineReveal/);
  assert.match(md, /\*\*Signature file:\*\* https:\/\/x\/linea-de-vida\.webp/);
  assert.match(md, /\*\*Signature points:\*\* Salud@12,50→#areas-1; Ahorro, inversión y retiro@30,48→#areas-2; Auto@50,52→#areas-3/);
  assert.equal(declaredSignaturePiece(md), 'firma/LineReveal');
  const design = `- **Art direction:** warm-institutional@1\n- **Design direction:** warm-institutional\n\n${md}`;
  const ids = offeredKitPieces({ direction: 'warm-institutional', request: '', catalog: KIT_PIECES, byDirection: FIRMA_BY_DIRECTION, designMd: design }).map((p) => p.id);
  assert.ok(ids.includes('firma/LineReveal'));
  assert.equal(ids.includes('firma/StrokeDraw'), false);
  // foto: estática → ninguna pieza de movimiento
  const still = withSignatureMotion(comp, [PHOTO], [BLOCK]);
  assert.equal(still.motion, null);
  assert.equal(still.composition.signature.kit_piece, null);
});

test('E-D: el lector pide POINTS solo para una imagen ancha y la semilla del paso 2 guarda las posiciones', () => {
  assert.match(IMAGE_READER_SYSTEM, /POINTS: <label>@<x>,<y>/);
  assert.match(IMAGE_READER_SYSTEM, /Never guess/);
  const material = [{ id: 'i1', kind: 'image', original_name: 'linea-de-vida.webp', public_url: 'https://x/l.webp', mime_type: 'image/webp', width: 3200, height: 400 }];
  const readings = new Map([['i1', 'Línea.\nPOINTS: Salud@12,50; Auto@50,52\nFOR: light\nKIND: illustration\nALT: x']]);
  const [up] = seedMaterialUploads(material, undefined, readings);
  assert.equal(up.points.length, 2);
  const [none] = seedMaterialUploads(material, undefined, new Map([['i1', 'Línea.\nKIND: illustration\nALT: x']]));
  assert.equal(none.points, undefined);
});
