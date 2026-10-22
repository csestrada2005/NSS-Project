import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closedListsOfFunctions, closedListsOfTables, findValueMismatches, applyValueFixes, valueMismatchMessage } from '../src/utils/valueContract.js';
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

// 2026-10-22 — el MISMO problema en el camino de una sola tabla (insert directo): la lista cerrada es un `check` de la tabla.
const LISTA = `create table public.lista_espera (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  nivel text not null check (nivel in ('Principiante', 'Intermedio', 'Avanzado'))
);
alter table public.lista_espera enable row level security;
create policy "visitors join" on public.lista_espera for insert to anon with check (length(email) between 3 and 200);`;
const NIVELES = `export const niveles = [
  { id: 'principiante', nombre: 'Principiante', detalle: 'Sin experiencia' },
  { id: 'intermedio', nombre: 'Intermedio', detalle: 'Ya practicas' },
  { id: 'avanzado', nombre: 'Avanzado', detalle: 'Mucha práctica' },
];`;
const formDirect = (insert) => `import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { niveles } from '@/data/niveles';
export function Espera() {
  const [form, setForm] = useState({ email: '', nivel: niveles[0].id });
  async function enviar() {
    ${insert}
  }
  return (
    <form onSubmit={enviar}>
      <input name="email" value={form.email} />
      <select name="nivel" value={form.nivel}>
        {niveles.map((n) => (
          <option key={n.id} value={n.id}>{n.nombre}</option>
        ))}
      </select>
    </form>
  );
}`;
const WF = 'src/components/Espera.tsx';
const waitlist = (insert, extra = {}) => new Map([
  ['supabase/migrations/20261022000000_espera.sql', LISTA], ['src/data/niveles.ts', NIVELES], [WF, formDirect(insert)], ...Object.entries(extra),
]);

test('las listas check de las tablas se leen (create table y alter table add constraint)', () => {
  const lists = closedListsOfTables(new Map([
    ['supabase/migrations/20261022000000_a.sql', LISTA],
    ['supabase/migrations/20261022000001_b.sql', "alter table public.otra add constraint otra_tipo_chk check (tipo in ('x', 'y'));\nalter table public.otra add column nivel text check (nivel in ('a', 'b'));"],
  ]));
  assert.deepEqual(lists.get('lista_espera').get('nivel'), ['Principiante', 'Intermedio', 'Avanzado']);
  assert.deepEqual(lists.get('otra').get('tipo'), ['x', 'y']);
  assert.deepEqual(lists.get('otra').get('nivel'), ['a', 'b']);
  assert.equal(lists.get('lista_espera').has('email'), false);
});

test('insert directo: el formulario manda el id y el check sólo acepta los nombres → se detecta y se arregla sin IA', () => {
  for (const insert of [
    "await supabase.from('lista_espera').insert({ email: form.email, nivel: form.nivel });",
    "const payload = { email: form.email.trim(), nivel: form.nivel };\n    await supabase.from('lista_espera').insert(payload);",
    "await supabase.from('lista_espera').upsert([{ email: form.email, nivel: form.nivel }]);",
  ]) {
    const files = waitlist(insert);
    const [m, ...rest] = findValueMismatches(files);
    assert.equal(rest.length, 0, insert);
    assert.deepEqual([m.via, m.fn, m.param, m.field, m.valueKey, m.fixKey], ['insert', 'lista_espera', 'nivel', 'nivel', 'id', 'nombre']);
    const after = applyValueFixes(files, [m]).get(WF);
    assert.match(after, /<option key=\{n\.id\} value=\{n\.nombre\}>/);
    assert.match(after, /nivel: niveles\[0\]\.nombre/);
    assert.deepEqual(findValueMismatches(new Map([...files, [WF, after]])), []);
  }
});

test('Postgres real, insert directo: con el id el check rechaza; con el nombre (ya arreglado) entra', async () => {
  const db = await newDb();
  await applyModules(db);
  await db.exec(LISTA);
  await asAnon(db, async () => {
    assert.equal(await rejected(db, "insert into public.lista_espera (email, nivel) values ('a@x.com', 'principiante')"), true);
    const files = waitlist("await supabase.from('lista_espera').insert({ email: form.email, nivel: form.nivel });");
    const after = applyValueFixes(files, findValueMismatches(files)).get(WF);
    const sent = /nivel: niveles\[0\]\.(\w+)/.exec(after)[1];
    assert.equal(sent, 'nombre');
    for (const nombre of ['Principiante', 'Intermedio', 'Avanzado']) {
      assert.equal(await rejected(db, 'insert into public.lista_espera (email, nivel) values ($1, $2)', [`${nombre}@x.com`, nombre]), false);
    }
  });
  assert.equal((await db.query('select count(*)::int n from public.lista_espera')).rows[0].n, 3);
});

test('insert directo: lo que coincide, lo que no es una lista cerrada, y lo que no se puede arreglar', () => {
  // ya coincide
  const ok = waitlist("await supabase.from('lista_espera').insert({ email: form.email, nivel: form.nivel });");
  ok.set(WF, ok.get(WF).replace('value={n.id}', 'value={n.nombre}').replace('niveles[0].id', 'niveles[0].nombre'));
  assert.deepEqual(findValueMismatches(ok), []);
  // una columna sin lista cerrada, o una tabla sin check: nada
  const noList = waitlist("await supabase.from('lista_espera').insert({ email: form.email, nivel: form.nivel });");
  noList.set('supabase/migrations/20261022000000_espera.sql', LISTA.replace(/ check \(nivel in \([^)]*\)\)/, ''));
  assert.deepEqual(findValueMismatches(noList), []);
  // otro uso del campo → se reporta
  const used = waitlist("await supabase.from('lista_espera').insert({ email: form.email, nivel: form.nivel });");
  used.set(WF, `${used.get(WF)}\nconst n = niveles.find((x) => x.id === form.nivel);\n`);
  const [u] = findValueMismatches(used);
  assert.equal(u.fixKey, null);
  assert.equal(applyValueFixes(used, [u]).size, 0);
  assert.match(valueMismatchMessage(u), /column "nivel" of table "lista_espera"/);
  // ninguna propiedad coincide
  const none = waitlist("await supabase.from('lista_espera').insert({ email: form.email, nivel: form.nivel });");
  none.set('supabase/migrations/20261022000000_espera.sql', LISTA.replace("'Principiante', 'Intermedio', 'Avanzado'", "'A', 'B', 'C'"));
  assert.equal(findValueMismatches(none)[0].fixKey, null);
});

test('los dos caminos en el MISMO proyecto se detectan cada uno por su lado', () => {
  const files = project();
  for (const [p, c] of waitlist("await supabase.from('lista_espera').insert({ email: form.email, nivel: form.nivel });")) files.set(p, c);
  const found = findValueMismatches(files).map((m) => `${m.via}:${m.fn}`).sort();
  assert.deepEqual(found, ['insert:lista_espera', 'rpc:crear_reserva']);
  const changed = applyValueFixes(files, findValueMismatches(files));
  assert.deepEqual([...changed.keys()].sort(), [WF, FORM].sort());
});
