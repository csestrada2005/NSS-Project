import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reorderMigrations } from '../src/utils/migrationOrder.js';
import { splitSqlStatements } from '../src/utils/roleSpec.js';
import { newDb, applyModules } from './pgHarness.js';

// 2026-10-21 — reordenar dependencias sin IA. Cada caso se prueba en TEXTO (qué se mueve) y en Postgres REAL
// (el original falla, el reordenado se aplica).
const PILATES = readFileSync(new URL('./fixtures/pilatesBrisaAiMigration.sql', import.meta.url), 'utf8');
const P = (n) => `supabase/migrations/2026102107${n}_x.sql`;
const stmts = (sql) => splitSqlStatements(sql).map((s) => s.trim().split('\n').find((l) => l.trim() && !l.trim().startsWith('--')) ?? '');

/** Aplica el lote en orden (cada archivo en una transacción) a una base con los módulos; devuelve el error o null. */
async function apply(migrations) {
  const db = await newDb();
  await applyModules(db);
  try {
    for (const m of migrations) await db.exec(`begin;\n${m.sql}\ncommit;`);
    return { error: null, db };
  } catch (e) {
    return { error: e.message, db };
  }
}

test('Pilates Brisa REAL: la función cliente_de se jala justo antes de la política que la usa; lo demás queda igual', async () => {
  const r = reorderMigrations([{ path: P('01'), sql: PILATES }]);
  assert.deepEqual(r.cycles, []);
  assert.equal(r.moved.length, 1);
  assert.match(r.moved[0].statement, /create or replace function public\.cliente_de/);
  const before = stmts(PILATES);
  const after = stmts(r.migrations[0].sql);
  const withoutFn = (list) => list.filter((l) => !/cliente_de\(_user_id/.test(l));
  assert.deepEqual(withoutFn(after), withoutFn(before), 'el resto conserva su orden');
  assert.ok(after.findIndex((l) => /function public\.cliente_de/.test(l)) < after.findIndex((l) => /create policy "cliente reads own reservas"/.test(l)));
  // y en Postgres real: el original falla, el reordenado se aplica
  assert.match((await apply([{ path: P('01'), sql: PILATES }])).error, /cliente_de\(uuid\) does not exist/);
  assert.equal((await apply(r.migrations)).error, null);
});

test('un lote ya bien ordenado no cambia ni una letra', () => {
  const ok = `create table public.a (id int primary key);
create table public.b (id int primary key, a_id int references public.a(id));
create function public.f() returns int language sql as $$ select 1 $$;
create policy "p" on public.a for select using (public.f() = 1);`;
  const r = reorderMigrations([{ path: P('01'), sql: ok }]);
  assert.equal(r.migrations[0].sql, ok);
  assert.deepEqual(r.moved, []);
});

test('llaves cruzadas: una tabla con llave hacia otra que se crea después → la otra se jala antes', async () => {
  const sql = `create table public.reservas (id int primary key, cliente_id int references public.clientes(id));
create table public.clientes (id int primary key);
create table public.notas (id int primary key);`;
  const r = reorderMigrations([{ path: P('01'), sql }]);
  assert.deepEqual(stmts(r.migrations[0].sql), [
    'create table public.clientes (id int primary key);',
    'create table public.reservas (id int primary key, cliente_id int references public.clientes(id));',
    'create table public.notas (id int primary key);',
  ].map((l) => l.split('\n')[0]));
  assert.equal(r.moved.length, 1);
  assert.match((await apply([{ path: P('01'), sql }])).error, /clientes" does not exist/);
  assert.equal((await apply(r.migrations)).error, null);
});

test('un ciclo real (A necesita B y B necesita A) no se adivina: nada se mueve y se devuelve el ciclo', () => {
  const sql = `create table public.a (id int primary key, b_id int references public.b(id));
create table public.b (id int primary key, a_id int references public.a(id));`;
  const r = reorderMigrations([{ path: P('01'), sql }]);
  assert.ok(r.cycles.length > 0);
  assert.equal(r.migrations[0].sql, sql);
  assert.deepEqual(r.moved, []);
});

test('una función sql que usa una columna agregada en el mismo lote: la columna se jala antes de la función', async () => {
  const sql = `create table public.clientes (id int primary key, nombre text);
create function public.etiqueta(_id int) returns text language sql stable as $$ select apodo from public.clientes where id = _id $$;
alter table public.clientes add column apodo text;
insert into public.clientes (id, nombre, apodo) values (1, 'Ana', 'A');`;
  const r = reorderMigrations([{ path: P('01'), sql }]);
  const after = stmts(r.migrations[0].sql);
  assert.ok(after.findIndex((l) => /alter table public\.clientes add column apodo/.test(l)) < after.findIndex((l) => /function public\.etiqueta/.test(l)));
  assert.match((await apply([{ path: P('01'), sql }])).error, /apodo.*does not exist/);
  const ok = await apply(r.migrations);
  assert.equal(ok.error, null);
  assert.equal((await ok.db.query('select public.etiqueta(1) as e')).rows[0].e, 'A');
});

test('un do $$ … $$ no se mueve (no se puede clasificar), aunque lo que ya estaba ordenado se jale alrededor', async () => {
  const sql = `do $$ begin
  create table if not exists public.por_do (id int primary key);
end $$;
create policy "p" on public.t for select using (public.f() = 1);
create table public.t (id int primary key);
create function public.f() returns int language sql as $$ select 1 $$;`;
  const r = reorderMigrations([{ path: P('01'), sql }]);
  const after = stmts(r.migrations[0].sql);
  assert.match(after[0], /^do \$\$/, 'el do queda primero, donde la IA lo puso');
  assert.equal(after.filter((l) => /^do \$\$/.test(l)).length, 1);
  assert.ok(after.findIndex((l) => /create table public\.t/.test(l)) < after.findIndex((l) => /create policy/.test(l)));
  assert.ok(after.findIndex((l) => /function public\.f/.test(l)) < after.findIndex((l) => /create policy/.test(l)));
  assert.equal((await apply(r.migrations)).error, null);
});

test('si un objeto se borra y se vuelve a crear (o se define dos veces) en el lote, nada que lo involucre se mueve', () => {
  const dropped = `create policy "p" on public.t for select using (public.f() = 1);
create table public.t (id int primary key);
drop function if exists public.f();
create function public.f() returns int language sql as $$ select 1 $$;`;
  assert.equal(reorderMigrations([{ path: P('01'), sql: dropped }]).migrations[0].sql, dropped);
  const twice = `create policy "p" on public.t for select using (public.f() = 1);
create table public.t (id int primary key);
create or replace function public.f() returns int language sql as $$ select 1 $$;
create or replace function public.f() returns int language sql as $$ select 2 $$;`;
  const r = reorderMigrations([{ path: P('01'), sql: twice }]);
  // la función es ambigua: la política no se mueve por ella; la tabla (no ambigua) sí se jala
  assert.ok(!r.moved.some((m) => /function public\.f/.test(m.statement)));
});

test('varias migraciones pendientes = una sola secuencia: la definición que está en otro archivo se mueve a donde hace falta', async () => {
  const a = `create table public.clientes (id int primary key);
create policy "p" on public.clientes for select using (public.es_dueno(id));
`;
  const b = `create function public.es_dueno(_id int) returns boolean language sql as $$ select _id > 0 $$;
create table public.otra (id int primary key);
`;
  const r = reorderMigrations([{ path: P('01'), sql: a }, { path: P('02'), sql: b }]);
  assert.deepEqual(r.moved.map((m) => [m.from, m.to]), [[P('02'), P('01')]]);
  assert.match(r.migrations[0].sql, /function public\.es_dueno[\s\S]*create policy "p"/);
  assert.ok(!/es_dueno/.test(r.migrations[1].sql), 'ya no está en el segundo archivo');
  assert.match(r.migrations[1].sql, /create table public\.otra/);
  assert.match((await apply([{ path: P('01'), sql: a }, { path: P('02'), sql: b }])).error, /es_dueno/);
  assert.equal((await apply(r.migrations)).error, null);
});

test('triggers, índices y grants sobre una función o tabla que viene después también se reordenan', async () => {
  const sql = `grant execute on function public.f() to anon;
create trigger t before insert on public.t for each row execute function public.g();
create index ix on public.t (id);
create table public.t (id int primary key);
create function public.f() returns int language sql as $$ select 1 $$;
create function public.g() returns trigger language plpgsql as $$ begin return new; end $$;`;
  const r = reorderMigrations([{ path: P('01'), sql }]);
  assert.match((await apply([{ path: P('01'), sql }])).error, /does not exist/);
  assert.equal((await apply(r.migrations)).error, null);
});
