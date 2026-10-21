import { test } from 'node:test';
import assert from 'node:assert/strict';
import { functionsInSql, evaluatePublicFunctions, anonInsertTablesInSql, fixFunctionSearchPath } from '../src/utils/publicFunctionGuard.js';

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
  assert.match(sql, /unique \(email\)/);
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
