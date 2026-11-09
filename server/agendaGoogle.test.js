import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agendaWithGoogle } from '../src/utils/agendaGoogle.js';
import { allowedInfra } from '../src/utils/infraLock.js';

const sheet = (lines) => `# DESIGN\n\n## Ficha del cliente\n\n### Reglas obligatorias\n${lines.map((l) => `- ${l}`).join('\n')}\n\n### Hechos\n- Formulario que capta nombre y correo (cliente)\n`;
const dataClaim = [{ kind: 'data', quote: 'agendar llamadas' }];

test('M1/M2: agenda de llamadas «sin login ni panel de admin» no abre base ni cuentas', () => {
  const request = 'Quiero una página para agendar llamadas. Sin login ni panel de admin.';
  const files = new Map([['DESIGN.md', sheet(['Sin login ni panel de admin'])]]);
  const v = allowedInfra({ claims: dataClaim, request, files });
  assert.equal(v.allowed.has('data'), false);
  assert.equal(v.allowed.has('auth'), false);
  assert.equal(v.accountsMode, null);
});

test('M3: agenda con panel para ver las citas sigue pidiendo base', () => {
  const request = 'Agenda de llamadas y un panel donde yo vea las citas';
  assert.equal(agendaWithGoogle(request, ''), false);
  const claims = [{ kind: 'data', quote: 'un panel donde yo vea las citas' }];
  assert.equal(allowedInfra({ claims, request, files: new Map() }).allowed.has('data'), true);
});

test('M4: un proyecto que ya tiene base no la pierde', () => {
  const files = new Map([['supabase/migrations/20240101_a.sql', 'create table t(id int);']]);
  const v = allowedInfra({ claims: [], request: 'Agrega agendar llamadas', files });
  assert.equal(v.existing.has('data'), v.allowed.has('data'));
});

test('F1/F2: formulario de contacto y reservas de mesas no son agenda', () => {
  assert.equal(agendaWithGoogle('Landing con formulario de contacto', ''), false);
  assert.equal(agendaWithGoogle('Restaurante con reservaciones de mesas', ''), false);
});

test('F3: la negación se lee bien («no quiero ni login ni panel»)', () => {
  assert.equal(agendaWithGoogle('Agendar llamadas, no quiero ni login ni panel', ''), true);
  assert.equal(agendaWithGoogle('Agendar llamadas con login para clientes', ''), false);
});
