import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsFormDestQuestion, formDestQuestion, classifyFormAnswer, formDestinationOf, formWithoutDatabase, withFormEnv } from '../src/utils/formDestination.js';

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
