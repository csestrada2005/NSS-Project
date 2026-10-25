import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planClientPanels } from '../src/utils/clientPanel.js';
import { deriveClientSpec, clientRoleMigration, isWyrdRolesMigration } from '../src/utils/roleSpec.js';
import { tableSchemas } from '../src/utils/publicFormGuard.js';
import { removeOwnRowPolicies, functionDefsOf } from '../src/utils/rlsPolicyGuard.js';
import { reorderMigrations } from '../src/utils/migrationOrder.js';
import { newDb, applyModules, addUser, asUser, asAnon, count, changed, rejected } from './pgHarness.js';

// 2026-10-25 — panel de cliente automático (C1/C2) contra Postgres REAL, con la migración real de Pilates Brisa:
// una clienta ve SÓLO sus reservas, cancela SÓLO las suyas, y nunca recibe UPDATE directo.
const AI = readFileSync(new URL('./fixtures/pilatesBrisaAiMigration.sql', import.meta.url), 'utf8');
const AI_PATH = 'supabase/migrations/20261025072437_create_pilates_brisa.sql';
const MANIFEST = 'src/modules/manifest.json';
const RESERVA_FORM = "await supabase.rpc('crear_reserva', { p_nombre: n, p_email: e, p_telefono: t, p_clase: c, p_fecha: f, p_hora: h });";
const man = JSON.stringify({ version: 1, modules: { accounts: { version: '2.1.0', hash: 'x', sql: 'applied', mode: 'clientes' } }, clientPanels: {} });

async function build() {
  const files = new Map([[MANIFEST, man], ['src/data/site.json', JSON.stringify({ name: 'Brisa', lang: 'es' })], [AI_PATH, AI], ['src/components/ReservaForm.tsx', RESERVA_FORM]]);
  const plan = planClientPanels(files, files, { init: true, now: Date.UTC(2026, 9, 25, 12) });
  const merged = new Map([...files, ...plan.writes]);
  const schemas = tableSchemas([...merged].filter(([p]) => /^supabase\/migrations\//.test(p)));
  const derived = deriveClientSpec(merged, schemas);
  const covered = new Set(Object.keys(derived.spec.tablas));
  merged.set(AI_PATH, removeOwnRowPolicies(AI, covered, schemas, functionDefsOf(merged, [])).sql);
  const gen = clientRoleMigration(merged, schemas, Date.UTC(2026, 9, 25, 12));
  const ordered = reorderMigrations([{ path: AI_PATH, sql: merged.get(AI_PATH) }]).migrations;
  const actions = [...plan.writes].find(([p]) => /cliente_acciones\.sql$/.test(p));
  const db = await newDb();
  await applyModules(db);
  for (const m of ordered) await db.exec(`begin;\n${m.sql}\ncommit;`);
  await db.exec(gen.sql);
  await db.exec(actions[1]);
  return { db, plan, gen, actions, merged };
}

const reservar = (db, nombre, email, fecha) => asAnon(db, () => db.query("select public.crear_reserva($1, $2, '', 'Mat', $3, '10:00', null)", [nombre, email, fecha]));
const estadoDe = async (db, email, fecha) => (await db.query("select r.id, r.estado from public.reservas r join public.clientes c on c.id = r.cliente_id where c.email = $1 and r.fecha = $2", [email, fecha])).rows[0];

test('Pilates REAL: el panel de cliente se aplica, la clienta ve SÓLO lo suyo y cancela SÓLO lo suyo', async () => {
  const { db, gen, actions } = await build();
  assert.ok(gen.policies.includes('wyrd_cliente_reservas_leer_propias'), 'la política sale de forms.ts');
  await db.exec(actions[1]); // idempotente: create or replace + grants repetidos
  await reservar(db, 'Ana', 'ana@x.com', '2099-01-10');
  await reservar(db, 'Ana', 'ana@x.com', '2099-01-11');
  await reservar(db, 'Ana', 'ana@x.com', '2020-01-01');
  await reservar(db, 'Bob', 'bob@x.com', '2099-01-10');
  const ana = await addUser(db, 'ana@x.com', ['cliente']);
  const bob = await addUser(db, 'bob@x.com', ['cliente']);
  const eva = await addUser(db, 'eva@x.com', ['cliente']);
  // Reservaron SIN cuenta: hasta que la cuenta adopta lo guardado con su correo confirmado, no ven nada (check del 2026-10-25).
  await asUser(db, ana, async () => assert.equal(await count(db, 'public.reservas'), 0, 'sin vincular, Ana no ve nada'));
  for (const id of [ana, bob]) await db.query('update auth.users set email_confirmed_at = now() where id = $1', [id]);
  await asUser(db, ana, () => db.query('select public.wyrd_vincular_cuenta()'));
  await asUser(db, bob, () => db.query('select public.wyrd_vincular_cuenta()'));
  await asUser(db, ana, () => db.query('select public.wyrd_vincular_cuenta()')); // llamarla otra vez no cambia nada

  await asUser(db, ana, async () => assert.equal(await count(db, 'public.reservas'), 3, 'Ana ve las suyas'));
  await asUser(db, eva, async () => assert.equal(await count(db, 'public.reservas'), 0, 'Eva, sin reservas, no ve ninguna'));
  await asAnon(db, async () => assert.equal(await count(db, 'public.reservas'), 0, 'sin sesión: 0 filas'));

  const suya = await estadoDe(db, 'ana@x.com', '2099-01-10');
  const ajena = await estadoDe(db, 'bob@x.com', '2099-01-10');
  const pasada = await estadoDe(db, 'ana@x.com', '2020-01-01');

  // C2 — mundo 11: cancela una suya, futura
  await asUser(db, ana, () => db.query('select public.wyrd_cancelar_reservas($1)', [suya.id]));
  assert.equal((await estadoDe(db, 'ana@x.com', '2099-01-10')).estado, 'cancelada');
  // mundo 12: una ajena → error y sin cambios
  await asUser(db, ana, async () => assert.equal(await rejected(db, 'select public.wyrd_cancelar_reservas($1)', [ajena.id]), true));
  assert.equal((await estadoDe(db, 'bob@x.com', '2099-01-10')).estado, 'pendiente', 'la ajena sigue igual');
  // mundo 13: ya cancelada y pasada
  await asUser(db, ana, async () => assert.equal(await rejected(db, 'select public.wyrd_cancelar_reservas($1)', [suya.id]), true, 'ya cancelada'));
  await asUser(db, ana, async () => assert.equal(await rejected(db, 'select public.wyrd_cancelar_reservas($1)', [pasada.id]), true, 'ya pasó'));
  assert.notEqual((await estadoDe(db, 'ana@x.com', '2020-01-01')).estado, 'cancelada');
  // mundo 14: sin sesión, la función ni se ejecuta
  await asAnon(db, async () => assert.equal(await rejected(db, 'select public.wyrd_cancelar_reservas($1)', [ajena.id]), true));
  // la clienta no tiene UPDATE directo
  await asUser(db, ana, async () => {
    const r = await db.query("update public.reservas set estado = 'confirmada' returning id");
    assert.equal(r.rows.length, 0);
    assert.equal(await changed(db, 'delete from public.reservas'), 0, 'ni borrar');
  });
  // la admin ve todo
  const admin = await addUser(db, 'dueña@x.com', ['admin']);
  await asUser(db, admin, async () => assert.equal(await count(db, 'public.reservas'), 4));
});

test('un id que no existe se rechaza igual que uno ajeno (no revela si existe)', async () => {
  const { db } = await build();
  await reservar(db, 'Ana', 'ana@x.com', '2099-01-10');
  const ana = await addUser(db, 'ana@x.com', ['cliente']);
  await db.query("update public.clientes set user_id = $1 where email = 'ana@x.com'", [ana]);
  await asUser(db, ana, async () => {
    const err = await db.query("select public.wyrd_cancelar_reservas('00000000-0000-0000-0000-000000000000')").catch((e) => e);
    assert.match(String(err.message), /No encontramos ese registro/);
    assert.equal(err.code, 'P0002');
  });
});

test('vincular: sólo con correo CONFIRMADO, sólo filas con SU correo, sin quitarle a otra cuenta; anon no puede', async () => {
  const { db } = await build();
  await reservar(db, 'Ana', 'ANA@X.com', '2099-01-10'); // otra escritura del mismo correo
  await reservar(db, 'Bob', 'bob@x.com', '2099-01-10');
  const ana = await addUser(db, 'ana@x.com', ['cliente']);
  const bob = await addUser(db, 'bob@x.com', ['cliente']);
  // sin confirmar: no vincula
  await asUser(db, ana, () => db.query('select public.wyrd_vincular_cuenta()'));
  assert.equal((await db.query('select count(*)::int n from public.clientes where user_id is not null')).rows[0].n, 0, 'sin confirmar no se vincula nada');
  // confirmada: vincula SU ficha (mayúsculas y espacios aparte) y no la de Bob
  await db.query('update auth.users set email_confirmed_at = now() where id = $1', [ana]);
  await asUser(db, ana, () => db.query('select public.wyrd_vincular_cuenta()'));
  assert.equal((await db.query("select user_id from public.clientes where email like 'ana%'")).rows[0].user_id, ana);
  assert.equal((await db.query("select user_id from public.clientes where email = 'bob@x.com'")).rows[0].user_id, null, 'la de Bob sigue sin dueño');
  await asUser(db, bob, async () => assert.equal(await count(db, 'public.reservas'), 0, 'Bob, sin confirmar, no ve las de Ana ni las suyas'));
  // un tercero con otro correo confirmado no se lleva la ficha de Bob
  const eva = await addUser(db, 'eva@x.com', ['cliente']);
  await db.query('update auth.users set email_confirmed_at = now() where id = $1', [eva]);
  await asUser(db, eva, () => db.query('select public.wyrd_vincular_cuenta()'));
  assert.equal((await db.query("select user_id from public.clientes where email = 'bob@x.com'")).rows[0].user_id, null);
  // sin sesión: ni se ejecuta
  await asAnon(db, async () => assert.equal(await rejected(db, 'select public.wyrd_vincular_cuenta()'), true));
});
