import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// CRM C4 (2026-11-21): la migración 20240157 contra un Postgres real. Las tablas de antes son versiones mínimas de las reales
// (sólo las columnas que tocan los disparadores y las funciones).
const MIGRATION = readFileSync(new URL('../supabase/migrations/20240157000000_crm_audit_log.sql', import.meta.url), 'utf8');

const BEFORE = `
create table profiles (id uuid primary key references auth.users(id), email text, full_name text, role text);
create function public.crm_role() returns text language sql stable security definer set search_path = public as $$ select role from public.profiles where id = auth.uid() $$;
grant execute on function public.crm_role() to authenticated, service_role;
create table contacts (id uuid primary key default gen_random_uuid(), name text, owner_id uuid, type text default 'lead');
create table deals (id uuid primary key default gen_random_uuid(), user_id uuid not null, title text, value numeric not null, monthly_amount numeric, stage text default 'proposal');
create table deal_stage_history (id uuid primary key default gen_random_uuid(), deal_id uuid not null, from_stage text, to_stage text not null, changed_by uuid, created_at timestamptz not null default now());
create table crm_charges (id uuid primary key default gen_random_uuid(), deal_id uuid, kind text not null default 'unico', period date, concept text not null, amount numeric not null,
  status text not null default 'pending', due_date date, paid_at timestamptz);
create table crm_team_payouts (id uuid primary key default gen_random_uuid(), person_id uuid not null, amount numeric not null, concept text not null, status text not null default 'por_pagar');
`;

async function world() {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $3, $4)', [id, email, email.split('@')[0], role]);
    return { id, email };
  };
  const U = { admin: await u('ada@x.com', 'admin'), v1: await u('vera@x.com', 'vendedor'), v2: await u('vic@x.com', 'vendedor'), f1: await u('fer@x.com', 'finanzas') };
  const lead1 = (await db.query(`insert into contacts (name, owner_id) values ('Taller Ruiz', $1) returning id`, [U.v1.id])).rows[0].id;
  const lead2 = (await db.query(`insert into contacts (name, owner_id) values ('Café Sol', $1) returning id`, [U.v2.id])).rows[0].id;
  const deal1 = (await db.query(`insert into deals (user_id, title, value, monthly_amount) values ($1, 'Sitio Luna', 10000, 500) returning id`, [U.v1.id])).rows[0].id;
  const deal2 = (await db.query(`insert into deals (user_id, title, value) values ($1, 'Sitio Sol', 8000) returning id`, [U.v2.id])).rows[0].id;
  await db.exec(`begin;\n${MIGRATION}\ncommit;`);
  const as = (who, fn) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await fn(); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const rpc = async (who, fn, params = []) => (await as(who, () => db.query(`select public.${fn} as r`, params))).rows[0].r;
  return { db, U, as, rpc, lead1, lead2, deal1, deal2 };
}
const actions = (list) => list.map((e) => e.action);

test('cambiar monto y mensualidad de un deal deja el valor anterior y el nuevo, con quién lo hizo', async () => {
  const w = await world();
  await w.as(w.U.v1, () => w.db.query(`update deals set value = 12000, monthly_amount = 700 where id = $1`, [w.deal1]));
  const rows = (await w.db.query(`select actor_id, action, old_value, new_value from crm_audit_log where deal_id = $1 order by action`, [w.deal1])).rows;
  assert.deepEqual(rows.map((r) => r.action), ['deal_monthly_changed', 'deal_value_changed']);
  assert.deepEqual([rows[0].old_value, rows[0].new_value], [{ monthly_amount: 500 }, { monthly_amount: 700 }]);
  assert.deepEqual([rows[1].old_value, rows[1].new_value], [{ value: 10000 }, { value: 12000 }]);
  assert.equal(rows[0].actor_id, w.U.v1.id);
  await w.db.query(`update deals set title = 'Otro nombre' where id = $1`, [w.deal1]);        // un cambio sin monto no registra nada
  assert.equal((await w.db.query(`select count(*)::int n from crm_audit_log`)).rows[0].n, 2);
});

test('cobros y pagos al equipo: crear, cambiar, pagar y cancelar quedan escritos; sin sesión (Stripe) el actor es el sistema', async () => {
  const w = await world();
  const c = (await w.db.query(`insert into crm_charges (deal_id, concept, amount, due_date) values ($1, 'Anticipo', 5000, '2026-12-01') returning id`, [w.deal1])).rows[0].id;
  await w.db.query(`update crm_charges set amount = 4500 where id = $1`, [c]);
  await w.db.query(`update crm_charges set status = 'paid', paid_at = now() where id = $1`, [c]);
  await w.db.query(`update crm_charges set paid_at = now() where id = $1`, [c]);                 // sin cambio de campos vigilados: nada
  await w.db.query(`delete from crm_charges where id = $1`, [c]);
  const p = (await w.db.query(`insert into crm_team_payouts (person_id, amount, concept) values ($1, 2000, 'Proyecto Luna') returning id`, [w.U.v1.id])).rows[0].id;
  await w.db.query(`update crm_team_payouts set status = 'pagado' where id = $1`, [p]);
  const log = (await w.db.query(`select action, actor_id from crm_audit_log order by created_at, action`)).rows;
  assert.deepEqual(log.map((r) => r.action).sort(), ['charge_cancelled', 'charge_changed', 'charge_created', 'charge_paid', 'payout_created', 'payout_status_changed']);
  assert.ok(log.every((r) => r.actor_id === null));
  const paid = (await w.db.query(`select old_value, new_value from crm_audit_log where action = 'charge_paid'`)).rows[0];
  assert.deepEqual([paid.old_value.status, paid.new_value.status], ['pending', 'paid']);
});

test('nadie edita ni borra un renglón, ni siquiera el admin o el servidor; tampoco vaciar la tabla', async () => {
  const w = await world();
  await w.db.query(`update deals set value = 1 where id = $1`, [w.deal1]);
  const id = (await w.db.query(`select id from crm_audit_log limit 1`)).rows[0].id;
  for (const sql of [`update crm_audit_log set reason = 'x' where id = $1`, `delete from crm_audit_log where id = $1`]) {
    await assert.rejects(() => w.db.query(sql, [id]), /append-only/);                              // como dueño (servidor / SQL)
    for (const who of [w.U.admin, w.U.v1]) await assert.rejects(() => w.as(who, () => w.db.query(sql, [id])));
  }
  await assert.rejects(() => w.db.query('truncate crm_audit_log'), /append-only/);
  assert.equal((await w.db.query('select count(*)::int n from crm_audit_log')).rows[0].n, 1);
});

test('desde el navegador nadie lee la tabla ni escribe renglones ni llama a la función de escritura', async () => {
  const w = await world();
  await w.db.query(`update deals set value = 1 where id = $1`, [w.deal1]);
  for (const who of [w.U.admin, w.U.v1]) {
    await assert.rejects(() => w.as(who, () => w.db.query('select * from crm_audit_log')));
    await assert.rejects(() => w.as(who, () => w.db.query(`insert into crm_audit_log (action, subject_type, subject_id) values ('x', 'lead', gen_random_uuid())`)));
    await assert.rejects(() => w.as(who, () => w.db.query(`select public.crm_audit_add('x', 'lead', gen_random_uuid(), null, null, null, null)`)));
  }
});

test('el vendedor ve el historial de su lead y su deal, no el de otro; el admin ve todo; el dueño anterior ya no', async () => {
  const w = await world();
  // Lo que escribe el servidor al reasignar (llave de servidor = dueño de la tabla en esta prueba).
  await w.db.query(`insert into crm_audit_log (actor_id, action, subject_type, subject_id, lead_id, old_value, new_value, reason) values
    ($1, 'lead_reassigned', 'lead', $2, $2, $3, $4, 'Se fue de vacaciones'),
    ($1, 'lead_reassigned', 'lead', $5, $5, null, null, 'otro lead')`,
  [w.U.admin.id, w.lead1, JSON.stringify({ owner_id: w.U.v2.id }), JSON.stringify({ owner_id: w.U.v1.id }), w.lead2]);
  await w.db.query(`insert into deal_stage_history (deal_id, from_stage, to_stage, changed_by, created_at) values ($1, 'proposal', 'negotiation', $2, now() - interval '1 hour')`, [w.deal1, w.U.v1.id]);
  await w.db.query(`update deals set value = 11000 where id = $1`, [w.deal1]);

  const mine = await w.rpc(w.U.v1, 'crm_audit_for($1, $2)', ['lead', w.lead1]);
  assert.deepEqual([mine.length, mine[0].action, mine[0].reason, mine[0].actor_name], [1, 'lead_reassigned', 'Se fue de vacaciones', 'ada']);
  await assert.rejects(() => w.rpc(w.U.v1, 'crm_audit_for($1, $2)', ['lead', w.lead2]), /FORBIDDEN/);
  await assert.rejects(() => w.rpc(w.U.v1, 'crm_audit_for($1, $2)', ['deal', w.deal2]), /FORBIDDEN/);
  await assert.rejects(() => w.rpc(w.U.f1, 'crm_audit_for($1, $2)', ['lead', w.lead1]), /FORBIDDEN/);
  assert.equal((await w.rpc(w.U.admin, 'crm_audit_for($1, $2)', ['lead', w.lead2])).length, 1);

  const deal = await w.rpc(w.U.v1, 'crm_audit_for($1, $2)', ['deal', w.deal1]);
  assert.deepEqual(actions(deal), ['deal_value_changed', 'stage_changed']);                    // junta etapas y cambios, lo más nuevo primero
  assert.deepEqual(deal[1].new_value, { stage: 'negotiation' });

  // Tras reasignarle el lead a v2, v1 (dueño anterior) deja de verlo.
  await w.db.query(`update contacts set owner_id = $1 where id = $2`, [w.U.v2.id, w.lead1]);
  await assert.rejects(() => w.rpc(w.U.v1, 'crm_audit_for($1, $2)', ['lead', w.lead1]), /FORBIDDEN/);
});

test('vista general: sólo admin; filtra por persona y por fecha', async () => {
  const w = await world();
  await w.db.query(`insert into crm_audit_log (actor_id, action, subject_type, subject_id, lead_id, old_value, new_value, created_at) values
    ($1, 'lead_reassigned', 'lead', $2, $2, $3, $4, '2026-11-10T18:00:00Z'),
    ($5, 'role_granted', 'person', $6, null, $7, $8, '2026-11-20T18:00:00Z')`,
  [w.U.admin.id, w.lead1, JSON.stringify({ owner_id: w.U.v2.id }), JSON.stringify({ owner_id: w.U.v1.id }), w.U.admin.id, w.U.f1.id, JSON.stringify({ role: null }), JSON.stringify({ role: 'finanzas' })]);
  await assert.rejects(() => w.rpc(w.U.v1, 'crm_audit_list()'), /FORBIDDEN/);
  assert.equal((await w.rpc(w.U.admin, 'crm_audit_list()')).length, 2);
  assert.deepEqual(actions(await w.rpc(w.U.admin, 'crm_audit_list($1)', [w.U.v2.id])), ['lead_reassigned']);   // le quitaron el lead
  assert.deepEqual(actions(await w.rpc(w.U.admin, 'crm_audit_list($1)', [w.U.f1.id])), ['role_granted']);      // le dieron el rol
  assert.deepEqual(actions(await w.rpc(w.U.admin, 'crm_audit_list(null, $1::date, $2::date)', ['2026-11-15', '2026-11-30'])), ['role_granted']);
  const row = (await w.rpc(w.U.admin, 'crm_audit_list($1)', [w.U.v2.id]))[0];
  assert.deepEqual([row.subject_label, row.actor_name], ['Taller Ruiz', 'ada']);
});
