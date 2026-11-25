import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDb, applyModules, addUser, asUser, asAnon, count, changed, rejected } from './pgHarness.js';

// 2026-10-23 — panel de admin automático: la política que genera Wyrd, contra un Postgres real (quién ve y cambia qué).
const LEAD = `create table public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  nombre text not null,
  email text not null,
  mensaje text not null,
  estado text not null default 'nuevo' check (estado in ('nuevo', 'contactado', 'cerrado'))
);
alter table public.contact_messages enable row level security;
create policy "visitante envía" on public.contact_messages for insert to anon with check (estado = 'nuevo');
`;
const PATH = 'supabase/migrations/20261023100000_contacto.sql';
const policies = async (db, table) => (await db.query(`select policyname from pg_policies where tablename = '${table}' order by 1`)).rows.map((r) => r.policyname);

test('reservas de Pilates (SQL real): el admin ve cada reserva con el nombre y correo de su ficha', async () => {
  const db = await newDb();
  await applyModules(db);
  await db.exec(readFileSync(new URL('./fixtures/pilates/20261021104610_create_pilates_reservas.sql', import.meta.url), 'utf8'));
  await asAnon(db, () => db.query("select public.crear_reserva('Ana', 'Ana@X.com', '555', 'Pilates Reformer', '2026-11-02', '09:00')"));
  const admin = await addUser(db, 'dueno@x.com', ['admin']);
  await asUser(db, admin, async () => {
    // Lo que pide useAdminTable con la ficha: reservas + clientes por cliente_id.
    const rows = (await db.query('select r.clase, r.estado, c.nombre, c.email from public.reservas r join public.clientes c on c.id = r.cliente_id')).rows;
    assert.deepEqual(rows, [{ clase: 'Pilates Reformer', estado: 'pendiente', nombre: 'Ana', email: 'ana@x.com' }]);
    assert.equal(await changed(db, "update public.reservas set estado = 'confirmada'"), 1);
  });
});
