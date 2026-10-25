// Postgres REAL (PGlite, WebAssembly) para probar el SQL que Wyrd escribe (2026-10-21).
//
// Las pruebas de texto demostraron que no alcanzan para SQL: en un solo día un Postgres real encontró un error de sintaxis
// en el módulo de cuentas y una plantilla de políticas que dejaba a la clienta sin filas. Aquí se imita lo mínimo de
// Supabase (esquema auth, auth.uid(), los roles anon / authenticated / service_role y sus permisos por defecto) y se
// comprueba QUIÉN VE QUÉ FILAS de verdad.
import { PGlite } from '@electric-sql/pglite';
import { MODULES } from '../src/services/modules/catalog.js';

const STUB = `
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz);
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
-- Supabase da permisos por defecto sobre lo que se crea en public: la seguridad la ponen las políticas (RLS).
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

/** Una base nueva con lo mínimo de Supabase. */
export async function newDb() {
  const db = new PGlite();
  await db.exec(STUB);
  return db;
}

/** Aplica el SQL de TODOS los módulos del catálogo, en orden (hoy cuentas; la tienda cuando llegue). */
export async function applyModules(db) {
  for (const m of MODULES) for (const s of m.sql) await db.exec(s.content);
}

export async function addUser(db, email, roles = []) {
  const id = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
  for (const role of roles) await db.query('insert into public.user_roles (user_id, role) values ($1, $2)', [id, role]);
  return id;
}

/** Ejecuta `fn` como un usuario con sesión (rol authenticated, auth.uid() = id). */
export async function asUser(db, id, fn) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${id}', false);`);
  try { return await fn(); } finally { await db.exec('reset role'); }
}

/** Ejecuta `fn` como un visitante sin sesión (rol anon). */
export async function asAnon(db, fn) {
  await db.exec("set role anon; select set_config('request.jwt.claim.sub', '', false);");
  try { return await fn(); } finally { await db.exec('reset role'); }
}

export const count = async (db, table) => (await db.query(`select count(*)::int n from ${table}`)).rows[0].n;

/** Filas que una sentencia cambió (insert/update/delete); lanza si RLS o un permiso la rechaza. */
export const changed = async (db, sql, params) => (await db.query(sql, params)).affectedRows ?? 0;

/** ¿La sentencia se rechaza? (RLS: "violates row-level security"; permisos: "permission denied") */
export async function rejected(db, sql, params) {
  try { await db.query(sql, params); return false; } catch { return true; }
}
