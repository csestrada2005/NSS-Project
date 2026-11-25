import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  functionsInSql, evaluatePublicFunctions, anonInsertTablesInSql, fixFunctionSearchPath, removeFunctionsFromSql, guardFunctionsInMigration,
} from '../src/utils/publicFunctionGuard.js';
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
