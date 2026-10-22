import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedInfra, fragmentVerdict, infraAsk, infraCiteMark } from '../src/utils/infraLock.js';

// 2026-10-22 — citas por FRAGMENTOS. Las frases de abajo son las que el clasificador devolvió de verdad en Render
// (10 corridas, infraProbe): juntaba pedazos con una «y» y el candado rechazaba el pedido (3 de 10 sin nada, 4 de 10 en modo equivocado).
const PILATES = 'Quiero un sitio para mi estudio de pilates en Puebla. Que los visitantes puedan reservar una clase llenando un formulario (nombre, correo, teléfono, clase, fecha y hora). Quiero un panel de administración donde vea las clientas y las reservas, y que cada clienta tenga su cuenta para ver sus propias reservas.';
const FOTO = 'Quiero una página para mi estudio de fotografía en Puebla con galería, servicios y un formulario de contacto que guarde los mensajes que me manden los visitantes.';
const verdict = (request, claims) => allowedInfra({ claims, request, files: new Map() });

test('lo que antes se rechazaba (frase pegada) ahora se confirma por fragmentos', () => {
  // la frase pegada del clasificador NO está tal cual en el texto: el motivo del rechazo
  const glued = verdict(PILATES, [{ kind: 'auth', quote: 'panel de administración y que cada clienta tenga su cuenta' }, { kind: 'data', quote: 'reservar una clase llenando un formulario y vea las reservas' }]);
  assert.equal(glued.allowed.size, 0);
  assert.deepEqual(glued.rejected.map((r) => r.reason), ['not-in-request', 'not-in-request']);
  // los mismos pedazos, cada uno literal
  const v = verdict(PILATES, [
    { kind: 'data', fragments: ['reservar una clase llenando un formulario', 'vea las clientas y las reservas'] },
    { kind: 'auth', fragments: ['panel de administración', 'cada clienta tenga su cuenta'] },
  ]);
  assert.equal(v.accountsMode, 'clientes');
  assert.deepEqual([...v.allowed].sort(), ['auth', 'data']);
  assert.equal(v.rejected.length, 0);
  assert.equal(v.discarded.length, 0);
});

test('un fragmento malo se descarta solo; los buenos de la misma cita siguen valiendo', () => {
  const v = verdict(PILATES, [{ kind: 'auth', fragments: ['panel de administración', 'hoteles de lujo', 'cada clienta tenga su cuenta'] }]);
  assert.equal(v.accountsMode, 'clientes');
  assert.deepEqual(v.discarded.map((d) => [d.fragment, d.reason]), [['hoteles de lujo', 'not-in-request']]);
});

test('guardar datos solo: modalidad solo-admin, nunca clientes', () => {
  const v = verdict(FOTO, [{ kind: 'data', fragments: ['formulario de contacto que guarde los mensajes'] }]);
  assert.equal(v.accountsMode, 'admin');
  assert.ok(v.allowed.has('data') && v.allowed.has('auth:admin-only'));
});

test('un panel o un login no suben a clientes: hace falta su propia señal', () => {
  const r = 'Quiero un panel de administración con login para ver mis reservas';
  const v = verdict(r, [{ kind: 'auth', fragments: ['panel de administración con login'] }, { kind: 'data', fragments: ['ver mis reservas'] }]);
  assert.equal(v.accountsMode, 'admin');
});

test('«paneles solares» y «cuenta con 20 años» no son señal aunque la IA los cite', () => {
  assert.equal(verdict('Instalamos paneles solares en Puebla', [{ kind: 'auth', fragments: ['paneles solares'] }]).allowed.size, 0);
  assert.equal(verdict('Somos una empresa que cuenta con 20 años de experiencia', [{ kind: 'auth', fragments: ['cuenta con 20 años'] }]).allowed.size, 0);
  assert.equal(verdict('Instalamos paneles solares en Puebla', [{ kind: 'auth', fragments: ['paneles solares'] }]).rejected[0].reason, 'no-cue');
});

test('«No necesito cuentas»: la negación cercana descarta el fragmento', () => {
  const r = 'No necesito cuentas de clientes, solo un formulario de contacto que guarde los mensajes';
  const v = verdict(r, [{ kind: 'auth', fragments: ['cuentas de clientes'] }, { kind: 'data', fragments: ['formulario de contacto que guarde los mensajes'] }]);
  assert.equal(v.accountsMode, 'admin');
  assert.deepEqual(v.discarded.map((d) => d.reason), ['negated']);
  assert.equal(fragmentVerdict('necesito cuentas', r).reason, 'negated');
});

test('«No solo leads, también un área de clientes»: «no solo» no niega', () => {
  const r = 'No solo leads, también un área de clientes';
  const v = verdict(r, [{ kind: 'auth', fragments: ['un área de clientes'] }]);
  assert.equal(v.accountsMode, 'clientes');
  assert.deepEqual(fragmentVerdict('solo leads', r), { ok: true });
});

test('una palabra suelta no alcanza (salvo las inequívocas)', () => {
  assert.equal(fragmentVerdict('panel', PILATES).reason, 'too-short');
  assert.equal(fragmentVerdict('cuenta', PILATES).reason, 'too-short');
  assert.deepEqual(fragmentVerdict('formulario', PILATES), { ok: true });
});

test('la quote de siempre sigue valiendo como un solo fragmento', () => {
  const v = verdict(FOTO, [{ kind: 'data', quote: 'formulario de contacto que guarde los mensajes' }]);
  assert.equal(v.accountsMode, 'admin');
});

test('control sin datos: nada permitido', () => {
  assert.equal(verdict('Una landing sencilla para una panadería con galería y horario', []).allowed.size, 0);
});

test('nunca se sube a clientes con una cita no verificada, y se pregunta sin decir "no la pediste"', () => {
  const v = verdict(PILATES, [{ kind: 'data', fragments: ['reservar una clase llenando un formulario'] }, { kind: 'auth', quote: 'panel de administración y que cada clienta tenga su cuenta' }]);
  assert.equal(v.accountsMode, 'admin');
  assert.equal(v.rejected.length, 1);
  const ask = infraAsk(v.rejected, v.allowed, 'es');
  assert.match(ask.text, /No pude confirmar en tu pedido que quieras cuentas de clientes/);
  assert.doesNotMatch(ask.text, /no la pediste/i);
  // el «sí» del botón trae su propia señal verificable
  const yes = verdict(ask.action, [{ kind: 'auth', fragments: ['un área de clientes', 'cada cliente tenga su cuenta'] }]);
  assert.equal(yes.accountsMode, 'clientes');
});

test('pregunta de datos: el botón también se verifica', () => {
  const ask = infraAsk([{ kind: 'data' }], new Set(), 'es');
  assert.doesNotMatch(ask.text, /no la pediste/i);
  assert.equal(verdict(ask.action, [{ kind: 'data', fragments: ['crea la base de datos'] }]).allowed.has('data'), true);
  assert.equal(infraAsk([], new Set(), 'es'), null);
  assert.equal(infraAsk([{ kind: 'data' }], new Set(['data']), 'es'), null);
});

test('registro INFRA_CITE: aceptada, rechazada con motivos y preguntada', () => {
  const ok = verdict(FOTO, [{ kind: 'data', fragments: ['formulario de contacto que guarde los mensajes'] }]);
  assert.equal(infraCiteMark(ok, false), '[INFRA_CITE:accepted]');
  const bad = verdict(PILATES, [{ kind: 'auth', quote: 'panel de administración y que cada clienta tenga su cuenta' }]);
  assert.equal(infraCiteMark(bad, false), '[INFRA_CITE:rejected:auth=not-in-request]');
  assert.equal(infraCiteMark(bad, true), '[INFRA_CITE:asked:auth=not-in-request]');
  assert.equal(infraCiteMark(verdict('hola', []), false), '');
});

test('lo negado o por WhatsApp no se pregunta', () => {
  const r = 'No necesito cuentas de clientes, solo un formulario de contacto que guarde los mensajes';
  const v = verdict(r, [{ kind: 'auth', fragments: ['cuentas de clientes'] }]);
  assert.equal(v.rejected[0].reason, 'negated');
  assert.equal(infraAsk(v.rejected, v.allowed, 'es'), null);
});

test('«cada clienta pueda iniciar sesión» y «sus propias reservas» piden clientes; «login para ver las clientas» (el dueño) no', () => {
  const r = 'Quiero un panel de administración con login para ver las clientas y las reservas, y que cada clienta pueda iniciar sesión para ver sus propias reservas.';
  assert.equal(verdict(r, [{ kind: 'auth', fragments: ['cada clienta pueda iniciar sesión'] }]).accountsMode, 'clientes');
  assert.equal(verdict(r, [{ kind: 'auth', fragments: ['sus propias reservas'] }]).accountsMode, 'clientes');
  assert.equal(verdict(r, [{ kind: 'auth', fragments: ['panel de administración con login para ver las clientas'] }]).accountsMode, 'admin');
});

test('«leads» es una señal de guardar datos', () => {
  assert.equal(verdict('No solo leads, también un área de clientes', [{ kind: 'data', fragments: ['No solo leads'] }]).allowed.has('data'), true);
});
