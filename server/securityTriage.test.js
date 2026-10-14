import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideTriage, triageContextFiles, findingKey, NEVER_IGNORE } from '../src/utils/securityTriage.js';
import * as server from './securityIgnored.js';

// Revisión previa de "Arreglar" (2026-10-14, opción A): las reglas fijas mandan sobre la IA.
const AVISO = { severity: 'aviso', kind: 'public_insert_privileged', table: 'recomendaciones', policy: 'public insert' };
const GRAVE = { severity: 'grave', kind: 'public_write', table: 'catalogo', policy: 'public edits' };
const PII = { severity: 'grave', kind: 'public_pii_read', table: 'clientes', policy: 'read all' };
const findings = [AVISO, GRAVE, PII];

test('navegador y servidor usan la misma llave y la misma lista de "nunca ignorar"', () => {
  for (const f of findings) assert.equal(findingKey(f), server.findingKey(f));
  assert.deepEqual([...NEVER_IGNORE], [...server.NEVER_IGNORE]);
});

test('aviso intencional → se ignora solo; grave intencional → se pregunta; datos personales → se arreglan', () => {
  const reply = JSON.stringify([
    { id: 0, decision: 'intentional', reason: 'Las recomendaciones se revisan a mano antes de publicarse.' },
    { id: 1, decision: 'intentional', reason: 'Tu catálogo se edita desde la tienda pública.' },
    { id: 2, decision: 'intentional', reason: 'Es necesario.' },
  ]);
  const d = decideTriage(`Aquí va: ${reply}`, findings);
  assert.deepEqual(d.ignore.map((x) => x.finding.table), ['recomendaciones']);
  assert.deepEqual(d.ask.map((x) => x.finding.table), ['catalogo']);
  assert.deepEqual(d.fix.map((x) => x.finding.table), ['clientes']);
});

test('sin respuesta legible o sin razón → todo se arregla (como antes)', () => {
  assert.equal(decideTriage('no es json', findings).fix.length, 3);
  assert.equal(decideTriage(JSON.stringify([{ id: 0, decision: 'intentional', reason: '' }]), [AVISO]).fix.length, 1);
});

test('contexto: migraciones, código que usa la tabla y el archivo señalado; nada más', () => {
  const files = new Map([
    ['supabase/migrations/1_init.sql', 'create table recomendaciones ();'],
    ['src/pages/Recomendaciones.tsx', "supabase.from('recomendaciones').insert(x)"],
    ['src/pages/Otra.tsx', "supabase.from('otra')"],
    ['supabase/functions/f/index.ts', 'Deno.serve()'],
  ]);
  const picked = triageContextFiles([AVISO, { severity: 'aviso', kind: 'edge_no_caller_check', path: 'supabase/functions/f/index.ts' }], files);
  assert.deepEqual(picked.map((f) => f.path), ['supabase/migrations/1_init.sql', 'src/pages/Recomendaciones.tsx', 'supabase/functions/f/index.ts']);
});
