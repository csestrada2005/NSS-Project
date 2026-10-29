import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseComposition, resolveComposition, materialRoles, compositionMarkdown, declaredSignaturePiece, hasComposition } from '../src/utils/briefComposition.js';
import { offeredKitPieces } from '../src/utils/kitMaterialize.js';

// 2026-10-28 — 6D-3: composición del sitio (protagonista, firma, función, secciones). La parte sin IA.
const good = {
  protagonist: { kind: 'illustration', why: 'el folleto trae una línea de íconos propia' },
  signature: { idea: 'Una línea de íconos de trazo continuo que enlaza las secciones', source: 'las ilustraciones del folleto', kit_piece: null },
  function: { kind: 'lead_form', area: 'tipo de seguro' },
  later: ['cotizador en línea'],
  sections: ['Áreas de seguro', 'Cómo funciona', 'Contacto'],
};

test('parseComposition: una composición completa pasa tal cual', () => {
  const c = parseComposition(good);
  assert.equal(c.protagonist.kind, 'illustration');
  assert.equal(c.signature.source, 'las ilustraciones del folleto');
  assert.deepEqual(c.function, { kind: 'lead_form', area: 'tipo de seguro' });
  assert.deepEqual(c.later, ['cotizador en línea']);
  assert.equal(c.sections.length, 3);
});

test('parseComposition: sin protagonista válido no hay composición', () => {
  for (const bad of [null, undefined, 'x', {}, { protagonist: { kind: 'carrusel' } }]) assert.equal(parseComposition(bad), null);
});

test('parseComposition: una función que Wyrd no construye cae a contact_only (el pedido se lista en later, no se promete)', () => {
  const c = parseComposition({ ...good, function: { kind: 'quote_calculator', area: null }, later: ['cotizador en línea'] });
  assert.equal(c.function.kind, 'contact_only');
  assert.deepEqual(c.later, ['cotizador en línea']);
});

test('parseComposition: la firma sin origen, corta o del catálogo disfrazada se descarta', () => {
  assert.equal(parseComposition({ ...good, signature: { idea: 'Una línea de íconos de trazo continuo', source: '' } }).signature, null);
  assert.equal(parseComposition({ ...good, signature: { idea: 'corta', source: 'el logo' } }).signature, null);
  for (const idea of ['Un grano de película sobre toda la portada', 'Un cursor propio en forma de anillo luminoso', 'Una etiqueta mono en cada sección con corchetes']) {
    assert.equal(parseComposition({ ...good, signature: { idea, source: 'el logo' } }).signature, null, idea);
  }
});

test('parseComposition: una pieza del catálogo vale solo si la firma la declara', () => {
  const c = parseComposition({ ...good, signature: { idea: 'Grano de película suave sobre las fotos de producto', source: 'el aire analógico del folleto', kit_piece: 'firma/Grain' } });
  assert.equal(c.signature.kit_piece, 'firma/Grain');
  assert.equal(parseComposition({ ...good, signature: { ...good.signature, kit_piece: 'firma/Inventada' } }).signature.kit_piece, null);
});

test('parseComposition: secciones únicas, máximo 8; later máximo 4', () => {
  const c = parseComposition({ ...good, sections: ['A', 'a', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'], later: ['1', '2', '3', '4', '5'] });
  assert.equal(c.sections.length, 8);
  assert.equal(c.later.length, 4);
});

test('resolveComposition: foto del cliente sin fotos, o logo/ilustración sin material, caen a texto grande', () => {
  const photo = parseComposition({ ...good, protagonist: { kind: 'client_photo', why: 'x' } });
  assert.equal(resolveComposition(photo, { hasClientPhotos: false, hasMaterial: true }).protagonist.kind, 'big_text');
  assert.equal(resolveComposition(photo, { hasClientPhotos: false, hasMaterial: true }).adjusted, 'client_photo→big_text');
  assert.equal(resolveComposition(photo, { hasClientPhotos: true }).protagonist.kind, 'client_photo');
  const ill = parseComposition(good);
  assert.equal(resolveComposition(ill, { hasIllustration: false }).protagonist.kind, 'big_text');
  assert.equal(resolveComposition(ill, { hasIllustration: true }).protagonist.kind, 'illustration');
  assert.equal(resolveComposition(null), null);
});

test('compositionMarkdown: lleva el protagonista, la firma con su origen, la función, lo que no se construye y las secciones', () => {
  const md = compositionMarkdown(resolveComposition(parseComposition(good), { hasIllustration: true, hasLogo: true }));
  assert.match(md, /^## Composition$/m);
  assert.match(md, /Hero protagonist:\*\* illustration/);
  assert.match(md, /comes from: las ilustraciones del folleto/);
  assert.match(md, /Business function:\*\* lead_form \(area: tipo de seguro\)/);
  assert.match(md, /Not built here:\*\* cotizador en línea/);
  assert.match(md, /Sections:\*\* Áreas de seguro, Cómo funciona, Contacto/);
  assert.equal(compositionMarkdown(null), '');
});

test('compositionMarkdown: sin firma prohíbe los sustitutos del catálogo', () => {
  const md = compositionMarkdown(parseComposition({ ...good, signature: null }));
  assert.match(md, /Signature:\*\* none/);
  assert.match(md, /Do NOT add grain/);
});

test('hasComposition / declaredSignaturePiece: un DESIGN.md viejo no tiene composición', () => {
  assert.equal(hasComposition('# Design Brief\n## Brand\n'), false);
  const withKit = compositionMarkdown(parseComposition({ ...good, signature: { idea: 'Grano de película suave sobre las fotos', source: 'el folleto', kit_piece: 'firma/Grain' } }));
  assert.equal(hasComposition(withKit), true);
  assert.equal(declaredSignaturePiece(withKit), 'firma/Grain');
  assert.equal(declaredSignaturePiece('# Design Brief'), null);
});

test('offeredKitPieces: con composición las firmas del catálogo solo salen si se declaran; sin composición todo sigue igual', () => {
  const catalog = [{ id: 'firma/Grain' }, { id: 'firma/MonoLabel' }, { id: 'whatsapp/WhatsAppButton' }];
  const byDirection = { 'dark-cinematic': ['firma/Grain', 'firma/MonoLabel'] };
  const ids = (designMd) => offeredKitPieces({ direction: 'dark-cinematic', request: 'pedido por whatsapp', catalog, byDirection, designMd }).map((p) => p.id);
  assert.deepEqual(ids('# Design Brief\n'), ['firma/Grain', 'firma/MonoLabel', 'whatsapp/WhatsAppButton']);
  const none = compositionMarkdown(parseComposition({ ...good, signature: null }));
  assert.deepEqual(ids(none), ['whatsapp/WhatsAppButton']);
  const grain = compositionMarkdown(parseComposition({ ...good, signature: { idea: 'Grano de película suave sobre las fotos', source: 'el folleto', kit_piece: 'firma/Grain' } }));
  assert.deepEqual(ids(grain), ['firma/Grain', 'whatsapp/WhatsAppButton']);
});

test('6D-L/1: logo e ilustración exigen una imagen con ese papel; al proponer una imagen sin papel cuenta, al armar no', () => {
  const mk = (kind) => parseComposition({ protagonist: { kind, why: 'x' }, signature: null, function: { kind: 'contact_only' }, sections: [] });
  const sheetOnly = materialRoles([]); // ficha de marca sin imágenes
  assert.equal(resolveComposition(mk('logo'), { ...sheetOnly }).protagonist.kind, 'big_text');
  assert.equal(resolveComposition(mk('illustration'), { ...sheetOnly }).protagonist.kind, 'big_text');
  const untagged = [{ roles: [] }];
  assert.equal(resolveComposition(mk('illustration'), materialRoles(untagged, { rolesPending: true })).protagonist.kind, 'illustration');
  assert.equal(resolveComposition(mk('illustration'), materialRoles(untagged)).protagonist.kind, 'big_text');
  assert.equal(resolveComposition(mk('illustration'), materialRoles([{ roles: ['illustration'] }])).protagonist.kind, 'illustration');
  assert.equal(resolveComposition(mk('logo'), materialRoles([{ roles: ['illustration'] }])).protagonist.kind, 'big_text');
});
