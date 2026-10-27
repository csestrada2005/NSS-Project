/**
 * columnContract — ¿el código usa columnas que la base no tiene? (2026-10-13)
 *
 * Caso real (Fisio Norte 57d7d96a): la migración creó `appointments.status`
 * y `contact_messages` sin `status`, pero el botón "Cancelar" escribía
 * `.update({ estado: 'cancelada' })` y la función del formulario insertaba
 * `status: 'pending'`. Compila, se ve bien en el editor, y publicado falla
 * siempre. Ningún paso comparaba los nombres entre archivos.
 *
 * Sin modelo, sin red: las columnas salen de las migraciones del proyecto
 * (CREATE TABLE, ALTER TABLE … ADD/RENAME COLUMN) y los usos, de las cadenas
 * `.from('tabla')…` del código (insert/update/upsert con objeto literal,
 * select('a, b') y filtros .eq('col', …)). Una tabla que ninguna migración
 * crea (vistas, tablas previas) no se juzga. Los valores ('cancelada' vs
 * 'cancelled') no se pueden ver sin IA: el arreglo los corrige de paso.
 */

const MIGRATION = /^supabase\/migrations\/.+\.sql$/;
const CODE = /^(src|supabase\/functions)\/.+\.(tsx?|jsx?)$/;
const NOT_COLUMNS = new Set(['constraint', 'primary', 'unique', 'check', 'foreign', 'exclude', 'like']);

export const norm = (raw) => {
  let s = String(raw ?? '').trim();
  s = s.split('.').pop().trim();
  if (s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1);
  return s.toLowerCase();
};

/** Cuerpo entre el `(` de `open` y su `)`, respetando anidados. */
export function parenBody(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return { body: text.slice(open + 1, i), end: i };
    }
  }
  return null;
}

/** Partes separadas por comas de nivel 0 (fuera de paréntesis, llaves, corchetes y comillas). */
export function splitTop(body) {
  const out = [];
  let depth = 0, quote = null, start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) { if (ch === quote && body[i - 1] !== '\\') quote = null; continue; }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    else if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (ch === ',' && depth === 0) { out.push(body.slice(start, i)); start = i + 1; }
  }
  out.push(body.slice(start));
  return out.map((p) => p.trim()).filter(Boolean);
}

/** Sin comentarios SQL `--` (un comentario puede llevar comas o paréntesis). */
export const stripSqlComments = (sql) => sql.replace(/--[^\n]*/g, '');

/**
 * Columnas por tabla según TODAS las migraciones del proyecto.
 * @param {Iterable<[string, string]>} files
 * @returns {Map<string, { columns: Set<string>, migration: string }>}
 */
export function tableColumnsFromMigrations(files) {
  const tables = new Map();
  const ensure = (t, path) => {
    if (!tables.has(t)) tables.set(t, { columns: new Set(), migration: path });
    return tables.get(t);
  };
  const migrations = [...files].filter(([p, c]) => MIGRATION.test(p) && typeof c === 'string').sort(([a], [b]) => a.localeCompare(b));
  for (const [path, raw] of migrations) {
    const sql = stripSqlComments(raw);
    const createRe = /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?("[^"]+"|[\w.]+)\s*\(/gi;
    let m;
    while ((m = createRe.exec(sql))) {
      const block = parenBody(sql, m.index + m[0].length - 1);
      if (!block) continue;
      const entry = ensure(norm(m[1]), path);
      for (const part of splitTop(block.body)) {
        const first = part.split(/\s+/)[0];
        if (!first || NOT_COLUMNS.has(first.toLowerCase())) continue;
        entry.columns.add(norm(first));
      }
    }
    const addRe = /\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?("[^"]+"|[\w.]+)\s+([\s\S]*?);/gi;
    while ((m = addRe.exec(sql))) {
      const table = norm(m[1]);
      for (const a of m[2].matchAll(/\badd\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?("[^"]+"|\w+)/gi)) {
        if (NOT_COLUMNS.has(a[1].toLowerCase())) continue;
        ensure(table, path).columns.add(norm(a[1]));
      }
      for (const r of m[2].matchAll(/\brename\s+column\s+("[^"]+"|\w+)\s+to\s+("[^"]+"|\w+)/gi)) {
        ensure(table, path).columns.add(norm(r[2]));
      }
    }
  }
  return tables;
}

/**
 * Funciones de la base según las migraciones: nombre → firmas (sobrecargas), cada una con sus parámetros con nombre y
 * cuáles son obligatorios (sin default).
 * 2026-10-13, Fisio Norte: el código llamaba `.rpc('cliente_de', { p_user_id })` y la función es `cliente_de(_user_id uuid)`.
 * 2026-10-27, Pilates (4fa54e70): "Could not find the function public.crear_reserva(p_clase_id, p_fecha_hora)": la página
 * mandaba MENOS argumentos de los que la función exige. Supabase encuentra la función por el CONJUNTO exacto de nombres:
 * tienen que estar todos los obligatorios y ninguno de más. Un `create or replace` con los mismos tipos reemplaza la firma;
 * con otros tipos es una sobrecarga (las dos existen); `drop function` quita la firma.
 * @param {Iterable<[string, string]>} files
 * @returns {Map<string, { params: Set<string>, sigs: { params: Set<string>, required: Set<string>, types: string }[], migration: string }>}
 */
export function sqlFunctionsFromMigrations(files) {
  const fns = new Map();
  const migrations = [...files].filter(([p, c]) => MIGRATION.test(p) && typeof c === 'string').sort(([a], [b]) => a.localeCompare(b));
  const cleanPart = (part) => part.replace(/\bdefault\b[\s\S]*$/i, '').replace(/\s=\s[\s\S]*$/, '').trim().split(/\s+/);
  const typesOf = (block) => splitTop(block).map((part) => {
    const words = cleanPart(part);
    if (/^(in|inout|variadic)$/i.test(words[0] ?? '')) words.shift();
    return words.length >= 2 ? words.slice(1).join(' ').toLowerCase() : (words[0] ?? '').toLowerCase();
  }).filter(Boolean).join(',');
  for (const [path, raw] of migrations) {
    const sql = stripSqlComments(raw);
    // En el orden del archivo: create y drop se aplican como aparecen.
    const events = [];
    for (const m of sql.matchAll(/\bcreate\s+(?:or\s+replace\s+)?function\s+("[^"]+"|[\w.]+)\s*\(/gi)) events.push({ at: m.index, kind: 'create', m });
    for (const m of sql.matchAll(/\bdrop\s+function\s+(?:if\s+exists\s+)?("[^"]+"|[\w.]+)\s*(\()?/gi)) events.push({ at: m.index, kind: 'drop', m });
    events.sort((x, y) => x.at - y.at);
    for (const ev of events) {
      const name = norm(ev.m[1]);
      if (ev.kind === 'drop') {
        const cur = fns.get(name);
        if (!cur) continue;
        const block = ev.m[2] ? parenBody(sql, ev.m.index + ev.m[0].length - 1) : null;
        cur.sigs = block ? cur.sigs.filter((sig) => sig.types !== typesOf(block.body)) : [];
        cur.params = new Set(cur.sigs.flatMap((sig) => [...sig.params]));
        if (cur.sigs.length === 0) fns.delete(name);
        continue;
      }
      const block = parenBody(sql, ev.m.index + ev.m[0].length - 1);
      if (!block) continue;
      const params = new Set();
      const required = new Set();
      for (const part of splitTop(block.body)) {
        const words = cleanPart(part);
        let mode = 'in';
        if (/^(in|out|inout|variadic)$/i.test(words[0] ?? '')) mode = words.shift().toLowerCase();
        if (words.length < 2 || mode === 'out') continue;
        const pname = norm(words[0]);
        params.add(pname);
        if (!/\bdefault\b|\s=\s/i.test(part)) required.add(pname);
      }
      const sig = { params, required, types: typesOf(block.body) };
      const cur = fns.get(name) ?? { params: new Set(), sigs: [], migration: path };
      cur.sigs = [...cur.sigs.filter((x) => x.types !== sig.types), sig];
      cur.params = new Set(cur.sigs.flatMap((x) => [...x.params]));
      cur.migration = path;
      fns.set(name, cur);
    }
  }
  return fns;
}

/**
 * Llamadas `.rpc('fn', { args })` de un archivo de código.
 * `open`: los argumentos no se pueden leer del texto (una variable, un spread): se juzgan los nombres que sí se ven, pero no
 * se exige que estén todos los obligatorios.
 * @returns {{ fn: string, args: string[], line: number, open: boolean }[]}
 */
export function rpcCallsInCode(content) {
  const calls = [];
  for (const m of content.matchAll(/\.rpc\(\s*['"`]([\w.]+)['"`]\s*(,\s*\{)?/g)) {
    const brace = m.index + m[0].length - 1;
    const args = m[2] ? objectKeys(content, brace) : [];
    const parts = m[2] ? objectParts(content, brace) : null;
    // Segundo argumento que no es un objeto literal (una variable), objeto que no cierra, o con `...spread`.
    const variable = !m[2] && /^\s*,/.test(content.slice(m.index + m[0].length));
    const open = variable || (Boolean(m[2]) && !parts) || Boolean(parts?.some((x) => x.startsWith('...')));
    calls.push({ fn: norm(m[1]), args: args.map(norm), line: lineOf(content, m.index), open });
  }
  return calls;
}

/** Partes de nivel 0 de un objeto literal `{ a: 1, b, ...x }` (null si no cierra). */
export function objectParts(text, openBrace) {
  let depth = 0;
  for (let i = openBrace; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return splitTop(text.slice(openBrace + 1, i));
  }
  return null;
}

/** Claves de nivel 0 de un objeto literal `{ a: 1, b, 'c': 2 }` (sin `...spread`). */
function objectKeys(text, openBrace) {
  return (objectParts(text, openBrace) ?? [])
    .filter((p) => !p.startsWith('...'))
    .map((p) => /^(?:['"`]?)([A-Za-z_]\w*)(?:['"`]?)\s*(?::|$)/.exec(p)?.[1])
    .filter(Boolean);
}

/**
 * Objeto que recibe un insert/update/upsert, justo después del `(`: literal
 * `{…}` / `[{…}]` o variable `const x = {…}` del mismo archivo (Pilates Brisa:
 * `const payload = {…}; .insert(payload)`). null = no se puede ver.
 * @returns {{ keys: string[], spread: boolean } | null}
 */
function writeObject(chain, afterParen, content) {
  const rest = chain.slice(afterParen);
  const info = (text, brace) => {
    const parts = objectParts(text, brace);
    return parts ? { keys: objectKeys(text, brace), spread: parts.some((p) => p.startsWith('...')) } : null;
  };
  const lit = /^\s*\[?\s*\{/.exec(rest);
  if (lit) return info(chain, afterParen + lit[0].length - 1);
  const ref = /^\s*([A-Za-z_$][\w$]*)\s*[,)]/.exec(rest);
  const decl = ref && new RegExp(`\\b(?:const|let|var)\\s+${ref[1].replace(/\$/g, '\\$')}\\s*(?::[^=]+)?=\\s*\\{`).exec(content);
  return decl ? info(content, decl.index + decl[0].length - 1) : null;
}

export const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/** Cadenas `.from('tabla')…` del archivo, cada una cortada en el siguiente `.from`, un `;` o 2000 caracteres. */
function fromChains(content) {
  const starts = [...content.matchAll(/\.from\(\s*['"`]([\w.]+)['"`]\s*\)/g)];
  return starts.map((m, k) => {
    const begin = m.index + m[0].length;
    let end = k + 1 < starts.length ? starts[k + 1].index : content.length;
    const semi = content.indexOf(';', begin);
    if (semi !== -1 && semi < end) end = semi;
    end = Math.min(end, begin + 2000);
    return { table: norm(m[1]), begin, chain: content.slice(begin, end) };
  });
}

/**
 * Escrituras a la base de un archivo: insert/update/upsert/delete por tabla.
 * `keys` null = no se pudo ver el objeto (función, spread de otra fuente…).
 * @returns {{ table: string, op: string, line: number, keys: string[] | null, spread: boolean }[]}
 */
export function writesInCode(content) {
  const out = [];
  for (const { table, begin, chain } of fromChains(content)) {
    for (const w of chain.matchAll(/\.(insert|update|upsert|delete)\(/g)) {
      const obj = w[1] === 'delete' ? { keys: [], spread: false } : writeObject(chain, w.index + w[0].length, content);
      // ¿Pide de vuelta la fila? (.insert(…).select()/.single()): un visitante no puede leer, la llamada falla.
      const close = parenBody(chain, w.index + w[0].length - 1);
      const readsBack = !!close && /^\s*\.(select|single|maybeSingle)\s*\(/.test(chain.slice(close.end + 1));
      out.push({ table, op: w[1], line: lineOf(content, begin + w.index), keys: obj?.keys ?? null, spread: obj?.spread ?? false, readsBack });
    }
  }
  return out;
}

/**
 * Usos de columnas por tabla en un archivo de código.
 * @returns {{ table: string, column: string, line: number }[]}
 */
export function columnUsesInCode(content) {
  const uses = [];
  for (const { table, begin, chain } of fromChains(content)) {
    const push = (column, at) => uses.push({ table, column: norm(column), line: lineOf(content, begin + at) });

    for (const w of chain.matchAll(/\.(insert|update|upsert)\(/g)) {
      for (const key of writeObject(chain, w.index + w[0].length, content)?.keys ?? []) push(key, w.index);
    }
    for (const s of chain.matchAll(/\.select\(\s*(['"`])([^'"`]*)\1/g)) {
      const list = s[2].replace(/\w+\s*!?\w*\s*\([^()]*\)/g, ''); // relaciones embebidas fuera
      for (const item of list.split(',')) {
        const col = item.trim().split(':').pop().split('::')[0].trim();
        if (col && col !== '*' && /^\w+$/.test(col)) push(col, s.index);
      }
    }
    for (const f of chain.matchAll(/\.(eq|neq|gt|gte|lt|lte|like|ilike|is|in|contains|order)\(\s*['"`](\w+)['"`]/g)) {
      push(f[2], f.index);
    }
  }
  return uses;
}

/**
 * Una llamada `.rpc()` contra la función de la base (de las migraciones o de la base real, misma forma).
 *  - `param`: un argumento que NINGUNA firma tiene (Supabase casa por nombre).
 *  - `signature`: todos los nombres existen pero ninguna firma acepta ese conjunto exacto (falta un obligatorio, o se
 *    mezclan los de dos sobrecargas). No se juzga si los argumentos no se pueden leer del texto (`open`).
 * @param {{ fn: string, args: string[], open?: boolean }} call
 * @param {{ params: Set<string>, sigs: { params: Set<string>, required: Set<string> }[] }} f
 * @returns {{ kind: 'param' | 'signature', column: string, known: string[] }[]}
 */
export function checkRpcCall(call, f) {
  const out = [];
  let unknownArg = false;
  for (const arg of call.args) {
    if (f.params.has(arg)) continue;
    unknownArg = true;
    out.push({ kind: 'param', column: arg, known: [...f.params] });
  }
  if (!unknownArg && !call.open && !f.sigs.some((sig) => call.args.every((a) => sig.params.has(a)) && [...sig.required].every((r) => call.args.includes(r)))) {
    out.push({
      kind: 'signature', column: call.args.join(', '),
      known: f.sigs.map((sig) => `${call.fn}(${[...sig.params].map((x) => (sig.required.has(x) ? x : `${x}?`)).join(', ')})`),
    });
  }
  return out;
}

/**
 * Columnas (y tablas) que el código usa y la base no tiene.
 *
 * - `onlyPaths`: sólo se juzgan esos archivos (los que cambió este pedido);
 *   lo viejo del proyecto no se toca.
 * - `checkUnknownTables`: una tabla que ninguna migración crea sólo cuenta
 *   como error si este pedido trae migración (define el esquema). Sin eso,
 *   una tabla creada fuera de las migraciones (Vertigo) sería un falso error.
 *
 * @param {Iterable<[string, string]>} files  mapa del proyecto (path → contenido)
 * @param {{ onlyPaths?: Iterable<string>, checkUnknownTables?: boolean }} [opts]
 * @returns {{ kind: 'column' | 'table', path: string, line: number, table: string, column: string | null, migration: string, known: string[] }[]}
 */
export function findColumnMismatches(files, opts = {}) {
  const all = [...files];
  const only = opts.onlyPaths ? new Set(opts.onlyPaths) : null;
  const tables = tableColumnsFromMigrations(all);
  const fns = sqlFunctionsFromMigrations(all);
  const firstMigration = [...tables.values()][0]?.migration ?? [...fns.values()][0]?.migration ?? '';
  const out = [];
  const seen = new Set();
  for (const [path, content] of all) {
    if (!CODE.test(path) || typeof content !== 'string') continue;
    const inScope = !only || only.has(path);
    if (!inScope && !opts.rpcAllFiles) continue;
    for (const u of inScope ? columnUsesInCode(content) : []) {
      const t = tables.get(u.table);
      if (!t) {
        if (!opts.checkUnknownTables || tables.size === 0) continue;
        const key = `${path}:${u.table}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ kind: 'table', path, line: u.line, table: u.table, column: null, migration: firstMigration, known: [...tables.keys()] });
        continue;
      }
      if (t.columns.has(u.column)) continue;
      const key = `${path}:${u.table}:${u.column}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ kind: 'column', path, line: u.line, table: u.table, column: u.column, migration: t.migration, known: [...t.columns] });
    }
    // Funciones de la base: el nombre de cada argumento debe ser un parámetro
    // de la función. Una función que ninguna migración crea (has_role de otra
    // migración vieja, funciones de Supabase) sigue la misma regla que las tablas.
    for (const c of rpcCallsInCode(content)) {
      const f = fns.get(c.fn);
      if (!f) {
        // Una página que este pedido no tocó sólo se juzga contra funciones que las migraciones SÍ definen.
        if (!inScope || !opts.checkUnknownTables || fns.size === 0) continue;
        const key = `${path}:rpc:${c.fn}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ kind: 'function', path, line: c.line, table: c.fn, column: null, migration: firstMigration, known: [...fns.keys()] });
        continue;
      }
      for (const issue of checkRpcCall(c, f)) {
        const key = `${path}:rpc:${c.fn}:${issue.kind === 'param' ? issue.column : 'signature'}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ kind: issue.kind, path, line: c.line, table: c.fn, column: issue.column, migration: f.migration, known: issue.known });
      }
    }
  }
  return out;
}

/**
 * Login sin "¿Olvidaste tu contraseña?" (2026-10-14, Samuel: donde hay lógica
 * de admin tiene que estar la de recuperar contraseña). Mira TODO el código del
 * sitio, no sólo lo que cambió este pedido: un sitio viejo sin recuperación
 * también la recibe (una vez; después ya la tiene).
 * @param {Iterable<[string, string]>} files
 * @returns {{ kind: 'recovery', path: string, line: number, table: string, column: null, migration: string, known: string[] }[]}
 */
export function findMissingPasswordRecovery(files) {
  const src = [...files].filter(([p, c]) => /^src\/.+\.(tsx?|jsx?)$/.test(p) && typeof c === 'string');
  if (src.some(([, c]) => /\bresetPasswordForEmail\s*\(/.test(c))) return [];
  const login = src.find(([, c]) => /\bsignInWithPassword\s*\(/.test(c));
  if (!login) return [];
  const [path, content] = login;
  const line = lineOf(content, content.search(/\bsignInWithPassword\s*\(/));
  return [{ kind: 'recovery', path, line, table: '', column: null, migration: '', known: [] }];
}

/** Mensaje de "error" para el reparador (cita la migración entre comillas para que la adjunte). */
export function contractErrorMessage(m) {
  if (m.kind === 'recovery') {
    // Las rutas van entre comillas: el reparador adjunta 'src/App.tsx' y declara
    // escribible 'src/pages/ResetPassword.tsx' (no existe: lo crea).
    return `${m.path}(${m.line},0): error CONTRACT: the site has a login (signInWithPassword) but no password ` +
      'recovery. In this login screen add a "Forgot your password?" link/form (in the site\'s language) that ' +
      "calls supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/reset-password' }) " +
      'and shows the same message whether the email exists or not. Create \'src/pages/ResetPassword.tsx\' (ends with ' +
      'export default ResetPassword) that sets the new password with supabase.auth.updateUser({ password }), then ' +
      "signs out and goes to the login. Add the route /reset-password to 'src/App.tsx' OUTSIDE any role guard, " +
      'as a default import. Guard every call with if (!supabase).';
  }
  if (m.kind === 'param') {
    return `${m.path}(${m.line},0): error CONTRACT: the code calls the database function "${m.table}" with ` +
      `argument "${m.column}", but the migration '${m.migration}' defines ${m.table}(${m.known.join(', ')}). ` +
      'Supabase matches rpc arguments by NAME: use exactly those parameter names.';
  }
  if (m.kind === 'signature') {
    return `${m.path}(${m.line},0): error CONTRACT: the code calls the database function "${m.table}" with arguments (${m.column || 'none'}), ` +
      `but no signature of it accepts exactly that set. The migration '${m.migration}' defines: ${m.known.join(' | ')} (a name ending in ? is optional). ` +
      'Supabase finds the function by the EXACT set of argument names: send every required parameter and no others, with those names. ' +
      'If the page is right and the function is wrong, fix it in a NEW migration (drop the old signature first) instead.';
  }
  if (m.kind === 'function') {
    return `${m.path}(${m.line},0): error CONTRACT: the code calls the database function "${m.table}", but no ` +
      `migration creates it. The migrations (see '${m.migration}') create these functions: ${m.known.join(', ')}. ` +
      'Call the right one with its exact parameter names.';
  }
  if (m.kind === 'table') {
    return `${m.path}(${m.line},0): error CONTRACT: the code uses table "${m.table}", but no migration creates it. ` +
      `The migrations (see '${m.migration}') create these tables: ${m.known.join(', ')}. Use the right one with ` +
      'its exact column names and the exact values the migration expects (defaults, checks, policies).';
  }
  return `${m.path}(${m.line},0): error CONTRACT: the code uses column "${m.column}" on table "${m.table}", ` +
    `but the migration '${m.migration}' creates ${m.table} with columns: ${m.known.join(', ')}. ` +
    'Use exactly those column names, and the exact values the migration expects (defaults, checks, policies).';
}

/** Sufijo para forge_intent_log: antes→después de la reparación. '' si no hubo nada. */
export function contractTelemetry(before, after) {
  if (!before) return '';
  return ` [CONTRACT:${before}->${after}]`;
}

/**
 * `.from(<variable>)`: la tabla se arma en el código y el revisor no puede saber cuál es. Nunca se da por buena:
 * el que llama la reporta como "no verificable" con el archivo. `chain` = lo que sigue (para saber si escribe).
 * @returns {{ line: number, chain: string }[]}
 */
export function dynamicFromCalls(content) {
  const out = [];
  for (const m of String(content ?? '').matchAll(/\b(?:supabase|sb|client|db|admin)\s*!?\s*\.\s*from\s*\(\s*(?!['"`)])/g)) {
    const begin = m.index + m[0].length;
    const semi = content.indexOf(';', begin);
    out.push({ line: lineOf(content, m.index), chain: content.slice(begin, Math.min(semi === -1 ? content.length : semi, begin + 2000)) });
  }
  return out;
}
