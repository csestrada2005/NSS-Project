import { test } from 'node:test';
import assert from 'node:assert/strict';
import { functionsInSql, evaluatePublicFunctions, fichaGaps, guardFunctionsInMigration } from '../src/utils/publicFunctionGuard.js';
import { buildSecurityFixPrompt } from '../src/utils/securityFix.js';
import { evaluateRpcContract, liveFunctionSignatures, runSecurityCheck, evaluateDatabase, SECURITY_REPORT_SQL } from './securityCheck.js';
import { newDb, applyModules, addUser, asUser } from './pgHarness.js';

// 2026-10-27 — Pilates 4fa54e70, 6A (A2 + A3). Dos fallos del flujo de reservas con cuenta:
//  1) «Could not find the function public.crear_reserva(p_clase_id, p_fecha_hora)»: la página y la función no coincidían.
//  2) «no se encontró un cliente con esta sesión»: la función exigía una ficha que la clienta recién registrada no tiene.

const TABLES = `
create table public.clientes (id uuid primary key default gen_random_uuid(), user_id uuid unique references auth.users(id), nombre text, email text);
create table public.clases (id uuid primary key default gen_random_uuid(), nombre text);
create table public.reservas (id uuid primary key default gen_random_uuid(), cliente_id uuid not null references public.clientes(id), clase_id uuid not null references public.clases(id), fecha_hora timestamptz not null);
`;
// La función tal como la escribió la IA: busca la ficha de la sesión y FALLA si no existe.
const BAD_FN = `create or replace function public.crear_reserva(p_clase_id uuid, p_fecha_hora timestamptz)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_cliente uuid; v_id uuid;
begin
  select id into v_cliente from public.clientes where user_id = auth.uid();
  if v_cliente is null then
    raise exception 'no se encontró un cliente con esta sesión';
  end if;
  insert into public.reservas (cliente_id, clase_id, fecha_hora) values (v_cliente, p_clase_id, p_fecha_hora) returning id into v_id;
  return v_id;
end; $$;`;
// La misma, como pide la receta: con sesión usa su ficha y la CREA si falta.
const GOOD_FN = BAD_FN.replace(
  "    raise exception 'no se encontró un cliente con esta sesión';",
  "    insert into public.clientes (user_id) values (auth.uid()) on conflict (user_id) do nothing;\n    select id into v_cliente from public.clientes where user_id = auth.uid();",
);

test('fichaGaps: busca la ficha de la sesión y falla si no existe → hallazgo; si la crea (insert), o no la exige, no', () => {
  const body = (sql) => functionsInSql(sql)[0];
  assert.deepEqual(fichaGaps(body(BAD_FN)), ['clientes']);
  assert.deepEqual(fichaGaps(body(GOOD_FN)), []);
  const notFound = BAD_FN.replace('if v_cliente is null then', 'if not found then');
  assert.deepEqual(fichaGaps(body(notFound)), ['clientes']);
  const exists = `create function public.f() returns void language plpgsql as $$ begin
    if not exists (select 1 from public.clientes where user_id = auth.uid()) then raise exception 'sin ficha'; end if; end; $$;`;
  assert.deepEqual(fichaGaps(body(exists)), ['clientes']);
  // buscar por la sesión sin exigir nada (no hay raise) o fallar por otra razón: nada
  const lenient = BAD_FN.replace(/raise exception '[^']*';/, 'return null;');
  assert.deepEqual(fichaGaps(body(lenient)), []);
  assert.deepEqual(fichaGaps({ body: '', unreadable: true }), []);
});

test('es un hallazgo BLANDO: entra al guard (se intenta reparar), pero nunca borra la función aunque la reparación falle', async () => {
  const sql = `${TABLES}\n${BAD_FN}\ngrant execute on function public.crear_reserva(uuid, timestamptz) to authenticated;`;
  const found = evaluatePublicFunctions(functionsInSql(sql));
  assert.deepEqual(found.map((f) => [f.kind, f.fn, f.soft, f.detail]), [['fn-no-ficha', 'crear_reserva', true, 'clientes']]);
  // sin reparación posible: la función SE QUEDA (borrarla rompería las reservas) y se devuelve en `soft`
  const stuck = await guardFunctionsInMigration(sql, { evaluate: (s) => evaluatePublicFunctions(functionsInSql(s)), repair: async () => null });
  assert.equal(stuck.sql, sql);
  assert.deepEqual([stuck.outcome, stuck.removed, stuck.soft], ['repaired', [], ['crear_reserva']]);
  // con una reparación que sí la arregla: limpio, nada pendiente
  const ok = await guardFunctionsInMigration(sql, { evaluate: (s) => evaluatePublicFunctions(functionsInSql(s)), repair: async (s) => s.replace(BAD_FN, () => GOOD_FN) });
  assert.deepEqual([ok.outcome, ok.soft, ok.sql.includes('on conflict (user_id) do nothing')], ['repaired', [], true]);
  // lo grave sigue su camino de siempre (se quita), aunque venga junto con un hallazgo blando
  const bad = `${BAD_FN}\ncreate function public.f2() returns void language plpgsql security definer set search_path = public as $$ begin delete from public.reservas; end; $$;\ngrant execute on function public.f2() to anon;`;
  const both = await guardFunctionsInMigration(bad, { evaluate: (s) => evaluatePublicFunctions(functionsInSql(s)), repair: async () => null });
  assert.equal(both.outcome, 'fallback');
  assert.ok(both.removed.includes('f2') && !both.removed.includes('crear_reserva'));
});

test('Postgres real: la función mala falla con la clienta recién registrada y la buena le crea la ficha; la reparación pedida lleva la instrucción', async () => {
  const db = await newDb();
  await applyModules(db);
  await db.exec(TABLES);
  const clase = (await db.query("insert into public.clases (nombre) values ('Mat') returning id")).rows[0].id;
  const ana = await addUser(db, 'ana@x.com', ['cliente']);
  await db.exec(BAD_FN);
  await asUser(db, ana, async () => {
    await assert.rejects(db.query('select public.crear_reserva($1, now())', [clase]), /no se encontró un cliente/);
  });
  await db.exec(GOOD_FN);
  await asUser(db, ana, async () => {
    const r = await db.query('select public.crear_reserva($1, now()) as id', [clase]);
    assert.ok(r.rows[0].id);
  });
  assert.equal((await db.query('select count(*)::int n from public.clientes where user_id = $1', [ana])).rows[0].n, 1);
  const prompt = buildSecurityFixPrompt([{ kind: 'fn_no_ficha', table: 'crear_reserva', detail: 'clientes' }], (k, p) => `${k}\n${p.list}`);
  assert.match(prompt, /RAISES an exception when it is missing/);
  assert.match(prompt, /on conflict \(user_id\) do nothing/);
});

// --- A3: contra la base REAL ---
const LIVE = (args) => ({ rpc: [{ name: 'crear_reserva', args, def: null }] });
const code = (call) => [{ path: 'src/components/ReservaForm.tsx', content: `await supabase.rpc('crear_reserva', ${call});` }];

test('A3: las firmas de la base real se leen de pg_get_function_arguments (con DEFAULT y sobrecargas)', () => {
  const fns = liveFunctionSignatures([
    { name: 'crear_reserva', args: 'p_clase_id uuid, p_fecha_hora timestamp with time zone, p_notas text DEFAULT NULL::text' },
    { name: 'crear_reserva', args: 'p_nombre text, p_correo text' },
    { name: 'sin_args', args: '' },
  ]);
  const f = fns.get('crear_reserva');
  assert.equal(f.sigs.length, 2);
  assert.deepEqual([...f.sigs[0].required], ['p_clase_id', 'p_fecha_hora']);
  assert.deepEqual([...f.sigs[0].params], ['p_clase_id', 'p_fecha_hora', 'p_notas']);
  assert.deepEqual([...fns.get('sin_args').sigs[0].params], []);
});

test('A3: el caso de Pilates — la página manda menos de lo que la base exige → aviso (no bloquea); coincide o con default → nada', () => {
  const live = LIVE('p_clase_id uuid, p_fecha_hora timestamp with time zone, p_notas text');
  const f = evaluateRpcContract(live, code('{ p_clase_id: id, p_fecha_hora: when }'));
  assert.deepEqual(f.map((x) => [x.severity, x.kind, x.table, x.path]), [['aviso', 'rpc_mismatch', 'crear_reserva', 'src/components/ReservaForm.tsx']]);
  assert.match(f[0].detail, /crear_reserva\(p_clase_id, p_fecha_hora, p_notas\)/);
  assert.deepEqual(evaluateRpcContract(LIVE('p_clase_id uuid, p_fecha_hora timestamp with time zone, p_notas text DEFAULT NULL'), code('{ p_clase_id: id, p_fecha_hora: when }')), []);
  assert.deepEqual(evaluateRpcContract(live, code('{ p_clase_id: id, p_fecha_hora: when, p_notas: n }')), []);
  // un nombre que la base no tiene
  assert.equal(evaluateRpcContract(live, code('{ p_clase: id }'))[0].kind, 'rpc_mismatch');
  // argumentos que no se pueden leer: no se inventa
  assert.deepEqual(evaluateRpcContract(live, code('payload')), []);
});

test('A3: función que la base no tiene → aviso con las que sí; sin la lista de la base no se juzga; tests y no-código se ignoran', () => {
  const f = evaluateRpcContract({ rpc: [{ name: 'otra', args: '' }] }, code('{ x: 1 }'));
  assert.deepEqual(f.map((x) => [x.kind, x.table, x.detail]), [['rpc_missing', 'crear_reserva', 'otra']]);
  assert.deepEqual(evaluateRpcContract({}, code('{ x: 1 }')), []);
  assert.deepEqual(evaluateRpcContract(null, code('{ x: 1 }')), []);
  assert.deepEqual(evaluateRpcContract(LIVE(''), [{ path: 'src/a.test.tsx', content: "supabase.rpc('x', {})" }, { path: 'README.md', content: "supabase.rpc('x', {})" }]), []);
});

test('B8b: también en las páginas de un sitio importado; wyrd/ no', () => {
  const live = { rpc: [{ name: 'otra', args: '' }] };
  const f = evaluateRpcContract(live, [
    { path: 'reservar.html', content: "<script>wyrdDb.rpc('crear_reserva', { x: 1 })</script>" },
    { path: 'wyrd/db.js', content: "wyrdDb.rpc('crear_reserva', { x: 1 })" },
  ]);
  assert.deepEqual(f.map((x) => [x.kind, x.path]), [['rpc_missing', 'reservar.html']]);
});

test('A3 dentro del chequeo completo: sale como aviso, después de lo grave; y la consulta pide las funciones que el navegador puede llamar', () => {
  const report = { tables: [{ name: 'pagos', rls: false }], policies: [], columns: [], functions: [], rpc: [{ name: 'crear_reserva', args: 'p_clase_id uuid, p_fecha_hora timestamptz, p_notas text' }] };
  const out = runSecurityCheck({ report, files: code('{ p_clase_id: id, p_fecha_hora: when }') });
  assert.deepEqual(out.map((f) => [f.severity, f.kind]), [['grave', 'rls_off'], ['aviso', 'rpc_mismatch']]);
  assert.match(SECURITY_REPORT_SQL, /'rpc'/);
  assert.match(SECURITY_REPORT_SQL, /pg_get_function_arguments/);
  assert.match(SECURITY_REPORT_SQL, /has_function_privilege\('authenticated'/);
  assert.match(SECURITY_REPORT_SQL, /prorettype <> 'trigger'::regtype/);
});

test('A3 + ficha en la base real: la función con auth.uid() que no crea la ficha avisa (no bloquea Publicar)', () => {
  const report = { tables: [], policies: [], columns: [], functions: [], rpc: [{ name: 'crear_reserva', args: 'p_clase_id uuid, p_fecha_hora timestamptz', def: BAD_FN }] };
  const f = evaluateDatabase(report);
  assert.deepEqual(f.map((x) => [x.severity, x.kind, x.table, x.detail]), [['aviso', 'fn_no_ficha', 'crear_reserva', 'clientes']]);
  assert.deepEqual(evaluateDatabase({ ...report, rpc: [{ name: 'crear_reserva', args: '', def: GOOD_FN }] }), []);
});
