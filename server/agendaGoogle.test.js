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

import { agendaVerdict, needsAgendaQuestion, agendaQuestion, classifyAgendaAnswer } from '../src/utils/agendaGoogle.js';
import { parseQuestions, answersFor, answersLines } from '../src/utils/briefQuestions.js';

test('M4/M5: agenda clara no pregunta; agenda dudosa sí', () => {
  assert.equal(needsAgendaQuestion('Agendar llamadas, sin panel'), false);
  assert.equal(agendaVerdict('Agendar llamadas, sin panel', ''), 'google');
  assert.equal(needsAgendaQuestion('Agenda de citas y poder ver mis citas'), true);
  assert.equal(needsAgendaQuestion('Agenda de mesas para mi restaurante'), true);
});

test('F1: pedido sin agenda no pregunta', () => {
  assert.equal(needsAgendaQuestion('Landing de una panadería'), false);
  assert.equal(needsAgendaQuestion('Landing con formulario de contacto'), false);
});

test('M6: la respuesta decide: Google sin base, panel con base; sin respuesta, base', () => {
  const request = 'Agenda de citas y poder ver mis citas';
  const answers = answersFor([agendaQuestion(request)], ['En mi Google: calendario, correo y hoja']);
  const lines = answersLines(answers);
  assert.ok(lines.includes('- Agenda storage: google'));
  const mk = (l) => new Map([['DESIGN.md', `# D\n\n## User overrides\n\n${l}\n`]]);
  const claims = [{ kind: 'data', quote: 'ver mis citas' }];
  assert.equal(allowedInfra({ claims, request, files: mk(lines.join('\n')) }).allowed.has('data'), false);
  assert.equal(allowedInfra({ claims, request, files: mk('- Agenda storage: panel') }).allowed.has('data'), true);
  assert.equal(allowedInfra({ claims, request, files: new Map() }).allowed.has('data'), true);
  assert.equal(classifyAgendaAnswer('En un panel dentro de la misma página web, con historial'), 'panel');
});

test('M1/M2: la pregunta «¿dónde vive el CRM/panel?» se descarta; las demás pasan', () => {
  const raw = (q) => JSON.stringify({ questions: [{ q, why: 'x', options: ['a', 'b', 'c'] }] });
  assert.equal(parseQuestions(raw('¿Dónde quieres alojar tu panel de administración?')).length, 0);
  assert.equal(parseQuestions(raw('¿Dónde va a vivir el CRM?')).length, 0);
  assert.equal(parseQuestions(raw('Where will the dashboard live?')).length, 0);
  assert.equal(parseQuestions(raw('¿Qué tono quieres para tu sitio?')).length, 1);
  assert.equal(parseQuestions(raw('¿Dónde está tu local?')).length, 1);
});
