import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, asUser } from './pgHarness.js';

// «Cobros del plan y transferencias» (2026-11-03): la migración 20240139 contra un Postgres real.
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
  '20240139000000_crm_transfers', '20240140000000_crm_invoice'];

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

test('contado: $1,000 -> anticipo 50% hoy y 50% al entregar; una sola vez; el cliente los ve', async () => {
  const { U, q, gid, charges, db } = await world();
  assert.equal((await q(U.c1, 'select public.crm_charges_ensure($1) as n', [gid])).rows[0].n, 2);
  assert.equal((await q(U.c1, 'select public.crm_charges_ensure($1) as n', [gid])).rows[0].n, 0);       // no duplica
  const rows = await charges();
  assert.deepEqual(rows.map((c) => [Number(c.amount), c.status]), [[500, 'pending'], [500, 'pending']]);
  assert.match(rows[0].concept, /Anticipo 50%/);
  assert.match(rows[1].concept, /al entregar/);
  assert.ok(new Date(rows[1].due_date) > new Date(rows[0].due_date));
  assert.equal((await q(U.c1, 'select amount from crm_charges where group_id = $1', [gid])).rows.length, 2);
  const pay = (await db.query('select recipient_profile_id, status from payments where deal_id is not null')).rows;
  assert.ok(pay.every((p) => p.recipient_profile_id === U.c1.id && p.status === 'pending'));
});

test('tres y dos pagos se reparten sin perder centavos; sin forma de pago o sin cliente no se crea nada', async () => {
  let w = await world({ scheme: 'tres', total: 75000 });
  assert.equal((await w.q(w.U.admin, 'select public.crm_charges_ensure($1) as n', [w.gid])).rows[0].n, 3);
  assert.deepEqual((await w.charges()).map((c) => Number(c.amount)), [25000, 25000, 25000]);
  w = await world({ scheme: 'dos', total: 100.01 });
  await w.q(w.U.fin, 'select public.crm_charges_ensure($1)', [w.gid]);
  assert.equal((await w.charges()).reduce((a, c) => a + Number(c.amount), 0).toFixed(2), '100.01');
  w = await world({ scheme: null });
  assert.equal((await w.q(w.U.admin, 'select public.crm_charges_ensure($1) as n', [w.gid])).rows[0].n, 0);
  w = await world({ client: false });
  assert.equal((await w.q(w.U.admin, 'select public.crm_charges_ensure($1) as n', [w.gid])).rows[0].n, 0);
  assert.equal((await w.charges()).length, 0);
});

test('quién puede pedir los cobros: los ajenos no', async () => {
  const { U, q, gid } = await world();
  await forbidden(q(U.c2, 'select public.crm_charges_ensure($1)', [gid]));
  await forbidden(q(U.v2, 'select public.crm_charges_ensure($1)', [gid]));
  assert.equal((await q(U.dev, 'select public.crm_charges_ensure($1) as n', [gid])).rows[0].n, 2);
});

test('transferencia: el cliente sube comprobante (en revisión, sin ruta para él); finanzas confirma y todo queda pagado', async () => {
  const { U, q, gid, charges, db } = await world();
  await q(U.c1, 'select public.crm_charges_ensure($1)', [gid]);
  const [first] = await charges();
  await assert.rejects(q(U.c1, 'select public.crm_proof_add($1, $2, $3)', [first.id, 'otro-proyecto/x.png', 'x.png']), /BAD_PATH/);
  await forbidden(q(U.c2, 'select public.crm_proof_add($1, $2, $3)', [first.id, `${gid}/x.png`, 'x.png']));
  await q(U.c1, 'select public.crm_proof_add($1, $2, $3)', [first.id, `${gid}/1-comprobante.png`, 'comprobante.png']);
  const mine = (await q(U.c1, 'select public.crm_proofs_list($1) as l', [gid])).rows[0].l;
  assert.deepEqual(mine.map((p) => [p.status, p.path ?? null]), [['en_revision', null]]);
  const staff = (await q(U.fin, 'select public.crm_proofs_list($1) as l', [gid])).rows[0].l;
  assert.equal(staff[0].path, `${gid}/1-comprobante.png`);
  assert.equal((await db.query(`select count(*)::int as n from notifications where type = 'proof_uploaded'`)).rows[0].n, 2);   // admin y finanzas
  await forbidden(q(U.c1, 'select public.crm_transfer_confirm($1)', [first.id]));
  await q(U.fin, 'select public.crm_transfer_confirm($1)', [first.id]);
  const done = (await charges()).find((c) => c.id === first.id);
  assert.equal(done.status, 'paid');
  assert.equal(done.method, 'transferencia');
  assert.equal((await db.query('select status from payments where id = $1', [first.payment_id])).rows[0].status, 'paid');
  assert.equal((await q(U.c1, 'select public.crm_proofs_list($1) as l', [gid])).rows[0].l[0].status, 'confirmado');
  await assert.rejects(q(U.c1, 'select public.crm_proof_add($1, $2, $3)', [first.id, `${gid}/2.png`, '2.png']), /ALREADY_PAID/);
});

test('un comprobante rechazado avisa al cliente y el cobro sigue pendiente', async () => {
  const { U, q, gid, charges, db } = await world();
  await q(U.c1, 'select public.crm_charges_ensure($1)', [gid]);
  const [first] = await charges();
  const proof = (await q(U.c1, 'select public.crm_proof_add($1, $2, $3) as id', [first.id, `${gid}/1.png`, '1.png'])).rows[0].id;
  await forbidden(q(U.v1, 'select public.crm_proof_reject($1)', [proof]));
  await q(U.admin, 'select public.crm_proof_reject($1)', [proof]);
  assert.equal((await q(U.c1, 'select public.crm_proofs_list($1) as l', [gid])).rows[0].l[0].status, 'rechazado');
  assert.equal((await charges()).find((c) => c.id === first.id).status, 'pending');
  assert.equal((await db.query(`select count(*)::int as n from notifications where type = 'proof_rejected' and user_id = $1`, [U.c1.id])).rows[0].n, 1);
});

test('pago recibido sin cobro: lo anota finanzas, queda pagado y el cliente lo ve; los demás no pueden', async () => {
  const { U, q, gid, charges } = await world({ scheme: null });
  await forbidden(q(U.v1, 'select public.crm_charge_record_paid($1, 500, $2)', [gid, 'Anticipo']));
  await forbidden(q(U.c1, 'select public.crm_charge_record_paid($1, 500, $2)', [gid, 'Anticipo']));
  await assert.rejects(q(U.fin, 'select public.crm_charge_record_paid($1, 0, $2)', [gid, 'x']), /BAD_INPUT/);
  await q(U.fin, 'select public.crm_charge_record_paid($1, 500, $2)', [gid, 'Anticipo por transferencia']);
  const [c] = await charges();
  assert.deepEqual([Number(c.amount), c.status, c.method], [500, 'paid', 'transferencia']);
  assert.equal((await q(U.c1, 'select status from crm_charges where group_id = $1', [gid])).rows[0].status, 'paid');
  const w = await world({ scheme: null, client: false });
  await assert.rejects(w.q(w.U.fin, 'select public.crm_charge_record_paid($1, 500, $2)', [w.gid, 'x']), /NO_CLIENT/);
});

test('datos bancarios: los ve el cliente y el staff, no el vendedor; sólo admin y finanzas los cambian', async () => {
  const { U, q } = await world();
  await q(U.fin, 'select public.crm_bank_info_set($1, $2, $3, $4, $5, $6)', ['Banco X', 'Titular Y', '123', '456', '789', 'Tu nombre']);
  assert.equal((await q(U.c1, 'select holder from crm_bank_info')).rows[0].holder, 'Titular Y');
  assert.equal((await q(U.admin, 'select clabe from crm_bank_info')).rows[0].clabe, '789');
  assert.equal((await q(U.v1, 'select * from crm_bank_info')).rows.length, 0);
  await forbidden(q(U.c1, 'select public.crm_bank_info_set($1, $2, $3, $4, $5, $6)', ['a', 'b', 'c', 'd', 'e', 'f']));
});

test('requiero factura: los datos fiscales viajan con el comprobante, avisan a admin y finanzas y sólo el staff los ve', async () => {
  const { U, q, gid, charges, db } = await world();
  await q(U.c1, 'select public.crm_charges_ensure($1)', [gid]);
  const [first, second] = await charges();
  const inv = { rfc: ' xaxx010101000 ', razon_social: 'Luna SA', cp: '06600', regimen: '601', uso_cfdi: 'G03', email: 'Fact@Luna.com' };
  const add = (who, ch, extra) => q(who, 'select public.crm_proof_add($1, $2, $3, $4::jsonb) as id', [ch, `${gid}/${Math.random()}.png`, 'x.png', extra]);
  await assert.rejects(add(U.c1, first.id, JSON.stringify({ ...inv, rfc: 'mal' })), /BAD_INVOICE/);
  await assert.rejects(add(U.c1, first.id, JSON.stringify({ ...inv, cp: '123' })), /BAD_INVOICE/);
  await assert.rejects(add(U.c1, first.id, JSON.stringify({ ...inv, email: 'x' })), /BAD_INVOICE/);
  await forbidden(add(U.c2, first.id, JSON.stringify(inv)));
  assert.equal((await db.query('select count(*)::int as n from crm_transfer_proofs')).rows[0].n, 0);
  await add(U.c1, first.id, JSON.stringify(inv));
  await add(U.c1, second.id, null);
  const adminList = (await q(U.admin, 'select public.crm_proofs_list($1) as l', [gid])).rows[0].l;
  const con = adminList.find((p) => p.charge_id === first.id);
  assert.equal(con.needs_invoice, true);
  assert.deepEqual(con.invoice, { rfc: 'XAXX010101000', razon_social: 'Luna SA', cp: '06600', regimen: '601', uso_cfdi: 'G03', email: 'fact@luna.com' });
  const sin = adminList.find((p) => p.charge_id === second.id);
  assert.equal(sin.needs_invoice, false);
  assert.equal(sin.invoice, null);
  const clientList = (await q(U.c1, 'select public.crm_proofs_list($1) as l', [gid])).rows[0].l;
  assert.equal(clientList.find((p) => p.charge_id === first.id).invoice, null);
  const n = await db.query(`select user_id, body from notifications where type = 'proof_uploaded' and payload->>'charge_id' = $1`, [first.id]);
  assert.deepEqual(n.rows.map((r) => r.user_id).sort(), [U.admin.id, U.fin.id].sort());
  assert.ok(n.rows.every((r) => r.body.endsWith('Requiere factura')));
  const m = await db.query(`select body from notifications where type = 'proof_uploaded' and payload->>'charge_id' = $1`, [second.id]);
  assert.ok(m.rows.every((r) => !r.body.includes('factura')));
});
