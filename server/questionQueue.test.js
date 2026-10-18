import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveAnswers, questionsText, nextQueue } from '../src/utils/questionQueue.js';

// Cola de preguntas (2026-10-18, Samuel): a cuál contestó el usuario, sin IA.
const qs = [{ id: 'cart', text: 'A?', action: 'a', short: 'el carrito' }, { id: 'descriptions', text: 'B?', action: 'b', short: 'las descripciones' }];
const r = (m, q = qs) => resolveAnswers(m, q);
const yes = (m) => r(m).answers.filter((a) => a.yes).map((a) => a.id);
const no = (m) => r(m).answers.filter((a) => !a.yes).map((a) => a.id);

test('a cuál y con qué', () => {
  assert.deepEqual(yes('sí al carrito'), ['cart']);
  assert.deepEqual(yes('las dos'), ['cart', 'descriptions']);
  assert.deepEqual(yes('sí a ambas'), ['cart', 'descriptions']);
  assert.deepEqual(yes('la 1'), ['cart']);
  assert.deepEqual(yes('dale con las descripciones'), ['descriptions']);
  assert.deepEqual(yes('sí, el carrito'), ['cart']);
  assert.deepEqual([yes('el carrito sí, las descripciones no'), no('el carrito sí, las descripciones no')], [['cart'], ['descriptions']]);
  assert.deepEqual(no('no a ninguna'), ['cart', 'descriptions']);
});

test('"sí"/"no" suelto: con una pregunta la contesta; con dos es ambiguo', () => {
  assert.deepEqual(r('sí', [qs[0]]).answers, [{ id: 'cart', yes: true }]);
  assert.equal(r('sí').ambiguous, true);
  assert.equal(r('no, gracias').ambiguous, true);
});

test('sólo respuestas vs. respuesta + pedido', () => {
  assert.equal(r('no al carrito').onlyAnswers, true);
  assert.equal(r('no al carrito pero cambia el color a azul').onlyAnswers, false);
  assert.deepEqual(r('cambia el color a azul').answers, []);
});

test('texto y cola', () => {
  assert.equal(questionsText([qs[0]]), 'A?');
  assert.equal(questionsText(qs), '1) A? 2) B?');
  assert.deepEqual(nextQueue(qs, ['cart'], []).map((q) => q.id), ['descriptions']);
  assert.deepEqual(nextQueue([qs[1]], [], qs).map((q) => q.id), ['descriptions', 'cart']);
});
