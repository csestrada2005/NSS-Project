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

// --- P2a (2026-10-29): preguntas calibradas ---
import { questionsSystem, questionsUser, MATERIAL_CHARS, NO_DATA } from '../src/utils/briefQuestions.js';

test('P2a Q1: una pregunta de dato no trae opciones (aunque la IA mande) y una de elegir sigue pidiendo 3', () => {
  const out = parseQuestions(reply(
    { q: '¿Cuál es el precio de tu servicio?', kind: 'data', options: ['$100', '$200', '$300'], why: 'Define si el sitio muestra precios.' },
    q('¿Quieres un tono cercano o formal?'),
  ));
  assert.deepEqual(out[0], { id: 'q1', q: '¿Cuál es el precio de tu servicio?', options: [], kind: 'data', why: 'Define si el sitio muestra precios.' });
  assert.equal(out[1].options.length, 3);
  assert.equal(out[1].kind, undefined);
});

test('P2a Q1: «No tengo / no mostrar» cuenta como contestada y entra como regla', () => {
  const qs = parseQuestions(reply({ q: '¿Cuál es el precio de tu servicio?', kind: 'data' }));
  assert.equal(allAnswered(qs, ['']), false);
  assert.equal(allAnswered(qs, [NO_DATA]), true);
  const lines = answersLines(answersFor(qs, [NO_DATA]));
  assert.match(lines[0], /NOT PROVIDED — the owner has none: do not show it and do not invent it/);
  assert.doesNotMatch(lines[0], new RegExp(NO_DATA));
  assert.deepEqual(answersLines(answersFor(qs, ['$450'])), ['- Owner answer — ¿Cuál es el precio de tu servicio? → $450']);
});

test('P2a Q2: el porqué se conserva y se recorta lo demasiado largo', () => {
  const out = parseQuestions(reply({ ...q('¿Cuál es tu llamada a la acción?'), why: 'Esto define tu botón principal.' }, { ...q('¿Otra pregunta sobre reservas?'), why: 'x'.repeat(300) }));
  assert.equal(out[0].why, 'Esto define tu botón principal.');
  assert.equal(out[1].why, undefined);
});

test('P2a Q3: la pregunta clave va primero y es la única marcada; los ids siguen el orden final', () => {
  const out = parseQuestions(reply(q('¿Primera pregunta del proyecto?'), { ...q('¿Es pre-lanzamiento o campaña en vivo?'), key: true }, { ...q('¿Tercera pregunta del proyecto?'), key: true }));
  assert.deepEqual(out.map((x) => [x.id, x.q, x.key === true]), [
    ['q1', '¿Es pre-lanzamiento o campaña en vivo?', true],
    ['q2', '¿Primera pregunta del proyecto?', false],
    ['q3', '¿Tercera pregunta del proyecto?', false],
  ]);
  assert.equal(parseQuestions(reply(q('¿Sin clave marcada aquí?')))[0].key, undefined);
});

test('P2a Q4: «fotos de gente usando tu producto» pasa; fotos del producto, letras y colores no', () => {
  const out = parseQuestions(reply(
    q('¿Tienes fotos de gente usando tu producto?'),
    q('Do you have photos of customers using it?'),
    q('¿Tienes fotos de tus productos?'),
    q('¿Qué tipografía prefieres para el sitio?'),
    q('¿Qué colores de gente joven te gustan?'),
  ));
  assert.deepEqual(out.map((x) => x.q), ['¿Tienes fotos de gente usando tu producto?', 'Do you have photos of customers using it?']);
});

test('P2a Q6: las preguntas reciben todo el material hasta el tope del brief, no 9,000', () => {
  const note = 'Servicios y manual. '.repeat(2000); // 40,000
  assert.ok(note.length > 9000 && note.length < MATERIAL_CHARS);
  assert.ok(questionsUser('Sitio de seguros', note).includes(note.trim()));
  assert.equal(MATERIAL_CHARS, 120_000);
  assert.ok(questionsUser('x', 'a'.repeat(200_000)).length < 130_000);
});

test('P2a fija: no se pregunta lo que Wyrd no hace (plataformas de correo)', () => {
  const out = parseQuestions(reply(q('¿Usas Klaviyo o Mailchimp para tus correos?'), q('¿Quieres que los clientes reserven en línea?')));
  assert.deepEqual(out.map((x) => x.q), ['¿Quieres que los clientes reserven en línea?']);
  assert.match(questionsSystem(), /Klaviyo/);
  assert.match(questionsSystem(), /"data"/);
  assert.match(questionsSystem(), /"key":true/);
});
