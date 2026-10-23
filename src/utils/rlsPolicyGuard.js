/**
 * rlsPolicyGuard — BLOQUE 1 (cirugía G-2): un guard determinista sobre el
 * CONTENIDO SQL de un lote de migraciones, que detecta políticas RLS que
 * abren escritura pública sobre una tabla con columna de rol/permisos.
 *
 * EL AGUJERO QUE ESTO TAPA
 * ------------------------
 * Medido en vivo sobre un proyecto cliente: Wyrd generó una Edge Function
 * correcta (`supabase/functions/manage-users/index.ts`) con el comentario
 * "This is the ONLY place where privileged mutations occur", y EN LA MISMA
 * corrida generó una migración cuyo propio plan decía: "Adds RLS policies
 * for public insert and update so the invite and role-assignment flows work
 * without auth sessions". Resultado: cualquier visitante con la consola del
 * navegador podía hacer un UPDATE directo sobre `app_users` y asignarse
 * `role='admin'`. La Edge Function quedaba decorativa.
 *
 * No se resuelve con prompt — precedente G-1 (`src/utils/planGuard.js`): una
 * regla dura que el modelo incumple se resuelve con un guard determinista,
 * nunca con más texto en el system prompt.
 *
 * BLOQUE 1-BIS — DE LISTA DE PROHIBIDOS A LISTA DE PERMITIDOS
 * -------------------------------------------------------------
 * La primera versión de este guard enumeraba qué era peligroso: "INSERT,
 * UPDATE o ALL". El checkpoint en vivo sobre Vertigo
 * (087ddaf3-6236-47ae-ba72-bc96887a9691) enseñó por qué una enumeración de
 * prohibidos no cierra la categoría: el guard eliminó correctamente las
 * políticas públicas de insert y update, pero dejó viva ésta:
 *
 *   create policy "public_delete_app_users"
 *     on public.app_users
 *     for delete
 *     using (true);
 *
 * DELETE público sobre la tabla de usuarios — cualquier visitante borra a
 * todos los administradores desde la consola del navegador. `DELETE` no
 * estaba en la lista de prohibidos porque nadie lo puso; ésa es exactamente
 * la falla estructural de enumerar lo malo. Desde BLOQUE 1-BIS el criterio
 * está invertido: sobre una tabla con columna de rol, la ÚNICA política
 * pública/anónima ACEPTABLE es SELECT (`ALLOWED_PUBLIC_COMMANDS`). Cualquier
 * otra —DELETE, INSERT, UPDATE, ALL, o una forma futura que hoy no existe—
 * cae. Esto cierra la categoría entera en vez de los casos que se nos
 * ocurrieron, la misma doctrina fail-closed que ya documenta la cabecera de
 * `migrationGate.js` ("ante la duda, true"): un falso positivo cuesta una
 * política de más eliminada, un falso negativo cuesta un agujero de
 * privilegios, y la asimetría decide el default.
 *
 * LA CONDICIÓN PELIGROSA — LAS TRES A LA VEZ
 * -------------------------------------------
 *  (1) una política RLS que concede cualquier operación DISTINTA de SELECT
 *  (2) a un rol público/anónimo (`anon`, `public`, o sin cláusula `TO` —que
 *      en Postgres cae por defecto a PUBLIC)
 *  (3) sobre una tabla que tiene una columna de rol/permisos
 *
 * Una política pública de SELECT sobre una tabla de productos no dispara
 * nada. Una política de INSERT restringida a `authenticated` tampoco: la
 * asimetría de riesgo está en la escritura pública sobre una tabla que
 * decide privilegios, no en RLS pública en general — y una tabla SIN columna
 * de rol no se toca, haga lo que haga su RLS: el alcance de este guard son
 * las tablas de permisos, no la seguridad general del proyecto.
 *
 * "TABLA CON COLUMNA DE ROL" — CÓMO SE IDENTIFICA, Y EL ANCLAJE
 * ---------------------------------------------------------------
 * INTOCADO por BLOQUE 1-BIS. Por el propio DDL del lote (`CREATE TABLE` /
 * `ALTER TABLE ... ADD COLUMN`), contra el set cerrado `ROLE_COLUMN_NAMES`.
 * La comparación es SIEMPRE por IDENTIFICADOR COMPLETO, nunca por subcadena
 * ni por regex de límite de palabra: un `\b` de regex no separa `control` de
 * `rol` (son la misma "palabra" para el motor de regex, `_` y letras son
 * todos `\w`), así que un anclaje por `\b` habría dejado pasar el mismo falso
 * positivo. La única forma de que "una tabla llamada `roles_de_juego`" o "una
 * columna llamada `control`" no disparen el guard es no buscar subcadenas en
 * el SQL crudo en ningún punto: aquí se extrae cada identificador de columna
 * como token completo (`CREATE TABLE (...)`, `ADD COLUMN <nombre>`) y se
 * compara con `===` contra el set, tras normalizar comillas/mayúsculas.
 * `roles_de_juego` no es igual a `roles`; `control` no es igual a `role`.
 * Precedente medido: C2-3, donde el literal `'rol'` hizo match dentro de
 * `"control"`.
 *
 * FAIL-CLOSED
 * -----------
 * INTOCADO por BLOQUE 1-BIS. Un archivo cuyo contenido no es una cadena
 * legible (no string, vacío) no puede analizarse para NINGUNA de las tres
 * condiciones — ni para descartar las políticas, ni para encontrar las
 * tablas con columna de rol. Ante esa duda el veredicto es peligroso, con
 * `reason: 'unparseable'`: no hay `table`/`policy` que reportar porque no hay
 * nada que se haya podido leer, pero `dangerous` sigue en `true`. La
 * asimetría lo justifica, mismo razonamiento que `migrationGate.js`.
 *
 * EL GATEO SIGUE SIENDO POR CONTENIDO, NO POR intent.type
 * ---------------------------------------------------------
 * Decisión deliberada, no un descuido: la etiqueta la produce un LLM y un
 * guard de seguridad no puede depender de que el clasificador haya acertado
 * — misma doctrina que C-D. No se "arregla" gateándolo a `database_change`.
 *
 * FORMA DEL VEREDICTO
 * -------------------
 * No un booleano pelado: cada hallazgo trae `table`, `policy`, `command` y el
 * `statement` SQL exacto que lo disparó (para poder eliminarlo sin tocar el
 * resto del archivo), porque ese detalle viaja al aviso del usuario y a la
 * telemetría.
 *
 * LOS COMENTARIOS HUÉRFANOS (BLOQUE 1-BIS, CAMBIO 2)
 * -----------------------------------------------------
 * El mismo checkpoint de Vertigo enseñó un segundo fallo: al eliminar una
 * política, la primera versión dejaba vivo el comentario SQL que la
 * introducía —
 *
 *   -- Allow anyone to insert new rows (required for the invite flow without auth)
 *
 * — con la política ya borrada debajo. No es cosmético: esa migración vuelve
 * al modelo como contexto de schema en corridas posteriores, y dejar escrito
 * "allow anyone to insert" es dejarle instrucciones para reabrir el agujero
 * que este guard acaba de cerrar. `removeDangerousPolicies` ahora se lleva,
 * junto con la política, el bloque de comentarios `--` pegado
 * INMEDIATAMENTE encima (sin línea en blanco de por medio) y colapsa a lo
 * sumo una línea en blanco en la costura — conservador a propósito: sólo
 * toca lo pegado a la política que elimina, nunca la cabecera del archivo ni
 * un comentario separado por una línea en blanco.
 *
 * BLOQUE 1-TER — EXIGIR QUE RLS ESTÉ ENCENDIDA
 * -----------------------------------------------
 * El segundo checkpoint en vivo sobre Vertigo (087ddaf3-6236-47ae-ba72-
 * bc96887a9691) generó una tabla `app_users` con columna `role`, CERO
 * políticas RLS, y —lo que importa— sin
 * `alter table public.app_users enable row level security;`. Una tabla del
 * esquema `public` sin RLS habilitada es accesible con la clave anónima SIN
 * NINGUNA restricción: select, insert, update y delete desde la consola del
 * navegador. Un agujero mayor que el del primer checkpoint, y que el guard
 * de políticas no podía ver: inspecciona políticas, y aquí no había ninguna
 * que inspeccionar. Diagnóstico: la lista de permitidos de BLOQUE 1-BIS
 * decide qué políticas son aceptables, pero no exige que el mecanismo esté
 * encendido — una lista de permitidos sobre un sistema apagado no permite
 * nada, LO PERMITE TODO.
 *
 * La comprobación es una SEGUNDA condición, INDEPENDIENTE de la de
 * políticas. Originalmente compartía la misma fuente de verdad que la
 * comprobación de políticas (`roleTables`, "tabla con columna de rol") —
 * desde G-5 (ver más abajo) YA NO: dispara para cualquier tabla que el lote
 * CREA, tenga o no columna de rol; `roleTables` sigue intacta y sigue
 * alimentando SÓLO la comprobación de políticas. Si el lote crea o altera
 * una tabla que corresponda y esa tabla no queda con
 * `ENABLE ROW LEVEL SECURITY` en el mismo lote, el guard añade la sentencia
 * `alter table <tabla> enable row level security;` inmediatamente después
 * del `CREATE TABLE` correspondiente (o del último `ALTER TABLE` sobre esa
 * tabla si no hay `CREATE` en el lote — ese respaldo por ALTER sigue
 * reservado a tablas de rol, ver G-5), antes de cualquier política — el
 * orden importa, una política antes de habilitar RLS es SQL válido pero
 * confuso de leer. Fail-closed, mismo razonamiento que el resto del módulo:
 * ante SQL ilegible el veredicto es "falta RLS", y añadir de más sobre una
 * tabla que ya la tenía es inocuo (la sentencia es idempotente en
 * Postgres), mientras que añadir de menos deja una tabla abierta al mundo.
 *
 * QUÉ NO HACE esta comprobación, a propósito: no inventa políticas. Si la
 * tabla queda con RLS encendida y sin ninguna política, el acceso anónimo
 * queda CERRADO —el lado seguro—; que la pantalla de admin no pueda leer es
 * un problema funcional VISIBLE (el aviso lo dice), no un agujero
 * silencioso. Inventar una política de lectura sería el guard tomando
 * decisiones de producto que no le corresponden.
 *
 * BRIEF G-3 — LA ALARMA 'unparseable' SE CONECTA
 * -------------------------------------------------
 * `evaluateRlsPolicies` ya devolvía, desde el primer bloque, un finding
 * `reason: 'unparseable'` con `dangerous: true` cuando el SQL de una
 * migración era ilegible — pero nada consumía esa señal: AIOrchestrator la
 * descartaba, ningún sufijo de telemetría la recogía y `rlsPolicyWarnings`
 * no producía aviso para ella. Un guard que detecta que no pudo revisar algo
 * y se calla es el mismo patrón de fallo que este módulo entero existe para
 * matar. `rlsUnreadableTelemetry` (marca `[RLS_UNREADABLE:...]`) y el nuevo
 * caso en `rlsPolicyWarnings` cierran esa alarma — decisión ya tomada: se
 * avisa y la corrida SIGUE, no se retira el botón de aprobación.
 *
 * G-5 — BLOQUE 1-TER YA NO SE LIMITA A TABLAS DE ROL (QUEUE ítem 0)
 * ---------------------------------------------------------------------
 * Diagnóstico en vivo sobre Vertigo (087ddaf3-6236-47ae-ba72-bc96887a9691),
 * corrida `control_cd_g4`: `create table public.control_cd_g4 (id serial
 * primary key, note text);` — CERO columnas de rol, CERO `enable row level
 * security`, CERO políticas. El guard no dijo nada, y estaba en lo correcto
 * SEGÚN su alcance de entonces: `roleTables` sólo contenía tablas con una
 * columna del set cerrado, y esta no tenía ninguna. El resultado medido: una
 * tabla del esquema `public` completamente abierta —select/insert/update/
 * delete con la clave anónima— sin que nada lo avisara, sólo porque no era
 * una tabla de "permisos".
 *
 * Decisión (sesión de diagnóstico, ítem 0 de QUEUE.md): la condición de
 * BLOQUE 1-TER dispara ahora para CUALQUIER tabla que este lote crea con
 * `CREATE TABLE`, tenga o no columna de rol — `tablesRequiringRls` es la
 * unión de `roleTables` (sin cambios, sigue alimentando la comprobación de
 * políticas de arriba) y de toda tabla con ancla de `CREATE TABLE` en el
 * lote. La comprobación de POLÍTICAS PÚBLICAS PELIGROSAS (BLOQUE 1-BIS) NO
 * se toca — sigue limitada a `roleTables`: un insert público sin auth sobre
 * una tabla sin columna de rol (un formulario de reseñas, de contacto, de
 * leads) es una decisión de producto legítima del usuario final, no un
 * agujero de escalación de privilegios, y este guard no la reescribe solo.
 *
 * Deliberadamente NO se amplía a `ALTER TABLE ... ADD COLUMN`: una tabla
 * PREEXISTENTE que sólo recibe una columna nueva en este lote puede llevar
 * RLS encendida desde una migración anterior fuera de este lote —el guard
 * no tiene visibilidad de eso—, así que tratar ese ALTER como "falta RLS"
 * dispararía sobre el caso más común (ampliar una tabla ya protegida), no
 * sobre el agujero real (una tabla nueva que nace sin ningún candado). El
 * ALTER como ancla de inserción se mantiene intacto para su uso original:
 * una tabla de rol preexistente que amplía con una columna de rol y no trae
 * `CREATE TABLE` en el lote.
 *
 * Plain JS (no TS) para que sea importable desde `node --test`, igual que
 * migrationGate.js, migrationPath.js y planGuard.js. El tipado vive en
 * rlsPolicyGuard.d.ts.
 */

/**
 * Set cerrado de nombres de columna que marcan una tabla como "de rol o
 * permisos". Congelado y exportado: es la única superficie de configuración
 * de qué cuenta como columna de rol, documentada aquí y en ningún otro sitio.
 */
export const ROLE_COLUMN_NAMES = Object.freeze([
  'role',
  'roles',
  'is_admin',
  'permissions',
  'permission',
  'user_role',
]);

const ROLE_COLUMN_SET = new Set(ROLE_COLUMN_NAMES);

/** Palabras clave de restricción de tabla, no de columna: no cuentan como columna. */
const TABLE_CONSTRAINT_KEYWORDS = new Set([
  'constraint',
  'primary',
  'foreign',
  'unique',
  'check',
  'exclude',
  'like',
]);

/**
 * BLOQUE 1-BIS — lista de PERMITIDOS, no de prohibidos. La única operación
 * pública aceptable sobre una tabla con columna de rol es SELECT; cualquier
 * otra (`DELETE` incluido — el caso real que motivó la inversión) cae. Ver
 * la cabecera del módulo.
 */
const ALLOWED_PUBLIC_COMMANDS = new Set(['SELECT']);

/** Roles que cuentan como "público/anónimo" para efectos de esta guarda. */
const PUBLIC_ROLES = new Set(['public', 'anon']);

/**
 * Un identificador SQL, listo para COMPARAR: comillas dobles fuera,
 * calificación de esquema (`public.app_users` → `app_users`) fuera,
 * minúsculas. Se usa SÓLO para comparar contra el set cerrado o entre sí —
 * nunca para mostrarlo al usuario.
 *
 * @param {unknown} raw
 * @returns {string} '' cuando no hay nada comparable.
 */
function normalizeIdentifier(raw) {
  if (typeof raw !== 'string') return '';
  let s = raw.trim();
  const parts = s.split('.');
  s = parts[parts.length - 1].trim();
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) s = s.slice(1, -1);
  return s.toLowerCase();
}

/**
 * El mismo identificador, para MOSTRAR: comillas y calificación de esquema
 * fuera, pero el case tal como lo escribió el modelo. Es lo que viaja al
 * aviso del usuario ("Política de escritura pública sobre <tabla>").
 *
 * @param {unknown} raw
 * @returns {string}
 */
function displayIdentifier(raw) {
  if (typeof raw !== 'string') return '';
  let s = raw.trim();
  const parts = s.split('.');
  s = parts[parts.length - 1].trim();
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) s = s.slice(1, -1);
  return s;
}

/**
 * El bloque `(...)` que arranca en `text[openIndex]` (que debe ser `(`),
 * respetando paréntesis anidados (tipos como `varchar(255)`, `CHECK(...)`).
 * No sabe de literales de cadena con paréntesis dentro — heurística, como el
 * resto de este módulo — pero eso sólo afecta a un `DEFAULT` con un paréntesis
 * suelto dentro de una comilla, caso que no aparece en el DDL de columnas de
 * rol que esta guarda necesita leer.
 *
 * @param {string} text
 * @param {number} openIndex
 * @returns {{ body: string, end: number } | null} null si el paréntesis nunca cierra.
 */
function extractParenBody(text, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return { body: text.slice(openIndex + 1, i), end: i };
    }
  }
  return null;
}

/**
 * Divide el cuerpo de un `CREATE TABLE (...)` por comas de nivel superior
 * (fuera de cualquier paréntesis anidado), que es como Postgres separa
 * columnas y restricciones de tabla entre sí.
 *
 * @param {string} body
 * @returns {string[]}
 */
function splitTopLevel(body) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  return parts;
}

/**
 * ¿Alguna de las columnas declaradas en este cuerpo de `CREATE TABLE` es una
 * columna de rol? Compara el PRIMER token de cada segmento de nivel superior
 * (el nombre de columna, o una palabra clave de restricción de tabla que se
 * descarta) contra `ROLE_COLUMN_SET`, por igualdad completa.
 *
 * @param {string} body
 * @returns {boolean}
 */
function tableBodyHasRoleColumn(body) {
  for (const raw of splitTopLevel(body)) {
    const seg = raw.trim();
    if (seg.length === 0) continue;
    const m = /^("[^"]+"|[\w$]+)/.exec(seg);
    if (!m) continue;
    const first = normalizeIdentifier(m[1]);
    if (TABLE_CONSTRAINT_KEYWORDS.has(first)) continue;
    if (ROLE_COLUMN_SET.has(first)) return true;
  }
  return false;
}

const CREATE_TABLE_RE = /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?("[^"]+"|[\w.]+)\s*\(/gi;
const ALTER_ADD_COLUMN_RE =
  /\balter\s+table\s+(?:if\s+exists\s+)?("[^"]+"|[\w.]+)\s+add\s+column\s+(?:if\s+not\s+exists\s+)?("[^"]+"|[\w.]+)/gi;

/**
 * Las tablas (normalizadas) que este texto SQL declara con una columna de
 * rol, vía `CREATE TABLE (...)` o `ALTER TABLE ... ADD COLUMN`.
 *
 * @param {string} sql
 * @returns {Set<string>}
 */
export function tablesWithRoleColumnInSql(sql) {
  const found = new Set();

  CREATE_TABLE_RE.lastIndex = 0;
  let m;
  while ((m = CREATE_TABLE_RE.exec(sql))) {
    const openIndex = m.index + m[0].length - 1;
    const block = extractParenBody(sql, openIndex);
    if (!block) continue;
    if (tableBodyHasRoleColumn(block.body)) found.add(normalizeIdentifier(m[1]));
  }

  ALTER_ADD_COLUMN_RE.lastIndex = 0;
  while ((m = ALTER_ADD_COLUMN_RE.exec(sql))) {
    const column = normalizeIdentifier(m[2]);
    if (ROLE_COLUMN_SET.has(column)) found.add(normalizeIdentifier(m[1]));
  }

  return found;
}

const ENABLE_RLS_RE =
  /\balter\s+table\s+(?:if\s+exists\s+)?("[^"]+"|[\w.]+)\s+enable\s+row\s+level\s+security\b/gi;

/**
 * Las tablas (normalizadas) que este texto SQL deja con
 * `ENABLE ROW LEVEL SECURITY`.
 *
 * @param {string} sql
 * @returns {Set<string>}
 */
function tablesWithRlsEnabledInSql(sql) {
  const found = new Set();
  ENABLE_RLS_RE.lastIndex = 0;
  let m;
  while ((m = ENABLE_RLS_RE.exec(sql))) found.add(normalizeIdentifier(m[1]));
  return found;
}

/**
 * El índice, en `sql`, donde termina una sentencia que empieza en
 * `fromIndex` (el `;` que la cierra, o el propio `fromIndex` si el archivo
 * no trae uno — heurística conservadora para SQL truncado).
 *
 * @param {string} sql
 * @param {number} fromIndex
 * @returns {number} posición JUSTO DESPUÉS del `;` (o de `fromIndex`).
 */
function statementEndAfter(sql, fromIndex) {
  const semiIdx = sql.indexOf(';', fromIndex);
  return semiIdx === -1 ? fromIndex : semiIdx + 1;
}

/**
 * Punto de anclaje, por tabla, para insertar `ENABLE ROW LEVEL SECURITY`:
 * justo después del `CREATE TABLE (...)` de cada tabla que este texto SQL
 * declara. Si el mismo texto declara la tabla más de una vez (no debería,
 * pero es SQL generado), gana la PRIMERA — es donde nace la tabla.
 *
 * NO reimplementa la identificación de "columna de rol" — eso lo decide
 * `tablesWithRoleColumnInSql`, que ya se llama aparte con las MISMAS
 * regexes de módulo (`CREATE_TABLE_RE`). Esto sólo añade la posición: dónde
 * insertar, no si hace falta.
 *
 * @param {string} sql
 * @returns {Map<string, { insertAt: number, tableRaw: string }>}
 */
function createTableAnchorsInSql(sql) {
  const anchors = new Map();
  CREATE_TABLE_RE.lastIndex = 0;
  let m;
  while ((m = CREATE_TABLE_RE.exec(sql))) {
    const openIndex = m.index + m[0].length - 1;
    const block = extractParenBody(sql, openIndex);
    if (!block) continue;
    const tableNorm = normalizeIdentifier(m[1]);
    if (anchors.has(tableNorm)) continue;
    anchors.set(tableNorm, {
      insertAt: statementEndAfter(sql, block.end),
      tableRaw: m[1].trim(),
    });
  }
  return anchors;
}

/**
 * Punto de anclaje, por tabla, para el caso sin `CREATE TABLE` en el lote:
 * el ÚLTIMO `ALTER TABLE ... ADD COLUMN` sobre esa tabla en este texto —
 * "último" porque una tabla preexistente puede recibir varias columnas en el
 * mismo lote y el ancla tiene que quedar después de la que trajo la columna
 * de rol, o de cualquier otra posterior sobre la misma tabla.
 *
 * @param {string} sql
 * @returns {Map<string, { insertAt: number, tableRaw: string }>}
 */
function alterTableAnchorsInSql(sql) {
  const anchors = new Map();
  ALTER_ADD_COLUMN_RE.lastIndex = 0;
  let m;
  while ((m = ALTER_ADD_COLUMN_RE.exec(sql))) {
    const tableNorm = normalizeIdentifier(m[1]);
    anchors.set(tableNorm, {
      insertAt: statementEndAfter(sql, m.index + m[0].length),
      tableRaw: m[1].trim(),
    });
  }
  return anchors;
}

// Heurístico a propósito: se detiene en el primer `;` tras `CREATE POLICY ...
// ON <tabla>`, que es donde termina la sentencia en cualquier migración
// generada por este pipeline (una expresión USING/WITH CHECK con un `;`
// dentro de un literal de cadena no aparece en el corpus que esta guarda
// vigila). Fallar cerrado sobre ESE caso límite no está cubierto — se acepta
// como el mismo tipo de heurística que ya usa `misplacedMigrations`.
const CREATE_POLICY_RE = /\bcreate\s+policy\s+("[^"]+"|[\w$]+)\s+on\s+("[^"]+"|[\w.]+)([\s\S]*?);/gi;

/**
 * El comando (`INSERT` | `UPDATE` | `ALL` | `SELECT` | `DELETE`) que declara
 * la cláusula `FOR` de una política. Ausente, Postgres asume `ALL` — y por
 * eso ausente también cuenta como `ALL` aquí.
 *
 * @param {string} tail
 * @returns {string}
 */
function parseCommand(tail) {
  const m = /\bfor\s+(all|select|insert|update|delete)\b/i.exec(tail);
  return m ? m[1].toUpperCase() : 'ALL';
}

/**
 * Los roles (normalizados) de la cláusula `TO` de una política. Sin `TO`,
 * Postgres asigna la política a PUBLIC — ausencia de restricción es
 * exactamente la misma cosa que `TO public`, y así se modela.
 *
 * @param {string} tail
 * @returns {string[]}
 */
function parseRoles(tail) {
  const m = /\bto\s+([\s\S]*?)(?:\busing\b|\bwith\s+check\b|$)/i.exec(tail);
  if (!m) return ['public'];
  return m[1]
    .split(',')
    .map((r) => normalizeIdentifier(r))
    .filter((r) => r.length > 0);
}

/**
 * Las políticas `CREATE POLICY` de un texto SQL, ya interpretadas (tabla,
 * nombre, comando, roles) y con el `statement` exacto que las produjo — el
 * texto que `removeDangerousPolicies` necesita para borrarlas sin tocar el
 * resto del archivo.
 *
 * @param {string} sql
 * @returns {{ tableDisplay: string, tableNorm: string, schema: string, policy: string, command: string, roles: string[], statement: string }[]}
 */
function findPoliciesInSql(sql) {
  const out = [];
  CREATE_POLICY_RE.lastIndex = 0;
  let m;
  while ((m = CREATE_POLICY_RE.exec(sql))) {
    const tail = m[3];
    out.push({
      tableDisplay: displayIdentifier(m[2]),
      tableNorm: normalizeIdentifier(m[2]),
      schema: m[2].includes('.') ? normalizeIdentifier(m[2].split('.')[0]) : 'public',
      policy: displayIdentifier(m[1]),
      command: parseCommand(tail),
      roles: parseRoles(tail),
      statement: m[0],
    });
  }
  return out;
}

/**
 * ¿La política sólo deja pasar a admins? Se quitan las llamadas
 * `has_role(...)` (con sus paréntesis internos) y, si queda algún
 * `auth.uid()` fuera de ellas, la política también da paso a "su propio
 * usuario" — eso ya no es sólo de admin. Sin ninguna llamada a has_role
 * (p. ej. `using (true)`) tampoco lo es.
 *
 * @param {string} statement
 * @returns {boolean}
 */
function isAdminOnlyPolicy(statement) {
  const hasRoleCall = /\b(?:public\.)?has_role\s*\((?:[^()]|\([^()]*\))*\)/gi;
  const calls = statement.match(hasRoleCall) ?? [];
  if (!calls.some((c) => /['"]admin['"]/i.test(c))) return false;
  // Sólo las condiciones (USING / WITH CHECK), sin las llamadas a has_role.
  const conditions = statement.replace(/^[\s\S]*?\b(?=using\b|with\s+check\b)/i, '').replace(hasRoleCall, '');
  return !/\bauth\.uid\s*\(\s*\)/i.test(conditions);
}

/**
 * Evalúa un lote de migraciones (el mismo lote que un intent va a proponer
 * junto) y devuelve el veredicto completo.
 *
 * El set de "tablas con columna de rol" se construye sobre la UNIÓN de todo
 * el lote, no archivo por archivo: una migración puede crear la tabla y otra,
 * en el mismo intent, añadir la política — el guard tiene que ver las dos a
 * la vez para no dejar pasar exactamente el caso que existe para atrapar.
 *
 * @param {Iterable<{ path: string, sql: unknown }>} migrations
 * @returns {{ dangerous: boolean, findings: object[] }}
 */
export function evaluateRlsPolicies(migrations) {
  const list = [];
  for (const entry of migrations ?? []) {
    if (entry === null || typeof entry !== 'object') continue;
    list.push({
      path: typeof entry.path === 'string' ? entry.path : '',
      sql: entry.sql,
    });
  }

  const findings = [];
  const readable = [];
  for (const { path, sql } of list) {
    if (typeof sql !== 'string' || sql.trim().length === 0) {
      findings.push({
        path,
        table: null,
        policy: null,
        command: null,
        statement: null,
        reason: 'unparseable',
      });
      continue;
    }
    readable.push({ path, sql });
  }

  const roleTables = new Set();
  for (const { sql } of readable) {
    for (const table of tablesWithRoleColumnInSql(sql)) roleTables.add(table);
  }

  for (const { path, sql } of readable) {
    for (const policy of findPoliciesInSql(sql)) {
      const isPublicRole = policy.roles.some((r) => PUBLIC_ROLES.has(r));
      // BLOQUE 1-BIS: peligroso es "no está en la lista de permitidos", no
      // "está en la lista de prohibidos" — así DELETE (y cualquier forma
      // futura) cae sin que nadie tenga que enumerarla.
      const isDisallowedCommand = !ALLOWED_PUBLIC_COMMANDS.has(policy.command);
      const tableHasRole = roleTables.has(policy.tableNorm);
      if (isPublicRole && isDisallowedCommand && tableHasRole) {
        findings.push({
          path,
          table: policy.tableDisplay,
          policy: policy.policy,
          command: policy.command,
          statement: policy.statement,
          reason: 'public-write-policy',
        });
      }
    }
  }

  // ------------------------------------------------------------------
  // 2026-10-13 (Fisio Norte 57d7d96a) — ESCRITURA DE CLIENTE. Una política
  // UPDATE/DELETE/ALL que no es sólo de admin deja a un usuario con sesión
  // (paciente, cliente) modificar o borrar filas: RLS no limita columnas, así
  // que "patients update own appointments" dejaba cambiar fecha y servicio.
  // Regla Nebu (nebu-client-owned-rows): las acciones del cliente van por una
  // función SECURITY DEFINER. Fuera de alcance: storage.* (archivos propios).
  // Una política ya marcada como 'public-write-policy' no se duplica.
  // ------------------------------------------------------------------
  const publicFlagged = new Set(findings.filter((f) => f.reason === 'public-write-policy').map((f) => f.statement));
  for (const { path, sql } of readable) {
    for (const policy of findPoliciesInSql(sql)) {
      if (policy.command === 'SELECT' || policy.command === 'INSERT') continue;
      if (publicFlagged.has(policy.statement)) continue;
      if (policy.schema === 'storage') continue;
      if (policy.roles.length > 0 && policy.roles.every((r) => r === 'service_role')) continue;
      if (isAdminOnlyPolicy(policy.statement)) continue;
      findings.push({
        path,
        table: policy.tableDisplay,
        policy: policy.policy,
        command: policy.command,
        statement: policy.statement,
        reason: 'client-write-policy',
      });
    }
  }

  // ------------------------------------------------------------------
  // 2026-10-13 (Fisio Norte) — COLUMNA DE ROL FUERA DE user_roles. Regla Nebu
  // (nebu-roles-has-role): los roles viven en su propia tabla. Un `role` en
  // profiles deja que una política de "crear mi perfil" registre a alguien ya
  // como admin. Sólo aviso + "Arreglarlo": borrar la columna rompería el
  // código que la lee.
  // ------------------------------------------------------------------
  const roleColumnReported = new Set();
  for (const { path, sql } of readable) {
    for (const [table, anchor] of [...createTableAnchorsInSql(sql), ...alterTableAnchorsInSql(sql)]) {
      if (!roleTables.has(table) || table === 'user_roles' || roleColumnReported.has(table)) continue;
      roleColumnReported.add(table);
      findings.push({
        path,
        table: displayIdentifier(anchor.tableRaw),
        policy: null,
        command: null,
        statement: null,
        reason: 'role-column',
      });
    }
  }

  // ------------------------------------------------------------------
  // BLOQUE 1-TER — SEGUNDA CONDICIÓN, INDEPENDIENTE: ¿la tabla de rol quedó
  // con RLS encendida en este mismo lote? `roleTables` es la MISMA fuente de
  // verdad que la comprobación de políticas de arriba — no se recalcula con
  // otro criterio.
  // ------------------------------------------------------------------
  const rlsEnabledTables = new Set();
  const createAnchorsByPath = new Map();
  const alterAnchorsByPath = new Map();
  // G-5 — toda tabla que este lote CREA, no sólo las de rol (ver cabecera
  // del módulo). Sólo CREATE TABLE alimenta este set; ALTER TABLE ... ADD
  // COLUMN sigue siendo, exclusivamente, ancla de respaldo para tablas de
  // rol preexistentes — ver por qué en la cabecera.
  const createdTables = new Set();
  for (const { path, sql } of readable) {
    for (const table of tablesWithRlsEnabledInSql(sql)) rlsEnabledTables.add(table);
    const createAnchors = createTableAnchorsInSql(sql);
    createAnchorsByPath.set(path, createAnchors);
    alterAnchorsByPath.set(path, alterTableAnchorsInSql(sql));
    for (const table of createAnchors.keys()) createdTables.add(table);
  }

  const tablesRequiringRls = new Set([...roleTables, ...createdTables]);

  for (const table of tablesRequiringRls) {
    if (rlsEnabledTables.has(table)) continue;

    // El ancla preferida es el PRIMER `CREATE TABLE` de esta tabla en el
    // lote (en orden de archivo); si no hay ninguno, el ÚLTIMO
    // `ALTER TABLE ... ADD COLUMN` sobre ella en todo el lote.
    let anchor = null;
    let anchorPath = null;
    for (const { path } of readable) {
      const created = createAnchorsByPath.get(path).get(table);
      if (created) {
        anchor = created;
        anchorPath = path;
        break;
      }
    }
    if (!anchor) {
      for (const { path } of readable) {
        const altered = alterAnchorsByPath.get(path).get(table);
        if (altered) {
          anchor = altered;
          anchorPath = path;
        }
      }
    }
    // No debería pasar: `roleTables` sólo contiene tablas que
    // `tablesWithRoleColumnInSql` vio nacer o crecer vía CREATE/ALTER, que
    // son exactamente las dos fuentes de ancla. Fail-closed igual: sin
    // ancla no hay dónde insertar, así que no se añade nada — pero el resto
    // del lote no se ve afectado.
    if (!anchor) continue;

    findings.push({
      path: anchorPath,
      table: displayIdentifier(anchor.tableRaw),
      policy: null,
      command: null,
      statement: `alter table ${anchor.tableRaw} enable row level security;`,
      insertAt: anchor.insertAt,
      reason: 'missing-rls',
      // G-5 — de qué comprobación viene el finding: decide la redacción del
      // aviso (`rlsPolicyWarnings`). Una tabla de rol sin RLS sigue
      // mencionando la función de servidor como vía de gestión de usuarios;
      // una tabla cualquiera (control_cd_g4) no tiene esa vía que nombrar.
      roleTable: roleTables.has(table),
    });
  }

  return { dangerous: findings.length > 0, findings };
}

/**
 * Elimina, de un texto SQL, la sentencia que empieza en `statementIndex` (de
 * `statementLength` caracteres) Y el bloque de comentarios `--` pegado
 * INMEDIATAMENTE encima —sin línea en blanco de por medio—, colapsando a lo
 * sumo una línea en blanco en la costura que deja la eliminación.
 *
 * Conservador a propósito (BLOQUE 1-BIS, CAMBIO 2): sólo se lleva el
 * comentario directamente pegado a ESTA política. Una línea en blanco entre
 * el comentario y la política corta la cadena — ese comentario no es de
 * esta política y se queda. No toca nada más del archivo: ni la cabecera, ni
 * comentarios de otras políticas, ni el formato del resto del SQL.
 *
 * @param {string} text
 * @param {number} statementIndex
 * @param {number} statementLength
 * @returns {string}
 */
function removeStatementAndAdjacentComment(text, statementIndex, statementLength) {
  const lines = text.split('\n');
  const startLine = text.slice(0, statementIndex).split('\n').length - 1;
  const statementText = text.slice(statementIndex, statementIndex + statementLength);
  const endLine = startLine + statementText.split('\n').length - 1;

  // Camina hacia arriba mientras cada línea sea un comentario `--`: una línea
  // en blanco o de código corta la cadena de inmediato, que es justo "sin
  // línea en blanco de por medio".
  let firstLine = startLine;
  let j = startLine - 1;
  while (j >= 0 && lines[j].trim().startsWith('--')) {
    firstLine = j;
    j--;
  }

  const before = lines.slice(0, firstLine);
  const after = lines.slice(endLine + 1);

  // La costura puede dejar dos líneas en blanco pegadas (la que cerraba el
  // bloque anterior y la que abría el siguiente): colapsa a lo sumo una.
  while (
    before.length > 0 &&
    after.length > 0 &&
    before[before.length - 1].trim() === '' &&
    after[0].trim() === ''
  ) {
    after.shift();
  }

  return [...before, ...after].join('\n');
}

/**
 * El SQL de UN archivo con los `findings` (de ESE mismo `path`) eliminados —
 * cada sentencia `CREATE POLICY ...;` completa, junto con el comentario `--`
 * pegado encima si lo tiene, fuera; nada más tocado.
 *
 * Idempotente: un `finding` cuyo `statement` ya no está presente (porque ya
 * se eliminó en una pasada anterior) simplemente no encuentra nada que
 * reemplazar. Los hallazgos `reason: 'unparseable'` no traen `statement`
 * (no hubo nada legible que localizar) y se ignoran aquí a propósito: no hay
 * texto que borrar de un archivo que no se pudo leer.
 *
 * Los índices se recalculan en cada iteración sobre el texto YA actualizado
 * (`out`, no el original): un `finding` que ya se aplicó, o una eliminación
 * previa que desplazó el resto del archivo, nunca puede pisar contenido que
 * ya cambió de sitio.
 *
 * @param {string} sql
 * @param {Iterable<{ statement: string | null }>} findings
 * @returns {string}
 */
export function removeDangerousPolicies(sql, findings) {
  if (typeof sql !== 'string') return sql;
  let out = sql;
  for (const finding of findings ?? []) {
    if (!finding || (finding.reason !== 'public-write-policy' && finding.reason !== 'client-write-policy')) continue;
    const statement = finding.statement;
    if (typeof statement !== 'string' || statement.length === 0) continue;
    const idx = out.indexOf(statement);
    if (idx === -1) continue;
    out = removeStatementAndAdjacentComment(out, idx, statement.length);
  }
  return out;
}

/**
 * El SQL de UN archivo con las sentencias `ENABLE ROW LEVEL SECURITY` que le
 * faltan (`findings` de ESE mismo `path`, `reason: 'missing-rls'`)
 * insertadas en su ancla (`insertAt`) — justo después del `CREATE TABLE` o
 * `ALTER TABLE` correspondiente, en su propia línea, antes de cualquier
 * política que venga a continuación.
 *
 * Aplica los `findings` de mayor a menor `insertAt`: insertar por el final
 * primero deja intactas las posiciones de las anclas que aún faltan por
 * aplicar en el mismo texto — nadie tiene que recalcular índices.
 *
 * Idempotente: si el `statement` exacto ya está presente en el archivo (una
 * pasada anterior ya lo insertó, o el modelo ya lo escribió y por eso
 * `evaluateRlsPolicies` no lo hubiera propuesto de nuevo) no se inserta una
 * segunda vez.
 *
 * @param {string} sql
 * @param {Iterable<{ reason: string, statement: string | null, insertAt: number | undefined }>} findings
 * @returns {string}
 */
export function addMissingRls(sql, findings) {
  if (typeof sql !== 'string') return sql;
  const applicable = [];
  for (const f of findings ?? []) {
    if (!f || f.reason !== 'missing-rls') continue;
    if (typeof f.statement !== 'string' || f.statement.length === 0) continue;
    if (typeof f.insertAt !== 'number' || !Number.isFinite(f.insertAt)) continue;
    applicable.push(f);
  }
  applicable.sort((a, b) => b.insertAt - a.insertAt);

  let out = sql;
  for (const f of applicable) {
    if (out.includes(f.statement)) continue;
    const at = Math.min(Math.max(f.insertAt, 0), out.length);
    out = `${out.slice(0, at)}\n${f.statement}${out.slice(at)}`;
  }
  return out;
}

/**
 * Sufijo de telemetría para forge_intent_log: mismo mecanismo que
 * [DDL_PROPOSED:...] y [PLAN_REPAIRED:...] — espacio delante, contenido entre
 * corchetes, cadena vacía cuando no hubo nada que bloquear. Sólo cuenta
 * `reason: 'public-write-policy'`: un `unparseable` no tiene tabla/política
 * que nombrar en la marca.
 *
 * Ordenado y deduplicado, igual que `planRepairedTelemetry`: comparable entre
 * filas, no un reflejo del orden de descubrimiento.
 *
 * @param {Iterable<{ table: string | null, policy: string | null, reason: string }>} findings
 * @returns {string}
 */
export function rlsPolicyBlockedTelemetry(findings) {
  const entries = [];
  for (const f of findings ?? []) {
    if (!f || f.reason !== 'public-write-policy') continue;
    if (typeof f.table !== 'string' || f.table.length === 0) continue;
    entries.push(`${f.table}:${f.policy ?? ''}`);
  }
  if (entries.length === 0) return '';
  return ` [RLS_POLICY_BLOCKED:${[...new Set(entries)].sort().join(',')}]`;
}

/**
 * Sufijo de telemetría (2026-10-13): políticas de escritura de cliente
 * eliminadas. Mismo formato que `rlsPolicyBlockedTelemetry`.
 *
 * @param {Iterable<{ table: string | null, policy: string | null, reason: string }>} findings
 * @returns {string}
 */
export function clientWritePolicyTelemetry(findings) {
  const entries = [];
  for (const f of findings ?? []) {
    if (!f || f.reason !== 'client-write-policy') continue;
    if (typeof f.table !== 'string' || f.table.length === 0) continue;
    entries.push(`${f.table}:${f.policy ?? ''}`);
  }
  if (entries.length === 0) return '';
  return ` [CLIENT_WRITE_BLOCKED:${[...new Set(entries)].sort().join(',')}]`;
}

/**
 * Instrucción técnica para el botón "Arreglarlo" (2026-10-13): el usuario
 * no la ve; viaja como pedido a la IA. Sin hallazgos que arreglar, null.
 *
 * @param {Iterable<{ table: string | null, command: string | null, reason: string }>} findings
 * @param {'es' | 'en'} [lang]
 * @returns {string | null}
 */
export function rlsFixPrompt(findings, lang = 'es') {
  const en = lang === 'en';
  const lines = [];
  const seen = new Set();
  for (const f of findings ?? []) {
    if (!f || typeof f.table !== 'string' || f.table.length === 0) continue;
    const key = `${f.reason}:${f.table}`;
    if (seen.has(key)) continue;
    if (f.reason === 'client-write-policy') {
      seen.add(key);
      lines.push(en
        ? `- ${f.table}: a non-admin ${f.command ?? 'UPDATE'} policy was removed from the pending migration. ` +
          `Do not add it back. If the site lets users act on their own rows of ${f.table} (e.g. cancel), add to ` +
          'the pending migration a SECURITY DEFINER function (set search_path = public) that checks the row ' +
          'belongs to auth.uid() and its current status, and changes only the allowed column to the allowed ' +
          'value; grant execute to authenticated. Make the site call it with supabase.rpc instead of ' +
          '.update()/.delete(), using the exact column names and values of the migration.'
        : `- ${f.table}: se quitó de la migración pendiente una política ${f.command ?? 'UPDATE'} para usuarios ` +
          `que no son admin. No la vuelvas a crear. Si el sitio deja que los usuarios actúen sobre sus filas de ` +
          `${f.table} (p. ej. cancelar), añade a la migración pendiente una función SECURITY DEFINER (set ` +
          'search_path = public) que compruebe que la fila es de auth.uid() y su estado actual, y cambie sólo ' +
          'la columna permitida al valor permitido; grant execute a authenticated. Que el sitio la llame con ' +
          'supabase.rpc en vez de .update()/.delete(), con los nombres exactos de columnas y valores de la migración.');
    } else if (f.reason === 'role-column') {
      seen.add(key);
      lines.push(en
        ? `- ${f.table}: it has a role/permission column. Roles must live only in user_roles (app_role enum, ` +
          'has_role() SECURITY DEFINER, "read own roles" policy). In the pending migration remove that column ' +
          `from ${f.table} and create user_roles/has_role if missing; change the site code that reads the role ` +
          'to read it from user_roles (each user reads only their own). Roles are assigned only by an admin ' +
          'server function, never by the browser.'
        : `- ${f.table}: tiene una columna de rol/permisos. Los roles viven sólo en user_roles (enum app_role, ` +
          'has_role() SECURITY DEFINER, política "read own roles"). En la migración pendiente quita esa columna ' +
          `de ${f.table} y crea user_roles/has_role si faltan; cambia el código del sitio que lee el rol para ` +
          'leerlo de user_roles (cada usuario lee sólo los suyos). Los roles sólo los asigna una función de ' +
          'servidor de admin, nunca el navegador.');
    }
  }
  if (lines.length === 0) return null;
  return (en ? 'Fix the security warning:\n' : 'Arregla el aviso de seguridad:\n') + lines.join('\n');
}

/**
 * Sufijo de telemetría para forge_intent_log de BLOQUE 1-TER: mismo
 * mecanismo exacto que `rlsPolicyBlockedTelemetry` y `planRepairedTelemetry`
 * — espacio delante, contenido entre corchetes, tablas ordenadas y
 * deduplicadas, cadena vacía cuando no hubo ninguna. Va al log, NUNCA al
 * prompt del usuario.
 *
 * Coexiste con `rlsPolicyBlockedTelemetry`: una misma corrida puede emitir
 * las dos marcas si una tabla llegó sin RLS Y con una política pública
 * eliminable — cada marca cubre su propia comprobación, independiente de la
 * otra, igual que el resto de este módulo desde BLOQUE 1-TER.
 *
 * Sólo cuenta `reason: 'missing-rls'`: un hallazgo `public-write-policy` o
 * `unparseable` no pertenece a esta marca.
 *
 * @param {Iterable<{ table: string | null, reason: string }>} findings
 * @returns {string}
 */
export function rlsEnabledTelemetry(findings) {
  const tables = [];
  for (const f of findings ?? []) {
    if (!f || f.reason !== 'missing-rls') continue;
    if (typeof f.table !== 'string' || f.table.length === 0) continue;
    tables.push(f.table);
  }
  if (tables.length === 0) return '';
  return ` [RLS_ENABLED:${[...new Set(tables)].sort().join(',')}]`;
}

/**
 * Sufijo de telemetría para forge_intent_log: BRIEF G-3, PIEZA 2. Antes de
 * esto, `evaluateRlsPolicies` ya devolvía `reason: 'unparseable'` con
 * `dangerous: true` cuando el SQL de una migración era ilegible, pero
 * AIOrchestrator los descartaba (el `continue` que sólo procesa
 * `'public-write-policy'` y `'missing-rls'`) y ningún sufijo los recogía —
 * `rlsVerdict.dangerous` no se leía en ningún sitio del archivo. Esta marca
 * es lo que deja rastro de ese caso en el log, mismo patrón exacto que
 * `rlsEnabledTelemetry`: espacio delante, corchetes, PATHS (no tablas — un
 * archivo ilegible no tiene tabla que nombrar) ordenados y deduplicados,
 * cadena vacía sin hallazgos.
 *
 * Decisión ya tomada, no revisada aquí: esto es sólo la marca — se avisa y
 * la corrida sigue, no se retira el botón de aprobación ni se tumba el
 * pipeline.
 *
 * @param {Iterable<{ path: string | null, reason: string }>} findings
 * @returns {string}
 */
export function rlsUnreadableTelemetry(findings) {
  const paths = [];
  for (const f of findings ?? []) {
    if (!f || f.reason !== 'unparseable') continue;
    if (typeof f.path !== 'string' || f.path.length === 0) continue;
    paths.push(f.path);
  }
  if (paths.length === 0) return '';
  return ` [RLS_UNREADABLE:${[...new Set(paths)].sort().join(',')}]`;
}

/**
 * Los avisos, en el texto acordado, uno por tabla distinta afectada
 * (deduplicado, en el orden en que se descubrieron), cubriendo las DOS
 * comprobaciones de este módulo a la vez: `reason: 'public-write-policy'`
 * (políticas eliminadas) y `reason: 'missing-rls'` (RLS que hubo que
 * encender, BLOQUE 1-TER). `<tabla>` y la lista de operaciones son las
 * únicas sustituciones — el resto es literal.
 *
 * BLOQUE 1-BIS: con la lista de permitidos el guard puede eliminar varias
 * políticas de tipos distintos sobre la misma tabla en un solo intent (el
 * caso real: INSERT, UPDATE y DELETE a la vez), así que el aviso nombra QUÉ
 * operaciones se eliminaron — ordenadas y deduplicadas, comparables entre
 * avisos igual que la telemetría — en vez de callar el detalle.
 *
 * BLOQUE 1-TER: las dos comprobaciones pueden dispararse sobre la MISMA
 * tabla en el mismo intent (sin RLS Y con una política pública de delete) —
 * el aviso las cubre ambas en un solo mensaje por tabla, sin duplicar la
 * estructura ("Guard de seguridad: se corrigió..."), y advierte SIEMPRE de
 * la consecuencia funcional de encender RLS sin políticas: la tabla deja de
 * ser legible desde el navegador. Esa advertencia no es opcional — es lo que
 * le permite al usuario conectar "habilité RLS" con "por eso se ve vacía".
 *
 * BRIEF G-3, PIEZA 2b: `reason: 'unparseable'` SÍ produce aviso ahora — un
 * archivo que el guard no pudo leer no es lo mismo que un archivo limpio, y
 * antes ese silencio era indistinguible de "no había nada que corregir". No
 * se agrupa por tabla (no hay ninguna que nombrar): un mensaje por `path`
 * distinto, con el texto literal acordado. Decisión ya tomada, no revisada
 * aquí: se avisa y la corrida SIGUE — no se tumba el pipeline ni se retira
 * el botón de aprobación.
 *
 * G-5: un `missing-rls` puede venir ahora de una tabla SIN columna de rol
 * (ver cabecera del módulo). El texto lo distingue por `f.roleTable`: una
 * tabla de rol sigue nombrando la función de servidor como vía de gestión
 * de usuarios (sigue siendo cierto para ella); una tabla cualquiera no
 * tiene esa vía que inventar, así que su aviso no la menciona.
 *
 * Idioma (i18n de Wyrd, ítem 5.4): `lang` elige el texto; sin él, español
 * (el texto histórico que fijan los tests). El contenido y la agrupación
 * son idénticos en los dos idiomas.
 *
 * @param {Iterable<{ table: string | null, command: string | null, path: string | null, reason: string, roleTable?: boolean }>} findings
 * @param {'es' | 'en'} [lang]
 * @returns {string[]}
 */
export function rlsPolicyWarnings(findings, lang = 'es') {
  const en = lang === 'en';
  const order = [];
  const perTable = new Map(); // table -> { ops: Set<string>, missingRls: boolean, roleTable: boolean }
  const unreadablePaths = [];
  const clientOrder = [];
  const roleColumnOrder = [];
  for (const f of findings ?? []) {
    if (!f) continue;
    if (f.reason === 'client-write-policy') {
      if (typeof f.table === 'string' && f.table.length > 0 && !clientOrder.includes(f.table)) clientOrder.push(f.table);
      continue;
    }
    if (f.reason === 'role-column') {
      if (typeof f.table === 'string' && f.table.length > 0 && !roleColumnOrder.includes(f.table)) roleColumnOrder.push(f.table);
      continue;
    }
    if (f.reason === 'unparseable') {
      if (typeof f.path === 'string' && f.path.length > 0 && !unreadablePaths.includes(f.path)) {
        unreadablePaths.push(f.path);
      }
      continue;
    }
    if (typeof f.table !== 'string' || f.table.length === 0) continue;
    if (f.reason !== 'public-write-policy' && f.reason !== 'missing-rls') continue;
    if (!perTable.has(f.table)) {
      perTable.set(f.table, { ops: new Set(), missingRls: false, roleTable: false });
      order.push(f.table);
    }
    const entry = perTable.get(f.table);
    // G-5 — `public-write-policy` sólo dispara sobre tablas de rol (sin
    // cambios): su sola presencia ya basta para marcar la tabla como tal.
    // `missing-rls` trae su propio `roleTable` (puede ser cualquiera ahora).
    if (f.reason === 'public-write-policy') entry.roleTable = true;
    if (f.reason === 'missing-rls') {
      entry.missingRls = true;
      if (f.roleTable) entry.roleTable = true;
    }
    if (f.reason === 'public-write-policy' && typeof f.command === 'string' && f.command.length > 0) {
      entry.ops.add(f.command);
    }
  }

  const tableWarnings = order.map((table) => {
    const { ops, missingRls, roleTable } = perTable.get(table);
    const sortedOps = [...ops].sort().join(', ');
    const hasOps = ops.size > 0;

    if (missingRls && hasOps) {
      if (en) {
        return (
          'Security guard: the generated migration was corrected. Row level security was ' +
          `off on ${table} (a table with a role column); I turned it on and removed the public ` +
          `${sortedOps} polic(ies) before proposing the migration. User management still goes ` +
          'through the corresponding server function. Without policies, the table will not be ' +
          'readable from the browser.'
        );
      }
      return (
        'Guard de seguridad: se corrigió la migración generada. Row level security estaba ' +
        `apagada sobre ${table} (tabla con columna de rol); la habilité, y eliminé la(s) ` +
        `política(s) pública(s) de ${sortedOps} antes de proponer la migración. La gestión de ` +
        'usuarios sigue por la función de servidor correspondiente. Sin políticas, la tabla no ' +
        'será legible desde el navegador.'
      );
    }
    if (missingRls && roleTable) {
      if (en) {
        return (
          'Security guard: the generated migration was corrected. Row level security was ' +
          `off on ${table} (a table with a role column); I turned it on before proposing the ` +
          'migration. Without policies, the table will not be readable from the browser — access ' +
          'still goes through the corresponding server function.'
        );
      }
      return (
        'Guard de seguridad: se corrigió la migración generada. Row level security estaba ' +
        `apagada sobre ${table} (tabla con columna de rol); la habilité antes de proponer la ` +
        'migración. Sin políticas, la tabla no será legible desde el navegador — el acceso ' +
        'sigue yendo por la función de servidor correspondiente.'
      );
    }
    if (missingRls) {
      // G-5 — tabla sin columna de rol: no hay función de servidor que
      // nombrar, así que el aviso no la inventa.
      if (en) {
        return (
          'Security guard: the generated migration was corrected. Row level security was ' +
          `off on ${table}; I turned it on before proposing the migration. Without policies, the ` +
          'table will not be readable from the browser until you define who can access it.'
        );
      }
      return (
        'Guard de seguridad: se corrigió la migración generada. Row level security estaba ' +
        `apagada sobre ${table}; la habilité antes de proponer la migración. Sin políticas, la ` +
        'tabla no será legible desde el navegador hasta que definas quién puede acceder a ella.'
      );
    }
    if (en) {
      return (
        'Security guard: the generated migration was corrected. Public ' +
        `${sortedOps} polic(ies) on ${table} (a table with a role column) were removed before ` +
        'proposing the migration. User management still goes through the corresponding server function.'
      );
    }
    return (
      'Guard de seguridad: se corrigió la migración generada. Política(s) pública(s) de ' +
      `${sortedOps} sobre ${table} (tabla con columna de rol). Eliminada(s) antes de proponer ` +
      'la migración. La gestión de usuarios sigue por la función de servidor correspondiente.'
    );
  });

  const unreadableWarnings = unreadablePaths.map(
    (unreadablePath) =>
      en
        ? "I couldn't check this migration's security before proposing it: " +
          `${unreadablePath}. Review it before applying it.`
        : 'No pude revisar la seguridad de esta migración antes de proponértela: ' +
      `${unreadablePath}. Revísala antes de aplicarla.`
  );

  // 2026-10-13: escritura de cliente eliminada (regla Nebu: acciones por función).
  // Lenguaje llano (Samuel, 2026-10-13): el usuario no sabe qué es una
  // "función de servidor"; se le ofrece el botón o pedirlo con sus palabras.
  const clientWarnings = clientOrder.map((table) => {
    return en
      ? `I removed a permission that let your site's users (not only admins) change or delete ANY data of ` +
        `their own rows in "${table}" — for example the date or the service. If they should be able to do ` +
        'something specific, like cancelling, press "Fix it" or just ask me in your own words.'
      : `Quité un permiso que dejaba a los usuarios de tu sitio (no sólo a los admins) cambiar o borrar ` +
        `CUALQUIER dato de sus propias filas en "${table}" — por ejemplo la fecha o el servicio. Si deben ` +
        'poder hacer algo concreto, como cancelar, pulsa "Arreglarlo" o pídemelo con tus palabras.';
  });

  const roleColumnWarnings = roleColumnOrder.map((table) => (en
    ? `Your site keeps each user's role (for example "admin") inside "${table}". That way someone could sign up ` +
      'already as an administrator. Press "Fix it" before applying, or ask me in your own words.'
    : `Tu sitio guarda el rol de cada usuario (por ejemplo "admin") dentro de "${table}". Así alguien podría ` +
      'registrarse ya como administrador. Pulsa "Arreglarlo" antes de aplicar, o pídemelo con tus palabras.'));

  return [...tableWarnings, ...clientWarnings, ...roleColumnWarnings, ...unreadableWarnings];
}

// ---------------------------------------------------------------------------
// 2026-10-21 — TABLAS DEL PANEL DE ADMIN (pendiente de B). Una tabla que sólo
// usa el panel de admin se lee y se escribe SÓLO con has_role(…,'admin'): una
// política abierta a cualquier usuario con sesión (SELECT sin condición,
// INSERT con check (true)) le enseña, o le deja escribir, la lista de clientes
// a un cliente. "Sólo la usa el panel" = `.from('t')` en src/(pages|components)/
// admin y en NINGÚN otro archivo de src/. Si otra página (pública o de cliente)
// también la usa NO se toca —quitar la política la rompería y la salida (una
// vista o política por columnas) no se decide sin IA—: sólo aviso. Se corrige
// sola únicamente con el módulo de cuentas instalado (trae has_role). El INSERT
// de anon/public no se toca: es el formulario público. Sin DROP (pediría la
// frase de borrado): la política abierta se quita y se agrega una nueva.
// ---------------------------------------------------------------------------

import { dynamicFromCalls } from './columnContract.js';
import { tableSchemas } from './publicFormGuard.js';
import { functionsInSql } from './publicFunctionGuard.js';
import { parenBody, splitTop } from './columnContract.js';

const SRC_TABLE_RE = /\.from\(\s*['"`](?:public\.)?([A-Za-z_]\w*)['"`]\s*\)/g;
const ADMIN_SRC_RE = /^src\/(?:pages|components)\/admin\//;

function tablesReadFromSrc(files) {
  const admin = new Set();
  const other = new Set();
  for (const [path, content] of files ?? []) {
    if (!/^src\/.+\.[jt]sx?$/.test(path) || /\.test\./.test(path) || typeof content !== 'string') continue;
    const into = ADMIN_SRC_RE.test(path) ? admin : other;
    for (const m of content.matchAll(SRC_TABLE_RE)) into.add(m[1].toLowerCase());
  }
  return { admin, other };
}

/** ¿La condición de la política ya limita por usuario o rol? (`true` y similares: no). */
function isRowScoped(statement) {
  const conditions = statement.replace(/^[\s\S]*?\b(?=using\b|with\s+check\b)/i, '');
  return /\bauth\.uid\s*\(|\bhas_role\s*\(/i.test(conditions);
}

/** Tablas que ya tienen una política `for all` sólo-admin (cualquier nombre) en esos textos SQL. */
export function adminOnlyTables(sqlTexts) {
  const out = new Set();
  for (const sql of sqlTexts ?? []) {
    if (typeof sql !== 'string') continue;
    for (const p of findPoliciesInSql(sql)) if (p.command === 'ALL' && isAdminOnlyPolicy(p.statement)) out.add(p.tableNorm);
  }
  return out;
}

/**
 * @param {Iterable<{ path: string, sql: unknown }>} migrations lote ya corregido por los otros guards
 * @param {Iterable<[string, string]>} files todo src/ del proyecto
 * @param {{ hasRole?: boolean, clientWrite?: { path: string, table: string }[] }} [opts]
 *   hasRole: el módulo de cuentas está instalado. clientWrite: políticas de escritura que
 *   `client-write-policy` ya quitó (la tabla del panel queda sin escritura para el admin).
 */
export function evaluateAdminTables(migrations, files, { hasRole = false, clientWrite = [] } = {}) {
  const { admin, other } = tablesReadFromSrc(files);
  const findings = [];
  for (const [path, content] of files ?? []) {
    if (!ADMIN_SRC_RE.test(path) || !/^src\/.+\.[jt]sx?$/.test(path) || /\.test\./.test(path) || typeof content !== 'string') continue;
    for (const d of dynamicFromCalls(content)) {
      findings.push({ path, table: '', policy: '', command: '', statement: null, reason: 'admin-table-unverifiable', detail: `línea ${d.line}` });
    }
  }
  const batch = [];
  const own = [];
  for (const m of migrations ?? []) {
    if (!m || typeof m.sql !== 'string' || isWyrdMigration(m.path)) continue;
    own.push(m.sql);
    for (const p of findPoliciesInSql(m.sql)) batch.push({ path: m.path, ...p });
  }
  const adminAll = adminOnlyTables(own);
  for (const p of batch) {
    const t = p.tableNorm;
    if (!admin.has(t) || p.schema === 'storage' || isAdminOnlyPolicy(p.statement)) continue;
    if (p.roles.length > 0 && p.roles.every((r) => r === 'service_role')) continue;
    const base = { path: p.path, table: p.tableDisplay, policy: p.policy, command: p.command };
    if (other.has(t)) {
      if (p.command === 'SELECT' && !isRowScoped(p.statement)) {
        findings.push({ ...base, statement: null, reason: 'admin-table-shared' });
      }
      continue;
    }
    const open = p.command === 'SELECT' ||
      (p.command === 'INSERT' && p.roles.includes('authenticated') && !p.roles.some((r) => PUBLIC_ROLES.has(r)));
    if (!open) continue;
    findings.push({
      ...base,
      statement: p.statement,
      reason: 'admin-table-open',
      fixable: hasRole,
      addAdminPolicy: hasRole && !adminAll.has(t),
    });
  }
  // UPDATE/DELETE/ALL ya los quitó `client-write-policy`: al admin le falta su política.
  for (const w of clientWrite) {
    const t = normalizeIdentifier(w?.table);
    if (!hasRole || !admin.has(t) || other.has(t) || adminAll.has(t)) continue;
    findings.push({
      path: w.path, table: displayIdentifier(w.table), policy: null, command: 'ALL', statement: null,
      reason: 'admin-table-grant', fixable: true, addAdminPolicy: true,
    });
  }
  return { findings };
}

/**
 * El SQL de UN archivo con las políticas abiertas de sus tablas del panel quitadas y,
 * si hace falta, la política sólo-admin agregada al final. Idempotente.
 *
 * @param {string} sql
 * @param {Iterable<{ table: string, statement: string | null, fixable?: boolean, addAdminPolicy?: boolean }>} findings de ESE path
 */
export function fixAdminTables(sql, findings) {
  if (typeof sql !== 'string') return sql;
  let out = sql;
  const grant = new Map();
  for (const f of findings ?? []) {
    if (!f || !f.fixable) continue;
    if (typeof f.statement === 'string' && f.statement.length > 0) {
      const idx = out.indexOf(f.statement);
      if (idx !== -1) out = removeStatementAndAdjacentComment(out, idx, f.statement.length);
    }
    if (f.addAdminPolicy) grant.set(normalizeIdentifier(f.table), f.panel === 'cliente' ? 'cliente' : 'admin');
  }
  for (const [table, panel] of grant) {
    const name = `wyrd_admin_${table}`;
    if (out.includes(name)) continue;
    const why = panel === 'cliente'
      ? `${table} es del panel de cliente; hasta que exista su política de filas propias sólo el admin la lee y la escribe.`
      : `${table} es del panel de administración; sólo el admin la lee y la escribe.`;
    out = `${out.replace(/\s*$/, '')}\n\n-- Wyrd: ${why}\n` +
      `create policy "${name}" on public.${table} for all to authenticated\n` +
      "  using (public.has_role(auth.uid(), 'admin'))\n  with check (public.has_role(auth.uid(), 'admin'));\n";
  }
  return out;
}

/** Avisos para el usuario (una línea por tabla y tipo). 'admin-table-grant' no avisa: ya lo hizo client-write-policy. */
export function adminTableWarnings(findings, lang = 'es') {
  const en = lang === 'en';
  const fixed = new Map();
  const unfixed = new Map();
  const shared = new Set();
  const unverifiable = new Set();
  for (const f of findings ?? []) {
    if (f && f.reason === 'admin-table-unverifiable') { unverifiable.add(f.path); continue; }
    if (!f || typeof f.table !== 'string' || f.table.length === 0) continue;
    if (f.reason === 'admin-table-shared') shared.add(f.table);
    if (f.reason !== 'admin-table-open') continue;
    const into = f.fixable ? fixed : unfixed;
    const ops = into.get(f.table) ?? new Set();
    ops.add(f.command);
    into.set(f.table, ops);
  }
  const out = [];
  for (const [table, ops] of fixed) {
    const list = [...ops].sort().join(', ');
    out.push(en
      ? `Security guard: ${table} belongs to the admin panel and had a ${list} policy open to any signed-in user. I replaced it with one that only lets admins in.`
      : `Guard de seguridad: ${table} es del panel de administración y tenía una política de ${list} abierta a cualquier usuario con sesión. La cambié por una que sólo deja pasar al admin.`);
  }
  for (const [table, ops] of unfixed) {
    const list = [...ops].sort().join(', ');
    out.push(en
      ? `Security warning: ${table} belongs to the admin panel and has a ${list} policy open to any signed-in user. I could not fix it on my own: review it before applying.`
      : `Aviso de seguridad: ${table} es del panel de administración y tiene una política de ${list} abierta a cualquier usuario con sesión. No pude corregirla sola: revísala antes de aplicar.`);
  }
  for (const path of unverifiable) {
    out.push(en
      ? `Security warning: ${path} reads a table that is built in the code, so I could not check its permissions. Review them before publishing.`
      : `Aviso de seguridad: ${path} lee una tabla que se arma en el código y no pude revisar sus permisos. Revísalos antes de publicar.`);
  }
  for (const table of shared) {
    out.push(en
      ? `Security warning: ${table} is read by the admin panel and by another page (public or client). Check which columns the public sees.`
      : `Aviso de seguridad: la tabla ${table} la leen el panel y otra página (pública o de cliente). Revisa qué columnas ve el público.`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tablas del panel de CLIENTE (2026-10-21, entrega 3 del cierre de B): filas propias.
// Una tabla que lee `src/(pages|components)/cliente/` es de clientes con sesión: cada cliente ve SÓLO sus filas.
// SELECT (o INSERT de authenticated) sin `auth.uid()` en la condición deja a cualquier cliente leer o escribir
// los datos de todos los demás: grave. `has_role(auth.uid(), 'cliente')` solo NO limita por fila (cualquier cliente pasa).
// `auth.uid()` también tiene que compararse con una columna que LLEVE al usuario: una referencia a auth.users
// (directa, o cliente_id → clientes.user_id → auth.users). Compararlo con el id de la propia fila, o con una
// columna que apunta a otra tabla, no limita nada: grave. Se lee del esquema, sin IA.
// El guard NO inventa la columna dueña: quita lo abierto, deja al admin (reutiliza fixAdminTables) y pide a la IA la
// política de filas propias. Tabla que también lee una página pública: aviso, sin cambios.
// `.from(variable)`: la tabla no se puede saber → "no verificable" (aviso con el archivo), nunca "bien".
// ---------------------------------------------------------------------------

const CLIENT_SRC_RE = /^src\/(?:pages|components)\/cliente\//;
const HAS_ROLE_CALL = /\b(?:public\.)?has_role\s*\((?:[^()]|\([^()]*\))*\)/gi;
// Sin llave a auth.users, el nombre puede decir que es el usuario (columnas que no se pueden confirmar pero tampoco son el id de la fila).
const OWNER_NAME = /(^|_)user_id$|^owner(_id)?$|^created_by$|^auth_id$|^uid$/i;

/** Tablas que leen el panel de cliente y las que leen páginas públicas (ni admin/ ni cliente/); y `.from(variable)` del panel. */
function clientTablesFromSrc(files) {
  const client = new Set();
  const pub = new Set();
  const dynamic = [];
  for (const [path, content] of files ?? []) {
    if (!/^src\/.+\.[jt]sx?$/.test(path) || /\.test\./.test(path) || typeof content !== 'string') continue;
    if (ADMIN_SRC_RE.test(path)) continue;
    const isClient = CLIENT_SRC_RE.test(path);
    const into = isClient ? client : pub;
    for (const m of content.matchAll(SRC_TABLE_RE)) into.add(m[1].toLowerCase());
    if (isClient) for (const d of dynamicFromCalls(content)) dynamic.push({ path, line: d.line });
  }
  return { client, pub, dynamic };
}

/**
 * ¿La condición limita por el usuario, y con la columna correcta?
 *  'none'    sin auth.uid() fuera de has_role (abierta, o sólo por rol)
 *  'wrong'   auth.uid() contra una columna que NO lleva al usuario (el id de la fila, una referencia a otra tabla)
 *  'unknown' no se puede saber con el esquema (tabla o columna que las migraciones no traen)
 *  'ok'      auth.uid() contra una columna que referencia auth.users (o la cadena cliente_id → clientes.user_id)
 * @param {string} statement la política
 * @param {string} table tabla de la política (normalizada)
 * @param {Map<string, any> | null} schemas de tableSchemas (publicFormGuard); sin esquema, basta con que filtre por auth.uid()
 * @param {Map<string, { params: string[], body: string, sql: boolean }> | null} [fnDefs] funciones del proyecto (functionDefsOf): `cliente_de(auth.uid())`
 *   cuenta como filas propias SÓLO si su cuerpo es exactamente el mapeo hacia una tabla con la cadena a auth.users
 * @param {{ table: string, column: string }[] | null} [notes] aquí se anotan las columnas aceptadas por su NOMBRE (user_id sin
 *   llave a auth.users): no es una fuga, pero pueden quedar filas huérfanas al borrar un usuario
 */
export function ownerCheck(statement, table, schemas, notes = null, fnDefs = null) {
  const cond = statement.replace(/^[\s\S]*?\b(?=using\b|with\s+check\b)/i, '').replace(HAS_ROLE_CALL, '');
  if (!/\bauth\s*\.\s*uid\s*\(/i.test(cond)) return 'none';
  if (!schemas) return 'ok';
  // La tabla de cada comparación: la del `from` de la subconsulta que la contiene, o la de la política.
  const tableAt = (index) => {
    const before = cond.slice(0, index);
    const froms = [...before.matchAll(/\bfrom\s+("[^"]+"|[\w.]+)/gi)];
    const last = froms[froms.length - 1];
    if (!last) return table;
    const between = before.slice(last.index);
    const depth = (between.match(/\(/g) ?? []).length - (between.match(/\)/g) ?? []).length;
    return depth >= 0 ? normalizeIdentifier(last[1]) : table;
  };
  const verdicts = [];
  const compare = /("?[\w.]+"?)\s*=\s*\(?\s*(?:select\s+)?auth\s*\.\s*uid\s*\(\s*\)\s*\)?|\bauth\s*\.\s*uid\s*\(\s*\)\s*\)?\s*=\s*("?[\w.]+"?)/gi;
  for (const m of cond.matchAll(compare)) {
    const col = normalizeIdentifier(m[1] ?? m[2]);
    const info = schemas.get(tableAt(m.index))?.cols.get(col);
    if (!info) verdicts.push('unknown');
    else if (info.refAuthUsers) verdicts.push('ok');
    else if (info.isPk || col === 'id' || info.refTable) verdicts.push('wrong');
    else if (OWNER_NAME.test(col)) { verdicts.push('ok'); notes?.push({ table: tableAt(m.index), column: col }); }
    else verdicts.push('unknown');
  }
  // Una función que envuelve auth.uid(): `cliente_id = cliente_de(auth.uid())`.
  for (const m of cond.matchAll(/("?[\w.]+"?)\s*=\s*(?:"?[\w]+"?\s*\.\s*)?"?(\w+)"?\s*\(\s*auth\s*\.\s*uid\s*\(\s*\)\s*\)/gi)) {
    verdicts.push(wrapperVerdict(normalizeIdentifier(m[1]), normalizeIdentifier(m[2]), tableAt(m.index), schemas, fnDefs));
  }
  // La cadena: `cliente_id in (select id from clientes where user_id = auth.uid())` → cliente_id tiene que apuntar a clientes.
  for (const m of cond.matchAll(/("?[\w.]+"?)\s+in\s*\(\s*select\s+[\w."]+\s+from\s+("[^"]+"|[\w.]+)/gi)) {
    const info = schemas.get(table)?.cols.get(normalizeIdentifier(m[1]));
    if (!info) verdicts.push('unknown');
    else if (info.refTable !== normalizeIdentifier(m[2])) verdicts.push(info.refTable || info.isPk ? 'wrong' : 'unknown');
  }
  if (verdicts.includes('wrong')) return 'wrong';
  if (verdicts.length === 0 || verdicts.includes('unknown')) return 'unknown';
  return 'ok';
}

/**
 * Funciones del proyecto por nombre (la ÚLTIMA definición manda: si se redefine en una migración posterior, se vuelve a revisar).
 * @returns {Map<string, { params: string[], body: string, sql: boolean }>}
 */
export function functionDefsOf(files, migrations) {
  const byPath = new Map();
  for (const [p, c] of files ?? []) if (/^supabase\/migrations\/.+\.sql$/.test(p) && typeof c === 'string') byPath.set(p, c);
  for (const m of migrations ?? []) if (m && typeof m.sql === 'string') byPath.set(m.path, m.sql);
  const defs = new Map();
  for (const [, sql] of [...byPath].sort(([a], [b]) => a.localeCompare(b))) {
    for (const fn of functionsInSql(sql)) {
      if (fn.unreadable) { defs.set(fn.name, { params: [], body: '', sql: false }); continue; }
      const open = fn.header.indexOf('(');
      const block = open >= 0 ? parenBody(fn.header, open) : null;
      const params = block ? splitTop(block.body).map((p) => p.replace(/^\s*(?:in|out|inout|variadic)\s+/i, '').split(/\s+/)[0].replace(/"/g, '').toLowerCase()) : [];
      defs.set(fn.name, { params, body: fn.body, sql: /\blanguage\s+sql\b/i.test(fn.header) });
    }
  }
  return defs;
}

/**
 * `col = fn(auth.uid())` cuenta como filas propias sólo si `fn` es EXACTAMENTE el mapeo: devuelve el id de una tabla filtrando
 * su columna dueña (que referencia auth.users) por el argumento, y `col` apunta a esa tabla. Cualquier otra cosa (devuelve una
 * constante o null, filtra por otra columna, no se puede leer) se queda en 'unknown'.
 */
function wrapperVerdict(col, fn, table, schemas, fnDefs) {
  const def = fnDefs?.get(fn);
  if (!def || !def.sql) return 'unknown';
  const m = /^\s*select\s+"?(\w+)"?\s+from\s+(?:"?public"?\s*\.\s*)?"?(\w+)"?\s+where\s+"?(\w+)"?\s*=\s*"?(\w+)"?\s*(?:limit\s+1)?\s*;?\s*$/i.exec(def.body.replace(/\s+/g, ' '));
  if (!m) return 'unknown';
  const [, idCol, mapped, ownerCol, arg] = m.map((x, i) => (i === 0 ? x : x.toLowerCase()));
  if (arg !== def.params[0]) return 'unknown';
  const target = schemas.get(mapped);
  const owner = target?.cols.get(ownerCol);
  const key = target?.cols.get(idCol);
  if (!owner?.refAuthUsers || !(key?.isPk || idCol === 'id')) return 'unknown';
  return schemas.get(table)?.cols.get(col)?.refTable === mapped ? 'ok' : 'unknown';
}

/**
 * Wyrd escribe las políticas de filas propias del panel de cliente (roleSpec.deriveClientSpec): las que la IA haya escrito
 * sobre esas tablas se descartan, porque ya están cubiertas (y la de la IA puede estar mal: columna equivocada, función
 * auxiliar que se crea después…). Sólo políticas que comparan con auth.uid(); las abiertas o por rol las atiende el guard
 * de tablas del panel de cliente.
 * @param {string} sql
 * @param {Set<string>} coveredTables tablas que Wyrd cubre
 * @returns {{ sql: string, removed: { table: string, policy: string }[] }}
 */
export function removeOwnRowPolicies(sql, coveredTables, schemas, fnDefs = null) {
  let out = String(sql ?? '');
  const removed = [];
  for (const p of findPoliciesInSql(out)) {
    if (!coveredTables.has(p.tableNorm) || isAdminOnlyPolicy(p.statement)) continue;
    if (ownerCheck(p.statement, p.tableNorm, schemas, null, fnDefs) === 'none') continue;
    const idx = out.indexOf(p.statement);
    if (idx === -1) continue;
    out = removeStatementAndAdjacentComment(out, idx, p.statement.length);
    removed.push({ table: p.tableDisplay, policy: p.policy });
  }
  return { sql: out, removed };
}

/** Esquema del proyecto (todas sus migraciones) con el lote propuesto encima, para ownerCheck. */
export function schemasOf(files, migrations) {
  return tableSchemas([...(files ?? []), ...[...(migrations ?? [])].filter((m) => m && typeof m.sql === 'string').map((m) => [m.path, m.sql])]);
}

/**
 * @param {Iterable<{ path: string, sql: unknown }>} migrations lote ya corregido por los otros guards
 * @param {Iterable<[string, string]>} files todo el proyecto (código y migraciones)
 * @param {{ hasRole?: boolean }} [opts] hasRole: el módulo de cuentas está instalado
 * @returns {{ findings: { path: string, table: string, policy: string, command: string, statement: string | null,
 *   reason: 'client-table-open' | 'client-table-shared' | 'client-table-owner-unknown' | 'client-table-unverifiable' | 'client-table-owner-no-fk',
 *   panel?: 'cliente', detail?: string, fixable?: boolean, addAdminPolicy?: boolean, needsOwnPolicy?: boolean }[] }}
 */
export function evaluateClientTables(migrations, files, { hasRole = false } = {}) {
  const { client, pub, dynamic } = clientTablesFromSrc(files);
  const list = [...(migrations ?? [])];
  const schemas = schemasOf(files, list);
  const fnDefs = functionDefsOf(files, list);
  const batch = [];
  for (const m of list) {
    if (!m || typeof m.sql !== 'string' || isWyrdMigration(m.path)) continue;
    for (const p of findPoliciesInSql(m.sql)) batch.push({ path: m.path, ...p });
  }
  const adminAll = new Set(batch.filter((p) => p.command === 'ALL' && isAdminOnlyPolicy(p.statement)).map((p) => p.tableNorm));
  const findings = [];
  for (const d of dynamic) {
    findings.push({ path: d.path, table: '', policy: '', command: '', statement: null, reason: 'client-table-unverifiable', detail: `línea ${d.line}` });
  }
  for (const p of batch) {
    const t = p.tableNorm;
    if (!client.has(t) || p.schema === 'storage' || isAdminOnlyPolicy(p.statement)) continue;
    if (p.roles.length > 0 && p.roles.every((r) => r === 'service_role')) continue;
    const notes = [];
    const owner = ownerCheck(p.statement, t, schemas, notes, fnDefs);
    const base = { path: p.path, table: p.tableDisplay, policy: p.policy, command: p.command };
    if (owner === 'ok') {
      for (const n of notes) {
        if (!findings.some((f) => f.reason === 'client-table-owner-no-fk' && f.detail === `${n.table}.${n.column}`)) {
          findings.push({ ...base, statement: null, reason: 'client-table-owner-no-fk', detail: `${n.table}.${n.column}` });
        }
      }
      continue;
    }
    if (owner === 'unknown') {
      findings.push({ ...base, statement: null, reason: 'client-table-owner-unknown' });
      continue;
    }
    const open = p.command === 'SELECT' ||
      (p.command === 'INSERT' && p.roles.includes('authenticated') && !p.roles.some((r) => PUBLIC_ROLES.has(r)));
    if (!open) continue;
    if (pub.has(t)) {
      if (p.command === 'SELECT') findings.push({ ...base, statement: null, reason: 'client-table-shared' });
      continue;
    }
    findings.push({
      ...base, statement: p.statement, reason: 'client-table-open', panel: 'cliente', ...(owner === 'wrong' ? { detail: 'owner-column' } : {}),
      fixable: hasRole, addAdminPolicy: hasRole && !adminAll.has(t), needsOwnPolicy: hasRole,
    });
  }
  return { findings };
}

/**
 * ¿Alguna política de SELECT (o ALL) de `table` en este SQL deja a un usuario con sesión leer SÓLO sus filas?
 * 'unknown' cuenta como que sí (no se puede probar que esté mal). Sin `schemas`, basta con que filtre por auth.uid().
 */
export function hasOwnRowsPolicy(sql, table, schemas = null, fnDefs = null) {
  const t = normalizeIdentifier(table);
  return findPoliciesInSql(String(sql ?? '')).some((p) =>
    p.tableNorm === t && ['SELECT', 'ALL'].includes(p.command) && !isAdminOnlyPolicy(p.statement) &&
    ['ok', 'unknown'].includes(ownerCheck(p.statement, t, schemas, null, fnDefs)));
}

/**
 * Tablas de la BASE REAL que ya tienen una política de filas propias (para no pedir una reparación de más).
 * @param {{ table: string, cmd?: string, roles?: unknown, qual?: string | null }[]} policies filas de pg_policies
 */
export function liveTablesWithOwnRows(policies) {
  const out = new Set();
  for (const p of policies ?? []) {
    if (!['SELECT', 'ALL'].includes(String(p?.cmd ?? '').toUpperCase())) continue;
    const roles = (Array.isArray(p.roles) ? p.roles : String(p.roles ?? '').replace(/[{}]/g, '').split(',')).map((r) => String(r).trim().toLowerCase());
    if (roles.some((r) => PUBLIC_ROLES.has(r)) || (roles.length > 0 && !roles.includes('authenticated'))) continue;
    if (ownerCheck(`create policy x on ${p.table} for select using (${p.qual ?? 'true'})`, String(p.table).toLowerCase(), null) === 'ok') {
      out.add(String(p.table).toLowerCase());
    }
  }
  return out;
}

/** Avisos para el usuario del panel de cliente (una línea por tabla o archivo). */
export function clientTableWarnings(findings, lang = 'es', ownMissing = []) {
  const en = lang === 'en';
  const fixed = new Set();
  const unfixed = new Set();
  const shared = new Set();
  const ownerUnknown = new Set();
  const unverifiable = new Set();
  const noFk = new Set();
  for (const f of findings ?? []) {
    if (!f) continue;
    if (f.reason === 'client-table-owner-no-fk') { noFk.add(f.detail); continue; }
    if (f.reason === 'client-table-unverifiable') { unverifiable.add(f.path); continue; }
    if (typeof f.table !== 'string' || f.table.length === 0) continue;
    if (f.reason === 'client-table-shared') shared.add(f.table);
    else if (f.reason === 'client-table-owner-unknown') ownerUnknown.add(f.table);
    else if (f.reason === 'client-table-open') (f.fixable ? fixed : unfixed).add(f.table);
  }
  const out = [];
  for (const table of fixed) {
    if (ownMissing.includes(table)) {
      out.push(en
        ? `Security guard: ${table} belongs to the client panel and had a policy open to every signed-in user (or tied to a column that does not identify the user). I closed it (only admins get in) but I could not add the policy that lets each client see their own rows: the client panel will not show this data until it is added.`
        : `Guard de seguridad: ${table} es del panel de cliente y tenía una política abierta a cualquier usuario con sesión (o atada a una columna que no identifica al usuario). La cerré (sólo entra el admin), pero no pude agregar la que deja a cada cliente ver sus propias filas: el panel de cliente no mostrará estos datos hasta agregarla.`);
    }
  }
  for (const table of unfixed) {
    out.push(en
      ? `Security warning: ${table} belongs to the client panel and has a policy open to every signed-in user (any client could read or write everyone's rows). I could not fix it on my own: review it before applying.`
      : `Aviso de seguridad: ${table} es del panel de cliente y tiene una política abierta a cualquier usuario con sesión (cualquier cliente podría leer o escribir las filas de todos). No pude corregirla sola: revísala antes de aplicar.`);
  }
  for (const table of ownerUnknown) {
    out.push(en
      ? `Security warning: I could not confirm that the policy on ${table} compares the signed-in user with the right column. Review it before applying.`
      : `Aviso de seguridad: no pude confirmar que la política de ${table} compare al usuario con la columna correcta. Revísala antes de aplicar.`);
  }
  for (const table of shared) {
    out.push(en
      ? `Security warning: ${table} is read by the client panel and by a public page. Check that the public page does not show other clients' rows.`
      : `Aviso de seguridad: la tabla ${table} la leen el panel de cliente y una página pública. Revisa que la página pública no muestre filas de otros clientes.`);
  }
  for (const path of unverifiable) {
    out.push(en
      ? `Security warning: ${path} reads a table that is built in the code, so I could not check its permissions. Review them before publishing.`
      : `Aviso de seguridad: ${path} lee una tabla que se arma en el código y no pude revisar sus permisos. Revísalos antes de publicar.`);
  }
  // Calidad de datos, no seguridad: la política sí limita por usuario.
  for (const column of noFk) {
    out.push(en
      ? `Note: ${column} does not reference auth.users. It is not a security problem, but rows can be left orphaned when a user is deleted.`
      : `Nota: ${column} no referencia a auth.users. No es un problema de seguridad, pero pueden quedar filas huérfanas cuando se borra un usuario.`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Roles genéricos (2026-10-21, parte A5): una política de la IA que usa has_role con un rol que no existe en `roles`.
// Nunca deja pasar a nadie (la pantalla que depende de ella queda sin datos): grave. Se quita la política y se avisa.
// Los roles que existen: admin y cliente (los crea el módulo), los que se insertan en `roles` y el enum de antes.
// Las migraciones `<sello>_wyrd_*.sql` son de Wyrd (la IA no las escribe) y no se juzgan aquí.
// ---------------------------------------------------------------------------

const HAS_ROLE_LITERAL = /\bhas_role\s*\(\s*[^,()]+(?:\([^()]*\))?\s*,\s*'([^']*)'/gi;

/** ¿Es una migración de Wyrd (`<sello>_wyrd_*.sql`)? La escribe Wyrd, no la IA. */
export const isWyrdMigration = (path) => /(?:^|\/)\d{14}_wyrd_[^/]*\.sql$/.test(String(path ?? ''));

/**
 * @param {Iterable<{ path: string, sql: unknown }>} migrations lote propuesto
 * @param {Iterable<string>} allSql texto SQL de todas las migraciones del proyecto (de ahí salen los roles que existen)
 * @param {Set<string>} known roles que existen (roleSpec.knownRoles)
 * @returns {{ findings: { path: string, table: string, policy: string, command: string, statement: string, role: string, reason: 'unknown-role' }[] }}
 */
export function evaluateUnknownRoles(migrations, known) {
  const findings = [];
  for (const m of migrations ?? []) {
    if (!m || typeof m.sql !== 'string' || isWyrdMigration(m.path)) continue;
    for (const p of findPoliciesInSql(m.sql)) {
      for (const hit of p.statement.matchAll(HAS_ROLE_LITERAL)) {
        if (known.has(hit[1])) continue;
        findings.push({
          path: m.path, table: p.tableDisplay, policy: p.policy, command: p.command, statement: p.statement,
          role: hit[1], reason: 'unknown-role',
        });
        break;
      }
    }
  }
  return { findings };
}

/** El SQL de UN archivo sin las políticas que usan un rol que no existe. */
export function fixUnknownRoles(sql, findings) {
  if (typeof sql !== 'string') return sql;
  let out = sql;
  for (const f of findings ?? []) {
    if (typeof f?.statement !== 'string') continue;
    const idx = out.indexOf(f.statement);
    if (idx !== -1) out = removeStatementAndAdjacentComment(out, idx, f.statement.length);
  }
  return out;
}

export function unknownRoleWarnings(findings, lang = 'es') {
  const en = lang === 'en';
  return [...new Map((findings ?? []).map((f) => [`${f.table}:${f.role}`, f])).values()].map((f) => (en
    ? `Security guard: a policy on ${f.table} used the role "${f.role}", which this site does not have (only admin and client exist for now). I removed that policy; ask me again with admin or client.`
    : `Guard de seguridad: una política de ${f.table} usaba el rol "${f.role}", que este sitio no tiene (por ahora sólo existen administrador y cliente). La quité; pídemela de nuevo con administrador o cliente.`));
}
