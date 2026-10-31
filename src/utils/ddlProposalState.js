/**
 * ddlProposalState — QUÉ propuesta de DDL puede ejecutarse, decidido fuera de
 * la UI y sin tocar nada.
 *
 * POR QUÉ ES UN MÓDULO PURO Y NO ESTADO DEL COMPONENTE
 * ---------------------------------------------------
 * Aplicar un DDL es la única operación IRREVERSIBLE del sistema. Lo que decide
 * si el botón se pinta ejecutable no puede vivir en un `useState` que se
 * rehidrata, se remonta y se sincroniza con el padre por tres caminos distintos
 * (ChatInterface tiene exactamente ese problema documentado en su cabecera):
 * un estado de UI desfasado que habilita un `DROP TABLE` ya aplicado es
 * precisamente el fallo que esta cirugía no puede permitirse.
 *
 * Por eso el estado NO se guarda: se DERIVA, cada vez, de los mensajes del
 * chat, que son la única historia que sobrevive al remontaje del modal y al
 * refresh (forge_chat_messages). Mismo patrón que laneRouting.js y
 * ddlVerdict.js: función pura, sin I/O, verificable por tests.
 *
 * LA HISTORIA SE LEE DE DOS MARCAS
 * --------------------------------
 *   [DDL_PROPOSED:<path>[,<path>]]   el pipeline dejó migraciones escritas y
 *                                    sin aplicar. Formato IDÉNTICO al sufijo de
 *                                    telemetría (migrationPath.js), y se
 *                                    construye llamando a esa misma función
 *                                    para que los dos no puedan divergir.
 *   [DDL_OUTCOME:<outcome>:<paths>]  alguien ya pulsó el botón para esa
 *                                    propuesta y ESTE fue el veredicto del
 *                                    runner.
 *
 * La marca de resultado es un namespace PROPIO, no [DDL_APPLIED:]/[DDL_FAILED:]
 * de ddlVerdict.js: aquellas viven en forge_intent_log y su carga son las
 * TABLAS tocadas o el error de Postgres; ésta vive en el chat y su carga son
 * los PATHS, porque lo que tiene que resolver es "¿a qué propuesta se refiere?".
 * Compartir etiqueta volvería ambiguo un grep sobre cualquiera de los dos sitios.
 *
 * HISTORIAL ANTERIOR A CIRUGÍA 2: NO HAY NINGUNA PROPUESTA, Y ES CORRECTO
 * ----------------------------------------------------------------------
 * Este módulo NO parsea las marcas de Cirugía 1, y no es un olvido: es que no
 * hay nada que parsear. Las marcas de C1 —[DDL_PROPOSED:] incluida— se
 * escribieron SIEMPRE en el sufijo de `user_prompt` de forge_intent_log, por
 * AIOrchestrator.logIntent y MigrationRunner.logMigrationIntent. Ningún camino
 * las copia a forge_chat_messages, que es la ÚNICA tabla que este módulo lee.
 * Un chat generado antes de C2 no contiene marcas de ninguna familia.
 *
 * De ahí el comportamiento declarado sobre historial viejo, verificado en
 * server/ddlProposalState.test.js:
 *
 *   Cero propuestas. Cero ejecutables. Ningún botón, en ningún mensaje.
 *
 * Lo que eso significa en la práctica, dicho sin adornos: una migración
 * generada bajo C1 y NUNCA aplicada tampoco gana botón. Su mensaje no lleva
 * marca, así que para este módulo no existe. El camino es pedirla otra vez por
 * chat, lo que produce una propuesta nueva —con marca— sobre el mismo trabajo.
 * Es la dirección segura del error: no ofrecer de más sobre datos que no
 * podemos interpretar.
 *
 * Y por qué NO se parsea el formato viejo aunque apareciera: [DDL_APPLIED:] de
 * C1 carga TABLAS (`[DDL_APPLIED:notas_c1]` nombra la tabla, no el archivo).
 * Una propuesta se identifica por sus PATHS, así que esa marca no puede decir
 * a qué propuesta cierra sin adivinarlo — y adivinar de qué migración habla un
 * veredicto es justo lo que no se puede hacer sobre la única operación
 * irreversible del sistema. Por si acaso llegara al chat por otra vía (alguien
 * pega una línea de log), el resolutor la trata como texto: ni crea propuesta
 * ni cierra ninguna.
 *
 * LAS REGLAS, QUE SON DOS
 * -----------------------
 *  1. Sólo la propuesta MÁS RECIENTE del proyecto es ejecutable. Una propuesta
 *     anterior describe un schema que el modelo ya reemplazó al generar la
 *     siguiente; aplicarla es aplicar un plan viejo sobre una base que la
 *     propuesta nueva ya da por hecha. Las anteriores quedan `superseded`, sin
 *     acción posible.
 *  2. Una propuesta con veredicto NO vuelve a ser ejecutable, ni siquiera si
 *     falló. Reintentar el mismo SQL que la base ya rechazó da el mismo rechazo;
 *     el camino de un fallo es pedir la corrección por chat, lo que genera una
 *     propuesta NUEVA que supersede a la fallida por la regla 1.
 *
 * De las dos sale el invariante que hace seguro el botón: como mucho UNA
 * propuesta `executable` en todo el historial.
 *
 * Y sobreviven a que el historial esté RECORTADO —el chat guarda los últimos 30
 * en memoria y rehidrata 50 de la base— porque un veredicto nunca es más
 * antiguo que su propuesta: si la propuesta entra en la ventana, su veredicto
 * también. Ninguna ventana puede dejar una propuesta ya aplicada pareciendo
 * ejecutable.
 *
 * `unverified` NO ES UN ESTADO
 * ----------------------------
 * MigrationRunner distingue 'failed' (la base lo rechazó; se arregla el SQL) de
 * 'unverified' (pudo aplicarse y el instrumento no lo confirma; se mira a mano).
 * Los dos caen en el estado `failed` —ninguno de los dos vuelve a ser
 * ejecutable, y re-ejecutar un DDL que quizá YA corrió es justo lo que no se
 * debe ofrecer— pero el `outcome` crudo viaja intacto en la entrada resuelta,
 * porque la UI tiene que decir cosas opuestas en cada caso.
 *
 * Plain JS (no TS) para que sea importable desde `node --test`, igual que
 * laneRouting.js, ddlVerdict.js y ddlGuard.js. El tipado vive en
 * ddlProposalState.d.ts.
 */

import { isMigrationPath, ddlProposedTelemetry, WYRD_MIGRATION } from './migrationPath.js';

// --- Estados de una propuesta -------------------------------------------------

/** Es la última propuesta y nadie la ha ejecutado: el botón actúa. */
export const EXECUTABLE = 'executable';
/** Llegó una propuesta posterior. Sin acción: el plan que describe es viejo. */
export const SUPERSEDED = 'superseded';
/** El diff del schema demostró que se aplicó. */
export const APPLIED = 'applied';
/** Se ejecutó y no acabó aplicada (rechazo de la base, o veredicto no verificable). */
export const FAILED = 'failed';
/** El proyecto no tiene base de datos: no se ejecutó nada. */
export const SKIPPED = 'skipped';
/**
 * El usuario la descartó sin ejecutarla (2026-09-30, decisión de Samuel: una
 * migración vieja sin aplicar tapaba el resultado de cada pedido nuevo). No se
 * mandó NADA a la base; como las demás con veredicto, no vuelve a ser
 * ejecutable — el camino es pedirla otra vez por chat.
 */
export const DISMISSED = 'dismissed';

// --- Veredictos que el runner puede devolver ---------------------------------
// Mismos valores que MigrationOutcome en MigrationRunner.ts: la marca del chat
// transporta el veredicto TAL CUAL, sin traducirlo, para no perder el matiz
// entre 'failed' y 'unverified' por el camino.

export const OUTCOME_APPLIED = 'applied';
export const OUTCOME_FAILED = 'failed';
export const OUTCOME_UNVERIFIED = 'unverified';
export const OUTCOME_SKIPPED = 'skipped';
/** No es un veredicto del runner: lo escribe el botón "Descartar" del chat. */
export const OUTCOME_DISMISSED = 'dismissed';

const OUTCOMES = Object.freeze([
  OUTCOME_APPLIED,
  OUTCOME_FAILED,
  OUTCOME_UNVERIFIED,
  OUTCOME_SKIPPED,
  OUTCOME_DISMISSED,
]);

/** Estado que corresponde a cada veredicto ya emitido. */
const STATE_BY_OUTCOME = Object.freeze({
  [OUTCOME_APPLIED]: APPLIED,
  [OUTCOME_FAILED]: FAILED,
  // 'unverified' comparte estado con 'failed' —tampoco vuelve a ser ejecutable—
  // pero no comparte mensaje: ver la cabecera.
  [OUTCOME_UNVERIFIED]: FAILED,
  [OUTCOME_SKIPPED]: SKIPPED,
  [OUTCOME_DISMISSED]: DISMISSED,
});

/** Una marca de cualquiera de las dos familias, con su carga sin parsear. */
const MARK_RE = /\[DDL_(PROPOSED|OUTCOME):([^\]]*)\]/g;

/**
 * Normaliza una lista de paths de migración: recorta, descarta lo que no es una
 * migración y deduplica conservando el orden.
 *
 * El filtro por isMigrationPath es una GUARDA, no cosmética: lo que salga de
 * aquí es lo que el botón le pasa al runner para leerlo de forge_files y
 * ejecutarlo. Un mensaje de chat es texto, y aunque sólo se leen los del
 * asistente, el único path que este módulo deja pasar es
 * `supabase/migrations/*.sql`.
 *
 * @param {Iterable<string>} paths
 * @returns {string[]}
 */
export function normalizeProposalPaths(paths) {
  const out = [];
  for (const raw of paths ?? []) {
    const path = typeof raw === 'string' ? raw.trim() : '';
    if (!isMigrationPath(path)) continue;
    if (!out.includes(path)) out.push(path);
  }
  return out;
}

/** Clave de identidad de una propuesta: sus paths, en orden, tal como se marcan. */
function proposalKey(paths) {
  return paths.join(',');
}

/**
 * Marca de propuesta para el mensaje del asistente.
 *
 * Delega en ddlProposedTelemetry para que el formato del chat y el del
 * forge_intent_log sean literalmente el mismo código: si un día cambia, cambia
 * en los dos sitios a la vez o no cambia en ninguno.
 *
 * @param {Iterable<string>} paths
 * @returns {string} ` [DDL_PROPOSED:a,b]`, o '' si no hay migraciones
 */
export function ddlProposedMark(paths) {
  return ddlProposedTelemetry(paths);
}

/**
 * Marca de veredicto para el mensaje que el botón escribe tras ejecutar.
 *
 * `paths` tiene que ser el juego COMPLETO de la propuesta: es lo que la ata a
 * ella y no a otra.
 *
 * @param {string} outcome uno de OUTCOME_*
 * @param {Iterable<string>} paths
 * @returns {string} ` [DDL_OUTCOME:applied:a,b]`, o '' si la entrada no es válida
 */
export function ddlOutcomeMark(outcome, paths) {
  if (!OUTCOMES.includes(outcome)) return '';
  const list = normalizeProposalPaths(paths);
  if (list.length === 0) return '';
  return ` [DDL_OUTCOME:${outcome}:${proposalKey(list)}]`;
}

/**
 * Quita las marcas del texto que se le enseña al usuario.
 *
 * Las marcas viven en el CONTENIDO del mensaje (es lo que se persiste en
 * forge_chat_messages y lo que sobrevive al refresh), pero son maquinaria: lo
 * que el usuario ve es el botón. Se colapsan los espacios que deja el recorte
 * para que no queden huecos dobles a mitad de frase.
 *
 * @param {string} content
 * @returns {string}
 */
/** N2/7: ¿es el mensaje del resultado de una migración (lleva la marca [DDL_OUTCOME:])? Esa tarjeta se muestra siempre completa. */
export function isDdlOutcomeMessage(content) {
  return /\[DDL_OUTCOME:/.test(String(content ?? ''));
}

export function stripDdlMarks(content) {
  return String(content ?? '')
    .replace(MARK_RE, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+$/gm, '')
    .trim();
}

/**
 * Todas las propuestas del historial, en orden cronológico, con su estado.
 *
 * SÓLO se leen los mensajes del ASISTENTE. Un mensaje de usuario es texto que
 * escribe el usuario: si contara, teclear `[DDL_PROPOSED:…]` en el chat pintaría
 * un botón de ejecución. Las marcas las emite esta aplicación, y sólo en
 * mensajes del asistente.
 *
 * @param {{ role?: string, content?: string }[]} messages
 * @returns {{
 *   paths: string[],
 *   key: string,
 *   messageIndex: number,
 *   outcome: string|null,
 *   outcomeMessageIndex: number|null,
 *   state: string,
 * }[]}
 */
export function resolveDdlProposals(messages) {
  const proposals = [];
  const list = Array.isArray(messages) ? messages : [];

  for (let i = 0; i < list.length; i++) {
    const message = list[i];
    if (!message || message.role !== 'assistant') continue;
    const content = typeof message.content === 'string' ? message.content : '';
    if (content.length === 0) continue;

    // Un solo barrido por mensaje: propuestas y veredictos se procesan en el
    // ORDEN en que aparecen en el texto, no por familias. Es lo que hace que un
    // mensaje que llevara las dos marcas se lea como lo que dice, en vez de
    // depender de en qué orden barremos nosotros.
    MARK_RE.lastIndex = 0;
    let hit;
    while ((hit = MARK_RE.exec(content)) !== null) {
      const [, family, payload] = hit;

      if (family === 'PROPOSED') {
        const paths = normalizeProposalPaths(payload.split(','));
        if (paths.length === 0) continue;
        proposals.push({
          paths,
          key: proposalKey(paths),
          messageIndex: i,
          outcome: null,
          outcomeMessageIndex: null,
          state: EXECUTABLE,
        });
        continue;
      }

      // OUTCOME: `<outcome>:<paths>`. El path puede llevar cualquier cosa menos
      // `]`, así que se corta por el PRIMER `:` y el resto es la lista.
      const sep = payload.indexOf(':');
      if (sep === -1) continue;
      const outcome = payload.slice(0, sep).trim();
      if (!OUTCOMES.includes(outcome)) continue;
      const paths = normalizeProposalPaths(payload.slice(sep + 1).split(','));
      if (paths.length === 0) continue;

      // Resuelve la propuesta MÁS RECIENTE que aún no tenga veredicto y coincida
      // en paths. Buscar hacia atrás es lo correcto cuando un mismo juego de
      // paths se propuso dos veces: el veredicto cierra la propuesta viva, no
      // la que ya se cerró.
      const key = proposalKey(paths);
      for (let p = proposals.length - 1; p >= 0; p--) {
        if (proposals[p].key !== key || proposals[p].outcome !== null) continue;
        proposals[p].outcome = outcome;
        proposals[p].outcomeMessageIndex = i;
        break;
      }
    }
  }

  // Estados. La única que puede quedar ejecutable es la ÚLTIMA sin veredicto:
  // de ahí sale el invariante de "como mucho una executable".
  const lastIndex = proposals.length - 1;
  for (let p = 0; p < proposals.length; p++) {
    const proposal = proposals[p];
    if (proposal.outcome !== null) {
      proposal.state = STATE_BY_OUTCOME[proposal.outcome];
    } else {
      proposal.state = p === lastIndex ? EXECUTABLE : SUPERSEDED;
    }
  }

  return proposals;
}

/**
 * Texto plano y sin corchetes, para meterlo en un mensaje de chat.
 *
 * Los motivos que devuelve MigrationRunner ya vienen saneados, pero esto es lo
 * que separa un error de Postgres de la maquinaria del chat: un mensaje de la
 * base que contuviera `[DDL_OUTCOME:applied:…]` FABRICARÍA un veredicto al
 * releerse el historial. La defensa no puede depender de que el caller
 * saneara: se sanea aquí, que es donde el texto ajeno entra en el mensaje.
 *
 * @param {unknown} text
 * @returns {string}
 */
function plain(text) {
  return String(text ?? '')
    .replace(/[[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Nombre de archivo, sin el `supabase/migrations/` que llevan todos. */
function fileName(path) {
  const cut = String(path ?? '').lastIndexOf('/');
  return cut === -1 ? String(path ?? '') : String(path).slice(cut + 1);
}

/**
 * ¿Este veredicto DETIENE el lote?
 *
 * Sí para todo lo que no sea 'applied' — y eso incluye 'skipped' y
 * 'unverified', no sólo 'failed'. La regla no es "para si algo falla" sino
 * "sigue sólo mientras haya certeza de que lo anterior se aplicó":
 *
 *  - Las migraciones de un lote van ordenadas por su prefijo temporal porque
 *    DEPENDEN unas de otras (la que añade una columna presupone la que creó la
 *    tabla). Correr la siguiente sobre un schema que no es el que espera es
 *    aplicar DDL a ciegas.
 *  - 'unverified' es exactamente "no sé en qué estado quedó la base". Seguir
 *    desde ahí es construir sobre algo que no hemos podido leer.
 *  - 'skipped' (no hay base de datos) no va a mejorar en el archivo siguiente.
 *
 * Vive aquí, y no como un `if` dentro del componente, porque es la regla que
 * decide cuánto DDL irreversible corre de una tacada.
 *
 * @param {string} outcome veredicto de MigrationRunner para UN archivo
 * @returns {boolean}
 */
export function stopsBatch(outcome) {
  return outcome !== OUTCOME_APPLIED;
}

// ---------------------------------------------------------------------------
// Candado del "Aplicar" (2026-10-22, Pilates Brisa). El botón sólo se bloqueaba cuando la fase pasaba a 'applying', DESPUÉS de leer
// los archivos del servidor: en esa ventana (cientos de milisegundos) un segundo clic o un Enter lanzaba un SEGUNDO lote. Cada
// migración corría dos veces: la segunda "sin cambio" (UNVERIFIED) o con "relation already exists", y el aviso de fallo borraba del
// proyecto el archivo de una migración que SÍ se había aplicado. El candado es sincrónico y vale para todo el proceso: dos
// botones, dos clics o dos renders no pueden aplicar el mismo proyecto a la vez.
// ---------------------------------------------------------------------------
const APPLYING = new Set();

/** @returns {boolean} true si este llamador se quedó con el candado; false si ya hay un lote aplicándose. */
export function tryAcquireApply(key) {
  const k = String(key ?? '');
  if (k === '' || APPLYING.has(k)) return false;
  APPLYING.add(k);
  return true;
}

export function releaseApply(key) {
  APPLYING.delete(String(key ?? ''));
}

const WYRD_SQL_PATH = /(?:^|\/)\d{14}_wyrd_[a-z0-9_]+\.sql$/;

/**
 * ¿El lote SIGUE después de este archivo? (2026-10-21, Pilates Brisa)
 *
 * Igual que `!stopsBatch`, con UNA excepción: el SQL que escribe Wyrd (módulos y roles: `<sello>_wyrd_*.sql`) es idempotente
 * a propósito, y "el esquema no cambió" es lo ESPERADO cuando ya estaba aplicado. Frenar el lote por eso dejaba sin aplicar
 * las migraciones de la IA que venían detrás (y el formulario sin su función). El freno fail-closed sigue para el SQL de la IA,
 * donde un no-op silencioso sí es sospechoso, y para cualquier fallo REAL de un archivo de Wyrd.
 *
 * @param {string} path migración recién ejecutada
 * @param {{ outcome?: string, reason?: string | null }} result lo que devolvió el runner
 * @returns {boolean}
 */
export function continuesBatch(path, result) {
  if (!stopsBatch(result?.outcome ?? '')) return true;
  return WYRD_SQL_PATH.test(String(path ?? '')) && result?.outcome === OUTCOME_UNVERIFIED && String(result?.reason ?? '').includes('no_schema_change');
}

/**
 * ¿HASTA DÓNDE LLEGÓ la migración que no acabó aplicada?
 *
 * 'failed' cubre dos mundos incompatibles, y el reason del runner los separa:
 *
 *   error:…            se EJECUTÓ y la base la rechazó (sintaxis, permisos,
 *                      tabla ya existente). Lo pone ddlVerdict cuando la base
 *                      habló.
 *   project_lookup:…   NO se ejecutó: MigrationRunner cortó ANTES de mandar
 *   missing_file:…     nada a la base (no pudo leer el proyecto, ni el archivo,
 *   empty_migration    el archivo estaba vacío, o no pudo fotografiar el schema
 *   schema_before:…    previo, y sin foto previa no hay veredicto posible).
 *
 * Decir "la base de datos rechazó tu migración" cuando nunca salió del cliente
 * manda a alguien a arreglar un SQL que la base no ha visto. Son diagnósticos
 * distintos y el mensaje tiene que distinguirlos.
 *
 * Lo desconocido se nombra como desconocido: un reason que no encaje en ninguna
 * de las dos listas sale con la redacción neutra. Si mañana aparece un motivo
 * nuevo, el peor caso es un mensaje menos específico — nunca uno que afirme algo
 * que no sabemos.
 *
 * @param {string} reason
 * @returns {'rejected'|'never_ran'|'unknown'}
 */
function executionReach(reason) {
  const text = String(reason ?? '');
  if (text.startsWith('error:')) return 'rejected';
  const cutBeforeExecuting = [
    'project_lookup:',
    'missing_file:',
    'empty_migration',
    'schema_before:',
  ];
  if (cutBeforeExecuting.some(prefix => text.startsWith(prefix))) return 'never_ran';
  return 'unknown';
}

/**
 * ¿Qué archivos de migración ya no sirven y se quitan del proyecto?
 * (2026-09-30, decisión de Samuel: una migración que no se va a aplicar sólo
 * genera fricción — y es un riesgo: otra herramienta que aplique la carpeta
 * `supabase/migrations` entera la correría.)
 *
 *   dismissed                  → todos los de la propuesta (nunca llegaron a la base).
 *   failed, la base la rechazó → SÓLO el que falló (2026-10-20, Samuel: un fallo no borra lo
 *   o nunca se ejecutó            que no falló). Los ya aplicados son historia real y los que ni
 *                                 se intentaron se QUEDAN pendientes.
 *
 * Nunca se quita una migración de Wyrd (`<sello>_wyrd_*.sql`: el SQL de un módulo o un rol
 * nuevo), en ningún veredicto: sin ella el módulo quedaría instalado sin su base.
 *   unverified                 → ninguno: pudo haber corrido, y el archivo es la
 *                                única pista de qué cambió en la base.
 *   applied / skipped          → ninguno (historia real / sigue pendiente de base).
 *
 * Sólo devuelve `supabase/migrations/*.sql` (normalizeProposalPaths).
 *
 * @param {{ outcome: string, paths: Iterable<string>, appliedPaths?: Iterable<string>, reason?: string|null }} result
 * @returns {string[]}
 */
export function migrationFilesToRemove(result) {
  const paths = normalizeProposalPaths(result?.paths);
  const removable = (p) => !WYRD_MIGRATION.test(p);
  if (result?.outcome === OUTCOME_DISMISSED) return paths.filter(removable);
  if (result?.outcome !== OUTCOME_FAILED) return [];
  const reach = executionReach(result?.reason);
  if (reach !== 'rejected' && reach !== 'never_ran') return [];
  const applied = normalizeProposalPaths(result?.appliedPaths);
  // El lote se aplica en orden y se detiene en la primera que falla: esa es la primera sin aplicar.
  const failed = paths.find((p) => !applied.includes(p));
  return failed && removable(failed) ? [failed] : [];
}

/**
 * El mensaje que el botón escribe en el chat tras ejecutar: el texto que lee el
 * usuario MÁS la marca que cierra la propuesta.
 *
 * Se construye aquí, junto al parser, por una razón concreta: lo que se escribe
 * tiene que volver a leerse como el mismo veredicto sobre la MISMA propuesta.
 * Que las dos mitades vivan en el mismo módulo es lo que permite probar esa ida
 * y vuelta en vez de confiar en ella.
 *
 * Los cuatro veredictos dicen cosas distintas porque piden acciones distintas:
 *  applied     → hecho, y qué tablas se movieron.
 *  failed      → la base lo rechazó: se ARREGLA EL SQL, por chat.
 *  unverified  → pudo aplicarse y no se puede confirmar: se MIRA A MANO. Jamás
 *                "vuelve a intentarlo": re-ejecutar un DDL que quizá ya corrió
 *                es el consejo peligroso.
 *  skipped     → no había base de datos; no se ejecutó nada.
 *
 * @param {{
 *   outcome: string,
 *   paths: Iterable<string>,
 *   appliedPaths?: Iterable<string>,
 *   tables?: Iterable<string>,
 *   reason?: string|null,
 *   failedPath?: string|null,
 * }} result
 * @param {'es' | 'en'} [lang] idioma del texto (i18n de Wyrd, ítem 5.4); sin
 *   él, español. La marca de cierre es la misma en los dos: es lo único que
 *   se relee del historial.
 * @returns {string} contenido completo del mensaje, marca incluida
 */
export function buildOutcomeMessage(result, lang = 'es') {
  const en = lang === 'en';
  const paths = normalizeProposalPaths(result?.paths);
  const outcome = result?.outcome;
  const mark = ddlOutcomeMark(outcome, paths);
  if (mark === '') return '';

  const applied = normalizeProposalPaths(result?.appliedPaths);
  const tables = [];
  for (const t of result?.tables ?? []) {
    const table = plain(t);
    if (table && !tables.includes(table)) tables.push(table);
  }
  const reason = plain(result?.reason);
  const failedPath = typeof result?.failedPath === 'string' ? result.failedPath : null;
  const failed = plain(fileName(failedPath ?? paths[applied.length] ?? paths[0]));
  const names = paths.map(fileName).join(', ');
  // Un lote se detiene en el archivo que dio el veredicto; los que van DESPUÉS
  // no se intentaron siquiera. "No se aplicó" y "ni se intentó" no son lo mismo
  // para quien va a mirar su base de datos.
  const stoppedAt = failedPath ? paths.indexOf(failedPath) : -1;
  const untouched = stoppedAt >= 0 ? paths.slice(stoppedAt + 1) : [];

  const parts = [];

  if (outcome === OUTCOME_APPLIED) {
    parts.push(en ? `Migration applied: ${names}.` : `Migración aplicada: ${names}.`);
    parts.push(
      tables.length > 0
        ? (en ? `The project's schema changed in: ${tables.join(', ')}.` : `El schema del proyecto cambió en: ${tables.join(', ')}.`)
        : (en ? "The project's schema changed." : 'El schema del proyecto cambió.')
    );
    // Un apply real NO se degrada porque su telemetría fallara, pero tampoco se
    // calla: es exactamente el fallo que la Cirugía 1 vino a matar.
    if (reason) parts.push(en ? `Note: ${reason}.` : `Aviso: ${reason}.`);
  } else if (outcome === OUTCOME_FAILED) {
    const reach = executionReach(reason);
    const detail = reason ? `: ${reason}.` : '.';
    if (reach === 'rejected') {
      parts.push(en ? `The database rejected ${failed}${detail}` : `La base de datos rechazó ${failed}${detail}`);
      parts.push(en ? 'Nothing from that migration was applied.' : 'No se aplicó nada de esa migración.');
    } else if (reach === 'never_ran') {
      // Nada salió del cliente: el SQL no es el sospechoso.
      parts.push(en ? `I never got to run ${failed}${detail}` : `No llegué a ejecutar ${failed}${detail}`);
      parts.push(en ? 'Nothing was sent to your database: the SQL was never attempted.' : 'No se envió nada a tu base de datos: el SQL no llegó a intentarse.');
    } else {
      parts.push(en ? `${failed} was not applied${detail}` : `${failed} no se aplicó${detail}`);
    }
    parts.push(
      en
        ? "Ask me again here and I'll generate a new proposal; this one can no longer be retried."
        : 'Pídemelo de nuevo aquí y generaré una propuesta nueva; ésta ya no se puede reintentar.'
    );
  } else if (outcome === OUTCOME_UNVERIFIED && String(reason ?? '').includes('no_schema_change')) {
    // N1/8: la base no se quejó; el medidor solo mira columnas, y una función, un permiso o una política no las mueve. No suena a fallo.
    parts.push(
      en
        ? `I ran ${failed} and the database gave no error. Wyrd cannot confirm this change because it touches something it does not measure (functions, permissions or row-level security). If what you expected already works, there is nothing to do; if not, tell me and I will check it. I will not run it again on my own.`
        : `Ejecuté ${failed} y la base no dio ningún error. Wyrd no puede confirmar este cambio porque toca algo que no mide (funciones, permisos o seguridad por filas). Si lo que esperabas ya funciona, no hace falta hacer nada; si no, dímelo y lo reviso. No la vuelvo a ejecutar por mi cuenta.`
    );
  } else if (outcome === OUTCOME_UNVERIFIED) {
    parts.push(
      en
        ? `I ran ${failed}, but the schema shows no change${reason ? ` (${reason})` : ''}.`
        : `Ejecuté ${failed}, pero el schema no muestra ningún cambio${reason ? ` (${reason})` : ''}.`
    );
    parts.push(
      en
        ? 'It may have applied without the diff seeing it (RLS, indexes or permissions are outside ' +
          "what it measures), or it may have done nothing. Check it in your database before asking " +
          "again: I won't re-run DDL that may already have run."
        : 'Puede que se aplicara y el diff no lo vea (RLS, índices o permisos quedan fuera de lo que ' +
      'mide), o puede que no hiciera nada. Revísalo en tu base antes de volver a pedirlo: no ' +
      'reejecuto un DDL que quizá ya corrió.'
    );
  } else if (outcome === OUTCOME_DISMISSED) {
    parts.push(en ? `Discarded the proposal ${names}.` : `Descarté la propuesta ${names}.`);
    parts.push(
      en
        ? 'Nothing was run against your database.'
        : 'No se ejecutó nada en tu base de datos.'
    );
  } else {
    parts.push(en ? "This project doesn't have a database yet, so I didn't run anything." : 'Este proyecto todavía no tiene base de datos, así que no ejecuté nada.');
    parts.push(
      en
        ? 'The migration is still saved in the project. Connect a database and ask me again here.'
        : 'La migración sigue guardada en el proyecto. Conecta una base de datos y vuelve a pedírmelo ' +
      'por aquí.'
    );
  }

  // Un lote que se cortó a la mitad: lo que YA se aplicó no se deshace —cada
  // archivo es su propia llamada y su propia transacción— y callarlo dejaría al
  // usuario creyendo que la base sigue intacta.
  if (outcome !== OUTCOME_APPLIED && applied.length > 0) {
    parts.push(en ? `These had already been applied: ${applied.map(fileName).join(', ')}.` : `Sí se habían aplicado antes: ${applied.map(fileName).join(', ')}.`);
  }
  if (untouched.length > 0) {
    parts.push(en ? `And I never touched: ${untouched.map(fileName).join(', ')}.` : `Y no llegué a tocar: ${untouched.map(fileName).join(', ')}.`);
  }
  // Lo que se quita del proyecto se DICE, con la misma regla que lo quita.
  const removed = migrationFilesToRemove(result);
  if (removed.length > 0) {
    const list = removed.map(fileName).join(', ');
    parts.push(
      en
        ? `I removed from the project the migration file${removed.length === 1 ? '' : 's'} that won't be applied: ${list} (recoverable from the version history).`
        : `Quité del proyecto ${removed.length === 1 ? 'el archivo de migración que' : 'los archivos de migración que'} no se ${removed.length === 1 ? 'va' : 'van'} a aplicar: ${list} (se puede recuperar desde el historial de versiones).`
    );
  }

  return `${parts.join(' ')}${mark}`;
}

/**
 * Migraciones que el chat registra como propuestas y NO aplicadas: pendiente,
 * reemplazada, descartada, sin base, o rechazada por la base. NO incluye
 * 'unverified' (pudo haber corrido). Sirve para que la lista de "qué objeto
 * se definió dónde" no trate como historia de la base lo que nunca llegó a
 * ella (2026-10-01: la IA escribió un ALTER sobre una tabla que sólo existía
 * en un .sql nunca aplicado).
 *
 * @param {{ role?: string, content?: string }[]} messages
 * @returns {string[]}
 */
export function unappliedMigrationPaths(messages) {
  const applied = new Set();
  const unapplied = [];
  for (const proposal of resolveDdlProposals(messages)) {
    const maybeRan = proposal.state === APPLIED || proposal.outcome === OUTCOME_UNVERIFIED;
    for (const path of proposal.paths) {
      if (maybeRan) applied.add(path);
      else if (!unapplied.includes(path)) unapplied.push(path);
    }
  }
  return unapplied.filter((p) => !applied.has(p));
}

/**
 * Paths de la propuesta que deja este turno. Si ya había una pendiente, la
 * nueva la INCLUYE (se aplican juntas, en orden de su prefijo temporal), en vez
 * de dejarla reemplazada: así un cambio sin relación no la mata.
 * Lo que este turno borró no entra.
 *
 * @param {{ paths: string[] } | null | undefined} previous la ejecutable antes del turno
 * @param {Iterable<string>} modifiedFiles archivos escritos en el turno
 * @param {Iterable<string>} [removedFiles] archivos borrados en el turno
 * @returns {string[]} [] si el turno no escribió migraciones
 */
export function nextProposalPaths(previous, modifiedFiles, removedFiles = []) {
  const removed = new Set(removedFiles ?? []);
  const fresh = normalizeProposalPaths(modifiedFiles).filter((p) => !removed.has(p));
  if (fresh.length === 0) return [];
  const carried = normalizeProposalPaths(previous?.paths ?? []).filter((p) => !removed.has(p));
  return normalizeProposalPaths([...carried, ...fresh]).sort();
}

/**
 * La propuesta ejecutable del historial, si la hay.
 *
 * Es lo que el botón vuelve a llamar EN EL MOMENTO DEL CLICK: entre el render y
 * el click pudo entrar otra propuesta (o el veredicto de ésta desde otra
 * pestaña rehidratada), y el estado con el que se pintó ya no vale. Si esto
 * devuelve null, o algo que no es la propuesta que se pulsó, no se ejecuta.
 *
 * @param {{ role?: string, content?: string }[]} messages
 * @returns {object|null}
 */
export function findExecutableProposal(messages) {
  const proposals = resolveDdlProposals(messages);
  for (const proposal of proposals) {
    if (proposal.state === EXECUTABLE) return proposal;
  }
  return null;
}

/**
 * ¿Es ESTA propuesta —la que se pulsó— la ejecutable AHORA?
 *
 * @param {{ role?: string, content?: string }[]} messages historial actual
 * @param {{ key?: string }} proposal la propuesta con la que se pintó el botón
 * @returns {boolean}
 */
export function isStillExecutable(messages, proposal) {
  if (!proposal || typeof proposal.key !== 'string') return false;
  const current = findExecutableProposal(messages);
  return current !== null && current.key === proposal.key;
}
