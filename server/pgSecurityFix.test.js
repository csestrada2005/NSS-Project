import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newDb, asAnon, changed } from './pgHarness.js';
import { planDbChange, planSecurityFixes, accessOf } from './staticDbChange.js';

// B8c (2026-11-26): los arreglos fijos de Seguridad contra un Postgres real. Mundo: una tabla de catálogo de Wyrd con un
// teléfono (lectura pública = datos personales abiertos) y un permiso escrito a mano que deja a cualquiera editar.
async function world() {
  const db = await newDb();
  const p = planDbChange({ create_tables: [{ name: 'prueba_b8c', access: 'catalog', columns: [{ name: 'nombre', type: 'text' }, { name: 'telefono', type: 'text' }] }] }, []);
  assert.deepEqual(p.errors, []);
  await db.exec(p.sql);
  await db.exec(`create policy prueba_b8c_abierta on public.prueba_b8c for update to anon using (true);
    insert into public.prueba_b8c (nombre, telefono) values ('Ficticio', '000');`);
  return db;
}
const comment = async (db) => (await db.query("select obj_description('public.prueba_b8c'::regclass, 'pg_class') c")).rows[0].c;
const FINDINGS = [
  { severity: 'grave', kind: 'public_pii_read', table: 'prueba_b8c', policy: 'wyrd_public_read', columns: ['telefono'] },
  { severity: 'grave', kind: 'public_write', table: 'prueba_b8c', policy: 'prueba_b8c_abierta', cmd: 'UPDATE' },
];

test('antes: un visitante lee el teléfono y puede editar', async () => {
  const db = await world();
  assert.equal(await asAnon(db, async () => (await db.query('select count(*)::int n from public.prueba_b8c')).rows[0].n), 1);
  assert.equal(await asAnon(db, () => changed(db, "update public.prueba_b8c set nombre = 'x'")), 1);
});

test('quitar los dos permisos señalados: el visitante ya no lee ni edita, y la tabla queda privada sin la marca pública', async () => {
  const db = await world();
  const p = planSecurityFixes({ fixes: [
    { action: 'remove_permission', table: 'prueba_b8c', policy: 'wyrd_public_read' },
    { action: 'remove_permission', table: 'prueba_b8c', policy: 'prueba_b8c_abierta' },
  ] }, FINDINGS);
  assert.deepEqual(p.errors, []);
  await db.exec(p.sql);
  assert.equal(await asAnon(db, async () => (await db.query('select count(*)::int n from public.prueba_b8c')).rows[0].n), 0);
  assert.equal(await asAnon(db, () => changed(db, "update public.prueba_b8c set nombre = 'x'")), 0);
  const c = await comment(db);
  assert.doesNotMatch(c, /wyrd:read=public/);   // si quedara, el barrido de RLS volvería a crear wyrd_public_read
  assert.equal(accessOf({ comment: c, has_read: false }), 'private');
  assert.deepEqual(p.done.map((d) => d.action), ['permission_removed', 'permission_removed']);
});

test('lo que no está señalado ahora (o está ignorado) se rechaza sin SQL', async () => {
  const p = planSecurityFixes({ fixes: [{ action: 'remove_permission', table: 'prueba_equipo', policy: 'wyrd_public_read' }] }, FINDINGS);
  assert.equal(p.sql, '');
  assert.match(p.errors[0], /does not flag that permission now/);
  assert.match(planSecurityFixes({ fixes: [{ action: 'drop_table', table: 'prueba_b8c' }] }, FINDINGS).errors[0], /remove_permission/);
  assert.match(planSecurityFixes({}, FINDINGS).errors[0], /non-empty array/);
});

test('encender la protección de una tabla señalada sin ella', async () => {
  const db = await newDb();
  await db.exec("create table public.suelta (id int); insert into public.suelta values (1);");
  const p = planSecurityFixes({ fixes: [{ action: 'enable_protection', table: 'suelta' }] }, [{ severity: 'grave', kind: 'rls_off', table: 'suelta' }]);
  assert.deepEqual(p.errors, []);
  await db.exec(p.sql);
  assert.equal((await db.query("select relrowsecurity r from pg_class where relname = 'suelta'")).rows[0].r, true);
  assert.equal(await asAnon(db, async () => (await db.query('select count(*)::int n from public.suelta')).rows[0].n), 0);
});
