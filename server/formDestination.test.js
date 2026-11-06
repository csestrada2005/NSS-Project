import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsFormDestQuestion, formDestQuestion, classifyFormAnswer, formDestinationOf, formWithoutDatabase, withFormEnv } from '../src/utils/formDestination.js';
import { answersFor, answersLines } from '../src/utils/briefQuestions.js';
import { requiredRecipes } from '../src/utils/requiredRecipes.js';
import { allowedInfra } from '../src/utils/infraLock.js';

const designWith = (dest) => `# DESIGN\n\n## User overrides\n\n- Owner answer — ¿A dónde? → x\n${dest ? `- Form destination: ${dest}\n` : ''}`;

test('se pregunta sólo en formularios simples; con panel, reservas o cuentas no', () => {
  assert.equal(needsFormDestQuestion('Landing para mi despacho con formulario de contacto'), true);
  assert.equal(needsFormDestQuestion('Landing con formulario de cotización'), true);
  assert.equal(needsFormDestQuestion('Landing con formulario y panel de administración'), false);
  assert.equal(needsFormDestQuestion('Sitio con formulario de reservas'), false);
  assert.equal(needsFormDestQuestion('Landing de una panadería'), false);
});

test('la pregunta fija va en el idioma del pedido, con la recomendada primero', () => {
  assert.match(formDestQuestion('Quiero una landing con formulario').options[0], /correo/);
  assert.match(formDestQuestion('I want a landing with a contact form').options[0], /Email/);
  assert.equal(formDestQuestion('Quiero un formulario').options.length, 3);
});

test('la respuesta se clasifica; lo escrito a mano cuenta como correo', () => {
  assert.equal(classifyFormAnswer('Que se abra mi WhatsApp con el mensaje'), 'whatsapp');
  assert.equal(classifyFormAnswer('Que se guarde en un panel con historial'), 'panel');
  assert.equal(classifyFormAnswer('Que me llegue por correo'), 'email');
  assert.equal(classifyFormAnswer('a mi gmail'), 'email');
});

test('la línea de DESIGN.md sale sólo de la pregunta fija y se lee de vuelta', () => {
  const q = [formDestQuestion('Quiero un formulario'), { id: 'q1', q: 'Tono?', options: ['a', 'b', 'c'] }];
  const lines = answersLines(answersFor(q, ['Que se abra mi WhatsApp con el mensaje', 'formal']));
  assert.equal(lines.filter((l) => l.includes('Form destination:')).length, 1);
  assert.equal(formDestinationOf(designWith('whatsapp')), 'whatsapp');
  assert.equal(formDestinationOf(designWith(null)), null);
  assert.equal(formDestinationOf(lines.join('\n')), 'whatsapp');
});

test('recetas: correo y WhatsApp no piden las de base; panel y sin pregunta siguen como siempre', () => {
  const request = 'Landing con formulario de contacto';
  assert.deepEqual(requiredRecipes({ request, designMd: designWith('email') }).ids, ['nebu-form-to-email']);
  assert.deepEqual(requiredRecipes({ request, designMd: designWith('whatsapp') }).ids, ['nebu-form-to-whatsapp']);
  for (const d of ['panel', null]) {
    assert.deepEqual(requiredRecipes({ request, designMd: designWith(d) }).ids, ['nebu-public-form-safe', 'nebu-public-form-function', 'rhf-zod-validation']);
  }
});

test('candado: con correo o WhatsApp la base NO se permite aunque el clasificador cite «formulario»', () => {
  const request = 'Landing con formulario de contacto';
  const claims = [{ kind: 'data', fragments: ['formulario de contacto'] }];
  const withBase = allowedInfra({ claims, request, files: new Map([['DESIGN.md', designWith(null)]]) });
  assert.equal(withBase.allowed.has('data'), true);
  for (const d of ['email', 'whatsapp']) {
    const v = allowedInfra({ claims, request, files: new Map([['DESIGN.md', designWith(d)]]) });
    assert.equal(v.allowed.has('data'), false);
    assert.equal(v.quoted.some((c) => c.kind === 'data'), false);
  }
  assert.equal(allowedInfra({ claims, request, files: new Map([['DESIGN.md', designWith('panel')]]) }).allowed.has('data'), true);
});

test('candado: un proyecto que YA tiene base no la pierde por elegir correo', () => {
  const files = new Map([['DESIGN.md', designWith('email')], ['supabase/migrations/001.sql', 'create table t();']]);
  assert.equal(allowedInfra({ claims: [], request: 'Cambia el formulario', files }).allowed.has('data'), true);
});

test('publicar: la dirección del buzón se agrega a .env.production sin pisar lo que había', () => {
  const ctx = { origin: 'https://wyrd.example.com', projectId: '087ddaf3-6236-47ae-ba72-bc96887a9691' };
  const url = 'VITE_WYRD_FORM_URL=https://wyrd.example.com/api/public/form/087ddaf3-6236-47ae-ba72-bc96887a9691\nVITE_WYRD_SITE_URL=https://wyrd.example.com/api/public/site/087ddaf3-6236-47ae-ba72-bc96887a9691\n';
  assert.equal(withFormEnv({ a: '1' }, ctx)['.env.production'], url);
  assert.equal(withFormEnv({ '.env.production': 'VITE_SUPABASE_URL=https://x.co\n' }, ctx)['.env.production'], `VITE_SUPABASE_URL=https://x.co\n${url}`);
  assert.equal(withFormEnv({ '.env.production': 'VITE_WYRD_FORM_URL=viejo\n' }, ctx)['.env.production'], url);
  const files = { a: '1' };
  assert.equal(withFormEnv(files, { origin: 'http://localhost:3000', projectId: ctx.projectId }), files);
  assert.equal(withFormEnv(files, { origin: ctx.origin, projectId: 'no-es-uuid' }), files);
  assert.equal(formWithoutDatabase(designWith('email')), true);
});
