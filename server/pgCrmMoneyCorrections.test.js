import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// «Corregir errores», bloque 4 (dinero), 2026-11-05: la migración 20240144 contra un Postgres real.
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
create table notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, type text not null, title text not null, body text, payload jsonb, read boolean not null default false, created_at timestamptz not null default now());
create table payments (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), project_id uuid, recipient_profile_id uuid, deal_id uuid, amount numeric not null, status text not null,
  description text, invoice_number text, due_date date, created_at timestamptz not null default now());
alter table payments enable row level security;
create table forge_projects (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), initial_prompt text, name text not null, created_at timestamptz not null default now());
create table forge_credit_transactions (id uuid primary key default gen_random_uuid(), user_id uuid, project_id uuid, type text not null, amount_credits integer not null default 0, cost_usd numeric, created_at timestamptz not null default now());
alter table forge_credit_transactions enable row level security;
create policy "tx: own" on forge_credit_transactions for select using (auth.uid() = user_id);
create table deals (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), contact_id uuid, client_profile_id uuid,
  title text not null, value numeric not null, stage text not null default 'proposal', probability integer not null default 50,
  status text not null default 'draft', scope_description text, timeline text, created_at timestamptz not null default now());
alter table deals enable row level security;
create policy "Users manage own deals" on deals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
`;
const CHAIN = ['20240116000000_crm_core', '20240117000000_crm_deals', '20240119000000_crm_groups', '20240121000000_crm_project_updates', '20240122000000_crm_client_panel',
  '20240124000000_crm_finance', '20240125000000_crm_finance_projects', '20240126000000_crm_finance_credit_types_fix', '20240131000000_crm_charges', '20240136000000_crm_proposals',
  '20240139000000_crm_transfers', '20240140000000_crm_invoice', '20240137000000_crm_plan', '20240138000000_crm_team_payouts', '20240144000000_crm_money_corrections'];

async function world({ scheme = 'contado', total = 1000, client = true } = {}) {
  const db = await newDb();
  await db.exec(BEFORE);
  const u = async (email, role) => {
    const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
    await db.query('insert into profiles (id, email, full_name, role) values ($1, $2, $2, $3)', [id, email, role]);
    return { id, email };
  };
  const U = { admin: await u('a@nebustudio.com', 'admin'), fin: await u('f@nebustudio.com', 'finanzas'), v1: await u('v1@nebustudio.com', 'vendedor'), v2: await u('v2@nebustudio.com', 'vendedor'),
    dev: await u('d@nebustudio.com', 'dev'), c1: await u('c1@gmail.com', 'cliente'), c2: await u('c2@gmail.com', 'cliente') };
  await db.exec(['begin;', ...CHAIN.map(mig), 'commit;'].join(String.fromCharCode(10)));
  const q = (who, sql, params) => asUser(db, who.id, async () => {
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ role: 'authenticated', email: who.email })}', false)`);
    try { return await db.query(sql, params); } finally { await db.exec(`select set_config('request.jwt.claims', '', false)`); }
  });
  const deal = (await db.query(`insert into deals (user_id, title, value, client_profile_id) values ($1, 'Sitio Luna', 0, $2) returning id`, [U.v1.id, client ? U.c1.id : null])).rows[0].id;
  if (scheme) await db.query(`insert into crm_proposals (deal_id, won_scheme, won_price, won_total) values ($1, $2, 'promo', $3)`, [deal, scheme, total]);
  await db.query(`update deals set stage = 'closed_won', closed_at = now() where id = $1`, [deal]);
  const gid = (await db.query('select id from crm_groups where deal_id = $1', [deal])).rows[0].id;
  await db.query('insert into crm_group_members (group_id, profile_id, added_by) values ($1, $2, $3)', [gid, U.dev.id, U.admin.id]);
  const charges = async () => (await db.query('select * from crm_charges where group_id = $1 order by due_date, amount', [gid])).rows;
  return { db, U, q, gid, charges };
}
const forbidden = (p) => assert.rejects(p, /FORBIDDEN/);
const setup = async () => {
  const w = await world({ scheme: 'tres', total: 3000 });
  await w.q(w.U.admin, 'select public.crm_charges_ensure($1)', [w.gid]);
  const [c1, c2] = await w.charges();
  return { ...w, c1, c2 };
};

test('cobro: finanzas lo edita (se corrige también el pago del cliente); el cliente y los ajenos no', async () => {
  const w = await setup();
  await w.q(w.U.fin, 'select public.crm_charge_update($1, 1200, $2, $3)', [w.c1.id, 'Pago 1 corregido', '2026-12-01']);
  const c = (await w.db.query('select amount, concept, due_date from crm_charges where id = $1', [w.c1.id])).rows[0];
  const p = (await w.db.query('select amount, description, due_date from payments where id = $1', [w.c1.payment_id])).rows[0];
  assert.deepEqual([Number(c.amount), c.concept], [1200, 'Pago 1 corregido']);
  assert.deepEqual([Number(p.amount), p.description], [1200, 'Pago 1 corregido']);
  for (const who of [w.U.c1, w.U.v1, w.U.dev]) await forbidden(w.q(who, 'select public.crm_charge_update($1, 5, $2, null)', [w.c1.id, 'x']));
  await assert.rejects(w.q(w.U.admin, 'select public.crm_charge_update($1, 0, $2, null)', [w.c1.id, 'x']), /BAD_INPUT/);
});

test('cobro: ya pagado o con comprobante en revisión no se edita ni se cancela', async () => {
  const w = await setup();
  const path = `${w.gid}/1-a.png`;
  await w.q(w.U.c1, 'select public.crm_proof_add($1, $2, $3)', [w.c1.id, path, 'a.png']);
  await assert.rejects(w.q(w.U.admin, 'select public.crm_charge_update($1, 10, $2, null)', [w.c1.id, 'x']), /HAS_PROOF/);
  await assert.rejects(w.q(w.U.admin, 'select public.crm_charge_cancel($1)', [w.c1.id]), /HAS_PROOF/);
  await w.q(w.U.admin, 'select public.crm_transfer_confirm($1)', [w.c1.id]);
  await assert.rejects(w.q(w.U.admin, 'select public.crm_charge_update($1, 10, $2, null)', [w.c1.id, 'x']), /ALREADY_PAID/);
  await assert.rejects(w.q(w.U.admin, 'select public.crm_charge_cancel($1)', [w.c1.id]), /ALREADY_PAID/);
});

test('cobro: cancelarlo borra el cobro y su pago, avisa al cliente; el cliente no puede cancelar', async () => {
  const w = await setup();
  await forbidden(w.q(w.U.c1, 'select public.crm_charge_cancel($1)', [w.c2.id]));
  await w.q(w.U.fin, 'select public.crm_charge_cancel($1)', [w.c2.id]);
  assert.equal((await w.db.query('select count(*)::int n from crm_charges where id = $1', [w.c2.id])).rows[0].n, 0);
  assert.equal((await w.db.query('select count(*)::int n from payments where id = $1', [w.c2.payment_id])).rows[0].n, 0);
  assert.equal((await w.db.query(`select count(*)::int n from notifications where type = 'charge_canceled' and user_id = $1`, [w.U.c1.id])).rows[0].n, 1);
  assert.equal((await w.charges()).length, 2);          // los demás cobros siguen
  await w.q(w.U.admin, 'select public.crm_charges_ensure($1)', [w.gid]);
  assert.equal((await w.charges()).length, 2);          // y no se vuelve a crear solo
});

test('pago al equipo: se edita mientras no esté pagado; uno pagado no se edita ni se borra', async () => {
  const { U, q, db } = await world();
  const open = (await q(U.admin, 'select public.crm_team_payout_add($1, 2000, $2, false) as id', [U.dev.id, 'Luna'])).rows[0].id;
  const paid = (await q(U.admin, 'select public.crm_team_payout_add($1, 2000, $2, true) as id', [U.dev.id, 'Sol'])).rows[0].id;
  await q(U.fin, 'select public.crm_team_payout_update($1, 2500, $2)', [open, 'Luna corregido']);
  assert.deepEqual((await db.query('select amount::int a, concept from crm_team_payouts where id = $1', [open])).rows[0], { a: 2500, concept: 'Luna corregido' });
  await forbidden(q(U.dev, 'select public.crm_team_payout_update($1, 9999, $2)', [open, 'x']));
  await assert.rejects(q(U.admin, 'select public.crm_team_payout_update($1, 1, $2)', [paid, 'x']), /ALREADY_PAID/);
  await assert.rejects(q(U.admin, 'select public.crm_team_payout_delete($1)', [paid]), /ALREADY_PAID/);
  await q(U.admin, 'select public.crm_team_payout_delete($1)', [open]);
  assert.equal((await db.query('select count(*)::int n from crm_team_payouts')).rows[0].n, 1);
});

test('plan: el admin edita cualquier registro; el dev sólo sus horas de mejoras', async () => {
  const { U, q, db, gid } = await world();
  const mine = (await q(U.dev, `select public.crm_plan_add_entry($1, 'mejoras', current_date, 2, 'mío') as id`, [gid])).rows[0].id;
  const sess = (await q(U.admin, `select public.crm_plan_add_entry($1, 'capacitacion', current_date, null, 'sesión') as id`, [gid])).rows[0].id;
  await q(U.dev, 'select public.crm_plan_update_entry($1, current_date, 3.5, $2)', [mine, 'mío corregido']);
  assert.deepEqual((await db.query('select hours::float h, note from crm_plan_entries where id = $1', [mine])).rows[0], { h: 3.5, note: 'mío corregido' });
  await forbidden(q(U.dev, 'select public.crm_plan_update_entry($1, current_date, null, $2)', [sess, 'x']));
  await forbidden(q(U.c1, 'select public.crm_plan_update_entry($1, current_date, 1, $2)', [mine, 'x']));
  await q(U.admin, 'select public.crm_plan_update_entry($1, $2, null, $3)', [sess, '2026-11-20', 'sesión movida']);
  const r = (await db.query('select on_date::text d, hours, note from crm_plan_entries where id = $1', [sess])).rows[0];
  assert.deepEqual([r.d, r.hours, r.note], ['2026-11-20', null, 'sesión movida']);
});

test('un pago pagado no se borra ni cambia de monto desde el navegador; uno pendiente sí; el servidor (sin sesión) puede', async () => {
  const w = await setup();
  await w.q(w.U.admin, 'select public.crm_transfer_confirm($1)', [w.c1.id]);
  // Se simula la sesión del navegador (rol «authenticated») sobre la conexión de mantenimiento: así no estorban las políticas de lectura.
  const asBrowser = async (fn) => { await w.db.exec(`select set_config('request.jwt.claims', '{"role":"authenticated"}', false)`); try { return await fn(); } finally { await w.db.exec(`select set_config('request.jwt.claims', '', false)`); } };
  await asBrowser(async () => {
    await assert.rejects(w.db.query('delete from payments where id = $1', [w.c1.payment_id]), /PAID_LOCKED/);
    await assert.rejects(w.db.query('update payments set amount = 1 where id = $1', [w.c1.payment_id]), /PAID_LOCKED/);
    assert.equal((await w.db.query(`update payments set description = 'nota' where id = $1 returning id`, [w.c1.payment_id])).rows.length, 1);   // lo demás sí
    assert.equal((await w.db.query('update payments set amount = 7 where id = $1 returning id', [w.c2.payment_id])).rows.length, 1);               // pendiente: sí
  });
  assert.equal((await w.db.query('delete from payments where id = $1 returning id', [w.c1.payment_id])).rows.length, 1);                            // sin sesión (servidor/mantenimiento)
});
