import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideTriage, triageContextFiles, buildTriageMessage } from './securityTriage.js';
import { NEVER_IGNORE as SERVER_LIST, findingKey as serverKey } from './securityIgnored.js';
import { NEVER_IGNORE as BROWSER_LIST, findingKey as browserKey } from '../src/utils/securityFix.js';

// B8a: las reglas fijas mandan sobre la IA.
const AVISO = { severity: 'aviso', kind: 'public_insert_privileged', table: 'recomendaciones', policy: 'public insert' };
const PII = { severity: 'grave', kind: 'public_pii_read', table: 'prueba_equipo', policy: 'wyrd_public_read', columns: ['correo'] };
const SECRET = { severity: 'grave', kind: 'client_secret', path: 'index.html', identifier: 'sk_live' };
const findings = [AVISO, PII, SECRET];

test('navegador y servidor usan la misma llave y la misma lista', () => {
  assert.equal(SERVER_LIST, BROWSER_LIST);
  for (const f of findings) assert.equal(serverKey(f), browserKey(f));
});

test('aviso a propósito → se ignora solo; grave a propósito → sugerencia; llave en el navegador → nunca', () => {
  const reply = JSON.stringify([
    { id: 0, decision: 'intentional', reason: 'Las recomendaciones se revisan a mano.' },
    { id: 1, decision: 'intentional', reason: 'La página Equipo muestra el correo de cada uno.' },
    { id: 2, decision: 'intentional', reason: 'La necesita el carrito.' },
  ]);
  const d = decideTriage(`Aquí va: ${reply}`, findings);
  assert.deepEqual(d.ignore.map((x) => x.finding.table), ['recomendaciones']);
  assert.deepEqual(d.suggest.map((x) => x.finding.table), ['prueba_equipo']);
});

test('sin respuesta legible, sin razón o «fix» → nada se ignora ni se sugiere', () => {
  assert.deepEqual(decideTriage('no es json', findings), { ignore: [], suggest: [] });
  assert.deepEqual(decideTriage(JSON.stringify([{ id: 0, decision: 'intentional', reason: ' ' }, { id: 1, decision: 'fix', reason: 'x' }]), findings), { ignore: [], suggest: [] });
});

test('contexto: archivos del sitio que nombran la tabla y el archivo señalado; nada más', () => {
  const files = new Map([
    ['equipo.html', "<script>wyrdDb.from('prueba_equipo').select('*')</script>"],
    ['index.html', 'const k = "sk_live_x"'],
    ['otra.html', "wyrdDb.from('productos')"],
    ['logo.png', "'prueba_equipo'"],
  ]);
  assert.deepEqual(triageContextFiles([PII, SECRET], files).map((f) => f.path), ['equipo.html', 'index.html']);
});

test('el mensaje lleva las notas del dueño', () => {
  const msg = buildTriageMessage([PII], new Map(), [{ kind: 'public_write', table: 'muro', reason: 'El muro es abierto a propósito.' }], 'es');
  assert.match(msg, /El muro es abierto a propósito/);
  assert.match(msg, /Spanish/);
});
