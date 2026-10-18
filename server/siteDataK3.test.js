import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSiteData, factsStatedIn, verifiedChatFacts, applyFacts, undoFacts, validateFact, cleanSiteData,
  noContactLeft, hoursToWeek, weekToHours, exampleValuesIn, prePublishCheck, siteDataFiles, siteDataChanges,
  SITE_JSON, SITE_FACT_TSX, whatsappNumber, pendingFields, renderSiteTs, missingCopySources,
} from '../src/utils/siteData.js';

// K3 (2026-10-17): llenar los pendientes. La IA a lo más PROPONE un dato del
// chat; el candado lo verifica contra el mensaje y Wyrd escribe site.json.

const base = () => buildSiteData({ name: 'Pan de Casa', tagline: 'Pan de verdad', lang: 'es' });

test('chat: el dato está en el mensaje → se guarda con su valor anterior (para Deshacer)', () => {
  const facts = verifiedChatFacts('mi WhatsApp es 33 1234 5678', { whatsapp: '33 1234 5678' });
  assert.deepEqual(facts, [{ field: 'whatsapp', value: '33 1234 5678' }]);
  const { data, saved } = applyFacts(base(), facts);
  assert.equal(data.whatsapp, '33 1234 5678');
  assert.deepEqual(saved, [{ field: 'whatsapp', value: '33 1234 5678', previous: null, wasNotApplicable: false }]);
});

test('K3-4: "el de siempre" → la IA no puede inventar el número', () => {
  assert.deepEqual(verifiedChatFacts('mi teléfono es el de siempre', { phone: '222 123 4567' }), []);
  assert.deepEqual(verifiedChatFacts('agrega una galería', { email: 'hola@pandecasa.mx', social: { instagram: '@pandecasa' } }), []);
});

test('corrección: "no, es 222 765 4321" sobrescribe; Deshacer vuelve al anterior', () => {
  const first = applyFacts(base(), verifiedChatFacts('mi teléfono es 222 123 4567', { phone: '222 123 4567' }));
  const second = applyFacts(first.data, verifiedChatFacts('no, es 222 765 4321', { phone: '222 765 4321' }));
  assert.equal(second.data.phone, '222 765 4321');
  assert.deepEqual(second.saved, [{ field: 'phone', value: '222 765 4321', previous: '222 123 4567', wasNotApplicable: false }]);
  const undone = undoFacts(second.data, second.saved);
  assert.equal(undone.data.phone, '222 123 4567');
  assert.deepEqual(undone.restored, ['phone']);
});

test('Deshacer no pisa lo que se cambió después; un dato dado quita su "No aplica" y Deshacer lo regresa', () => {
  const na = { ...base(), notApplicable: ['address'] };
  const { data, saved } = applyFacts(na, verifiedChatFacts('estamos en Av. Juárez 120, Monterrey', { street: 'Av. Juárez 120', city: 'Monterrey' }));
  assert.deepEqual(data.notApplicable, []);
  assert.equal(data.address.street, 'Av. Juárez 120');
  const undone = undoFacts(data, saved);
  assert.deepEqual(undone.data.notApplicable, ['address']);
  assert.equal(undone.data.address.street, null);
  const changedLater = { ...data, address: { ...data.address, city: 'Saltillo' } };
  const partial = undoFacts(changedLater, saved);
  assert.deepEqual(partial.skipped, ['city']);
  assert.equal(partial.data.address.city, 'Saltillo');
});

test('lo que ya estaba guardado igual no cuenta como guardado', () => {
  const once = applyFacts(base(), [{ field: 'phone', value: '222 123 4567' }]);
  assert.deepEqual(applyFacts(once.data, [{ field: 'phone', value: '222 123 4567' }]).saved, []);
});

test('horario: horas del mensaje sí; días que el mensaje no nombra, no (no se inventan)', () => {
  const sinDias = factsStatedIn('abrimos de 9 a 6', { hours: [{ days: 'Lunes a viernes', open: '9:00', close: '18:00' }] });
  assert.deepEqual(sinDias.hours, [{ days: '', open: '9:00', close: '18:00' }]);
  const conDias = factsStatedIn('de lunes a viernes de 9 a 6', { hours: [{ days: 'Lunes a viernes', open: '9:00', close: '18:00' }] });
  assert.equal(conDias.hours[0].days, 'Lunes a viernes');
  const horaInventada = factsStatedIn('abrimos a las 9', { hours: [{ days: '', open: '9:00', close: '21:00' }] });
  assert.equal(horaInventada.hours, null);
});

test('validación simple del formulario', () => {
  assert.equal(validateFact('phone', '222 123 4567'), null);
  assert.equal(validateFact('phone', '+52 (33) 1234-5678'), null);
  assert.equal(validateFact('phone', '12345'), 'phone');
  assert.equal(validateFact('phone', 'llámame'), 'phone');
  assert.equal(validateFact('phone', ''), null); // vacío = pendiente
  assert.equal(validateFact('email', 'hola@pandecasa.mx'), null);
  assert.equal(validateFact('email', 'hola@pandecasa'), 'email');
  assert.equal(validateFact('social', '@pandecasa'), null);
  assert.equal(validateFact('social', 'https://instagram.com/pandecasa'), null);
  assert.equal(validateFact('social', 'pan de casa'), 'social');
});

test('"No aplica": el nombre no se puede marcar; todo el contacto "No aplica" → aviso', () => {
  const clean = cleanSiteData({ ...base(), notApplicable: ['name', 'phone', 'phone', 'inventado'] });
  assert.deepEqual(clean.notApplicable, ['phone']);
  assert.equal(noContactLeft(clean), false);
  const nada = cleanSiteData({ ...base(), notApplicable: ['phone', 'whatsapp', 'email', 'address', 'social'] });
  assert.equal(noContactLeft(nada), true);
  assert.equal(noContactLeft({ ...nada, notApplicable: ['phone', 'whatsapp', 'email', 'address'] }), false);
});

test('K3-2: lo que cambió, para la consola del formulario', () => {
  const before = base();
  const after = cleanSiteData({ ...before, phone: ' 222 123 4567 ', notApplicable: ['address', 'hours'] });
  assert.equal(after.phone, '222 123 4567');
  assert.deepEqual(siteDataChanges(before, after), { filled: ['phone'], notApplicable: ['address', 'hours'] });
});

test('horario por días: "Mismo horario de lunes a viernes" se guarda en un solo renglón', () => {
  const week = hoursToWeek(null);
  for (let i = 0; i < 5; i++) week[i] = { closed: false, open: '09:00', close: '18:00' };
  week[5] = { closed: false, open: '10:00', close: '14:00' };
  assert.deepEqual(weekToHours(week, 'es'), [
    { days: 'Lunes a viernes', open: '9:00', close: '18:00' },
    { days: 'Sábado', open: '10:00', close: '14:00' },
  ]);
  assert.deepEqual(weekToHours(week, 'en')[0], { days: 'Monday to Friday', open: '9:00', close: '18:00' });
  // Ida y vuelta: lo guardado se vuelve a leer igual en el formulario.
  assert.deepEqual(hoursToWeek(weekToHours(week, 'es')), week.map((d) => (d.closed ? { closed: true, open: '09:00', close: '18:00' } : d)));
  assert.equal(weekToHours(hoursToWeek(null), 'es'), null);
  // Un horario que no se entiende (texto libre del brief) no se adivina.
  assert.equal(hoursToWeek([{ days: 'Temporada alta', open: '9:00', close: '18:00' }]), null);
  assert.equal(hoursToWeek([{ days: 'Lun–Vie', open: '9 am', close: '6 pm' }])[4].close, '18:00');
});

test('K3-6: proyecto viejo con datos de ejemplo → aviso con los valores encontrados', () => {
  const files = new Map([
    ['src/components/Footer.tsx', '<a href="tel:+15550000000">+1 (555) 000-0000</a> <a href="mailto:hello@example.com">hello@example.com</a>'],
    ['src/components/ui/input.tsx', '// 555-1234 en un componente de la plantilla no cuenta'],
    ['src/styles.css', 'color: #555555;'],
  ]);
  assert.deepEqual(exampleValuesIn(files), ['+15550000000', 'hello@example.com']);
  assert.deepEqual(prePublishCheck(files), { kind: 'examples', samples: ['+15550000000', 'hello@example.com'] });
  assert.equal(prePublishCheck(new Map([['src/App.tsx', 'const total = 5551234567890; const color = "#555";']])), null);
});

test('K3-5: con site.json, el aviso de Publicar lista los pendientes; sin pendientes, nada', () => {
  const files = siteDataFiles(base());
  const check = prePublishCheck(files);
  assert.equal(check.kind, 'pending');
  assert.deepEqual(check.fields, ['phone', 'whatsapp', 'email', 'address', 'hours', 'social', 'logo']);
  const full = cleanSiteData({
    ...base(), phone: '222 123 4567', whatsapp: '222 123 4567', email: 'hola@pandecasa.mx',
    address: { street: 'Av. Juárez 120', city: 'Monterrey', country: 'México' },
    hours: [{ days: 'Lunes a viernes', open: '9:00', close: '18:00' }],
    social: { instagram: '@pandecasa' }, notApplicable: ['logo'],
  });
  assert.equal(prePublishCheck(siteDataFiles(full)), null);
  const sinContacto = cleanSiteData({ ...full, notApplicable: ['phone', 'whatsapp', 'email', 'address', 'social', 'logo'] });
  assert.deepEqual(prePublishCheck(siteDataFiles(sinContacto)), { kind: 'pending', fields: [], noContact: true, claims: [], productPhotos: 0 });
  assert.ok(files.has(SITE_JSON));
});

// --- 2026-10-17 (Samuel): horario sin días, copia teléfono → WhatsApp, enlace con país

test('enlace de WhatsApp: código de país desde la dirección, al generar (el número se guarda como se escribió)', () => {
  assert.equal(whatsappNumber('222 123 4567', 'México'), '522221234567');
  assert.equal(whatsappNumber('222 123 4567', 'Mexico'), '522221234567');
  assert.equal(whatsappNumber('52 222 123 4567', 'México'), '522221234567');
  assert.equal(whatsappNumber('+52 1 222 123 4567', null), '5212221234567'); // con "+": tal cual
  assert.equal(whatsappNumber('222 123 4567', null), null); // sin país → sin enlace
  assert.equal(whatsappNumber('222 123 4567', 'Narnia'), null);
  assert.equal(whatsappNumber('612 345 678', 'España'), '34612345678');
  const data = { ...base(), whatsapp: '222 123 4567' };
  assert.ok(pendingFields(data).includes('country'));
  assert.ok(pendingFields({ ...data, address: { street: null, city: null, country: 'Narnia' } }).includes('waCode'));
  assert.match(renderSiteTs(data), /whatsapp: null as string \| null,\n\};/);
  const withCountry = { ...data, address: { street: null, city: null, country: 'México' } };
  assert.ok(!pendingFields(withCountry).some((f) => f === 'country' || f === 'waCode'));
  assert.match(renderSiteTs(withCountry), /whatsapp: "https:\/\/wa\.me\/522221234567" as string \| null/);
  assert.match(renderSiteTs(withCountry), /whatsapp: "222 123 4567" as string \| null/); // se muestra como lo escribió
  assert.ok(!pendingFields({ ...data, notApplicable: ['whatsapp'] }).includes('country'));
});

test('SiteFact: WhatsApp sin enlace → texto sin enlace; botón pendiente "Falta tu país…"; horario sin días → [Qué días abres]', () => {
  assert.match(SITE_FACT_TSX, /noLinkReason=\{s\.whatsapp && !siteLinks\.whatsapp \? \(s\.address\.country \? 'waCode' : 'country'\) : undefined\}/);
  assert.match(SITE_FACT_TSX, /Falta tu país para el enlace de WhatsApp/);
  assert.match(SITE_FACT_TSX, /<Pending field="hoursDays" \/>/);
  assert.match(SITE_FACT_TSX, /"hoursDays":"\[Qué días abres\]"/);
  assert.doesNotMatch(SITE_FACT_TSX, /wa\.me\/' \+/); // el enlace ya no se arma aquí
});

test('horario sin días: la hora se guarda, los días quedan pendientes ("qué días abres")', () => {
  const facts = verifiedChatFacts('abrimos de 9 a 6', { hours: [{ days: 'Lunes a sábado', open: '9:00', close: '18:00' }] });
  const { data } = applyFacts(base(), facts);
  assert.deepEqual(data.hours, [{ days: '', open: '9:00', close: '18:00' }]);
  const pending = pendingFields(data);
  assert.ok(pending.includes('hoursDays') && !pending.includes('hours'));
  assert.ok(!pendingFields({ ...data, notApplicable: ['hours'] }).includes('hoursDays'));
  // En el formulario: las horas puestas y todos los días cerrados; sin días abiertos no hay horario.
  const week = hoursToWeek(data.hours);
  assert.ok(week.every((d) => d.closed && d.open === '09:00' && d.close === '18:00'));
  assert.equal(weekToHours(week, 'es'), null);
});

test('K3-8: "también es mi WhatsApp" copia el teléfono guardado (con de dónde salió)', () => {
  const current = { ...base(), phone: '222 123 4567' };
  const facts = verifiedChatFacts('también es mi WhatsApp', { whatsapp: { same_as: 'phone' } }, current);
  assert.deepEqual(facts, [{ field: 'whatsapp', value: '222 123 4567', copiedFrom: 'phone' }]);
  const { saved } = applyFacts(current, facts);
  assert.deepEqual(saved, [{ field: 'whatsapp', value: '222 123 4567', previous: null, wasNotApplicable: false, copiedFrom: 'phone' }]);
});

test('K3-8b/8c: sin teléfono guardado no copia (y lo dice); sin nombrar el campo, sin "también/mismo" o con otro número, no copia', () => {
  const copy = { whatsapp: { same_as: 'phone' } };
  assert.deepEqual(verifiedChatFacts('también es mi WhatsApp', copy, base()), []);
  assert.deepEqual(missingCopySources('también es mi WhatsApp', copy, base()), ['phone']);
  const current = { ...base(), phone: '222 123 4567' };
  assert.deepEqual(verifiedChatFacts('mi WhatsApp es otro', copy, current), []);
  assert.deepEqual(verifiedChatFacts('también es el mismo', copy, current), []); // no nombra WhatsApp
  assert.deepEqual(verifiedChatFacts('también es mi WhatsApp: 33 1234 5678', copy, current), []); // trae su número: camino normal
  assert.deepEqual(verifiedChatFacts('también es mi WhatsApp', { whatsapp: { same_as: 'email' } }, current), []); // par no permitido
});
