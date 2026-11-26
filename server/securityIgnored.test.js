import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findingKey, applyIgnored, buildIgnoreEntry, withEntry, withoutKey, NEVER_IGNORE } from './securityIgnored.js';

// "Ignorar" (2026-10-14, opción A): la IA decide, en lo grave decide una persona.
const AVISO = { severity: 'aviso', kind: 'public_insert_privileged', table: 'recomendaciones', policy: 'public insert', columns: ['status'] };
const GRAVE = { severity: 'grave', kind: 'public_write', table: 'productos', policy: 'anyone updates', cmd: 'UPDATE' };
const PII = { severity: 'grave', kind: 'public_pii_read', table: 'clientes', policy: 'read all', columns: ['email'] };

test('la llave es tipo + tabla + política + archivo; otra política es otro hallazgo', () => {
  assert.equal(findingKey(AVISO), 'public_insert_privileged|recomendaciones|public insert||');
  assert.notEqual(findingKey(AVISO), findingKey({ ...AVISO, policy: 'otra' }));
});

test('lo ignorado deja de contar; lo demás sigue', () => {
  const { active, hidden } = applyIgnored([AVISO, GRAVE], [{ key: findingKey(GRAVE) }]);
  assert.deepEqual(active, [AVISO]);
  assert.deepEqual(hidden, [GRAVE]);
});

test('la IA ignora sola un aviso; un grave sólo una persona; datos personales sólo una persona (B8a); llaves nunca', () => {
  const at = new Date('2026-10-14T00:00:00Z');
  const ok = buildIgnoreEntry({ key: findingKey(AVISO), reason: 'Las recomendaciones se moderan a mano.', by: 'ai' }, [AVISO], at);
  assert.equal(ok.entry.by, 'ai');
  assert.equal(ok.entry.at, '2026-10-14T00:00:00.000Z');
  assert.equal(buildIgnoreEntry({ key: findingKey(GRAVE), reason: 'x', by: 'ai' }, [GRAVE]).error, 'grave_needs_user');
  assert.equal(buildIgnoreEntry({ key: findingKey(GRAVE), reason: 'x', by: 'user' }, [GRAVE]).entry.severity, 'grave');
  assert.equal(buildIgnoreEntry({ key: findingKey(PII), reason: 'x', by: 'ai' }, [PII]).error, 'grave_needs_user');
  const pii = buildIgnoreEntry({ key: findingKey(PII), reason: 'La página Equipo muestra los correos.', by: 'user' }, [PII]).entry;
  assert.equal(pii.by, 'user');
  assert.deepEqual(pii.columns, ['email']);   // el título en Ignorados las nombra
  const SECRET = { severity: 'grave', kind: 'client_secret', path: 'index.html', identifier: 'sk_' };
  assert.equal(buildIgnoreEntry({ key: findingKey(SECRET), reason: 'x', by: 'user' }, [SECRET]).error, 'never_ignore');
  assert.deepEqual([...NEVER_IGNORE].sort(), ['client_role_write', 'client_secret', 'rls_off']);
});

test('sólo se ignora un hallazgo que existe ahora, y con motivo', () => {
  assert.equal(buildIgnoreEntry({ key: 'inventado||||', reason: 'x' }, [AVISO]).error, 'not_found');
  assert.equal(buildIgnoreEntry({ key: findingKey(AVISO), reason: '  ' }, [AVISO]).error, 'missing_reason');
});

test('añadir reemplaza la misma llave; quitar la saca', () => {
  const e1 = { key: 'k', reason: 'a' };
  const e2 = { key: 'k', reason: 'b' };
  assert.deepEqual(withEntry([e1], e2), [e2]);
  assert.deepEqual(withoutKey([e1, { key: 'j' }], 'k'), [{ key: 'j' }]);
});
