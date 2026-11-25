import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  functionsInSql, evaluatePublicFunctions, anonInsertTablesInSql, fixFunctionSearchPath, removeFunctionsFromSql, guardFunctionsInMigration,
} from '../src/utils/publicFunctionGuard.js';
import { evaluateAdminTables, fixAdminTables } from '../src/utils/rlsPolicyGuard.js';
import { newDb, applyModules, addUser, asUser, asAnon, count, changed, rejected } from './pgHarness.js';

// 2026-10-21 — los casos de los guards contra un Postgres real: no sólo que el texto se vea bien, sino que la seguridad
// que diseñamos FUNCIONA (with check fijado, función pública con on conflict do nothing, lo que el guard deja o quita).

// --- el ataque es real, y el guard lo quita -------------------------------------------------------------------------

const EVIL = `create or replace function public.hazme_admin(_email text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if length(_email) < 3 then raise exception 'x'; end if;
  insert into public.user_roles (user_id, role) select id, 'admin' from auth.users where email = _email;
end;
$$;
grant execute on function public.hazme_admin(text) to anon;`;
const TABLES = "create table public.notas (id uuid primary key default gen_random_uuid(), texto text);\n";

test('función que escribe user_roles: SIN el guard, un visitante se hace admin; con el guard (reparación que no sirve → respaldo A) no queda nada', async () => {
  const hole = await newDb();
  await applyModules(hole);
  const eve = await addUser(hole, 'eve@x.com', []);
  await hole.exec(EVIL);
  await asAnon(hole, async () => { await hole.query("select public.hazme_admin('eve@x.com')"); });
  assert.deepEqual((await hole.query('select role from public.user_roles where user_id = $1', [eve])).rows, [{ role: 'admin' }], 'el ataque funciona sin el guard');

  const evaluate = (sql) => evaluatePublicFunctions(functionsInSql(sql, 'm.sql'), { grantsSql: sql });
  assert.deepEqual(evaluate(EVIL).map((f) => f.kind), ['fn-forbidden-write']);
  const r = await guardFunctionsInMigration(TABLES + EVIL, { evaluate, repair: async (s) => s });
  assert.equal(r.outcome, 'fallback');

  const db = await newDb();
  await applyModules(db);
  const eve2 = await addUser(db, 'eve@x.com', []);
  await db.exec(r.sql); // la migración que SÍ llega a la base: se aplica sin error
  assert.equal(await count(db, 'public.notas'), 0, 'lo demás de la migración quedó');
  await asAnon(db, async () => {
    assert.equal(await rejected(db, "select public.hazme_admin('eve@x.com')"), true, 'la función ya no existe');
  });
  assert.equal(await count(db, 'public.user_roles where user_id = \'' + eve2 + '\''), 0);
});

test('tabla del panel de admin: la política abierta que la IA escribió sale y entra la de sólo-admin; el SQL corregido se aplica y cierra de verdad', async () => {
  const MIG = `create table public.clientes (id uuid primary key default gen_random_uuid(), nombre text);
alter table public.clientes enable row level security;
create policy "todos ven" on public.clientes for select to authenticated using (true);`;
  const PATH = 'supabase/migrations/20261021000000_clientes.sql';
  const files = new Map([['src/pages/admin/Clientes.tsx', "await supabase.from('clientes').select('*');"]]);
  const { findings } = evaluateAdminTables([{ path: PATH, sql: MIG }], files, { hasRole: true });
  const fixed = fixAdminTables(MIG, findings);

  const hole = await newDb();
  await applyModules(hole);
  await hole.exec(MIG);
  await hole.query("insert into public.clientes (nombre) values ('Ana')");
  const cliente = await addUser(hole, 'c@x.com', ['cliente']);
  await asUser(hole, cliente, async () => assert.equal(await count(hole, 'public.clientes'), 1, 'sin el guard cualquier cliente lee la tabla del panel'));

  const db = await newDb();
  await applyModules(db);
  await db.exec(fixed);
  await db.query("insert into public.clientes (nombre) values ('Ana')");
  const admin = await addUser(db, 'a@x.com', ['admin']);
  const otro = await addUser(db, 'o@x.com', ['cliente']);
  await asUser(db, otro, async () => assert.equal(await count(db, 'public.clientes'), 0, 'con el guard, un cliente no ve nada'));
  await asUser(db, admin, async () => {
    assert.equal(await count(db, 'public.clientes'), 1);
    assert.equal(await changed(db, "update public.clientes set nombre = 'Ana M.'"), 1, 'y el admin sigue pudiendo todo');
  });
});
