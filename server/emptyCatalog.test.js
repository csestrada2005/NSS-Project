import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyCatalogTables } from '../src/utils/emptyCatalog.js';

// 2026-10-25 — bloque 3a: tabla que una página pública lee y que nadie llena → aviso. General: sin nombres fijos.
const FORM = "const { data } = await supabase\n  .from('clases')\n  .select('id, nombre');";
const MIG = 'supabase/migrations/20261025_a.sql';
const SQL = 'create table public.clases (id uuid primary key, nombre text);\ncreate table public.reservas (id uuid primary key);';
const base = (sql, extra = []) => new Map([['src/components/ReservaForm.tsx', FORM], [MIG, sql], ...extra]);

test('lee una página pública, la crea una migración, nadie inserta → vacía', () => {
  assert.deepEqual(emptyCatalogTables(base(SQL)), ['clases']);
});

test('si una migración inserta filas (seed), no se avisa; tampoco con «insert into» dentro de una función', () => {
  assert.deepEqual(emptyCatalogTables(base(SQL + "\ninsert into public.clases (id, nombre) values ('1', 'Mat');")), []);
  assert.deepEqual(emptyCatalogTables(base('create table public.reuniones (id int);\ncreate function f() returns void as $$ begin insert into reuniones values (1); end $$ language plpgsql;',
    [['src/pages/Citas.tsx', "supabase.from('reuniones').select('*')"]]).set('src/components/ReservaForm.tsx', '')), []);
});

test('otra tabla cualquiera funciona igual (reuniones, pedidos…)', () => {
  const files = new Map([['src/pages/Citas.tsx', "supabase.from('tipos_de_reunion').select('*')"], [MIG, 'create table if not exists public.tipos_de_reunion (id int);']]);
  assert.deepEqual(emptyCatalogTables(files), ['tipos_de_reunion']);
});

test('las páginas de admin y de cliente, los módulos y las pruebas no cuentan; escribir (insert) tampoco es leer', () => {
  const files = base(SQL, [
    ['src/pages/admin/Reservas.tsx', "supabase.from('reservas').select('*')"],
    ['src/pages/cliente/MisReservas.tsx', "supabase.from('reservas').select('*')"],
    ['src/modules/x/y.ts', "supabase.from('reservas').select('*')"],
    ['src/components/Enviar.tsx', "supabase.from('reservas').insert({})"],
  ]);
  assert.deepEqual(emptyCatalogTables(files), ['clases']);
});

test('una tabla que ninguna migración crea no se avisa (no se sabe si está llena)', () => {
  assert.deepEqual(emptyCatalogTables(new Map([['src/pages/A.tsx', "supabase.from('externa').select('*')"], [MIG, SQL]])), []);
});
