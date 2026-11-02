import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM Agente analista (2026-11-02): la migración 20240130 contra un Postgres real, encadenada después de la 20240116.
const mig = (n) => readFileSync(new URL(`../supabase/migrations/${n}.sql`, import.meta.url), 'utf8');

const BEFORE = `
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
grant execute on function auth.jwt() to anon, authenticated, service_role;
create table profiles (id uuid primary key references auth.users(id), email text, full_name text, role text, created_at timestamptz not null default now());
alter table profiles enable row level security;
create policy "profiles: own read" on profiles for select using (auth.uid() = id);
create table contacts (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), name text not null, email text, phone text, type text, status text, created_at timestamptz not null default now());
`;

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $3, $4)', [id, email, email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), fin: await u('f@nebustudio.com', 'finanzas'), v1: await u('v@nebustudio.com', 'vendedor'),
    dev: await u('d@nebustudio.com', 'dev'), soc: await u('s@nebustudio.com', 'socio'), c1: await u('c@gmail.com', 'cliente') };
  await db.exec(`begin;\n${mig('20240116000000_crm_core')}\n${mig('20240130000000_crm_analyst')}\ncommit;`);
  const as = (who, fn) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const q = (who, sql, params) => as(who, () => db.query(sql, params));
  // El servidor escribe con la llave de servidor (sin RLS): aquí, la conexión directa.
  const serverReport = (o = {}) => db.query(`insert into crm_analyst_reports (created_by, findings, summary, ai_status, tokens_input, tokens_output, cost_usd) values ($1, $2::jsonb, $3, $4, $5, $6, $7) returning id`,
    [o.by ?? U.admin.id, JSON.stringify(o.findings ?? [{ key: 'k1', title: 'x' }]), o.summary ?? 'ok', o.status ?? 'ok', o.tin ?? 1000, o.tout ?? 500, o.cost ?? 0.0105]);
  return { db, U, q, serverReport };
}

test('A1 el servidor guarda el reporte y SÓLO el admin lo lee', async () => {
  const w = await world();
  await w.serverReport();
  assert.equal((await w.q(w.U.admin, 'select * from crm_analyst_reports')).rows.length, 1);
  for (const who of [w.U.fin, w.U.v1, w.U.dev, w.U.soc, w.U.c1]) assert.equal((await w.q(who, 'select * from crm_analyst_reports')).rows.length, 0, who.email);
});

test('A2 nadie escribe reportes desde el navegador, ni siquiera el admin (los crea el servidor)', async () => {
  const w = await world();
  for (const who of [w.U.admin, w.U.dev, w.U.v1]) {
    await assert.rejects(w.q(who, `insert into crm_analyst_reports (findings, ai_status) values ('[]', 'ok')`), who.email);
  }
  await w.serverReport();
  assert.equal((await w.q(w.U.admin, `update crm_analyst_reports set summary = 'x' returning 1`)).rows.length, 0);
  assert.equal((await w.q(w.U.admin, `delete from crm_analyst_reports returning 1`)).rows.length, 0);
});

test('A3 validaciones del reporte: estado válido, hallazgos como lista, números no negativos', async () => {
  const w = await world();
  await assert.rejects(w.serverReport({ status: 'raro' }));
  await assert.rejects(w.db.query(`insert into crm_analyst_reports (findings, ai_status) values ('{"a":1}', 'ok')`));
  await assert.rejects(w.serverReport({ cost: -1 }));
  await assert.rejects(w.serverReport({ tin: -5 }));
  await w.serverReport({ status: 'failed', summary: null });
});

test('A4 «atendido»: el admin marca y desmarca hallazgos; los demás ni los ven ni los tocan', async () => {
  const w = await world();
  await w.q(w.U.admin, `insert into crm_analyst_dismissed (key) values ('payment_overdue:p1')`);
  assert.deepEqual((await w.q(w.U.admin, 'select key, dismissed_by from crm_analyst_dismissed')).rows.map((r) => [r.key, r.dismissed_by]), [['payment_overdue:p1', w.U.admin.id]]);
  await assert.rejects(w.q(w.U.admin, `insert into crm_analyst_dismissed (key) values ('payment_overdue:p1')`));      // ya estaba
  for (const who of [w.U.fin, w.U.v1, w.U.dev, w.U.c1]) {
    assert.equal((await w.q(who, 'select * from crm_analyst_dismissed')).rows.length, 0, who.email);
    await assert.rejects(w.q(who, `insert into crm_analyst_dismissed (key) values ('x')`), who.email);
    assert.equal((await w.q(who, `delete from crm_analyst_dismissed returning 1`)).rows.length, 0);
  }
  assert.equal((await w.q(w.U.admin, `delete from crm_analyst_dismissed where key = 'payment_overdue:p1' returning 1`)).rows.length, 1);
  await assert.rejects(w.q(w.U.admin, `insert into crm_analyst_dismissed (key) values ('')`));
  await assert.rejects(w.q(w.U.admin, `insert into crm_analyst_dismissed (key) values ($1)`, ['x'.repeat(201)]));
});
