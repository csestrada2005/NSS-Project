import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planNeedsDatabase } from '../src/utils/planDatabase.js';

// La base se crea sola sólo si el plan escribe una migración o una función.

test('migración o función del servidor → necesita base', () => {
  assert.equal(planNeedsDatabase([{ file_path: 'supabase/migrations/20240101000000_x.sql', action: 'create' }]), true);
  assert.equal(planNeedsDatabase([{ file_path: 'supabase/functions/contact-submit/index.ts', action: 'create' }]), true);
  assert.equal(planNeedsDatabase([{ file_path: './supabase/functions/x/index.ts', action: 'modify' }]), true);
});

test('sólo pantallas, o sólo borrar una función → no necesita base', () => {
  assert.equal(planNeedsDatabase([{ file_path: 'src/pages/Index.tsx', action: 'modify' }]), false);
  assert.equal(planNeedsDatabase([{ file_path: 'supabase/functions/x/index.ts', action: 'delete' }]), false);
  assert.equal(planNeedsDatabase([{ file_path: 'src/db/schema.sql', action: 'create' }]), false);
});

test('basura → no', () => {
  assert.equal(planNeedsDatabase(null), false);
  assert.equal(planNeedsDatabase([null, 3, {}]), false);
});
