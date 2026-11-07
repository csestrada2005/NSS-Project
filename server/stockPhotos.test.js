import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsStockQuestion, stockQuestion, classifyStockAnswer, stockPhotosOf, stockAllowed } from '../src/utils/stockPhotos.js';
import { answersFor, answersLines } from '../src/utils/briefQuestions.js';

test('M3: la pregunta sólo sale sin fotos del cliente', () => {
  assert.equal(needsStockQuestion([]), true);
  assert.equal(needsStockQuestion(undefined), true);
  assert.equal(needsStockQuestion([{ url: 'x' }]), false);
});

test('el idioma sigue al pedido', () => {
  assert.match(stockQuestion('quiero una página para mi panadería').q, /Unsplash/);
  assert.match(stockQuestion('a landing page for my bakery').q, /Unsplash/);
});

test('M1/M2: la respuesta deja la línea y se lee de vuelta', () => {
  const q = stockQuestion('quiero una página');
  const no = answersFor([q], [q.options[1]]);
  const yes = answersFor([q], [q.options[0]]);
  assert.equal(stockAllowed(no), false);
  assert.equal(stockAllowed(yes), true);
  assert.equal(stockPhotosOf(answersLines(no).join('\n')), 'no');
  assert.equal(stockPhotosOf(answersLines(yes).join('\n')), 'yes');
});

test('lo escrito a mano: negación = no, lo demás = sí', () => {
  assert.equal(classifyStockAnswer('No, gracias'), 'no');
  assert.equal(classifyStockAnswer('sin fotos'), 'no');
  assert.equal(classifyStockAnswer('Nomás las del hero'), 'yes');
  assert.equal(classifyStockAnswer('claro'), 'yes');
});

test('M4: proyecto viejo sin la línea no cambia nada', () => {
  assert.equal(stockPhotosOf('# DESIGN\n- Owner answer — algo → algo'), null);
  assert.equal(stockAllowed(undefined), true);
  assert.equal(stockAllowed([{ question: 'q', answer: 'No' }]), true); // sin marca `stock` no cuenta
});
