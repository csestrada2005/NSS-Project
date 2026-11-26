// ---------------------------------------------------------------------------
// securityFix — el "Arreglar" del agente de seguridad (S2, 2026-10-01) y la
// huella de archivos que dice si un chequeo guardado quedó viejo.
//
// El pedido empieza con una frase fija (i18n `security.fixPrompt`) para que el
// orquestador lo reconozca (isSecurityFixRequest): nunca se contesta como
// pregunta, no cae en el atajo "compila, no hay nada que arreglar" y va al
// plan lane, igual que "Arreglar ahora" de tipos.
// ---------------------------------------------------------------------------

/** Hallazgos que nadie puede marcar «a propósito» (B8a: los datos personales sí, sólo una persona). */
export const NEVER_IGNORE = Object.freeze(['client_secret', 'client_role_write', 'rls_off']);

/** Identidad estable de un hallazgo: tipo + tabla + política + archivo. */
export function findingKey(f) {
  return [f?.kind ?? '', f?.table ?? '', f?.policy ?? '', f?.path ?? '', f?.identifier ?? ''].join('|');
}

/** Donde la pestaña Seguridad guarda el último chequeo (por proyecto, en este navegador). */
export const SECURITY_STORAGE_PREFIX = 'wyrd_security:';

/**
 * B8c: el chat cambió la BASE (los archivos no): el chequeo guardado queda viejo, así la pestaña avisa y no ofrece
 * «Arreglar por el chat» para algo ya arreglado (se cobraría otro retoque).
 */
export function markSecurityStale(projectId) {
  try {
    const raw = localStorage.getItem(SECURITY_STORAGE_PREFIX + projectId);
    if (!raw) return;
    localStorage.setItem(SECURITY_STORAGE_PREFIX + projectId, JSON.stringify({ ...JSON.parse(raw), fingerprint: 'db-changed' }));
  } catch { /* sin storage: no hay chequeo guardado que marcar */ }
}

/** Lo que el chat de un sitio importado sí puede arreglar: lo de las páginas (B8b) y los permisos de la base (B8c, security_fix). */
export const CHAT_FIX_KINDS = Object.freeze([
  'client_secret', 'client_role_write', 'rpc_mismatch', 'rpc_missing',
  'rls_off', 'public_pii_read', 'public_write', 'auth_write', 'auth_pii_read', 'public_insert_privileged',
]);

/**
 * B8b: el pedido que «Arreglar por el chat» manda, en el idioma del usuario (i18n `security.chatFix.*`).
 * Nunca lleva valores de claves: sólo archivo y nombre de la variable.
 * @param {{ kind: string, path?: string, table?: string, identifier?: string | null, detail?: string }[]} findings
 * @param {(key: string, params?: Record<string, string>) => string} t
 * @returns {string} '' si no hay nada que el chat pueda arreglar
 */
export function chatFixMessage(findings, t) {
  const lines = (findings ?? []).filter((f) => CHAT_FIX_KINDS.includes(f.kind)).map((f) =>
    t(`security.chatFix.${f.kind}`, { path: f.path ?? '', table: f.table ?? '', identifier: f.identifier ?? '', detail: f.detail ?? '', policy: f.policy ?? '', columns: (f.columns ?? []).join(', ') }));
  return lines.length ? `${t('security.chatFix.intro')}\n${lines.join('\n')}` : '';
}

const SECURITY_FIX_REQUEST =
  /^(?:Fix these security issues in the project|Arregla estos problemas de seguridad del proyecto)/;

/** ¿Es el pedido que arma el botón "Arreglar" de Seguridad? */
export function isSecurityFixRequest(prompt) {
  return typeof prompt === 'string' && SECURITY_FIX_REQUEST.test(prompt);
}

const q = (s) => `"${String(s ?? '')}"`;

/** Instrucción concreta, en inglés (para el modelo), por tipo de hallazgo. */
export function findingInstruction(f) {
  const cols = (f.columns ?? []).join(', ');
  switch (f.kind) {
    case 'public_pii_read':
      return `- Table ${q(f.table)}: policy ${q(f.policy)} lets ANYONE (anon) read personal columns (${cols}). In a NEW migration, drop that policy. If the site must show part of this table publicly, create a view with only the non-personal columns, grant select on the view to anon, and make the page read from the view.`;
    case 'public_write':
      return `- Table ${q(f.table)}: policy ${q(f.policy)} lets ANYONE ${f.cmd ?? 'change'} rows. In a NEW migration, drop it. If the site needs that action, allow it only to authenticated users on their own rows, or move it to an Edge Function that verifies the caller.`;
    case 'rls_off':
      return `- Table ${q(f.table)} has row level security DISABLED. In a NEW migration, enable RLS on it and add only the policies the site needs (public read only for non-personal data).`;
    case 'public_insert_privileged':
      return `- Table ${q(f.table)}: policy ${q(f.policy)} lets ANYONE insert rows choosing ${cols}. In a NEW migration, restrict it so those columns can only take their safe default (for example with check (status = 'pending')), or drop the public insert.`;
    case 'client_secret':
      return `- File ${f.path} contains a secret key in browser code${f.identifier ? ` (${f.identifier})` : ''}. Remove it from the browser. Anything that needed it must go through a Supabase Edge Function that verifies the caller.`;
    case 'client_role_write':
      return `- File ${f.path} writes roles in table ${q(f.table)} from the browser. Remove that write; role changes must go through an Edge Function that verifies the caller is an admin.`;
    case 'edge_no_caller_check':
      return `- Edge Function ${f.path} uses the service role without verifying who calls it. Read the Authorization header, verify the user with supabase.auth.getUser(token), check their role in the roles table, and reply 401/403 otherwise.`;
    case 'auth_pii_read':
      return `- Table ${q(f.table)}: policy ${q(f.policy)} lets ANY logged-in user (clients included) read personal columns (${cols}) of every row. In a NEW migration, drop it. Admins read this data through an Edge Function that verifies their role; each user may read only their own rows with a policy like using (auth.uid() = user_id).`;
    case 'auth_write':
      return `- Table ${q(f.table)}: policy ${q(f.policy)} lets ANY logged-in user (clients included) ${f.cmd ?? 'change'} every row. In a NEW migration, drop it; allow it only on the user's own rows (using (auth.uid() = user_id)) or move it to an Edge Function that verifies the admin role.`;
    case 'fn_search_path':
      return `- Function ${q(f.table)} is SECURITY DEFINER and callable by visitors but has no fixed search_path. In a NEW migration re-create it (create or replace) with "set search_path = public" and keep the rest identical.`;
    case 'fn_dynamic_sql':
      return `- Function ${q(f.table)} (callable by visitors) runs dynamic SQL with execute. In a NEW migration re-create it with plain static insert statements and validated parameters; no execute.`;
    case 'fn_forbidden_write':
      return `- Function ${q(f.table)} (callable by visitors) writes accounts, roles, permissions or settings${f.detail ? ` (${f.detail})` : ''}. In a NEW migration re-create it so it only inserts the form data into the panel's data tables.`;
    case 'fn_not_insert_only':
      return `- Function ${q(f.table)} (callable by visitors) updates or deletes rows. In a NEW migration re-create it so it only INSERTs (on conflict do nothing, then read the existing id); no update, delete or do update.`;
    case 'fn_returns_rows':
      return `- Function ${q(f.table)} (callable by visitors) returns rows${f.detail ? ` (${f.detail})` : ''}. In a NEW migration re-create it returning only a confirmation (the new id as uuid, or boolean/void), never stored data.`;
    case 'fn_no_validation':
      return `- Function ${q(f.table)} (callable by visitors) does not validate its inputs. In a NEW migration re-create it checking lengths and email format and raising an exception on invalid data.`;
    case 'fn_no_ficha':
      return `- Function ${q(f.table)} looks up the signed-in user's row in table ${q(f.detail ?? 'the client table')} (user_id = auth.uid()) and RAISES an exception when it is missing. A client who just created an account has no row yet, so booking fails with "no client found for this session". In a NEW migration re-create the function (same name and parameter names) so that, when the row is missing, it CREATES it: insert into the table (user_id, plus its other required columns taken ONLY from the function's own parameters; never read the auth schema) values (auth.uid(), ...) on conflict (user_id) do nothing, then select it again. If a required value is not a parameter yet, add it as a parameter and keep the page's call in sync. Never raise because the row is missing.`;
    case 'rpc_mismatch':
      return `- File ${f.path} calls the database function ${q(f.table)} with arguments the real database does not accept: ${f.detail ?? ''}. Supabase finds a function by the EXACT set of argument names. Make the page send exactly the parameters of the real function (every required one, no extra). If the function itself is wrong, put the fix in a NEW migration: drop the old signature first (drop function if exists name(arg types)) and then create the right one.`;
    case 'rpc_missing':
      return `- File ${f.path} calls the database function ${q(f.table)}, but the real database has no such function (it has: ${f.detail ?? ''}). If a migration creates it and was not applied, change nothing in code. Otherwise call the right function with its exact parameter names, or create it in a NEW migration.`;
    case 'unknown_role':
      return `- Table ${q(f.table)}: policy ${q(f.policy)} uses has_role with a role that does not exist (${cols}). The roles of this site are admin and cliente. In a NEW migration replace that policy with one that uses admin or cliente, whichever the page really needs. Never create or insert roles yourself.`;
    case 'client_table_own':
      return `- Client panel table ${q(f.table)}: add, in this migration, ONE policy so each signed-in client reads ONLY their own rows: create policy "..." on public.${f.table} for select to authenticated using (<owner column> in (select id from public.clientes where user_id = auth.uid())) — or, when the table has user_id itself, using (user_id = auth.uid()). Use the column that really links the row to its owner (cliente_id, user_id). NEVER using (true), never a role check alone, and no INSERT/UPDATE/DELETE policy for clients (client actions go through security definer functions). Keep the admin policy (has_role admin) as it is.`;
    case 'migration_cycle':
      return `- This migration has statements that need each other (a cycle): ${f.table}. Break the cycle without removing anything: create the objects first and add the dependent part (a foreign key, a policy, a default that calls a function) afterwards with alter table / create policy, in an order where every object already exists.`;
    case 'status_no_default':
      return `- Status column ${q(f.table)} (table.column) has no default value and visitors can insert into its table. In the create table give that column a constant DEFAULT (the initial status, for example 'pendiente'); keep its check or enum.`;
    case 'fn_unreadable':
      return `- Function ${q(f.table)} (callable by visitors) has a body the security review cannot read. In a NEW migration re-create it in plpgsql with $$ quoting (language plpgsql, security definer, set search_path = public), insert-only, validating its inputs, returning only the new id.`;
    case 'fn_module_modified':
      return `- Function ${q(f.table)} belongs to the accounts module Wyrd installs and its body was changed. Do NOT write your own version. In a NEW migration put it back exactly as src/modules/accounts / the module migration defines it (the *_wyrd_accounts.sql migration has the official text).`;
    case 'fn_destination_open':
      return `- A table written by function ${q(f.table)} also has an INSERT policy open to anon (${f.detail ?? ''}). In a NEW migration drop that policy: visitors must reach the table only through the function.`;
    case 'edge_bad_import':
      return `- Edge Function ${f.path} imports from a URL Supabase rejects (deno.land/x, skypack or esm.sh), so it is never deployed. Rewrite its imports with npm: or jsr: specifiers (e.g. npm:@supabase/supabase-js@2).`;
    case 'account_email_off':
      return '- Account emails are off. This is NOT a code or database problem: change nothing for it (the owner retries it in Settings → Email).';
    default:
      return `- ${f.kind}: ${f.table ?? f.path ?? ''}`;
  }
}

/**
 * @param {{ kind: string }[]} findings
 * @param {(key: string, params: object) => string} t  traductor (`security.fixPrompt`)
 */
export function buildSecurityFixPrompt(findings, t) {
  const list = (findings ?? []).map(findingInstruction).join('\n');
  return (
    t('security.fixPrompt', { list }) +
    '\n\nRules: never edit a migration file that is already applied; put ALL database changes in ONE new migration under supabase/migrations/. ' +
    'Do not remove any feature the site shows: keep public what is public and non-personal.'
  );
}

/**
 * Huella de los archivos del proyecto: cambia si cambia cualquier archivo.
 * Sirve para avisar que un chequeo guardado es anterior a los últimos cambios.
 *
 * @param {Map<string, string> | Iterable<[string, string]>} files
 */
export function filesFingerprint(files) {
  const entries = [...(files ?? [])].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  let h = 5381;
  let length = 0;
  for (const [path, content] of entries) {
    const chunk = `${path}\u0000${content}\u0001`;
    length += chunk.length;
    for (let i = 0; i < chunk.length; i++) h = ((h << 5) + h + chunk.charCodeAt(i)) | 0;
  }
  return `${entries.length}:${length}:${h >>> 0}`;
}
