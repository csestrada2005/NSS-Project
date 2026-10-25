/**
 * domainAssign.mjs — asignar un dominio de la cuenta de Cloudflare de Nebu a UN proyecto de Wyrd (F1 de dominios, 2026-10-25).
 * Sólo un dominio asignado se puede conectar desde «Ajustes → Dominio»; los demás dominios de la cuenta no se tocan.
 * Escribe SÓLO en la tabla forge_domain_grants de la DB principal de Wyrd. No toca DNS ni Cloudflare (sólo lee la zona).
 *
 * Uso (Shell de Render, desde la raíz):
 *   node scripts/domainAssign.mjs list
 *   node scripts/domainAssign.mjs assign <id-del-proyecto> <dominio> [--move]   (--move: quitárselo a otro proyecto)
 *   node scripts/domainAssign.mjs revoke <dominio>
 * Necesita SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CLOUDFLARE_API_KEY y CLOUDFLARE_ACCOUNT_ID. Nunca imprime llaves.
 */
import { createClient } from '@supabase/supabase-js';
import { normalizeDomain, accountZoneFor } from '../server/domainGrants.js';

const [cmd, a, b] = process.argv.slice(2);
const move = process.argv.includes('--move');
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CLOUDFLARE_API_KEY, CLOUDFLARE_ACCOUNT_ID } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) { console.error('Falta SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const T = 'forge_domain_grants';
const fail = (msg) => { console.error(msg); process.exit(2); };

if (cmd === 'list') {
  const { data, error } = await db.from(T).select('domain, project_id, source, granted_at').order('domain');
  if (error) fail(`No se pudo leer ${T}: ${error.message} (¿ya aplicaste la migración 20240113000000_forge_domain_grants.sql?)`);
  for (const g of data) console.log(`${g.domain} → ${g.project_id} · ${g.source} · ${g.granted_at}`);
  console.log(`${data.length} asignación(es)`);
} else if (cmd === 'assign') {
  const domain = normalizeDomain(b);
  if (!a || !domain) fail('Uso: node scripts/domainAssign.mjs assign <id-del-proyecto> <dominio>');
  if (!CLOUDFLARE_API_KEY || !CLOUDFLARE_ACCOUNT_ID) fail('Falta CLOUDFLARE_API_KEY o CLOUDFLARE_ACCOUNT_ID');
  const { data: project } = await db.from('forge_projects').select('id, name').eq('id', a).maybeSingle();
  if (!project) fail(`No existe el proyecto ${a}`);
  const zone = await accountZoneFor({ token: CLOUDFLARE_API_KEY, accountId: CLOUDFLARE_ACCOUNT_ID, domain });
  if (!zone || zone.name !== domain) fail(`${domain} no es una zona de la cuenta de Cloudflare${zone ? ` (la zona es ${zone.name}: asigna esa)` : ''}`);
  const { data: current, error } = await db.from(T).select('project_id').eq('domain', domain).maybeSingle();
  if (error) fail(`No se pudo leer ${T}: ${error.message} (¿ya aplicaste la migración 20240113000000_forge_domain_grants.sql?)`);
  if (current && current.project_id !== project.id && !move) fail(`${domain} ya está asignado al proyecto ${current.project_id}. Usa --move para pasarlo a «${project.name}».`);
  const { error: werr } = await db.from(T).upsert({ domain, project_id: project.id, zone_id: zone.id, source: 'assigned' }, { onConflict: 'domain' });
  if (werr) fail(`No se pudo asignar: ${werr.message}`);
  console.log(`✓ ${domain} asignado a «${project.name}» (${project.id})${current && current.project_id !== project.id ? ` · antes era de ${current.project_id}` : ''}`);
} else if (cmd === 'revoke') {
  const domain = normalizeDomain(a);
  if (!domain) fail('Uso: node scripts/domainAssign.mjs revoke <dominio>');
  const { data, error } = await db.from(T).delete().eq('domain', domain).select('project_id');
  if (error) fail(`No se pudo quitar: ${error.message}`);
  console.log(data.length ? `✓ ${domain} ya no está asignado (era de ${data[0].project_id}). La zona y su DNS NO se tocaron.` : `${domain} no estaba asignado`);
} else {
  fail('Uso: node scripts/domainAssign.mjs list | assign <id-del-proyecto> <dominio> [--move] | revoke <dominio>');
}
