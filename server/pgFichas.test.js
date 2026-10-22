import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadActivePatterns } from './patternSync.js';
import { policiesFor } from '../src/utils/roleSpec.js';
import { tableSchemas } from '../src/utils/publicFormGuard.js';
import { newDb, applyModules, addUser, asUser, asAnon, count } from './pgHarness.js';

// 2026-10-22 — Bloque B del diseño «Formularios, cuentas y preparación para correos»: la ficha del cliente.
// Se usa la función REAL de la receta (no una copia) y las políticas que Wyrd genera para el panel de cliente.
const recipes = new Map((await loadActivePatterns()).map((p) => [p.id, p]));
const RECIPE_SQL = recipes.get('nebu-public-form-function').codeContext.split('// src/components')[0].replace(/^-- MIGRATION[^\n]*\n/, '');

async function world() {
  const db = await newDb();
  await applyModules(db);
  await db.exec(RECIPE_SQL);
  const schemas = tableSchemas([['supabase/migrations/20261022000000_recipe.sql', RECIPE_SQL]]);
  const spec = { rol: 'cliente', nombre: 'Cliente', tablas: { reservas: ['leer_propias'] } };
  await db.exec(policiesFor(spec, schemas).map((p) => p.sql).join('\n'));
  return db;
}
const reservar = (db, nombre, email) => db.query(
  "select public.crear_reserva($1, $2, '', 'Pilates', '2026-12-01', '10:00', '') as id", [nombre, email]);
const fichas = async (db) => (await db.query('select email, user_id is not null as con_cuenta from public.clientes order by con_cuenta, email')).rows;

test('dos reservas sin cuenta con el mismo correo (mayúsculas y espacios) → una sola ficha sin cuenta', async () => {
  const db = await world();
  await asAnon(db, async () => { await reservar(db, 'Ana', 'ana@x.com'); await reservar(db, 'Ana', ' ANA@x.com'); });
  assert.deepEqual(await fichas(db), [{ email: 'ana@x.com', con_cuenta: false }]);
  assert.equal(await count(db, 'public.reservas'), 2);
});

test('la clienta que se registra sola NO ve reservas anteriores; con sesión reserva a SU ficha; un atacante con su correo no entra a su ficha', async () => {
  const db = await world();
  await asAnon(db, async () => { await reservar(db, 'Ana', 'ana@x.com'); await reservar(db, 'Ana', 'ana@x.com'); });
  const ana = await addUser(db, 'ana@x.com', ['cliente']);
  await asUser(db, ana, async () => assert.equal(await count(db, 'public.reservas'), 0, 'panel vacío: nadie la ligó'));

  await asUser(db, ana, async () => { await reservar(db, 'Ana', 'ana@x.com'); });
  assert.deepEqual(await fichas(db), [{ email: 'ana@x.com', con_cuenta: false }, { email: 'ana@x.com', con_cuenta: true }],
    'con sesión se crea la ficha de la cuenta; NO se pega a la ficha sin cuenta por coincidir el correo');
  await asUser(db, ana, async () => assert.equal(await count(db, 'public.reservas'), 1, 'sólo ve la suya'));
  await asUser(db, ana, async () => { await reservar(db, 'Ana', 'otro@x.com'); });
  assert.equal((await fichas(db)).length, 2, 'con sesión siempre es SU ficha, aunque escriba otro correo');

  // el atacante (sin sesión) escribe el correo de Ana: cae en la ficha sin cuenta, nunca en la de su cuenta
  await asAnon(db, async () => { await reservar(db, 'Atacante', 'ANA@x.com'); });
  assert.equal((await fichas(db)).length, 2);
  await asUser(db, ana, async () => assert.equal(await count(db, 'public.reservas'), 2, 'la reserva del atacante no aparece en su panel'));
});

test('Roles enlaza la ficha sin cuenta a la cuenta nueva → la clienta ve todo lo anterior', async () => {
  const db = await world();
  await asAnon(db, async () => { await reservar(db, 'Ana', 'ana@x.com'); await reservar(db, 'Ana', 'ana@x.com'); });
  const ana = await addUser(db, 'ana@x.com', ['cliente']);
  // lo que hace createProjectUser (orphanFichaByEmail + update … where user_id is null)
  await db.query("update public.clientes set user_id = $1 where lower(trim(email)) = 'ana@x.com' and user_id is null", [ana]);
  await asUser(db, ana, async () => assert.equal(await count(db, 'public.reservas'), 2));
  const eva = await addUser(db, 'eva@x.com', ['cliente']);
  await asUser(db, eva, async () => assert.equal(await count(db, 'public.reservas'), 0, 'otra clienta no ve nada'));
});
