/**
 * statusPin — B-2: una política de INSERT abierta a visitantes fija lo que el visitante no debe elegir (2026-10-21)
 *
 * Sin esto, `insert … to anon with check (true)` deja al visitante guardar una reserva ya "confirmada". La regla
 * es por COLUMNA de la tabla de la política (nunca por el nombre: "estado" también es la entidad federativa):
 *
 *   columna                                   ¿la manda el formulario?   qué hace Wyrd
 *   estatus (enum/check) + default constante  no                         fija en el with check (and estado = 'pendiente')
 *   estatus (enum/check) + default constante  sí                         send-fixed-field: quita el campo del formulario
 *                                                                        (reparación de código) Y fija el with check
 *   constante, NO es estatus                  sí                         dato del visitante: no se toca
 *   constante, NO es estatus                  no (y se ve qué manda)     se fija igual: no hay razón para que lo mande
 *   default no constante (now(), uuid)        —                          no se fija; si lo manda, aviso
 *   estatus SIN default                       —                          no se puede inferir: reparación con IA
 *
 * Si no se puede ver qué manda el formulario (spread, objeto de otra función), sólo se fijan los estatus.
 * Quitar el campo y fijar el with check van juntos, y el default ya existe: el formulario no truena.
 * Idempotente: una columna que la política ya fija no se vuelve a tocar.
 *
 * shortcut: sólo `create table` y políticas `create policy` en texto plano; la política no puede llevar `;` dentro.
 */
import { norm, stripSqlComments, parenBody, writesInCode } from './columnContract.js';
import { tableSchemas } from './publicFormGuard.js';

const PUBLIC_CODE = /^src\/.+\.(tsx?|jsx?)$/;
const NOT_PUBLIC = /\/(admin|cliente)\/|^src\/modules\//;
const POLICY = /\bcreate\s+policy\s+("[^"]+"|[\w$]+)\s+on\s+("[^"]+"|[\w.]+)\s+(?:as\s+\w+\s+)?for\s+(insert|all)\b([\s\S]*)/i;

/** Qué manda el código público a cada tabla: llaves vistas y si hubo un insert que no se pudo leer. */
function sentByForms(files) {
  const sent = new Map();
  for (const [path, content] of files) {
    if (!PUBLIC_CODE.test(path) || NOT_PUBLIC.test(path) || typeof content !== 'string') continue;
    for (const w of writesInCode(content)) {
      if (w.op !== 'insert' && w.op !== 'upsert') continue;
      const entry = sent.get(w.table) ?? { keys: new Set(), unknown: false };
      if (!w.keys || w.spread) entry.unknown = true;
      for (const k of w.keys ?? []) entry.keys.add(k.toLowerCase());
      sent.set(w.table, entry);
    }
  }
  return sent;
}

/** Políticas de INSERT (o ALL) abiertas a anon/public en un texto SQL, con su texto exacto. */
export function anonInsertPolicies(sql) {
  const out = [];
  for (const m of String(sql ?? '').matchAll(/\bcreate\s+policy[\s\S]*?;/gi)) {
    const statement = m[0];
    const p = POLICY.exec(stripSqlComments(statement));
    if (!p || /\bhas_role\s*\(|\bauth\s*\.\s*uid\s*\(/i.test(p[4])) continue;
    const roles = /\bto\s+([\w\s,"]+?)\s*(?:using|with\b|;|$)/i.exec(p[4])?.[1];
    if (roles && !/\b(anon|public)\b/i.test(roles)) continue;
    out.push({ statement, policy: norm(p[1]), table: norm(p[2]), tail: p[4] });
  }
  return out;
}

/**
 * @param {Map<string, string>} files todo el proyecto (código y migraciones)
 * @param {{ path: string, sql: string }[]} batch las migraciones propuestas (mandan sobre `files`)
 * @returns {{ pins: { path: string, policy: string, table: string, column: string, literal: string, sent: boolean }[],
 *             noDefault: { path: string, table: string, column: string }[] }}
 */
export function evaluateStatusPins(files, batch) {
  const all = new Map(files);
  for (const b of batch) all.set(b.path, b.sql);
  const schemas = tableSchemas([...all]);
  const sent = sentByForms(all);
  const pins = [];
  const noDefault = [];
  const seenNoDefault = new Set();
  for (const { path, sql } of batch) {
    for (const p of anonInsertPolicies(sql)) {
      const schema = schemas.get(p.table);
      if (!schema) continue;
      const already = new Set([...p.tail.matchAll(/"?(\w+)"?\s*=\s*(?:'|-?\d|true\b|false\b)/gi)].map((m) => m[1].toLowerCase()));
      const forms = sent.get(p.table);
      for (const [column, info] of schema.cols) {
        if (already.has(column)) continue;
        const sends = !!forms?.keys.has(column);
        if (info.isStatus) {
          if (info.defaultLiteral !== null) pins.push({ path, policy: p.policy, table: p.table, column, literal: info.defaultLiteral, sent: sends });
          else if (!info.hasDefault && !seenNoDefault.has(`${p.table}.${column}`)) {
            seenNoDefault.add(`${p.table}.${column}`);
            noDefault.push({ path, table: p.table, column });
          }
        } else if (info.defaultLiteral !== null && !sends && !forms?.unknown) {
          pins.push({ path, policy: p.policy, table: p.table, column, literal: info.defaultLiteral, sent: false });
        }
      }
    }
  }
  return { pins, noDefault };
}

const ident = (c) => (/^\w+$/.test(c) ? c : `"${c}"`);

/** El `with check` de UNA política con `and columna = valor` (lo que ya tenía queda entre paréntesis). */
function pinStatement(statement, column, literal) {
  const text = stripSqlComments(statement);
  const wc = /\bwith\s+check\s*\(/i.exec(text);
  const block = wc ? parenBody(text, wc.index + wc[0].length - 1) : null;
  if (wc && block) {
    const open = wc.index + wc[0].length - 1;
    return `${text.slice(0, open + 1)}(${block.body.trim()}) and ${ident(column)} = ${literal}${text.slice(block.end)}`;
  }
  return text.replace(/\s*;\s*$/, ` with check (${ident(column)} = ${literal});`);
}

/** El SQL de UN archivo con los pins de ESE path aplicados. Idempotente. */
export function applyStatusPins(sql, pins) {
  let out = sql;
  for (const pin of pins) {
    const found = anonInsertPolicies(out).find((p) => p.policy === pin.policy && p.table === pin.table);
    if (!found) continue;
    // Ya la fija (una pasada anterior): no se repite.
    if (new RegExp(`"?${pin.column}"?\\s*=\\s*${pin.literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(found.tail)) continue;
    out = out.replace(found.statement, () => pinStatement(found.statement, pin.column, pin.literal));
  }
  return out;
}
