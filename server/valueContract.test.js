import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closedListsOfFunctions, findValueMismatches, applyValueFixes, valueMismatchMessage } from '../src/utils/valueContract.js';
import { newDb, applyModules, asAnon, count, rejected } from './pgHarness.js';

// 2026-10-21 — Pilates Brisa, 3.er intento: el formulario mandó `pilates-mat` y la función sólo aceptaba "Pilates Mat".
// Archivos REALES del sitio generado (server/fixtures/pilates/).
const read = (f) => readFileSync(new URL(`./fixtures/pilates/${f}`, import.meta.url), 'utf8');
const FORM = 'src/components/sections/ReservationFormSection.tsx';
const MIG = 'supabase/migrations/20261021104610_create_pilates_reservas.sql';
const project = () => new Map([[FORM, read('ReservationFormSection.tsx')], ['src/data/clases.ts', read('clases.ts')], [MIG, read('20261021104610_create_pilates_reservas.sql')]]);

test('la lista cerrada de la función se lee de la migración real', () => {
  const lists = closedListsOfFunctions(project());
  assert.deepEqual([...lists.get('crear_reserva').get('p_clase')], ['Pilates Reformer', 'Pilates Mat', 'Pilates Prenatal']);
  assert.equal(lists.get('crear_reserva').has('p_nombre'), false, 'sólo las listas cerradas (not in)');
});

test('el formulario REAL manda el id (pilates-mat): se detecta y se sabe qué propiedad sí coincide', () => {
  const [m, ...rest] = findValueMismatches(project());
  assert.equal(rest.length, 0);
  assert.deepEqual([m.fn, m.param, m.field, m.arrayName, m.valueKey, m.fixKey], ['crear_reserva', 'p_clase', 'clase', 'clases', 'id', 'nombre']);
  assert.match(valueMismatchMessage(m), /pilates-mat|clases\[…\]\.id/);
});

test('el arreglo sin IA cambia el value de las opciones y el valor inicial; todo lo demás queda igual', () => {
  const files = project();
  const changed = applyValueFixes(files, findValueMismatches(files));
  assert.deepEqual([...changed.keys()], [FORM]);
  const after = changed.get(FORM);
  const before = files.get(FORM);
  assert.match(after, /<option key=\{c\.id\} value=\{c\.nombre\}>/);
  assert.match(after, /clase: clases\[0\]\.nombre/);
  assert.ok(!/value=\{c\.id\}/.test(after));
  // sólo esas dos líneas cambiaron
  const a = before.split('\n');
  const b = after.split('\n');
  assert.equal(a.length, b.length);
  assert.equal(a.filter((l, i) => l !== b[i]).length, 2);
  // y ya no hay nada que arreglar (idempotente)
  assert.deepEqual(findValueMismatches(new Map([...files, ...changed])), []);
});

test('Postgres real: con el id la función rechaza (el fallo del check); con el nombre que manda el formulario ya arreglado, reserva', async () => {
  const db = await newDb();
  await applyModules(db);
  await db.exec(read('20261021104610_create_pilates_reservas.sql'));
  const reservar = (clase) => db.query("select public.crear_reserva('Ana', 'ana@x.com', '555', $1, '2030-01-01', '10:00', null) as id", [clase]);
  await asAnon(db, async () => {
    assert.equal(await rejected(db, "select public.crear_reserva('Ana', 'ana@x.com', '555', 'pilates-mat', '2030-01-01', '10:00', null)"), true);
    // los valores que ahora manda el formulario: los nombres del dato
    const files = project();
    const changed = applyValueFixes(files, findValueMismatches(files)).get(FORM);
    const initial = /clase: clases\[0\]\.(\w+)/.exec(changed)[1];
    assert.equal(initial, 'nombre');
    for (const nombre of ['Pilates Mat', 'Pilates Reformer', 'Pilates Prenatal']) assert.match((await reservar(nombre)).rows[0].id, /^[0-9a-f-]{36}$/);
  });
  assert.equal(await count(db, 'public.reservas'), 3);
  assert.equal(await count(db, 'public.clientes'), 1, 'una sola clienta');
});

test('lo que ya coincide no se toca; sin propiedad que coincida o con otro uso del campo se REPORTA, no se adivina', () => {
  // ya coincide: el value es el nombre
  const ok = project();
  ok.set(FORM, ok.get(FORM).replace('value={c.id}', 'value={c.nombre}').replace('clases[0].id', 'clases[0].nombre'));
  assert.deepEqual(findValueMismatches(ok), []);
  // la base acepta otros valores que ninguna propiedad del dato tiene
  const other = project();
  other.set(MIG, other.get(MIG).replaceAll("'Pilates Reformer', 'Pilates Mat', 'Pilates Prenatal'", "'A', 'B', 'C'"));
  const [m] = findValueMismatches(other);
  assert.equal(m.fixKey, null);
  assert.match(m.reason, /ninguna propiedad/);
  assert.equal(applyValueFixes(other, [m]).size, 0);
  // el archivo usa el valor del campo en un find()
  const used = project();
  used.set(FORM, `${used.get(FORM)}\nconst elegida = clases.find((c) => c.id === form.clase);\n`);
  const [u] = findValueMismatches(used);
  assert.equal(u.fixKey, null);
  assert.match(u.reason, /find\/filter/);
  assert.equal(applyValueFixes(used, [u]).size, 0);
  // función sin lista cerrada: nada
  const open = project();
  open.set(MIG, open.get(MIG).replace(/if p_clase not in \([^)]*\) then/, 'if length(p_clase) < 1 then'));
  assert.deepEqual(findValueMismatches(open), []);
});
