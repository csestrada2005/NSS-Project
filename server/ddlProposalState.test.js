import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveDdlProposals,
  findExecutableProposal,
  isStillExecutable,
  ddlProposedMark,
  ddlOutcomeMark,
  stripDdlMarks,
  buildOutcomeMessage,
  stopsBatch,
  normalizeProposalPaths,
  EXECUTABLE,
  SUPERSEDED,
  APPLIED,
  FAILED,
  SKIPPED,
  OUTCOME_APPLIED,
  OUTCOME_FAILED,
  OUTCOME_UNVERIFIED,
  OUTCOME_SKIPPED,
} from '../src/utils/ddlProposalState.js';

// ---------------------------------------------------------------------------
// ddlProposalState — el estado del botón de aprobación NO se guarda, se DERIVA
// del historial del chat.
//
// Lo que estos tests protegen es el invariante del que depende que aplicar un
// DDL sea seguro: como mucho UNA propuesta ejecutable en todo el historial, y
// ninguna propuesta con veredicto vuelve a serlo. Un fallo aquí es un botón que
// ofrece re-ejecutar un DROP TABLE que ya corrió.
// ---------------------------------------------------------------------------

const A = 'supabase/migrations/20260824120000_create_orders.sql';
const B = 'supabase/migrations/20260824130000_add_status.sql';
const C = 'supabase/migrations/20260824140000_drop_legacy.sql';

/** Mensaje del asistente que PROPONE las migraciones dadas. */
const proposes = (...paths) => ({
  role: 'assistant',
  content: `Done. Modified: ${paths.join(', ')}${ddlProposedMark(paths)}`,
});

/** Mensaje del asistente con el VEREDICTO de una propuesta. */
const resolves = (outcome, ...paths) => ({
  role: 'assistant',
  content: `Resultado: ${outcome}.${ddlOutcomeMark(outcome, paths)}`,
});

const states = (messages) => resolveDdlProposals(messages).map((p) => p.state);

// --- Estados básicos --------------------------------------------------------

test('una sola propuesta sin veredicto es la ejecutable', () => {
  const messages = [{ role: 'user', content: 'crea una tabla de pedidos' }, proposes(A)];
  const proposals = resolveDdlProposals(messages);

  assert.equal(proposals.length, 1);
  assert.equal(proposals[0].state, EXECUTABLE);
  assert.deepEqual(proposals[0].paths, [A]);
  assert.equal(proposals[0].key, A);
  assert.equal(proposals[0].messageIndex, 1);
  assert.equal(proposals[0].outcome, null);
});

test('sólo la MÁS RECIENTE es ejecutable; las anteriores quedan superseded', () => {
  assert.deepEqual(states([proposes(A), proposes(B), proposes(C)]), [
    SUPERSEDED,
    SUPERSEDED,
    EXECUTABLE,
  ]);
});

test('INVARIANTE: jamás más de una executable, en ninguna combinación', () => {
  const histories = [
    [proposes(A)],
    [proposes(A), proposes(B)],
    [proposes(A), resolves(OUTCOME_APPLIED, A), proposes(B)],
    [proposes(A), proposes(B), resolves(OUTCOME_FAILED, B), proposes(C)],
    [proposes(A), proposes(B), proposes(C), resolves(OUTCOME_SKIPPED, C)],
    [proposes(A, B), proposes(C)],
  ];

  for (const history of histories) {
    const executables = resolveDdlProposals(history).filter((p) => p.state === EXECUTABLE);
    assert.ok(
      executables.length <= 1,
      `${executables.length} ejecutables en ${JSON.stringify(states(history))}`
    );
  }
});

// --- Veredictos -------------------------------------------------------------

test('un veredicto applied cierra la propuesta: ya no es ejecutable', () => {
  const messages = [proposes(A), resolves(OUTCOME_APPLIED, A)];
  const [proposal] = resolveDdlProposals(messages);

  assert.equal(proposal.state, APPLIED);
  assert.equal(proposal.outcome, OUTCOME_APPLIED);
  assert.equal(proposal.outcomeMessageIndex, 1);
  assert.equal(findExecutableProposal(messages), null);
});

test('una propuesta fallida NO se reoferta: el camino es una propuesta nueva', () => {
  const failed = [proposes(A), resolves(OUTCOME_FAILED, A)];
  assert.deepEqual(states(failed), [FAILED]);
  assert.equal(findExecutableProposal(failed), null);

  // La corrección por chat genera OTRA propuesta, y ésa sí es ejecutable.
  const corrected = [...failed, proposes(B)];
  assert.deepEqual(states(corrected), [FAILED, EXECUTABLE]);
  assert.equal(findExecutableProposal(corrected).key, B);
});

test('unverified colapsa en failed pero conserva el veredicto crudo', () => {
  const messages = [proposes(A), resolves(OUTCOME_UNVERIFIED, A)];
  const [proposal] = resolveDdlProposals(messages);

  // El estado es el mismo que 'failed' —no vuelve a ser ejecutable, y
  // re-ejecutar un DDL que quizá YA corrió es justo lo que no se ofrece—
  assert.equal(proposal.state, FAILED);
  // …pero el matiz sobrevive: la UI dice "míralo a mano", no "arregla el SQL".
  assert.equal(proposal.outcome, OUTCOME_UNVERIFIED);
  assert.notEqual(proposal.outcome, OUTCOME_FAILED);
});

test('skipped (sin base de datos) es su propio estado, no un fallo', () => {
  const [proposal] = resolveDdlProposals([proposes(A), resolves(OUTCOME_SKIPPED, A)]);
  assert.equal(proposal.state, SKIPPED);
  assert.equal(proposal.outcome, OUTCOME_SKIPPED);
});

test('el veredicto se aplica a SU propuesta, no a otra', () => {
  const messages = [proposes(A), proposes(B), resolves(OUTCOME_APPLIED, B)];
  const proposals = resolveDdlProposals(messages);

  assert.equal(proposals[0].outcome, null, 'A no fue ejecutada');
  assert.equal(proposals[0].state, SUPERSEDED);
  assert.equal(proposals[1].outcome, OUTCOME_APPLIED);
  assert.equal(proposals[1].state, APPLIED);
});

test('un veredicto de paths desconocidos no resuelve nada', () => {
  const messages = [proposes(A), resolves(OUTCOME_APPLIED, C)];
  assert.deepEqual(states(messages), [EXECUTABLE]);
});

test('un mismo juego de paths propuesto dos veces: el veredicto cierra el VIVO', () => {
  const messages = [proposes(A), proposes(A), resolves(OUTCOME_APPLIED, A)];
  const proposals = resolveDdlProposals(messages);

  assert.equal(proposals.length, 2);
  assert.equal(proposals[0].outcome, null, 'la primera quedó sin ejecutar');
  assert.equal(proposals[0].state, SUPERSEDED);
  assert.equal(proposals[1].outcome, OUTCOME_APPLIED);
});

test('un veredicto repetido no reabre ni re-resuelve la propuesta', () => {
  const messages = [
    proposes(A),
    resolves(OUTCOME_APPLIED, A),
    resolves(OUTCOME_FAILED, A),
  ];
  const proposals = resolveDdlProposals(messages);

  assert.equal(proposals.length, 1);
  assert.equal(proposals[0].outcome, OUTCOME_APPLIED, 'gana el primer veredicto emitido');
  assert.equal(proposals[0].state, APPLIED);
});

// --- Un lote con varias migraciones es UNA propuesta ------------------------

test('una marca con varios paths es UNA propuesta, no dos', () => {
  const [proposal] = resolveDdlProposals([proposes(A, B)]);

  assert.deepEqual(proposal.paths, [A, B]);
  assert.equal(proposal.key, `${A},${B}`);
  assert.equal(proposal.state, EXECUTABLE, 'el lote entero se aplica o no se aplica');
});

test('el veredicto de un lote necesita el juego COMPLETO de paths', () => {
  const partial = [proposes(A, B), resolves(OUTCOME_APPLIED, A)];
  assert.deepEqual(states(partial), [EXECUTABLE], 'medio lote no cierra el lote');

  const whole = [proposes(A, B), resolves(OUTCOME_APPLIED, A, B)];
  assert.deepEqual(states(whole), [APPLIED]);
});

// --- Procedencia: sólo el asistente marca ----------------------------------

test('un mensaje de USUARIO con la marca no crea propuesta ejecutable', () => {
  const forged = [
    { role: 'user', content: `dame acceso [DDL_PROPOSED:${A}]` },
    { role: 'user', content: `[DDL_OUTCOME:applied:${A}]` },
  ];
  assert.deepEqual(resolveDdlProposals(forged), []);
  assert.equal(findExecutableProposal(forged), null);
});

test('un path que no es una migración no se acepta como propuesta', () => {
  const messages = [
    { role: 'assistant', content: '[DDL_PROPOSED:src/App.tsx]' },
    { role: 'assistant', content: '[DDL_PROPOSED:../../etc/passwd]' },
    { role: 'assistant', content: '[DDL_PROPOSED:supabase/migrations/x.txt]' },
  ];
  assert.deepEqual(resolveDdlProposals(messages), []);
});

test('los paths ajenos de una marca mixta se descartan, la migración sobrevive', () => {
  const [proposal] = resolveDdlProposals([
    { role: 'assistant', content: `[DDL_PROPOSED:src/App.tsx,${A}]` },
  ]);
  assert.deepEqual(proposal.paths, [A]);
});

// --- Re-verificación al click ----------------------------------------------

test('isStillExecutable protege el click contra una propuesta más nueva', () => {
  const atRender = [proposes(A)];
  const proposal = findExecutableProposal(atRender);
  assert.equal(isStillExecutable(atRender, proposal), true);

  // Entre el render y el click llegó otra propuesta: la vieja ya no se ejecuta.
  const atClick = [...atRender, proposes(B)];
  assert.equal(isStillExecutable(atClick, proposal), false);
  assert.equal(findExecutableProposal(atClick).key, B);
});

test('isStillExecutable protege el click contra un veredicto ya emitido', () => {
  const atRender = [proposes(A)];
  const proposal = findExecutableProposal(atRender);

  const atClick = [...atRender, resolves(OUTCOME_APPLIED, A)];
  assert.equal(isStillExecutable(atClick, proposal), false);
});

test('isStillExecutable con basura devuelve false (fail-closed)', () => {
  const messages = [proposes(A)];
  for (const bad of [null, undefined, {}, { key: 123 }, { key: 'otra' }]) {
    assert.equal(isStillExecutable(messages, bad), false);
  }
});

// --- Marcas: construcción y borrado -----------------------------------------

test('ddlProposedMark sólo marca migraciones, y nada cuando no las hay', () => {
  assert.equal(ddlProposedMark([A]), ` [DDL_PROPOSED:${A}]`);
  assert.equal(ddlProposedMark([A, B]), ` [DDL_PROPOSED:${A},${B}]`);
  assert.equal(ddlProposedMark(['src/App.tsx']), '');
  assert.equal(ddlProposedMark([]), '');
});

test('ddlOutcomeMark rechaza veredictos que no existen', () => {
  assert.equal(ddlOutcomeMark(OUTCOME_APPLIED, [A]), ` [DDL_OUTCOME:applied:${A}]`);
  assert.equal(ddlOutcomeMark('success', [A]), '', 'no es un MigrationOutcome');
  assert.equal(ddlOutcomeMark(OUTCOME_APPLIED, ['src/App.tsx']), '');
});

test('la marca que se escribe es la que se lee (ida y vuelta)', () => {
  const messages = [
    { role: 'assistant', content: `Listo.${ddlProposedMark([A, B])}` },
    { role: 'assistant', content: `Hecho.${ddlOutcomeMark(OUTCOME_APPLIED, [A, B])}` },
  ];
  const [proposal] = resolveDdlProposals(messages);
  assert.equal(proposal.state, APPLIED);
  assert.deepEqual(proposal.paths, [A, B]);
});

test('stripDdlMarks deja el texto legible y sin maquinaria', () => {
  const content = `Done. Modified: ${A}${ddlProposedMark([A])}`;
  const shown = stripDdlMarks(content);

  assert.ok(!shown.includes('DDL_PROPOSED'));
  assert.equal(shown, `Done. Modified: ${A}`);
  assert.equal(
    stripDdlMarks(`Aplicada.${ddlOutcomeMark(OUTCOME_APPLIED, [A])}`),
    'Aplicada.'
  );
  assert.equal(stripDdlMarks('sin marcas'), 'sin marcas');
});

// --- Entradas degeneradas ---------------------------------------------------

test('historiales vacíos o basura no revientan ni inventan propuestas', () => {
  for (const input of [[], null, undefined, [null], [{}], [{ role: 'assistant' }]]) {
    assert.deepEqual(resolveDdlProposals(input), []);
    assert.equal(findExecutableProposal(input), null);
  }
});

test('marcas malformadas se ignoran en vez de producir estado', () => {
  const messages = [
    { role: 'assistant', content: '[DDL_PROPOSED:]' },
    { role: 'assistant', content: '[DDL_OUTCOME:applied]' },
    { role: 'assistant', content: '[DDL_OUTCOME::a]' },
  ];
  assert.deepEqual(resolveDdlProposals(messages), []);
});

test('normalizeProposalPaths recorta, filtra y deduplica conservando el orden', () => {
  assert.deepEqual(normalizeProposalPaths([` ${B} `, A, B, 'src/App.tsx', '']), [B, A]);
  assert.deepEqual(normalizeProposalPaths(null), []);
});

test('determinismo: mismo historial, mismo resultado', () => {
  const messages = [proposes(A), proposes(B), resolves(OUTCOME_FAILED, B)];
  assert.deepEqual(resolveDdlProposals(messages), resolveDdlProposals(messages));
});

// ---------------------------------------------------------------------------
// buildOutcomeMessage — lo que se escribe tiene que volver a leerse igual.
//
// El mensaje del veredicto es a la vez texto para el usuario y estado para el
// resolutor. Si el texto y la marca se separan, el chat dice una cosa y el
// botón cree otra — y el botón es el que ejecuta DDL.
// ---------------------------------------------------------------------------

test('el mensaje de veredicto se relee como el mismo veredicto (ida y vuelta)', () => {
  for (const outcome of [OUTCOME_APPLIED, OUTCOME_FAILED, OUTCOME_UNVERIFIED, OUTCOME_SKIPPED]) {
    const content = buildOutcomeMessage({ outcome, paths: [A], tables: ['orders'] });
    const [proposal] = resolveDdlProposals([proposes(A), { role: 'assistant', content }]);

    assert.equal(proposal.outcome, outcome, outcome);
    assert.notEqual(proposal.state, EXECUTABLE, `${outcome} no puede seguir siendo ejecutable`);
  }
});

test('applied nombra las tablas que el diff del schema movió', () => {
  const content = buildOutcomeMessage({
    outcome: OUTCOME_APPLIED,
    paths: [A],
    tables: ['orders', 'order_items'],
  });
  assert.match(content, /aplicada/i);
  assert.match(content, /orders, order_items/);
});

test('failed manda a corregir el SQL; unverified manda a mirar la base', () => {
  const failed = buildOutcomeMessage({ outcome: OUTCOME_FAILED, paths: [A], reason: 'error: syntax' });
  assert.match(failed, /rechazó/i);
  assert.match(failed, /error: syntax/);
  // El camino de un fallo es una propuesta NUEVA por chat, no un reintento de
  // ésta: la propuesta queda cerrada y el mensaje tiene que decir a dónde ir.
  assert.match(failed, /propuesta nueva/i);
  assert.match(failed, /ya no se puede reintentar/i);

  const unverified = buildOutcomeMessage({
    outcome: OUTCOME_UNVERIFIED,
    paths: [A],
    reason: 'no_schema_change',
  });
  // El consejo peligroso sería "vuelve a intentarlo" sobre un DDL que quizá ya
  // corrió. El mensaje dice lo contrario, explícitamente.
  // N1/8: sin cambio en el schema ya no suena a fallo: la base no dio error y el medidor no ve funciones, permisos ni políticas.
  assert.match(unverified, /la base no dio ningún error/);
  assert.match(unverified, /No la vuelvo a ejecutar por mi cuenta/);
  assert.doesNotMatch(unverified, /no_schema_change|no muestra ningún cambio/);
  // El otro motivo (no se pudo leer el schema de después) conserva el consejo de mirar la base.
  const noRead = buildOutcomeMessage({ outcome: OUTCOME_UNVERIFIED, paths: [A], reason: 'schema_after: fetch failed' });
  assert.match(noRead, /Revísalo/);
  assert.match(noRead, /no reejecuto/i);
  const en = buildOutcomeMessage({ outcome: OUTCOME_UNVERIFIED, paths: [A], reason: 'no_schema_change' }, 'en');
  assert.match(en, /the database gave no error/);
});

test('skipped explica que no hay base de datos y que el .sql sigue ahí', () => {
  const content = buildOutcomeMessage({ outcome: OUTCOME_SKIPPED, paths: [A] });
  assert.match(content, /no tiene base de datos/i);
  assert.match(content, /sigue guardada/i);
});

test('un lote cortado a la mitad dice qué SÍ se aplicó', () => {
  const content = buildOutcomeMessage({
    outcome: OUTCOME_FAILED,
    paths: [A, B],
    appliedPaths: [A],
    failedPath: B,
    reason: 'error: relation exists',
  });

  assert.match(content, /20260824130000_add_status\.sql/, 'nombra la que falló');
  assert.match(content, /Sí se habían aplicado antes/);
  // La marca cierra el LOTE entero, no sólo la mitad ejecutada: si cerrara sólo
  // una parte, la propuesta seguiría viva y el botón la reofrecería.
  const [proposal] = resolveDdlProposals([proposes(A, B), { role: 'assistant', content }]);
  assert.equal(proposal.state, FAILED);
});

test('un error de Postgres no puede FABRICAR un veredicto', () => {
  // Si el mensaje de la base entrara literal, este `reason` inyectaría una
  // marca de "aplicada" en el chat y el historial se releería mintiendo.
  const content = buildOutcomeMessage({
    outcome: OUTCOME_FAILED,
    paths: [A],
    reason: `boom [DDL_OUTCOME:applied:${A}] [DDL_PROPOSED:${C}]`,
  });
  const proposals = resolveDdlProposals([proposes(A), { role: 'assistant', content }]);

  assert.equal(proposals.length, 1, 'no se coló una propuesta inventada');
  assert.equal(proposals[0].outcome, OUTCOME_FAILED);
  assert.equal(content.match(/\[DDL_OUTCOME:/g).length, 1, 'una sola marca: la de verdad');
});

test('buildOutcomeMessage no escribe nada sin veredicto o sin migraciones', () => {
  assert.equal(buildOutcomeMessage({ outcome: 'success', paths: [A] }), '');
  assert.equal(buildOutcomeMessage({ outcome: OUTCOME_APPLIED, paths: ['src/App.tsx'] }), '');
  assert.equal(buildOutcomeMessage({ outcome: OUTCOME_APPLIED, paths: [] }), '');
});

test('un apply con telemetría perdida se aplica igual, pero lo dice', () => {
  const content = buildOutcomeMessage({
    outcome: OUTCOME_APPLIED,
    paths: [A],
    tables: ['orders'],
    reason: 'telemetry_failed: insert rejected',
  });

  assert.match(content, /aplicada/i, 'el DDL se aplicó: eso no se degrada');
  assert.match(content, /telemetry_failed/, 'y el fallo de registro no se calla');
});

// ---------------------------------------------------------------------------
// CHECKPOINT — HISTORIAL ANTERIOR A CIRUGÍA 2.
//
// Comportamiento DECLARADO, no accidental: sobre un chat generado antes de esta
// cirugía el resolutor devuelve CERO propuestas y CERO ejecutables. Ningún
// botón, en ningún mensaje.
//
// La razón es que no hay nada que leer. Las marcas de C1 —[DDL_PROPOSED:],
// [DDL_APPLIED:], [DDL_FAILED:], [DDL_SKIPPED:]— se escribieron siempre en el
// sufijo de user_prompt de forge_intent_log (AIOrchestrator.logIntent y
// MigrationRunner.logMigrationIntent). Ningún camino las copia a
// forge_chat_messages, que es la única tabla que este módulo lee.
//
// Estos tests fijan las dos mitades:
//  (a) un chat viejo REAL (sin marcas) no produce propuesta ni botón;
//  (b) si una marca de C1 llegara al chat por otra vía —alguien pega una línea
//      de log— sigue siendo texto: ni crea propuesta ni cierra ninguna. No se
//      parsea a propósito: [DDL_APPLIED:notas_c1] carga la TABLA, no el path,
//      así que no puede decir a qué propuesta cierra sin adivinarlo.
// ---------------------------------------------------------------------------

test('CHECKPOINT pre-C2: un chat sin marcas no produce propuesta ni ejecutable', () => {
  // Exactamente lo que C1 persistía: el texto de buildAssistantMessage, con el
  // path de la migración VISIBLE en el cuerpo y ninguna marca.
  const legacy = [
    { role: 'user', content: 'crea una tabla de notas' },
    { role: 'assistant', content: `Done. Modified: ${A}` },
    { role: 'user', content: 'ahora ponle color al header' },
    { role: 'assistant', content: 'Done. Modified: src/components/Header.tsx' },
  ];

  assert.deepEqual(resolveDdlProposals(legacy), []);
  assert.equal(findExecutableProposal(legacy), null);
});

test('CHECKPOINT pre-C2: las marcas de C1 en el chat no crean propuesta', () => {
  // [DDL_PROPOSED:] de C1 vivía en forge_intent_log; si su TEXTO apareciera en
  // un mensaje, sí crearía propuesta (el formato es el mismo, a propósito). Lo
  // que no puede pasar es que las marcas de VEREDICTO de C1 inventen estado.
  const logLines = [
    { role: 'assistant', content: 'Apply migration notas_c1.sql [DDL_APPLIED:notas_c1]' },
    { role: 'assistant', content: '[DDL_FAILED:error: relation notas already exists]' },
    { role: 'assistant', content: '[DDL_SKIPPED:no_db]' },
    { role: 'assistant', content: '[DDL_UNVERIFIED:no_schema_change]' },
  ];

  assert.deepEqual(resolveDdlProposals(logLines), []);
  assert.equal(findExecutableProposal(logLines), null);
});

test('CHECKPOINT pre-C2: una marca de veredicto de C1 no cierra una propuesta de C2', () => {
  // El caso que importa: si [DDL_APPLIED:<tabla>] cerrara propuestas, cerraría
  // la equivocada — no nombra ningún path. Aquí NO cierra ninguna, así que la
  // propuesta sigue viva y visible como lo que es: pendiente.
  const mixed = [
    proposes(A),
    { role: 'assistant', content: '[DDL_APPLIED:notas_c1]' },
  ];
  const [proposal] = resolveDdlProposals(mixed);

  assert.equal(proposal.outcome, null, 'una marca de C1 no puede dar veredicto');
  assert.equal(proposal.state, EXECUTABLE, 'sigue pendiente, que es la verdad');

  // Y el veredicto de C2 sobre esa misma propuesta sí la cierra, con la marca
  // de C1 delante sin estorbar.
  const closed = [...mixed, resolves(OUTCOME_APPLIED, A)];
  assert.equal(resolveDdlProposals(closed)[0].state, APPLIED);
});

test('CHECKPOINT pre-C2: el texto de una marca vieja no se toca al renderizar', () => {
  // stripDdlMarks sólo recorta la maquinaria de C2. Una línea de log pegada por
  // alguien es contenido del usuario, no maquinaria nuestra: se enseña tal cual
  // en vez de mutilarla en silencio.
  const content = 'Apply migration notas_c1.sql [DDL_APPLIED:notas_c1]';
  assert.equal(stripDdlMarks(content), content);
});

// ---------------------------------------------------------------------------
// SEMÁNTICA DEL LOTE — qué detiene la ejecución, y qué dice el mensaje de cada
// archivo.
//
// Un lote se ejecuta EN SERIE, en el orden de sus paths (que es el de sus
// prefijos temporales), un archivo por llamada. La regla de parada y la
// redacción del veredicto se prueban aquí porque son las que deciden cuánto DDL
// irreversible corre de una tacada y qué cree el usuario que pasó con su base.
// ---------------------------------------------------------------------------

test('el lote se detiene con CUALQUIER veredicto que no sea applied', () => {
  assert.equal(stopsBatch(OUTCOME_APPLIED), false, 'sólo applied deja seguir');

  // No es "para si falla": es "sigue sólo mientras haya certeza". 'unverified'
  // es literalmente "no sé cómo quedó la base", y seguir desde ahí es construir
  // sobre algo que no hemos podido leer.
  assert.equal(stopsBatch(OUTCOME_FAILED), true);
  assert.equal(stopsBatch(OUTCOME_UNVERIFIED), true);
  assert.equal(stopsBatch(OUTCOME_SKIPPED), true);
});

test('el mensaje separa lo aplicado, lo que dio el veredicto y lo NO intentado', () => {
  const content = buildOutcomeMessage({
    outcome: OUTCOME_FAILED,
    paths: [A, B, C],
    appliedPaths: [A],
    failedPath: B,
    reason: 'error: relation exists',
  });

  assert.match(content, /Sí se habían aplicado antes: 20260824120000_create_orders\.sql/);
  assert.match(content, /rechazó 20260824130000_add_status\.sql/);
  // C viene DESPUÉS del que detuvo el lote: ni se intentó, y decirlo importa
  // porque "no se aplicó" y "ni se intentó" mandan a mirar cosas distintas.
  assert.match(content, /no llegué a tocar: 20260824140000_drop_legacy\.sql/i);
});

test('la marca cierra el LOTE aunque sólo parte se ejecutara', () => {
  // La carga de la marca es la IDENTIDAD de la propuesta (sus paths), no el
  // resultado por archivo. Si sólo cargara el subconjunto ejecutado, la clave no
  // casaría, la propuesta seguiría `executable` y el botón ofrecería reaplicar
  // A, que YA está aplicada. El detalle por archivo va en la prosa (arriba) y en
  // forge_intent_log, donde el runner escribe una fila por llamada.
  const content = buildOutcomeMessage({
    outcome: OUTCOME_FAILED,
    paths: [A, B],
    appliedPaths: [A],
    failedPath: B,
    reason: 'error: boom',
  });

  assert.match(content, /\[DDL_OUTCOME:failed:.+,.+\]$/, 'la marca nombra los dos archivos');
  assert.equal(resolveDdlProposals([proposes(A, B), { role: 'assistant', content }])[0].state, FAILED);
});

test('un fallo ANTES de ejecutar no se le atribuye a la base de datos', () => {
  // 'failed' cubre dos mundos: el SQL que la base rechazó y el que nunca salió
  // del cliente. Decir "la base rechazó tu migración" cuando no llegó a verla
  // manda a arreglar un SQL que no es el sospechoso.
  const rejected = buildOutcomeMessage({
    outcome: OUTCOME_FAILED,
    paths: [A],
    reason: 'error: syntax error at or near "TABL"',
  });
  assert.match(rejected, /La base de datos rechazó/);

  for (const reason of [
    'project_lookup: timeout',
    'missing_file: no rows returned',
    'empty_migration',
    'schema_before: fetch failed',
  ]) {
    const content = buildOutcomeMessage({ outcome: OUTCOME_FAILED, paths: [A], reason });
    assert.match(content, /No llegué a ejecutar/, reason);
    assert.match(content, /No se envió nada a tu base de datos/, reason);
    assert.ok(!content.includes('La base de datos rechazó'), reason);
  }
});

test('un motivo desconocido sale con la redacción neutra, sin afirmar de más', () => {
  // Si mañana aparece un reason nuevo, el peor caso debe ser un mensaje menos
  // específico — nunca uno que afirme algo que no sabemos.
  const content = buildOutcomeMessage({
    outcome: OUTCOME_FAILED,
    paths: [A],
    reason: 'motivo_que_todavia_no_existe',
  });

  assert.match(content, /no se aplicó/);
  assert.ok(!content.includes('La base de datos rechazó'));
  assert.ok(!content.includes('No llegué a ejecutar'));
});

test('unverified siempre afirma que SÍ se ejecutó, porque siempre es post-ejecución', () => {
  // Los dos reasons de 'unverified' (schema_after: y no_schema_change) sólo se
  // producen cuando el DDL ya salió hacia la base. Por eso su mensaje puede
  // decir "ejecuté" sin mentir, y por eso manda a mirar en vez de a reintentar.
  for (const reason of ['schema_after: fetch failed', 'no_schema_change']) {
    const content = buildOutcomeMessage({ outcome: OUTCOME_UNVERIFIED, paths: [A], reason });
    assert.match(content, /Ejecuté/, reason);
    assert.match(content, reason === 'no_schema_change' ? /dímelo y lo reviso/ : /Revísalo/, reason);
  }
});

// "Descartar" (2026-09-30, decisión de Samuel): una migración vieja sin aplicar
// tapaba el resultado de cada pedido nuevo en el modal.
test('descartar: la propuesta deja de ser ejecutable, sin veredicto del runner', async () => {
  const { DISMISSED, OUTCOME_DISMISSED } = await import('../src/utils/ddlProposalState.js');
  const dismissal = { role: 'assistant', content: buildOutcomeMessage({ outcome: OUTCOME_DISMISSED, paths: [A] }) };
  const history = [proposes(A), { role: 'assistant', content: 'Listo. Cambié 1 archivo: Hero' }, dismissal];

  assert.deepEqual(states(history), [DISMISSED]);
  assert.equal(findExecutableProposal(history), null);
  assert.match(stripDdlMarks(dismissal.content), /Descarté la propuesta 20260824120000_create_orders\.sql/);
  assert.match(dismissal.content, /No se ejecutó nada en tu base de datos/);
  assert.equal(stopsBatch(OUTCOME_DISMISSED), true, 'nunca cuenta como aplicado');
});

test('descartar sobrevive a un refresh (vive en el contenido) y una propuesta NUEVA vuelve a ser ejecutable', async () => {
  const { DISMISSED, OUTCOME_DISMISSED } = await import('../src/utils/ddlProposalState.js');
  const rehydrated = [
    proposes(A),
    { role: 'assistant', content: buildOutcomeMessage({ outcome: OUTCOME_DISMISSED, paths: [A] }) },
    proposes(B),
  ].map((m) => ({ role: m.role, content: m.content })); // sólo `content`, como forge_chat_messages
  assert.deepEqual(states(rehydrated), [DISMISSED, EXECUTABLE]);
  assert.equal(findExecutableProposal(rehydrated)?.key, B);
});

test('un mensaje del USUARIO con la marca de descarte no descarta nada', async () => {
  const { OUTCOME_DISMISSED } = await import('../src/utils/ddlProposalState.js');
  const history = [proposes(A), { role: 'user', content: ddlOutcomeMark(OUTCOME_DISMISSED, [A]) }];
  assert.equal(findExecutableProposal(history)?.key, A);
});

// Fase 1 (2026-09-30, decisión de Samuel): las migraciones que ya no se van a
// aplicar salen del proyecto; sólo se quedan las que son historia real.
test('migrationFilesToRemove: qué sale del proyecto según el veredicto', async () => {
  const { migrationFilesToRemove, OUTCOME_DISMISSED } = await import('../src/utils/ddlProposalState.js');
  assert.deepEqual(migrationFilesToRemove({ outcome: OUTCOME_DISMISSED, paths: [A, B] }), [A, B]);
  // Lote que la base cortó en B: A ya se aplicó (se queda), B falló (sale) y C ni se intentó (se queda pendiente).
  assert.deepEqual(
    migrationFilesToRemove({ outcome: OUTCOME_FAILED, paths: [A, B, C], appliedPaths: [A], reason: 'error: syntax error' }),
    [B],
  );
  assert.deepEqual(migrationFilesToRemove({ outcome: OUTCOME_FAILED, paths: [A], reason: 'schema_before: fetch failed' }), [A]);
  // Pudo haber corrido: el archivo es la única pista → se queda.
  assert.deepEqual(migrationFilesToRemove({ outcome: OUTCOME_UNVERIFIED, paths: [A], reason: 'no_schema_change' }), []);
  assert.deepEqual(migrationFilesToRemove({ outcome: OUTCOME_FAILED, paths: [A], reason: 'motivo_desconocido' }), []);
  assert.deepEqual(migrationFilesToRemove({ outcome: OUTCOME_APPLIED, paths: [A] }), []);
  assert.deepEqual(migrationFilesToRemove({ outcome: OUTCOME_SKIPPED, paths: [A] }), []);
  // Nunca algo fuera de supabase/migrations.
  assert.deepEqual(migrationFilesToRemove({ outcome: OUTCOME_DISMISSED, paths: ['src/App.tsx', A] }), [A]);
});

test('el mensaje dice exactamente qué archivos quitó (misma regla)', async () => {
  const { OUTCOME_DISMISSED } = await import('../src/utils/ddlProposalState.js');
  const dismissed = buildOutcomeMessage({ outcome: OUTCOME_DISMISSED, paths: [A] });
  assert.match(dismissed, /Quité del proyecto el archivo de migración que no se va a aplicar: 20260824120000_create_orders\.sql/);
  const rejected = buildOutcomeMessage({ outcome: OUTCOME_FAILED, paths: [A, B], appliedPaths: [A], failedPath: B, reason: 'error: boom' });
  assert.match(rejected, /Quité del proyecto el archivo de migración que no se va a aplicar: 20260824130000_add_status\.sql/);
  const unverified = buildOutcomeMessage({ outcome: OUTCOME_UNVERIFIED, paths: [A], reason: 'no_schema_change' });
  assert.doesNotMatch(unverified, /Quité del proyecto/);
});

// 2026-10-01 — qué cuenta como "no aplicada" y qué propone cada turno.
test('unappliedMigrationPaths: pendiente, reemplazada y descartada sí; aplicada y unverified no', async () => {
  const { unappliedMigrationPaths, OUTCOME_DISMISSED } = await import('../src/utils/ddlProposalState.js');
  const history = [
    proposes(A), resolves(OUTCOME_APPLIED, A),                    // aplicada
    proposes(B),                                                   // reemplazada por C
    proposes(C), resolves(OUTCOME_DISMISSED, C),                   // descartada
    proposes('supabase/migrations/20260824150000_maybe.sql'),
    resolves(OUTCOME_UNVERIFIED, 'supabase/migrations/20260824150000_maybe.sql'), // pudo correr
    proposes('supabase/migrations/20260824160000_pending.sql'),    // pendiente
  ];
  assert.deepEqual(unappliedMigrationPaths(history).sort(), [B, C, 'supabase/migrations/20260824160000_pending.sql'].sort());
});

test('nextProposalPaths: la pendiente viaja con la nueva, en orden; lo borrado no se ofrece', async () => {
  const { nextProposalPaths } = await import('../src/utils/ddlProposalState.js');
  const pending = { paths: [B] };
  assert.deepEqual(nextProposalPaths(pending, [C, 'src/App.tsx']), [B, C]);
  assert.deepEqual(nextProposalPaths(pending, [A]), [A, B], 'orden por prefijo temporal');
  assert.deepEqual(nextProposalPaths(pending, [B]), [B], 'fusionada en la misma: una sola');
  assert.deepEqual(nextProposalPaths(pending, ['src/App.tsx']), [], 'sin migraciones nuevas: sin propuesta nueva');
  assert.deepEqual(nextProposalPaths(pending, [C], [B]), [C], 'la pendiente borrada no se ofrece');
  assert.deepEqual(nextProposalPaths(null, [C]), [C]);
});

// 2026-10-21 (Pilates Brisa): un archivo de Wyrd (idempotente) que no cambia el esquema NO frena el lote.
import { continuesBatch } from '../src/utils/ddlProposalState.js';
test('continuesBatch: igual que !stopsBatch, salvo Wyrd + no_schema_change (el SQL de la IA sigue fail-closed)', () => {
  const wyrd = 'supabase/migrations/20000101000000_wyrd_accounts.sql';
  const roles = 'supabase/migrations/20261021090000_wyrd_roles_cliente.sql';
  const ia = 'supabase/migrations/20261021082757_create_pilates_brisa.sql';
  const noChange = { outcome: OUTCOME_UNVERIFIED, reason: 'no_schema_change' };
  assert.equal(continuesBatch(ia, { outcome: OUTCOME_APPLIED }), true);
  assert.equal(continuesBatch(wyrd, noChange), true, 'módulo ya aplicado: sigue');
  assert.equal(continuesBatch(roles, noChange), true, 'roles de Wyrd ya aplicados: sigue');
  assert.equal(continuesBatch(ia, noChange), false, 'el SQL de la IA que no cambia nada sigue siendo sospechoso');
  // un fallo REAL de un archivo de Wyrd, o cualquier otro "no sé", frena
  assert.equal(continuesBatch(wyrd, { outcome: OUTCOME_FAILED, reason: 'error:relation "x" does not exist' }), false);
  assert.equal(continuesBatch(wyrd, { outcome: OUTCOME_UNVERIFIED, reason: 'schema_after:timeout' }), false);
  assert.equal(continuesBatch(wyrd, { outcome: 'skipped', reason: 'no_db' }), false);
  assert.equal(continuesBatch('supabase/migrations/20261021_wyrd_mia.sql', noChange), false, 'sello incompleto: no es un archivo de Wyrd');
});

// 2026-10-22 (Pilates Brisa, 3.er intento): un doble clic en "Confirmar" lanzaba el lote DOS veces (cada migración corría dos veces).
import { tryAcquireApply, releaseApply } from '../src/utils/ddlProposalState.js';
test('candado del Aplicar: un solo lote a la vez por proyecto; se libera siempre; proyectos distintos no se estorban', async () => {
  assert.equal(tryAcquireApply('p1'), true);
  assert.equal(tryAcquireApply('p1'), false, 'el segundo clic no entra');
  assert.equal(tryAcquireApply('p2'), true, 'otro proyecto sí');
  releaseApply('p1');
  assert.equal(tryAcquireApply('p1'), true, 'liberado, vuelve a poder');
  releaseApply('p1'); releaseApply('p2');
  assert.equal(tryAcquireApply(''), false, 'sin clave no hay candado que tomar');
  assert.equal(tryAcquireApply(undefined), false);

  // La forma que usa el botón: dos "clics" casi simultáneos con un await en medio -> el lote corre UNA vez
  let batches = 0;
  const click = async () => {
    if (!tryAcquireApply('proyecto')) return;
    try { await new Promise((r) => setTimeout(r, 20)); batches += 1; } finally { releaseApply('proyecto'); }
  };
  await Promise.all([click(), click(), click()]);
  assert.equal(batches, 1);
  await click();
  assert.equal(batches, 2, 'después de terminar, un clic nuevo sí aplica');
  // aunque el lote falle, el candado se libera
  const failing = async () => { if (!tryAcquireApply('x')) return; try { throw new Error('boom'); } finally { releaseApply('x'); } };
  await failing().catch(() => {});
  assert.equal(tryAcquireApply('x'), true);
  releaseApply('x');
});

test('N2/7: isDdlOutcomeMessage reconoce el resultado de una migración y nada más', async () => {
  const { isDdlOutcomeMessage } = await import('../src/utils/ddlProposalState.js');
  assert.equal(isDdlOutcomeMessage('Migración aplicada: a.sql. [DDL_OUTCOME:applied:supabase/migrations/a.sql]'), true);
  assert.equal(isDdlOutcomeMessage('Listo. Cambié 1 archivo: HeroSection'), false);
  assert.equal(isDdlOutcomeMessage('Te propongo la migración [DDL_PROPOSED:supabase/migrations/a.sql]'), false);
  assert.equal(isDdlOutcomeMessage(undefined), false);
});
