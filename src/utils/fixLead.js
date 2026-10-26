// ---------------------------------------------------------------------------
// Pista para «arregla x» (2026-10-25, bloque 4 de QUEUE). Un pedido de arreglo sobre un proyecto que
// compila antes moría en «compila bien, ¿qué error ves?». Casi nada de lo que se rompe es un error de
// compilación: son datos que no existen, permisos o lógica. Aquí, SIN IA, se busca en el código del sitio
// (1) el texto que cita la persona, (2) los archivos y las tablas que nombra («la reserva», «las clases»)
// y se mira qué dice el SQL del proyecto sobre las tablas que eso toca. Sólo hechos: la IA decide qué hacer.
//
// shortcut: pistas por texto y por nombre; no sigue importaciones ni llamadas (eso sería una fase de investigación con IA).
// ---------------------------------------------------------------------------

import { tableSchemas } from './publicFormGuard.js';

const CODE = /^src\/.*\.[jt]sx?$/;
const SQL = /\.sql$/;
const MAX_HITS = 5;
const MAX_NAMES = 4;
const MAX_LINE = 400;
const SYSTEM_TABLES = new Set(['roles', 'user_roles']);
// Palabras que no identifican nada (de la persona o del nombre de un archivo).
const GENERIC = new Set(['pagina', 'page', 'seccion', 'section', 'boton', 'button', 'formulario', 'form', 'sitio', 'site', 'index', 'layout', 'header', 'footer', 'menu', 'esto', 'este', 'esta', 'todo', 'toda', 'cosa', 'algo', 'tengo', 'quiero', 'puedo', 'sale', 'salen', 'veo', 'dice', 'funciona', 'arregla', 'arreglalo', 'soluciona', 'solucionalo', 'hace', 'hacer', 'cuando', 'donde', 'como', 'pero', 'para', 'sobre', 'main', 'app', 'data', 'hook', 'hooks', 'utils', 'component', 'components', 'ui']);

/** minúsculas, sin acentos ni signos, espacios colapsados: «No pudimos…» ≈ «no pudimos». */
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Raíz tosca para que «reservas», «reserva», «clases» y «clase» coincidan. */
const stem = (w) => (w.length >= 5 ? w.replace(/(es|s|e)$/, '') : w);

/** Palabras con significado de un texto: sin genéricas ni cortas, en raíz. */
function keywords(text) {
  return new Set(norm(text).split(' ').filter((w) => w.length >= 4 && !GENERIC.has(w)).map(stem));
}

/** Las palabras de un nombre: «ReservaForm» → reserva, form; «tipos_de_reunion» → tipos, reunion. */
function nameWords(name) {
  return keywords(name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' '));
}

/** Fragmentos de lo que escribió la persona que valga la pena buscar en el código (≥ 3 palabras; los largos en ventanas de 5). */
function fragments(texts) {
  const out = new Set();
  for (const text of texts) {
    for (const piece of text.split(/[.,;:!?¿¡"“”«»\n]+/)) {
      const n = norm(piece);
      const w = n.split(' ');
      if (n.length < 12 || w.length < 3) continue;
      // ventanas de 5 palabras: «dice no pudimos cargar…» sigue coincidiendo con el texto del código, sin el «dice»
      if (w.length <= 5) out.add(n);
      else for (let i = 0; i + 5 <= w.length; i += 1) out.add(w.slice(i, i + 5).join(' '));
    }
  }
  return [...out];
}

const names = (text, re) => [...text.matchAll(re)].map((m) => m[1]);
const baseName = (path) => (path.split('/').pop() ?? path).replace(/\.[^./]+$/, '');

/** Lo que el SQL dice de una tabla: dónde se crea, si alguien la llena y qué políticas tiene. */
function tableFacts(t, sql, why) {
  const create = sql.find(([, s]) => new RegExp(`create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?(?:public\\.)?"?${t}"?\\s*\\(`, 'i').test(s));
  if (!create) return `- ${why} table \`${t}\`; no migration in the project creates it.`;
  const seeds = sql.filter(([, s]) => new RegExp(`insert\\s+into\\s+(?:public\\.)?"?${t}"?[\\s(]`, 'i').test(s));
  const rls = sql.some(([, s]) => new RegExp(`alter\\s+table\\s+(?:public\\.)?"?${t}"?\\s+enable\\s+row\\s+level\\s+security`, 'i').test(s));
  const policies = [];
  for (const [, s] of sql) {
    for (const m of s.matchAll(new RegExp(`create\\s+policy\\s+("[^"]+"|\\S+)\\s+on\\s+(?:public\\.)?"?${t}"?([^;]*);`, 'gi'))) {
      const cmd = /\bfor\s+(all|select|insert|update|delete)\b/i.exec(m[2])?.[1]?.toLowerCase() ?? 'all';
      const roles = /\bto\s+([a-z_, ]+?)(?:\s+(?:using|with)\b|$)/i.exec(m[2])?.[1]?.replace(/\s+/g, ' ').trim() ?? 'public';
      policies.push(`${m[1].replace(/"/g, '')} (${cmd} to ${roles})`);
    }
  }
  return `- ${why} table \`${t}\` (created in ${create[0]}). ${seeds.length === 0 ? 'No SQL file inserts any row into it: the table is created EMPTY.' : `Rows are inserted in ${seeds.map(([p]) => p).join(', ')}.`} Row level security: ${rls ? 'on' : 'not enabled in the migrations'}. Policies: ${policies.length > 0 ? policies.join('; ') : 'none in the migrations'}.`;
}

/** Parte «a, b(c, d), e» por las comas de primer nivel. */
function splitSelect(s) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

/** Lo que un `select('a, b(c)')` pide y no existe: tablas anidadas sin crear, columnas que la tabla no tiene. */
function selectProblems(table, str, schemas, added, out) {
  const cols = schemas.get(table)?.cols;
  if (!cols) return;
  for (const item of splitSelect(str)) {
    if (item === '*') continue;
    const emb = /^(?:\w+\s*:\s*)?(\w+)(?:![\w.]+)?\s*\(([\s\S]*)\)$/.exec(item);
    if (emb) {
      if (schemas.has(emb[1].toLowerCase())) selectProblems(emb[1].toLowerCase(), emb[2], schemas, added, out);
      else if (!cols.has(emb[1].toLowerCase())) out.push(`a nested table \`${emb[1]}\` (inside the select on \`${table}\`) that does not exist: no migration creates it`);
      continue;
    }
    const col = item.replace(/^\w+\s*:\s*/, '').replace(/::.*$/, '').replace(/!.*$/, '').trim().toLowerCase();
    if (/^\w+$/.test(col) && !cols.has(col) && !added.has(col)) out.push(`a column \`${col}\` that \`${table}\` does not have (its columns: ${[...cols.keys()].join(', ')})`);
  }
}

/** Para cada `.from('t').select('…')` de un archivo: lo que pide y la base no tiene (con la línea). */
function selectFacts(path, text, schemas, added) {
  const facts = [];
  for (const m of text.matchAll(/\.from\(\s*['"`](?:public\.)?(\w+)['"`]\s*\)\s*\.select\(\s*(['"`])([\s\S]*?)\2/g)) {
    const problems = [];
    selectProblems(m[1].toLowerCase(), m[3], schemas, added, problems);
    const line = text.slice(0, m.index).split('\n').length;
    for (const p of problems) facts.push(`- ${path}:${line} reads \`${m[1]}\` and asks for ${p}. The request fails as a whole.`);
  }
  return facts;
}

/**
 * @param {string} input pedido de la persona
 * @param {Map<string, string>} files proyecto completo
 * @param {Array<{ role: string, content: string }>} [chatHistory] se usan sus últimos mensajes de la persona
 * @returns {{ note: string, hits: { path: string, line: number }[], tables: string[] } | null} null = sin pista
 */
export function findFixLead(input, files, chatHistory = []) {
  const earlier = chatHistory.filter((m) => m.role === 'user').slice(-3).map((m) => m.content);
  const texts = [input, ...earlier];

  // 1) el texto que cita
  const frags = fragments(texts);
  const hits = [];
  if (frags.length > 0) {
    for (const [path, text] of files) {
      if (!CODE.test(path) || hits.length >= MAX_HITS) continue;
      const lines = text.split('\n');
      for (let i = 0; i < lines.length && hits.length < MAX_HITS; i += 1) {
        if (lines[i].length > MAX_LINE) continue;
        const n = norm(lines[i]);
        if (n && frags.some((f) => n.includes(f))) hits.push({ path, line: i + 1 });
      }
    }
  }

  // 2) los archivos y las tablas que nombra
  const said = new Set(texts.flatMap((t) => [...keywords(t)]));
  const sql = [...files].filter(([p]) => SQL.test(p));
  const byName = [];
  if (said.size > 0) {
    for (const [path] of files) {
      if (!CODE.test(path) || hits.some((h) => h.path === path) || byName.length >= MAX_NAMES) continue;
      if (/\.test\./.test(path) || /^src\/(?:modules|kits|components\/ui)\//.test(path)) continue;
      if ([...nameWords(baseName(path))].some((w) => said.has(w))) byName.push(path);
    }
  }
  const created = new Set();
  for (const [, s] of sql) for (const m of s.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?([A-Za-z_]\w*)"?/gi)) created.add(m[1].toLowerCase());
  const mentioned = [...created].filter((t) => !SYSTEM_TABLES.has(t) && [...nameWords(t)].some((w) => said.has(w)));

  if (hits.length === 0 && byName.length === 0 && mentioned.length === 0) return null;

  // 3) lo que esos archivos leen o llaman
  const tables = new Set(mentioned);
  const rpcs = new Set();
  for (const path of new Set([...hits.map((h) => h.path), ...byName])) {
    const text = files.get(path) ?? '';
    names(text, /\.from\(\s*['"`](?:public\.)?([A-Za-z_]\w*)['"`]/g).forEach((t) => tables.add(t.toLowerCase()));
    names(text, /\.rpc\(\s*['"`]([A-Za-z_]\w*)['"`]/g).forEach((r) => rpcs.add(r));
  }

  const facts = [];
  for (const h of hits) facts.push(`- The text the user quotes is in ${h.path}:${h.line}.`);
  for (const p of byName) facts.push(`- ${p} is named like something the user mentions (match by name only).`);
  for (const t of tables) facts.push(tableFacts(t, sql, mentioned.includes(t) ? 'The user mentions' : 'That code reads'));
  // Lo que el `select` de esos archivos pide y las migraciones no tienen (columnas añadidas con alter table no cuentan como faltantes).
  const schemas = tableSchemas(sql);
  const added = new Set(sql.flatMap(([, s]) => [...s.matchAll(/add\s+column\s+(?:if\s+not\s+exists\s+)?"?(\w+)"?/gi)].map((m) => m[1].toLowerCase())));
  for (const path of new Set([...hits.map((h) => h.path), ...byName])) facts.push(...selectFacts(path, files.get(path) ?? '', schemas, added));
  for (const r of rpcs) {
    const def = sql.find(([, s]) => new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+(?:public\\.)?"?${r}"?\\s*\\(`, 'i').test(s));
    facts.push(def ? `- That code calls function \`${r}\` (defined in ${def[0]}).` : `- That code calls function \`${r}\`; no migration defines it.`);
  }

  const note = [
    'DIAGNOSTIC LEAD (found by Wyrd before planning, from the words the user wrote; facts only, verify against the code before acting):',
    ...facts,
    'The project compiles, so look for a data, permission or logic cause, not a syntax error. Migrations already applied are never edited: any SQL fix goes in a NEW migration.',
  ].join('\n');
  return { note, hits, tables: [...tables] };
}
