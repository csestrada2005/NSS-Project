import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { adminPolicyMigration } from '../src/utils/adminPanel.js';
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

async function leadDb() {
  const db = await newDb();
  await applyModules(db);
  await db.exec(LEAD);
  const mig = adminPolicyMigration(new Map([[PATH, LEAD]]), ['contact_messages'], Date.UTC(2026, 9, 23));
  await db.exec(mig.sql);
  await asAnon(db, () => db.query("insert into public.contact_messages (nombre, email, mensaje) values ('Ana', 'ana@x.com', 'Hola')"));
  return { db, mig };
}

test('el admin lee los mensajes y cambia su estado; el visitante envía pero no lee nada', async () => {
  const { db } = await leadDb();
  const admin = await addUser(db, 'dueno@x.com', ['admin']);
  await asUser(db, admin, async () => {
    assert.equal(await count(db, 'public.contact_messages'), 1);
    assert.equal(await changed(db, "update public.contact_messages set estado = 'contactado'"), 1);
    // La lista cerrada sigue mandando: un estado inventado no entra ni para el admin.
    assert.equal(await rejected(db, "update public.contact_messages set estado = 'pagado'"), true);
  });
  await asAnon(db, async () => {
    assert.equal(await count(db, 'public.contact_messages'), 0, 'el visitante no lee');
    assert.equal(await changed(db, "update public.contact_messages set estado = 'cerrado'"), 0, 'ni cambia');
  });
});

test('una cuenta con sesión sin rol admin (también una clienta) no ve los mensajes', async () => {
  const { db } = await leadDb();
  const nobody = await addUser(db, 'x@x.com');
  const clienta = await addUser(db, 'clienta@x.com', ['cliente']);
  for (const id of [nobody, clienta]) {
    await asUser(db, id, async () => {
      assert.equal(await count(db, 'public.contact_messages'), 0);
      assert.equal(await changed(db, "update public.contact_messages set estado = 'cerrado'"), 0);
    });
  }
});

test('la política queda UNA sola vez: aplicar la migración dos veces, o encima de la que escribió la guardia', async () => {
  const { db, mig } = await leadDb();
  await db.exec(mig.sql);
  assert.deepEqual(await policies(db, 'contact_messages'), ['visitante envía', 'wyrd_admin_contact_messages']);

  const guarded = await newDb();
  await applyModules(guarded);
  await guarded.exec(LEAD);
  await guarded.exec(`create policy "wyrd_admin_contact_messages" on public.contact_messages for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));`);
  await guarded.exec(mig.sql);
  assert.deepEqual(await policies(guarded, 'contact_messages'), ['visitante envía', 'wyrd_admin_contact_messages']);
});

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
