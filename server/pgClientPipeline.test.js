import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deriveClientSpec, clientRoleMigration, isWyrdRolesMigration } from '../src/utils/roleSpec.js';
import { tableSchemas } from '../src/utils/publicFormGuard.js';
import { removeOwnRowPolicies, functionDefsOf, evaluateClientTables } from '../src/utils/rlsPolicyGuard.js';
import { reorderMigrations } from '../src/utils/migrationOrder.js';
import { newDb, applyModules, addUser, asUser, asAnon, count, changed, rejected } from './pgHarness.js';

// 2026-10-21 — el panel de cliente de punta a punta, con la migración REAL de Pilates Brisa que Postgres rechazó:
// Wyrd descarta la política de la IA, genera las suyas, reordena lo demás, y una clienta ve SÓLO sus reservas.
const AI = readFileSync(new URL('./fixtures/pilatesBrisaAiMigration.sql', import.meta.url), 'utf8');
const AI_PATH = 'supabase/migrations/20261021072437_create_pilates_brisa.sql';
const PAGE = ['src/pages/cliente/MisReservas.tsx', "await supabase.from('reservas').select('*');"];

/** Lo mismo que hace el orquestador (withClientRoles → reordenamiento), sobre los archivos del proyecto. */
function pipeline(files) {
  const merged = new Map(files);
  const schemas = tableSchemas([...merged].filter(([p]) => /^supabase\/migrations\//.test(p)));
  const derived = deriveClientSpec(merged, schemas);
  const covered = new Set(Object.keys(derived?.spec.tablas ?? {}));
  const removedAll = [];
  for (const [p, sql] of [...merged]) {
    if (!/^supabase\/migrations\//.test(p)) continue;
    const r = removeOwnRowPolicies(sql, covered, schemas, functionDefsOf(merged, []));
    removedAll.push(...r.removed);
    merged.set(p, r.sql);
  }
  const gen = clientRoleMigration(merged, schemas);
  if (gen) merged.set(gen.path, gen.sql);
  const migs = [...merged].filter(([p]) => /^supabase\/migrations\//.test(p) && !isWyrdRolesMigration(p)).sort(([a], [b]) => a.localeCompare(b)).map(([path, sql]) => ({ path, sql }));
  const ordered = reorderMigrations(migs).migrations;
  return { ordered, gen, derived, removed: removedAll, merged };
}

test('Pilates Brisa REAL: sin política de la IA, con las de Wyrd y en orden → se aplica, y cada clienta ve SÓLO sus reservas', async () => {
  const out = pipeline(new Map([[AI_PATH, AI], PAGE]));
  assert.deepEqual(out.removed.map((r) => r.policy), ['cliente reads own reservas'], 'la política de la IA se descarta');
  assert.deepEqual(Object.keys(out.derived.spec.tablas), ['reservas']);
  assert.ok(out.gen.path > AI_PATH && /_wyrd_roles_cliente\.sql$/.test(out.gen.path), 'el sello es posterior a todo');
  assert.deepEqual(out.gen.policies.sort(), ['wyrd_cliente_clientes_leer_propias', 'wyrd_cliente_reservas_leer_propias']);

  const db = await newDb();
  await applyModules(db);
  for (const m of out.ordered) await db.exec(`begin;\n${m.sql}\ncommit;`);
  await db.exec(out.gen.sql);
  await db.exec(out.gen.sql); // idempotente

  // El formulario público (la función de la IA) crea dos clientas con sus reservas
  await asAnon(db, async () => {
    for (const [n, e] of [['Ana', 'ana@x.com'], ['Bob', 'bob@x.com'], ['Ana', 'ana@x.com']]) {
      await db.query("select public.crear_reserva($1, $2, '', 'Mat', '2026-12-01', '10:00', null)", [n, e]);
    }
  });
  assert.equal(await count(db, 'public.clientes'), 2);
  assert.equal(await count(db, 'public.reservas'), 3);
  // Ana y Bob inician sesión: su cuenta se liga a su ficha de clienta
  const ana = await addUser(db, 'ana@x.com', ['cliente']);
  const bob = await addUser(db, 'bob@x.com', ['cliente']);
  await db.query("update public.clientes set user_id = $1 where email = 'ana@x.com'", [ana]);
  await db.query("update public.clientes set user_id = $1 where email = 'bob@x.com'", [bob]);
  await asUser(db, ana, async () => {
    assert.equal(await count(db, 'public.reservas'), 2, 'Ana ve sus dos reservas');
    assert.equal(await count(db, 'public.clientes'), 1, 'y su ficha, no la de Bob');
    assert.equal(await changed(db, "update public.reservas set estado = 'confirmada'"), 0, 'no puede confirmarse sola');
    assert.equal(await rejected(db, "insert into public.reservas (cliente_id, clase, fecha, hora) values (gen_random_uuid(), 'x', '2026-12-01', '10')"), true);
  });
  await asUser(db, bob, async () => assert.equal(await count(db, 'public.reservas'), 1, 'Bob ve la suya'));
  const admin = await addUser(db, 'dueña@x.com', ['admin']);
  await asUser(db, admin, async () => assert.equal(await count(db, 'public.reservas'), 3, 'la dueña ve todas'));
});

test('sin esta canalización el fallo de Pilates Brisa se repite (la prueba de que el arreglo es el arreglo)', async () => {
  const db = await newDb();
  await applyModules(db);
  let error = null;
  try { await db.exec(`begin;\n${AI}\ncommit;`); } catch (e) { error = e.message; }
  assert.match(error, /cliente_de\(uuid\) does not exist/);
});

test('el guard del panel de cliente ya no ve nada raro en lo que queda', () => {
  const out = pipeline(new Map([[AI_PATH, AI], PAGE]));
  const files = new Map([...out.merged]);
  const findings = evaluateClientTables(out.ordered, files, { hasRole: true }).findings;
  assert.deepEqual(findings, [], 'ni aviso falso ni política abierta');
});

test('deriveClientSpec: lee leer_propias de lo que leen las páginas; sin cadena se PREGUNTA; escribir se REPORTA y no se concede', () => {
  const sql = `create table public.clientes (id uuid primary key, user_id uuid references auth.users(id));
create table public.reservas (id uuid primary key, cliente_id uuid references public.clientes(id));
create table public.sin_dueno (id uuid primary key, nota text);
create table public.pagos (id uuid primary key, user_id uuid references auth.users(id));
create table public.solo_admin (id uuid primary key, user_id uuid references auth.users(id));`;
  const schemas = tableSchemas([['supabase/migrations/20261021000000_x.sql', sql]]);
  const files = new Map([
    ['src/pages/cliente/A.tsx', "await supabase.from('reservas').select('*'); await supabase.from('sin_dueno').select('*'); await supabase.from('roles').select('*');"],
    ['src/components/cliente/B.tsx', "await supabase.from('pagos').insert({ monto: 1 }); await supabase.from('reservas').select('id');"],
    ['src/pages/admin/C.tsx', "await supabase.from('solo_admin').select('*');"],
    ['src/pages/Publica.tsx', "await supabase.from('clientes').select('*');"],
  ]);
  const d = deriveClientSpec(files, schemas);
  assert.deepEqual(d.spec.tablas, { pagos: ['leer_propias'], reservas: ['leer_propias'] }, 'sólo leer_propias; roles y las del admin/públicas no');
  assert.deepEqual(d.ask, ['sin_dueno']);
  assert.deepEqual(d.writes, ['pagos']);
  assert.equal(deriveClientSpec(new Map([['src/pages/Publica.tsx', "await supabase.from('clientes').select('*');"]]), schemas), null);
});

test('clientRoleMigration: sólo las políticas que faltan; si ya están todas no genera nada; el sello va después de todo', () => {
  const sql = `create table public.clientes (id uuid primary key, user_id uuid references auth.users(id));
create table public.reservas (id uuid primary key, cliente_id uuid references public.clientes(id));`;
  const path = 'supabase/migrations/20261021000000_x.sql';
  const files = new Map([[path, sql], PAGE, ['supabase/migrations/20270101000000_otra.sql', 'select 1;']]);
  const schemas = tableSchemas([[path, sql]]);
  const first = clientRoleMigration(files, schemas);
  assert.ok(first.path > 'supabase/migrations/20270101000000_otra.sql');
  files.set(first.path, first.sql);
  assert.equal(clientRoleMigration(files, schemas), null, 'ya están todas');
  // una página nueva lee otra tabla: sólo la política nueva
  const sql2 = `${sql}\ncreate table public.notas (id uuid primary key, user_id uuid references auth.users(id));`;
  files.set(path, sql2);
  files.set('src/pages/cliente/Notas.tsx', "await supabase.from('notas').select('*');");
  const second = clientRoleMigration(files, tableSchemas([[path, sql2]]));
  assert.deepEqual(second.policies, ['wyrd_cliente_notas_leer_propias']);
  assert.ok(second.path > first.path);
});

// 2026-10-21 (primer check): el archivo de Wyrd salió con sello 20240601000001 y la migración de la IA se renombró a 20261021…:
// el de Wyrd quedó ANTES de las tablas que usa. Ahora su sello va después de todo, también de lo que asigna el renombrado.
import { resolveMigrationTargets } from '../src/utils/migrationPath.js';
test('el sello de la migración de Wyrd queda DESPUÉS de la de la IA aunque el renombrado la mande al presente', async () => {
  const STALE = 'supabase/migrations/20240601000000_create_pilates_brisa.sql'; // la fecha que escribió la IA
  const out = pipeline(new Map([[STALE, AI], PAGE]));
  const now = Date.parse('2026-10-21T08:27:57Z');
  assert.ok(out.gen.path.split('/').pop() > '20261021083000', 'posterior a todo lo que el renombrado puede asignar');
  // el renombrado real: sólo la de la IA se mueve (las de Wyrd no se renombran)
  const renames = resolveMigrationTargets([STALE, out.gen.path], new Map(), now, { normalizeDir: true });
  assert.equal(renames.get(STALE), 'supabase/migrations/20261021082757_create_pilates_brisa.sql');
  assert.equal(renames.has(out.gen.path), false);
  const finalPaths = [renames.get(STALE), out.gen.path].sort();
  assert.equal(finalPaths[1], out.gen.path, 'Wyrd va última');

  // Aplicado en el orden FINAL de los nombres, todo corre
  const db = await newDb();
  await applyModules(db);
  const byFinal = new Map([[renames.get(STALE), out.ordered.find((m) => m.path === STALE).sql], [out.gen.path, out.gen.sql]]);
  for (const p of finalPaths) await db.exec(`begin;\n${byFinal.get(p)}\ncommit;`);
  assert.equal(await count(db, 'public.reservas'), 0);
});
