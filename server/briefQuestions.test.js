import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuestions, allAnswered, answersFor, answersLines, MAX_QUESTIONS } from '../src/utils/briefQuestions.js';

// 2026-10-28 — 6D-2: preguntas antes de generar (la parte sin IA).
const q = (text, options = ['Uno', 'Dos', 'Tres']) => ({ q: text, options });
const reply = (...questions) => JSON.stringify({ questions });

test('parseQuestions: una pregunta válida trae 3 opciones y un id', () => {
  const out = parseQuestions(reply(q('¿Cómo quieres que te llamen los clientes?')));
  assert.equal(out.length, 1);
  assert.deepEqual(out[0], { id: 'q1', q: '¿Cómo quieres que te llamen los clientes?', options: ['Uno', 'Dos', 'Tres'] });
});

test('parseQuestions: tope de 5, aunque la IA mande más', () => {
  const many = Array.from({ length: 8 }, (_, i) => q(`¿Pregunta número ${i + 1} del proyecto?`));
  assert.equal(parseQuestions(reply(...many)).length, MAX_QUESTIONS);
});

test('parseQuestions: descarta las que no traen exactamente 3 opciones distintas', () => {
  const out = parseQuestions(reply(
    q('¿Pregunta con dos opciones?', ['A', 'B']),
    q('¿Pregunta con cuatro opciones?', ['A', 'B', 'C', 'D']),
    q('¿Pregunta con repetidas?', ['A', 'a', 'C']),
    q('¿Pregunta con una vacía?', ['A', '', 'C']),
    q('¿Pregunta buena de verdad?'),
  ));
  assert.deepEqual(out.map((x) => x.q), ['¿Pregunta buena de verdad?']);
});

test('parseQuestions: letras, colores, fotos y estilo no se preguntan aquí', () => {
  const out = parseQuestions(reply(
    q('¿Qué tipografía prefieres para el sitio?'),
    q('Which brand colors should we use?'),
    q('¿Tienes fotos de tus productos?'),
    q('¿Quieres un estilo más moderno?'),
    q('¿Aceptas reservas en línea o solo por teléfono?'),
  ));
  assert.deepEqual(out.map((x) => x.q), ['¿Aceptas reservas en línea o solo por teléfono?']);
});

test('parseQuestions: lo ilegible o vacío da []', () => {
  for (const bad of ['', 'no es json', '{"questions": "x"}', '{"questions": []}', undefined]) assert.deepEqual(parseQuestions(bad), []);
});

test('parseQuestions: acepta JSON envuelto en texto y quita preguntas repetidas', () => {
  const out = parseQuestions(`Aquí va:\n${reply(q('¿Cuál es tu llamada a la acción?'), q('¿Cuál es tu llamada a la acción?'))}`);
  assert.equal(out.length, 1);
});

test('allAnswered / answersFor / answersLines: sin respuesta no se genera; el texto libre cuenta', () => {
  const qs = parseQuestions(reply(q('¿Primera pregunta del proyecto?'), q('¿Segunda pregunta del proyecto?')));
  assert.equal(allAnswered(qs, ['Uno']), false);
  assert.equal(allAnswered(qs, ['Uno', '   ']), false);
  assert.equal(allAnswered(qs, ['Uno', 'Mi propia respuesta']), true);
  assert.equal(allAnswered([], []), true);
  const owner = answersFor(qs, ['Uno', 'Mi propia respuesta']);
  assert.deepEqual(answersLines(owner), [
    '- Owner answer — ¿Primera pregunta del proyecto? → Uno',
    '- Owner answer — ¿Segunda pregunta del proyecto? → Mi propia respuesta',
  ]);
});
