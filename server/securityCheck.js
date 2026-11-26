// ---------------------------------------------------------------------------
// securityCheck — el agente de seguridad, fase 1 / S1 (2026-10-01, decisiones
// de Samuel): revisa la BASE REAL del proyecto (no los .sql, que pueden no
// coincidir con lo aplicado) y el código, con reglas fijas, sin IA y sin
// costo. Sólo LEE: una única consulta SELECT vía la Management API.
//
// Gravedad (decisión 3A): lo "grave" bloqueará Publicar (S3); lo demás avisa.
// ---------------------------------------------------------------------------
import { evaluateClientCode } from '../src/utils/clientCodeGuard.js';
// Datos personales o secretos: leerlos "para cualquiera" es grave. Misma
// regla que la guardia de migraciones nuevas (piiPublicGuard.js).
import { PII_COLUMN } from '../src/utils/piiPublicGuard.js';
// Funciones que un visitante puede ejecutar (formularios con función, 2026-10-21).
import { functionsInSql, evaluatePublicFunctions, moduleFunctionFingerprints } from '../src/utils/publicFunctionGuard.js';
// A3 (2026-10-27): lo que el código llama contra las funciones que de verdad existen en la base.
import { rpcCallsInCode, checkRpcCall, splitTop, norm } from '../src/utils/columnContract.js';
import { MODULES } from '../src/services/modules/catalog.js';

// Funciones de los módulos de Wyrd: su cuerpo oficial sale del SQL que Wyrd instala, no del nombre.
const MODULE_FNS = moduleFunctionFingerprints(MODULES.flatMap((m) => m.sql.map((s) => s.content)));
const MODULE_FN_LIST = [...MODULE_FNS.keys()].map((n) => `'${n.replace(/'/g, "''")}'`).join(', ') || "''";

/** Una sola consulta de lectura: tablas (RLS), políticas, columnas y funciones de `public`. */
export const SECURITY_REPORT_SQL = `
select json_build_object(
  'tables', (
    select coalesce(json_agg(json_build_object('name', c.relname, 'rls', c.relrowsecurity)), '[]'::json)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
  ),
  'policies', (
    select coalesce(json_agg(json_build_object(
      'table', tablename, 'name', policyname, 'cmd', cmd, 'roles', roles, 'qual', qual, 'check', with_check
    )), '[]'::json)
    from pg_policies where schemaname = 'public'
  ),
  'columns', (
    select coalesce(json_agg(json_build_object('table', table_name, 'column', column_name)), '[]'::json)
    from information_schema.columns where table_schema = 'public'
  ),
  'functions', (
    select coalesce(json_agg(json_build_object('name', p.proname, 'def', pg_get_functiondef(p.oid))), '[]'::json)
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
      and ((p.prosecdef and has_function_privilege('anon', p.oid, 'execute')) or p.proname in (${MODULE_FN_LIST}))
  ),
  'rpc', (
    select coalesce(json_agg(json_build_object(
      'name', p.proname, 'args', pg_get_function_arguments(p.oid),
      'def', case when p.prosecdef and p.prosrc ilike '%auth.uid()%' then pg_get_functiondef(p.oid) end
    )), '[]'::json)
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
      and has_function_privilege('authenticated', p.oid, 'execute')
  )
) as report;
`.trim();

async function runReadQuery(ref, managementToken, query, fetchImpl) {
  const response = await fetchImpl(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${managementToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const raw = await response.text();
  if (!response.ok) throw new Error(`Management API ${response.status}: ${raw.slice(0, 200)}`);
  return JSON.parse(raw);
}

/** Ejecuta SECURITY_REPORT_SQL contra el proyecto `ref`. Lanza si la API falla. */
export async function fetchSecurityReport(ref, managementToken, fetchImpl = fetch) {
  const rows = await runReadQuery(ref, managementToken, SECURITY_REPORT_SQL, fetchImpl);
  const report = Array.isArray(rows) ? rows[0]?.report : rows?.report;
  if (!report || typeof report !== 'object') throw new Error('respuesta sin "report"');
  // Roles genéricos (módulo de cuentas 2.0): los ids de la tabla roles, sólo si existe (otra consulta de lectura).
  if ((report.tables ?? []).some((t) => t.name === 'roles')) {
    try {
      const r = await runReadQuery(ref, managementToken, 'select id from public.roles', fetchImpl);
      if (Array.isArray(r)) report.roleIds = r.map((x) => x.id).filter((id) => typeof id === 'string');
    } catch { /* sin la lista no se juzgan los roles */ }
  }
  return report;
}

// Columnas que deciden privilegios o estado: insertar "para cualquiera" se salta controles.
const PRIVILEGED_COLUMN = /^(status|estado|role|rol|roles|is_admin|admin|approved|aprobad[oa]|is_active|activo|verified|verificad[oa]|moderated_at)$/i;
const PUBLIC_ROLES = new Set(['public', 'anon']);
// Nebu (2026-10-04): panel de admin con sesión siempre, panel de cliente a
// veces → "authenticated" incluye clientes; abierto a todos ellos es grave.
const rolesOf = (roles) => (Array.isArray(roles) ? roles : String(roles ?? '').replace(/[{}]/g, '').split(','))
  .map((r) => String(r).trim().toLowerCase());
const isAuthenticatedOnly = (roles) => {
  const list = rolesOf(roles);
  return list.includes('authenticated') && !list.some((r) => PUBLIC_ROLES.has(r));
};
const OPEN_EXPR = /^\(?\s*true\s*\)?$/i;

const isPublic = (roles) => (Array.isArray(roles) ? roles : String(roles ?? '').replace(/[{}]/g, '').split(','))
  .map((r) => String(r).trim().toLowerCase())
  .some((r) => PUBLIC_ROLES.has(r));
const isOpen = (expr) => expr == null || OPEN_EXPR.test(String(expr).trim());

/**
 * @param {{ tables?: {name: string, rls: boolean}[], policies?: object[], columns?: {table: string, column: string}[] }} report
 * @returns {{ severity: 'grave' | 'aviso', kind: string, table?: string, policy?: string, columns?: string[] }[]}
 */
export function evaluateDatabase(report) {
  const findings = [];
  const columnsOf = new Map();
  for (const c of report?.columns ?? []) {
    if (!columnsOf.has(c.table)) columnsOf.set(c.table, []);
    columnsOf.get(c.table).push(c.column);
  }
  for (const t of report?.tables ?? []) {
    if (t.rls === false) findings.push({ severity: 'grave', kind: 'rls_off', table: t.name });
  }
  for (const p of report?.policies ?? []) {
    if (isAuthenticatedOnly(p.roles)) {
      const cmd = String(p.cmd ?? '').toUpperCase();
      const cols = columnsOf.get(p.table) ?? [];
      if (['UPDATE', 'DELETE', 'ALL'].includes(cmd) && isOpen(p.qual)) {
        findings.push({ severity: 'grave', kind: 'auth_write', table: p.table, policy: p.name, cmd });
        continue;
      }
      if (cmd === 'SELECT' && isOpen(p.qual)) {
        const pii = cols.filter((c) => PII_COLUMN.test(c));
        if (pii.length > 0) findings.push({ severity: 'grave', kind: 'auth_pii_read', table: p.table, policy: p.name, columns: pii });
      }
      continue;
    }
    if (!isPublic(p.roles)) continue;
    const cmd = String(p.cmd ?? '').toUpperCase();
    const cols = columnsOf.get(p.table) ?? [];
    if (['UPDATE', 'DELETE', 'ALL'].includes(cmd) && isOpen(p.qual)) {
      findings.push({ severity: 'grave', kind: 'public_write', table: p.table, policy: p.name, cmd });
      continue;
    }
    if (['SELECT', 'ALL'].includes(cmd) && isOpen(p.qual)) {
      const pii = cols.filter((c) => PII_COLUMN.test(c));
      if (pii.length > 0) findings.push({ severity: 'grave', kind: 'public_pii_read', table: p.table, policy: p.name, columns: pii });
    }
    if (cmd === 'INSERT' && isOpen(p.check)) {
      const privileged = cols.filter((c) => PRIVILEGED_COLUMN.test(c));
      if (privileged.length > 0) findings.push({ severity: 'aviso', kind: 'public_insert_privileged', table: p.table, policy: p.name, columns: privileged });
    }
  }
  // Roles genéricos: una política que usa has_role con un rol que no está en la tabla roles nunca deja pasar a nadie.
  if (Array.isArray(report?.roleIds)) {
    const known = new Set(['admin', 'cliente', ...report.roleIds]);
    for (const p of report.policies ?? []) {
      const hit = [...`${p.qual ?? ''} ${p.check ?? ''}`.matchAll(/\bhas_role\s*\(\s*[^,()]+(?:\([^()]*\))?\s*,\s*'([^']*)'/gi)].find((m) => !known.has(m[1]));
      if (hit) findings.push({ severity: 'grave', kind: 'unknown_role', table: p.table, policy: p.name, columns: [hit[1]] });
    }
  }
  // Funciones de formulario que anon puede ejecutar: todo lo que falle es grave (no se publica).
  const anonInsertTables = new Set(
    (report?.policies ?? []).filter((p) => isPublic(p.roles) && ['INSERT', 'ALL'].includes(String(p.cmd ?? '').toUpperCase()))
      .map((p) => String(p.table).toLowerCase())
  );
  const fns = (report?.functions ?? []).flatMap((f) => functionsInSql(f?.def, f?.name));
  for (const f of evaluatePublicFunctions(fns, { anonInsertTables, moduleFns: MODULE_FNS })) {
    findings.push({ severity: f.soft ? 'aviso' : 'grave', kind: f.kind.replace(/-/g, '_'), table: f.fn, ...(f.detail ? { detail: f.detail } : {}) });
  }
  // Funciones de cliente con sesión que exigen una ficha y no la crean (la clienta recién registrada aún no la tiene).
  const seenFicha = new Set(findings.filter((f) => f.kind === 'fn_no_ficha').map((f) => f.table));
  for (const r of report?.rpc ?? []) {
    for (const fn of functionsInSql(r?.def, r?.name)) {
      for (const f of evaluatePublicFunctions([fn], { moduleFns: MODULE_FNS }).filter((x) => x.kind === 'fn-no-ficha')) {
        if (!seenFicha.has(f.fn)) { seenFicha.add(f.fn); findings.push({ severity: 'aviso', kind: 'fn_no_ficha', table: f.fn, detail: f.detail }); }
      }
    }
  }
  return findings;
}

const SERVICE_ROLE_USE = /SUPABASE_SERVICE_ROLE_KEY|service_role/;
// Imports por URL que el bundler de Supabase rechaza (la función no se instala).
const BAD_EDGE_IMPORT = /from\s+['"]https?:\/\/(?:deno\.land\/x|cdn\.skypack\.dev|esm\.sh)\//;
const CALLER_CHECK = /auth\.getUser\s*\(|getClaims\s*\(|jwtVerify\s*\(|createRemoteJWKSet\s*\(/;

/**
 * ¿Lo ejecuta el navegador? Generados: todo `src/`. Sitios importados (B8b, 2026-11-26): sus .html/.js en cualquier carpeta,
 * menos librerías (vendor/), lo que pone Wyrd (wyrd/) y las funciones de servidor (supabase/, p. ej. wyrd-pago).
 */
export function isBrowserFile(path) {
  if (typeof path !== 'string' || /\.test\./.test(path)) return false;
  if (path.startsWith('src/')) return true;
  return /\.(html?|m?js)$/i.test(path) && !/^(vendor|wyrd|supabase|node_modules)\//.test(path);
}

/**
 * @param {{ path: string, content: string }[]} files
 * @param {Set<string>} roleTables tablas con columna de rol (de la base real)
 */
export function evaluateCode(files, roleTables = new Set()) {
  const findings = [];
  const client = (files ?? []).filter((f) => isBrowserFile(f?.path));
  for (const f of evaluateClientCode(client, roleTables).findings) {
    findings.push(f.reason === 'hardcoded-credential'
      ? { severity: 'grave', kind: 'client_secret', path: f.path, identifier: f.identifier }
      : { severity: 'grave', kind: 'client_role_write', path: f.path, table: f.table });
  }
  for (const f of files ?? []) {
    if (!/^supabase\/functions\/[^/]+\/index\.ts$/.test(f?.path ?? '') || typeof f.content !== 'string') continue;
    if (SERVICE_ROLE_USE.test(f.content) && !CALLER_CHECK.test(f.content)) {
      findings.push({ severity: 'aviso', kind: 'edge_no_caller_check', path: f.path });
    }
    if (BAD_EDGE_IMPORT.test(f.content)) {
      findings.push({ severity: 'aviso', kind: 'edge_bad_import', path: f.path });
    }
  }
  return findings;
}

/**
 * Las firmas de las funciones de la base real, en la misma forma que sqlFunctionsFromMigrations.
 * `pg_get_function_arguments` da p. ej. "p_clase_id uuid, p_fecha_hora timestamp with time zone DEFAULT now()".
 */
export function liveFunctionSignatures(rpc) {
  const fns = new Map();
  for (const r of rpc ?? []) {
    if (typeof r?.name !== 'string') continue;
    const params = new Set();
    const required = new Set();
    for (const part of splitTop(String(r.args ?? ''))) {
      const words = part.replace(/\bDEFAULT\b[\s\S]*$/, '').trim().split(/\s+/);
      let mode = 'in';
      if (/^(in|out|inout|variadic)$/i.test(words[0] ?? '')) mode = words.shift().toLowerCase();
      if (words.length < 2 || mode === 'out') continue;
      params.add(norm(words[0]));
      if (!/\bDEFAULT\b/.test(part)) required.add(norm(words[0]));
    }
    const cur = fns.get(norm(r.name)) ?? { params: new Set(), sigs: [], migration: '' };
    cur.sigs.push({ params, required });
    for (const p of params) cur.params.add(p);
    fns.set(norm(r.name), cur);
  }
  return fns;
}

/**
 * A3 (2026-10-27): cada `.rpc('fn', {…})` del código contra las funciones que de verdad existen en la base. Atrapa lo que las
 * migraciones no ven: una migración que no se aplicó, o se aplicó distinta («Could not find the function public.crear_reserva(
 * p_clase_id, p_fecha_hora) in the schema cache»). Sólo AVISA (no bloquea Publicar): es un fallo de la función, no de seguridad.
 * Sin la lista de la base (no se pudo leer) no se juzga nada.
 */
export function evaluateRpcContract(report, files) {
  if (!Array.isArray(report?.rpc)) return [];
  const live = liveFunctionSignatures(report.rpc);
  const findings = [];
  const seen = new Set();
  for (const f of files ?? []) {
    if (!isBrowserFile(f?.path) || !/\.(tsx?|jsx?|html?|mjs)$/i.test(f.path) || typeof f.content !== 'string') continue;
    for (const c of rpcCallsInCode(f.content)) {
      const fn = live.get(c.fn);
      const key = `${f.path}:${c.fn}`;
      if (seen.has(key)) continue;
      if (!fn) {
        seen.add(key);
        findings.push({ severity: 'aviso', kind: 'rpc_missing', table: c.fn, path: f.path, detail: [...live.keys()].join(', ') });
        continue;
      }
      const issue = checkRpcCall(c, fn)[0];
      if (!issue) continue;
      seen.add(key);
      findings.push({
        severity: 'aviso', kind: 'rpc_mismatch', table: c.fn, path: f.path,
        detail: issue.kind === 'param'
          ? `${issue.column} → ${issue.known.join(', ')}`
          : `(${issue.column}) → ${issue.known.join(' | ')}`,
      });
    }
  }
  return findings;
}

/** Une los dos lados; lo grave primero. */
export function runSecurityCheck({ report, files }) {
  const roleTables = new Set(
    (report?.columns ?? []).filter((c) => /^(role|rol|roles)$/i.test(c.column)).map((c) => String(c.table).toLowerCase())
  );
  const findings = [...(report ? evaluateDatabase(report) : []), ...evaluateCode(files, roleTables), ...evaluateRpcContract(report, files)];
  return findings.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'grave' ? -1 : 1));
}
