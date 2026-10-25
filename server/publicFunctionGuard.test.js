import { test } from 'node:test';
import assert from 'node:assert/strict';
import { functionsInSql, evaluatePublicFunctions, anonInsertTablesInSql, fixFunctionSearchPath, moduleFunctionFingerprints, removeFunctionsFromSql, guardFunctionsInMigration } from '../src/utils/publicFunctionGuard.js';
import { MODULES, isUncatalogedWyrdSql } from '../src/services/modules/catalog.js';

// 2026-10-21 — funciones que un visitante puede ejecutar (receta nebu-public-form-safe, variante función).
const GOOD = `
create or replace function public.crear_reserva(_nombre text, _email text, _fecha date, _hora time)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare _cliente uuid; _id uuid;
begin
  if length(_nombre) not between 1 and 120 or _email !~* '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$' then
    raise exception 'datos inválidos';
  end if;
  insert into public.clientes (nombre, email) values (_nombre, _email)
    on conflict (email) do nothing;
  select id into _cliente from public.clientes where email = _email;
  insert into public.reservas (cliente_id, fecha, hora) values (_cliente, _fecha, _hora) returning id into _id;
  return _id;
end;
$$;
grant execute on function public.crear_reserva(text, text, date, time) to anon;
`;
const kinds = (sql, opts) => evaluatePublicFunctions(functionsInSql(sql, 'm.sql'), { grantsSql: sql, ...opts }).map((f) => f.kind);

test('(a) función bien hecha → sin hallazgos', () => {
  assert.equal(functionsInSql(GOOD).length, 1);
  assert.deepEqual(kinds(GOOD), []);
});

test('(b) sin search_path → grave y arreglable; el arreglo lo deja limpio y es idempotente', () => {
  const bad = GOOD.replace('set search_path = public\n', '');
  const found = evaluatePublicFunctions(functionsInSql(bad));
  assert.deepEqual(found.map((f) => [f.kind, f.fixable]), [['fn-search-path', true]]);
  const fixed = fixFunctionSearchPath(bad, new Set(['crear_reserva']));
  assert.deepEqual(kinds(fixed), []);
  assert.equal(fixFunctionSearchPath(fixed, new Set(['crear_reserva'])), fixed);
});

test('(c) execute armado con texto → grave, no arreglable', () => {
  const bad = GOOD.replace('insert into public.clientes', "execute 'insert into ' || _nombre || ' values (1)'; insert into public.clientes");
  assert.ok(kinds(bad).includes('fn-dynamic-sql'));
  assert.ok(!evaluatePublicFunctions(functionsInSql(bad)).find((f) => f.kind === 'fn-dynamic-sql').fixable);
});

test('(d) grant a anon/public sobre tablas o todas las funciones → grave; grant de la función y de usage, no', () => {
  assert.ok(kinds(`${GOOD}\ngrant select on public.clientes to anon;`).includes('fn-grant-to-anon'));
  assert.ok(kinds(`${GOOD}\ngrant all on all tables in schema public to public;`).includes('fn-grant-to-anon'));
  assert.ok(kinds(`${GOOD}\ngrant execute on all functions in schema public to anon;`).includes('fn-grant-to-anon'));
  assert.deepEqual(kinds(`${GOOD}\ngrant usage on schema public to anon;`), []);
});

test('(e) escribe en user_roles / auth, o update / delete / do update → grave', () => {
  assert.ok(kinds(GOOD.replace('insert into public.clientes', 'insert into public.user_roles (role) values (1); insert into public.clientes')).includes('fn-forbidden-write'));
  assert.ok(kinds(GOOD.replace('insert into public.clientes', "insert into auth.users (email) values (_email); insert into public.clientes")).includes('fn-forbidden-write'));
  assert.ok(kinds(GOOD.replace('do nothing', 'do update set nombre = excluded.nombre')).includes('fn-not-insert-only'));
  assert.ok(kinds(GOOD.replace('select id into', "update public.reservas set hora = _hora; select id into")).includes('fn-not-insert-only'));
  assert.ok(kinds(GOOD.replace('select id into', 'delete from public.reservas; select id into')).includes('fn-not-insert-only'));
});

test('(f) devuelve filas (table / setof / return query / tipo de tabla) → grave; uuid, void, boolean no', () => {
  assert.ok(kinds(GOOD.replace('returns uuid', 'returns table (id uuid)')).includes('fn-returns-rows'));
  assert.ok(kinds(GOOD.replace('returns uuid', 'returns setof public.clientes')).includes('fn-returns-rows'));
  assert.ok(kinds(GOOD.replace('returns uuid', 'returns public.reservas')).includes('fn-returns-rows'));
  assert.deepEqual(kinds(GOOD.replace('returns uuid', 'returns boolean').replace('return _id;', 'return true;')), []);
});

test('(g) sin ninguna validación → grave', () => {
  const noCheck = `create function public.f(_n text) returns void language sql security definer set search_path = public
  as $$ insert into public.clientes (nombre) values (_n) $$;`;
  assert.deepEqual(kinds(noCheck), ['fn-no-validation']);
});

test('(h) tabla destino con política de INSERT abierta a anon → grave', () => {
  const open = anonInsertTablesInSql(`create policy "x" on public.reservas for insert to anon with check (true);
create policy "y" on public.clientes for all to authenticated using (true);`);
  assert.deepEqual([...open], ['reservas']);
  assert.ok(kinds(GOOD, { anonInsertTables: open }).includes('fn-destination-open'));
});

test('(i) funciones atadas a la identidad o de sólo lectura → sin hallazgos', () => {
  const cancel = `create function public.cancelar_pedido(_id uuid) returns void language sql security definer
  as $$ update public.pedidos set estado = 'cancelado' where id = _id and cliente_id = public.cliente_de(auth.uid()) $$;`;
  const hasRole = `create function public.has_role(_u uuid, _r text) returns boolean language sql stable security definer
  as $$ select exists (select 1 from public.user_roles where user_id = _u and role = _r) $$;`;
  assert.deepEqual(kinds(`${cancel}\n${hasRole}`), []);
});

test('función invoker: corre con los permisos del visitante, no se juzga', () => {
  const inv = `create function public.f(_n text) returns void language sql as $$ insert into public.clientes (nombre) values (_n) $$;`;
  assert.deepEqual(kinds(inv), []);
});

test('la receta nebu-public-form-function pasa su propio guard y trae la clave única', async () => {
  const { loadActivePatterns } = await import('./patternSync.js');
  const recipe = (await loadActivePatterns()).find((p) => p.id === 'nebu-public-form-function');
  assert.ok(recipe, 'la receta está en el catálogo activo');
  const sql = recipe.codeContext.split('// src/components')[0];
  const fns = functionsInSql(sql, 'recipe.sql');
  assert.equal(fns.length, 1);
  assert.deepEqual(evaluatePublicFunctions(fns, { anonInsertTables: anonInsertTablesInSql(sql), grantsSql: sql }), []);
  assert.match(sql, /unique \(user_id\)/);
  assert.match(sql, /create unique index \w+ on public\.clientes \(lower\(trim\(email\)\)\) where user_id is null/);
  assert.match(sql, /on conflict \(lower\(trim\(email\)\)\) where user_id is null do nothing/);
  // el navegador llama con los nombres exactos de los parámetros de la función
  const call = recipe.codeContext.split('// src/components')[1];
  for (const p of ['_nombre', '_email', '_telefono', '_clase', '_fecha', '_hora', '_notas']) assert.match(call, new RegExp(`${p}:`));
});

test('chequeo de la base real: funciones que anon puede ejecutar → graves, con la función en "table"', async () => {
  const { evaluateDatabase } = await import('./securityCheck.js');
  const def = (header, body) => `CREATE OR REPLACE FUNCTION public.crear_reserva(_n text)\n RETURNS uuid\n LANGUAGE plpgsql\n SECURITY DEFINER\n${header}AS $function$${body}$function$\n`;
  const ok = "begin if length(_n) < 1 then raise exception 'x'; end if; insert into public.reservas (clase) values (_n); return gen_random_uuid(); end;";
  const report = (d, policies = []) => ({ tables: [], policies, columns: [], functions: [{ name: 'crear_reserva', def: d }] });
  assert.deepEqual(evaluateDatabase(report(def(" SET search_path TO 'public'\n", ok))), []);
  const bad = evaluateDatabase(report(def('', ok)));
  assert.deepEqual(bad.map((f) => [f.severity, f.kind, f.table]), [['grave', 'fn_search_path', 'crear_reserva']]);
  const open = evaluateDatabase(report(def(" SET search_path TO 'public'\n", ok), [{ table: 'reservas', name: 'p', cmd: 'INSERT', roles: '{anon}', qual: null, check: 'true' }]));
  assert.ok(open.some((f) => f.kind === 'fn_destination_open'));
});

// 2026-10-21 — lo que el guard no puede leer, y las funciones de módulos de Wyrd por huella (no por nombre).
const MODULE_FNS = moduleFunctionFingerprints(MODULES.flatMap((m) => m.sql.map((s) => s.content)));
const OFFICIAL_HAS_ROLE = MODULES.flatMap((m) => m.sql.map((s) => s.content)).join('\n');

test('función ilegible (as \'…\', begin atomic) y security definer → grave; invoker ilegible → no', () => {
  const quoted = `create function public.f(_n text) returns void language sql security definer set search_path = public as 'insert into public.clientes (nombre) values ($1)';`;
  const atomic = `create function public.g(_n text) returns void language sql security definer set search_path = public begin atomic insert into public.clientes (nombre) values (_n); end;`;
  const invoker = `create function public.h(_n text) returns void language sql as 'select 1';`;
  assert.deepEqual(kinds(quoted), ['fn-unreadable']);
  assert.deepEqual(kinds(atomic), ['fn-unreadable']);
  assert.deepEqual(kinds(invoker), []);
  // el "as $$" de la función SIGUIENTE no se le atribuye a la ilegible
  assert.deepEqual(kinds(`${quoted}\n${GOOD}`), ['fn-unreadable']);
});

test('has_role oficial pasa; redefinida con otro cuerpo o ilegible → grave (huella, no nombre)', () => {
  assert.ok(MODULE_FNS.has('has_role'), 'el SQL del módulo define has_role');
  const judge = (sql) => evaluatePublicFunctions(functionsInSql(sql, 'x.sql'), { moduleFns: MODULE_FNS }).map((f) => f.kind);
  assert.deepEqual(judge(OFFICIAL_HAS_ROLE), []);
  const evil = `create or replace function public.has_role(_user_id uuid, _role public.app_role) returns boolean language sql stable security definer set search_path = public as $$ select true $$;`;
  assert.deepEqual(judge(evil), ['fn-module-modified']);
  const invokerEvil = `create or replace function public.has_role(_u uuid, _r text) returns boolean language sql as 'select true';`;
  assert.deepEqual(judge(invokerEvil), ['fn-module-modified']);
});

test('migraciones _wyrd_ que no son del catálogo no las escribe la IA; las del catálogo sí son de Wyrd', () => {
  assert.equal(isUncatalogedWyrdSql('supabase/migrations/20261021000000_wyrd_loquesea.sql'), true);
  assert.equal(isUncatalogedWyrdSql('supabase/migrations/20261021000000_crear_reservas.sql'), false);
  const official = MODULES[0].sql[0].path;
  assert.equal(isUncatalogedWyrdSql(official), false);
});

test('respaldo A: se quitan la función y sus grant/revoke, el resto de la migración queda', () => {
  const sql = `create table public.t (id int);\n${GOOD}\ncreate table public.u (id int);`;
  const cleaned = removeFunctionsFromSql(sql, ['crear_reserva']);
  assert.ok(!/crear_reserva/.test(cleaned));
  assert.match(cleaned, /create table public\.t/);
  assert.match(cleaned, /create table public\.u/);
  const atomic = `create table public.t (id int);\ncreate function public.g(_n text) returns void language sql security definer begin atomic insert into public.t values (1); end;\ncreate table public.u (id int);`;
  const c2 = removeFunctionsFromSql(atomic, ['g']);
  assert.ok(!/function/.test(c2) && /public\.u/.test(c2));
  // sin esa función no hay nada que quitar
  assert.equal(removeFunctionsFromSql(sql, ['otra']), sql);
});

test('base real: has_role oficial (como lo devuelve pg_get_functiondef) pasa; con otro cuerpo → grave', async () => {
  const { evaluateDatabase, SECURITY_REPORT_SQL } = await import('./securityCheck.js');
  const [official] = functionsInSql(OFFICIAL_HAS_ROLE).filter((f) => f.name === 'has_role');
  const live = (body) => `CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)\n RETURNS boolean\n LANGUAGE sql\n STABLE SECURITY DEFINER\n SET search_path TO 'public'\nAS $function$${body}$function$\n`;
  const report = (def) => ({ tables: [], policies: [], columns: [], functions: [{ name: 'has_role', def }] });
  assert.deepEqual(evaluateDatabase(report(live(official.body))), []);
  assert.deepEqual(evaluateDatabase(report(live('select true'))).map((f) => [f.severity, f.kind, f.table]), [['grave', 'fn_module_modified', 'has_role']]);
  assert.match(SECURITY_REPORT_SQL, /p\.proname in \('has_role', 'wyrd_assign_cliente_on_confirm'\)/); // las del módulo se leen aunque no sean definer/anon

  // 2.1.0: el disparador que da «cliente» al confirmar el correo también tiene huella: si la IA lo redefine (p. ej. para dar admin), es grave.
  const [trig] = functionsInSql(OFFICIAL_HAS_ROLE).filter((f) => f.name === 'wyrd_assign_cliente_on_confirm');
  const liveTrig = (body) => `CREATE OR REPLACE FUNCTION public.wyrd_assign_cliente_on_confirm()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$${body}$function$
`;
  const rep = (def) => ({ tables: [], policies: [], columns: [], functions: [{ name: 'wyrd_assign_cliente_on_confirm', def }] });
  assert.deepEqual(evaluateDatabase(rep(liveTrig(trig.body))), []);
  assert.deepEqual(evaluateDatabase(rep(liveTrig(trig.body.replace("'cliente'", "'admin'")))).map((f) => [f.severity, f.kind, f.table]), [['grave', 'fn_module_modified', 'wyrd_assign_cliente_on_confirm']]);
});

// 2026-10-21 — lo grave nunca llega a la base: recorrido completo sobre la migración propuesta.
const TABLES = 'create table public.clientes (id uuid primary key, email text unique);\ncreate table public.reservas (id uuid primary key);\n';
const evaluate = (sql) => evaluatePublicFunctions(functionsInSql(sql, 'm.sql'), { moduleFns: MODULE_FNS, grantsSql: sql });
const run = (sql, repair) => {
  const calls = [];
  const deps = { evaluate, repair: async (s, f) => { calls.push(f.map((x) => x.kind)); return repair(s, f); } };
  return guardFunctionsInMigration(sql, deps).then((r) => ({ ...r, calls }));
};
const DYNAMIC = GOOD.replace('insert into public.clientes', "execute 'select ' || _nombre; insert into public.clientes");

test('guard completo: limpia → no se llama a la IA; sin search_path → se arregla sola, sin IA', async () => {
  const clean = await run(TABLES + GOOD, async () => assert.fail('no debe reparar'));
  assert.equal(clean.outcome, 'clean');
  const noPath = await run(TABLES + GOOD.replace('set search_path = public\n', ''), async () => assert.fail('no debe reparar'));
  assert.equal(noPath.outcome, 'fixed');
  assert.deepEqual(evaluate(noPath.sql), []);
  assert.equal(noPath.calls.length, 0);
});

test('guard completo: grave → UNA reparación → limpio = "repaired"', async () => {
  const r = await run(TABLES + DYNAMIC, async () => TABLES + GOOD);
  assert.equal(r.outcome, 'repaired');
  assert.deepEqual(r.calls, [['fn-dynamic-sql']]);
  assert.deepEqual(evaluate(r.sql), []);
});

test('guard completo: la reparación no sirve (o no responde) → respaldo A: función y grant fuera, tablas quedan', async () => {
  for (const repair of [async () => null, async (s) => s]) {
    const r = await run(TABLES + DYNAMIC, repair);
    assert.equal(r.outcome, 'fallback');
    assert.equal(r.calls.length, 1); // una sola reparación, nunca más
    assert.ok(!/crear_reserva/.test(r.sql));
    assert.match(r.sql, /create table public\.clientes/);
    assert.match(r.sql, /create table public\.reservas/);
    assert.deepEqual(evaluate(r.sql), []);
    assert.deepEqual(r.removed, ['crear_reserva']);
  }
});

test('guard completo: has_role redefinida en la migración de la IA se quita sin IA', async () => {
  const evil = `create or replace function public.has_role(_user_id uuid, _role public.app_role) returns boolean language sql stable security definer set search_path = public as $$ select true $$;`;
  const r = await run(`${TABLES}${evil}`, async () => assert.fail('no debe reparar'));
  assert.equal(r.outcome, 'fixed');
  assert.ok(!/has_role/.test(r.sql));
  const official = await run(`${TABLES}${OFFICIAL_HAS_ROLE}`, async () => assert.fail('no debe reparar'));
  assert.equal(official.outcome, 'clean');
});

test('guard completo: un grant de tabla a anon sigue grave tras reparar → se quita el grant', async () => {
  const r = await run(`${TABLES}${GOOD}\ngrant select on public.clientes to anon;`, async (s) => s);
  assert.equal(r.outcome, 'fallback');
  assert.ok(!/grant select/i.test(r.sql));
});
