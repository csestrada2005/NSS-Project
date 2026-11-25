import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tableSchemas } from '../src/utils/publicFormGuard.js';
import { removeOwnRowPolicies, functionDefsOf, evaluateClientTables } from '../src/utils/rlsPolicyGuard.js';
import { newDb, applyModules, addUser, asUser, asAnon, count, changed, rejected } from './pgHarness.js';

// 2026-10-21 — el panel de cliente de punta a punta, con la migración REAL de Pilates Brisa que Postgres rechazó:
// Wyrd descarta la política de la IA, genera las suyas, reordena lo demás, y una clienta ve SÓLO sus reservas.
const AI = readFileSync(new URL('./fixtures/pilatesBrisaAiMigration.sql', import.meta.url), 'utf8');
const AI_PATH = 'supabase/migrations/20261021072437_create_pilates_brisa.sql';
const PAGE = ['src/pages/cliente/MisReservas.tsx', "await supabase.from('reservas').select('*');"];

test('sin esta canalización el fallo de Pilates Brisa se repite (la prueba de que el arreglo es el arreglo)', async () => {
  const db = await newDb();
  await applyModules(db);
  let error = null;
  try { await db.exec(`begin;\n${AI}\ncommit;`); } catch (e) { error = e.message; }
  assert.match(error, /cliente_de\(uuid\) does not exist/);
});

// 2026-10-21 (primer check): el archivo de Wyrd salió con sello 20240601000001 y la migración de la IA se renombró a 20261021…:
// el de Wyrd quedó ANTES de las tablas que usa. Ahora su sello va después de todo, también de lo que asigna el renombrado.
import { resolveMigrationTargets } from '../src/utils/migrationPath.js';
