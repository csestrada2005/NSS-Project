/**
 * migrationOrder — reordenar las dependencias de las migraciones pendientes, sin IA (2026-10-21).
 *
 * Caso real (Pilates Brisa): la IA escribió la política `cliente reads own reservas` ANTES de crear la función
 * `cliente_de` que usa, y Postgres la rechazó: "function public.cliente_de(uuid) does not exist". Un orden equivocado
 * es un error determinista y frecuente: se arregla sin IA.
 *
 * Reglas (diseño de Samuel):
 *  - Sólo se leen las dependencias que sí se pueden leer: una política o un trigger que usa una función; una función
 *    `language sql` que usa una tabla, una columna agregada o otra función; una tabla con llave hacia otra; una columna
 *    agregada que usa una función; un índice, un grant o un insert sobre una tabla.
 *  - Sólo se mueve una sentencia si tiene que ir ANTES que otra (se jala el proveedor justo antes de quien lo necesita);
 *    todo lo demás queda donde la IA lo puso. Lo que no se puede clasificar (un `do $$ … $$`, un view) no se mueve.
 *  - Si en el lote un objeto se borra y se vuelve a crear con el mismo nombre (o se define dos veces), no se reordena
 *    nada que lo involucre: moverlo podría cambiar el resultado.
 *  - Todas las migraciones pendientes del lote van como UNA secuencia: si la definición está en otro archivo pendiente,
 *    se mueve a donde hace falta. Las ya aplicadas no entran (el que llama sólo pasa las pendientes).
 *  - Si después de jalar proveedores queda un ciclo (A necesita B y B necesita A), no se adivina: no se mueve nada y se
 *    devuelve el ciclo para la reparación con IA.
 */
import { norm } from './columnContract.js';
import { splitSqlStatements } from './roleSpec.js';

const stripComments = (sql) => String(sql).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
const nameOf = (raw) => norm(String(raw));

/** Qué crea una sentencia y de qué tipo es. Claves: `t:tabla`, `f:función`, `c:tabla.columna`. */
function classify(text) {
  const t = stripComments(text);
  const provides = [];
  let m;
  if ((m = /^\s*create\s+(?:or\s+replace\s+)?function\s+("[^"]+"|[\w.]+)\s*\(/i.exec(t))) {
    provides.push(`f:${nameOf(m[1])}`);
    const tag = /\bas\s+(\$[A-Za-z_]*\$)([\s\S]*?)\1/i.exec(t);
    // Sólo un cuerpo `language sql` se valida al crear la función; uno plpgsql puede nombrar lo que venga después.
    const body = tag && /\blanguage\s+sql\b/i.test(t) && !/\bbegin\s+atomic\b/i.test(t) ? tag[2] : '';
    return { kind: 'function', provides, body, self: nameOf(m[1]), t };
  }
  if ((m = /^\s*create\s+(?:unlogged\s+|temporary\s+|temp\s+)?table\s+(?:if\s+not\s+exists\s+)?("[^"]+"|[\w.]+)/i.exec(t))) {
    provides.push(`t:${nameOf(m[1])}`);
    return { kind: 'table', provides, self: nameOf(m[1]), t };
  }
  if ((m = /^\s*alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?("[^"]+"|[\w.]+)/i.exec(t))) {
    const table = nameOf(m[1]);
    for (const c of t.matchAll(/\badd\s+column\s+(?:if\s+not\s+exists\s+)?("[^"]+"|\w+)/gi)) provides.push(`c:${table}.${norm(c[1])}`);
    return { kind: 'alter', provides, self: table, t };
  }
  let kind = 'other';
  if (/^\s*create\s+(?:or\s+replace\s+)?(?:constraint\s+)?trigger\b/i.test(t)) kind = 'trigger';
  else if (/^\s*create\s+policy\b/i.test(t)) kind = 'policy';
  else if (/^\s*create\s+(?:unique\s+)?index\b/i.test(t)) kind = 'index';
  else if (/^\s*(?:grant|revoke)\b/i.test(t)) kind = 'grant';
  else if (/^\s*(?:insert\s+into|update|delete\s+from)\b/i.test(t)) kind = 'dml';
  return { kind, provides, self: '', t };
}

/** Claves que una sentencia necesita, ya filtradas a lo que el lote crea. */
function needsOf(c, known) {
  const need = new Set();
  const t = c.t;
  const add = (key) => { if (known.has(key) && !c.provides.includes(key)) need.add(key); };
  const tableOf = (raw) => `t:${nameOf(raw)}`;
  if (c.kind === 'function') {
    if (c.body) {
      for (const x of c.body.matchAll(/\b(?:from|join|into|update)\s+("[^"]+"|[\w.]+)/gi)) add(tableOf(x[1]));
      for (const key of known.columns) {
        const [table, col] = key.slice(2).split('.');
        if (new RegExp(`\\b${table}\\b`, 'i').test(c.body) && new RegExp(`\\b${col}\\b`, 'i').test(c.body)) add(key);
      }
      for (const key of known.functions) {
        if (key !== `f:${c.self}` && new RegExp(`\\b${key.slice(2)}\\s*\\(`, 'i').test(c.body)) add(key);
      }
    }
    return need;
  }
  if (c.kind === 'table' || c.kind === 'alter') {
    for (const x of t.matchAll(/\breferences\s+("[^"]+"|[\w.]+)/gi)) add(tableOf(x[1]));
    if (c.kind === 'alter') add(`t:${c.self}`);
  } else if (c.kind === 'policy') {
    const on = /\bon\s+("[^"]+"|[\w.]+)/i.exec(t);
    if (on) add(tableOf(on[1]));
  } else if (c.kind === 'trigger') {
    const on = /\bon\s+("[^"]+"|[\w.]+)/i.exec(t);
    if (on) add(tableOf(on[1]));
    const fn = /\bexecute\s+(?:function|procedure)\s+("[^"]+"|[\w.]+)/i.exec(t);
    if (fn) add(`f:${nameOf(fn[1])}`);
  } else if (c.kind === 'index') {
    const on = /\bon\s+(?:only\s+)?("[^"]+"|[\w.]+)/i.exec(t);
    if (on) add(tableOf(on[1]));
  } else if (c.kind === 'grant') {
    const fn = /\bon\s+function\s+("[^"]+"|[\w.]+)/i.exec(t);
    if (fn) add(`f:${nameOf(fn[1])}`);
    else {
      const tb = /\bon\s+(?:table\s+)?("[^"]+"|[\w.]+)\s+(?:to|from)\b/i.exec(t);
      if (tb) add(tableOf(tb[1]));
    }
  } else if (c.kind === 'dml') {
    const tb = /^\s*(?:insert\s+into|update|delete\s+from)\s+(?:only\s+)?("[^"]+"|[\w.]+)/i.exec(t);
    if (tb) add(tableOf(tb[1]));
  } else {
    return need; // lo que no se puede clasificar no se mueve
  }
  // Una función del lote usada en cualquier parte de la sentencia (política, default, check, índice…).
  for (const key of known.functions) {
    if (key !== `f:${c.self}` && new RegExp(`(?<![\\w.])(?:[\\w"]+\\.)?${key.slice(2)}\\s*\\(`, 'i').test(t)) add(key);
  }
  return need;
}

/**
 * @param {{ path: string, sql: string }[]} migrations las PENDIENTES, en el orden en que se aplicarán
 * @returns {{ migrations: { path: string, sql: string }[], moved: { statement: string, from: string, to: string }[], cycles: string[][] }}
 */
export function reorderMigrations(migrations) {
  const list = migrations.map((m) => ({ path: m.path, sql: String(m.sql ?? '') }));
  const stmts = [];
  list.forEach((m, fileIndex) => {
    for (const text of splitSqlStatements(m.sql)) stmts.push({ id: stmts.length, fileIndex, text, c: classify(text) });
  });

  // Quién crea cada cosa; lo definido dos veces, o borrado y vuelto a crear, queda fuera.
  const providers = new Map();
  const ambiguous = new Set();
  for (const s of stmts) {
    for (const key of s.c.provides) {
      if (providers.has(key)) ambiguous.add(key); else providers.set(key, s);
    }
    for (const d of stripComments(s.text).matchAll(/^\s*drop\s+(table|function)\s+(?:if\s+exists\s+)?("[^"]+"|[\w.]+)/gim)) {
      ambiguous.add(`${d[1] === 'table' ? 't' : 'f'}:${nameOf(d[2])}`);
    }
  }
  const usable = [...providers.keys()].filter((k) => !ambiguous.has(k));
  const known = Object.assign(new Set(usable), {
    columns: usable.filter((k) => k.startsWith('c:')),
    functions: usable.filter((k) => k.startsWith('f:')),
  });
  // Lo que toca un objeto ambiguo queda congelado: ni jala nada ni se reordena por él.
  const all = Object.assign(new Set(providers.keys()), {
    columns: [...providers.keys()].filter((k) => k.startsWith('c:')),
    functions: [...providers.keys()].filter((k) => k.startsWith('f:')),
  });
  for (const s of stmts) {
    const touched = [...needsOf(s.c, all)];
    s.needs = touched.some((k) => ambiguous.has(k)) ? [] : [...needsOf(s.c, known)];
  }

  // Jalar cada proveedor justo antes de quien lo necesita; nada más se mueve.
  const state = new Map();
  const emitted = [];
  const cycles = [];
  const visit = (s, hostFile) => {
    if (state.get(s.id) === 2) return;
    if (state.get(s.id) === 1) { cycles.push([s.text.trim().split('\n')[0].slice(0, 70)]); return; }
    state.set(s.id, 1);
    for (const key of s.needs) visit(providers.get(key), hostFile);
    state.set(s.id, 2);
    emitted.push({ s, file: hostFile });
  };
  for (const s of stmts) visit(s, s.fileIndex);
  if (cycles.length > 0) return { migrations: list, moved: [], cycles };

  // "Se movió" = salió antes que alguna sentencia que originalmente la precedía (o cambió de archivo).
  const done = new Set();
  let low = 0;
  const moved = [];
  for (const e of emitted) {
    if (e.s.id > low || e.file !== e.s.fileIndex) {
      moved.push({
        statement: e.s.text.trim().split('\n').find((l) => l.trim() !== '' && !l.trim().startsWith('--'))?.slice(0, 70) ?? '',
        from: list[e.s.fileIndex].path,
        to: list[e.file].path,
      });
    }
    done.add(e.s.id);
    while (done.has(low)) low += 1;
  }

  const out = list.map((m, i) => {
    const mine = emitted.filter((e) => e.file === i).map((e) => e.s);
    const original = stmts.filter((s) => s.fileIndex === i);
    if (mine.length === original.length && mine.every((s, k) => s.id === original[k].id)) return m; // este archivo no cambia
    return { path: m.path, sql: mine.map((s) => s.text.trim()).join('\n\n') + (/\n\s*$/.test(m.sql) ? '\n' : '') };
  });
  return { migrations: out, moved, cycles: [] };
}
