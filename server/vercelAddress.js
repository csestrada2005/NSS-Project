// V2 (2026-11-11, decisión de Samuel): cuando un dominio propio queda ACTIVO (Vercel lo verificó), la dirección `…vercel.app` del proyecto
// se quita, para que el equipo de Vercel tenga una sola dirección por sitio, y lo guardado como `deployment_url` pasa a ser el dominio
// (el panel del cliente y el Hub embeben/enlazan esa dirección: si no se cambia, apuntarían a una dirección muerta).
//
// Mejor esfuerzo: NUNCA lanza hacia quien llama ni rompe el flujo de dominios. Si Vercel no deja quitar la dirección, se deja en el log y las
// dos direcciones conviven como hasta hoy (la API para quitarla no está verificada; sí se puede desde Settings → Domains del proyecto).
import { addVercelDomain } from './domainSite.js';

const api = (path, teamId) => {
  const url = new URL(path, 'https://api.vercel.com');
  if (teamId) url.searchParams.set('teamId', teamId);
  return url.toString();
};

/**
 * Quita del proyecto las direcciones *.vercel.app, SOLO si ya hay al menos un dominio propio verificado.
 * @returns {Promise<{ retired: string[], failed: { name: string, status: number }[], custom: string[] }>}
 */
export async function retireVercelAddress({ token, teamId, projectName, fetchImpl = fetch }) {
  const headers = { Authorization: `Bearer ${token}` };
  const list = await fetchImpl(`${api(`/v9/projects/${encodeURIComponent(projectName)}/domains`, teamId)}&limit=100`, { headers });
  if (!list.ok) throw new Error(`Vercel respondió ${list.status} al leer los dominios`);
  const domains = ((await list.json()).domains ?? []).map((d) => ({ name: String(d.name ?? '').toLowerCase(), verified: d.verified === true }));
  const custom = domains.filter((d) => d.name && !d.name.endsWith('.vercel.app') && d.verified).map((d) => d.name);
  const retired = [];
  const failed = [];
  if (custom.length === 0) return { retired, failed, custom };
  for (const d of domains.filter((x) => x.name.endsWith('.vercel.app'))) {
    const res = await fetchImpl(api(`/v9/projects/${encodeURIComponent(projectName)}/domains/${encodeURIComponent(d.name)}`, teamId), { method: 'DELETE', headers });
    if (res.ok) retired.push(d.name); else failed.push({ name: d.name, status: res.status });
  }
  return { retired, failed, custom };
}

/**
 * El paso completo, para el servidor: quita la dirección de Vercel y, SOLO si se quitó, guarda el dominio como dirección del sitio.
 * @param {{ vercel: { token: string, teamId?: string, projectName: string } | null, siteUrlFor: () => Promise<string|null>, saveUrl: (url: string) => Promise<void>, fetchImpl?: typeof fetch, log?: (l: string) => void }} a
 */
export async function retireVercelAddressFor({ vercel, siteUrlFor, saveUrl, fetchImpl = fetch, log = console.log }) {
  if (!vercel) return { done: false, reason: 'sin Vercel' };
  try {
    const r = await retireVercelAddress({ ...vercel, fetchImpl });
    if (r.failed.length > 0) log(`[domains] ${vercel.projectName} · Vercel no dejó quitar ${r.failed.map((f) => `${f.name} (${f.status})`).join(', ')}; las dos direcciones conviven`);
    if (r.retired.length === 0) return { done: false, reason: r.custom.length === 0 ? 'sin dominio propio verificado' : 'Vercel no quitó la dirección' };
    const url = await siteUrlFor();
    if (url && /^https:\/\//.test(url) && !/\.vercel\.app(\/|$)/.test(url)) await saveUrl(url);
    log(`[domains] ${vercel.projectName} · dirección de Vercel quitada (${r.retired.join(', ')}); el sitio queda en ${url}`);
    return { done: true, retired: r.retired, url };
  } catch (err) {
    log(`[domains] ${vercel.projectName} · no se pudo quitar la dirección de Vercel: ${err?.message ?? err}`);
    return { done: false, reason: 'error' };
  }
}

/**
 * W5: al quitar el último dominio propio, la dirección `<proyecto>.vercel.app` vuelve al proyecto y se guarda como dirección del sitio
 * (sin esto el sitio se queda con un dominio muerto). Idempotente si la dirección nunca se quitó. Nunca lanza.
 * @param {{ vercel: { token: string, teamId?: string, projectName: string } | null, saveUrl: (url: string) => Promise<void>, fetchImpl?: typeof fetch, log?: (l: string) => void }} a
 */
export async function restoreVercelAddressFor({ vercel, saveUrl, fetchImpl = fetch, log = console.log }) {
  if (!vercel) return { done: false, reason: 'sin Vercel' };
  const domain = `${vercel.projectName}.vercel.app`;
  try {
    await addVercelDomain({ v: vercel, domain, fetchImpl });
    const url = `https://${domain}`;
    await saveUrl(url);
    log(`[domains] ${vercel.projectName} · sin dominio propio: el sitio vuelve a ${url}`);
    return { done: true, url };
  } catch (err) {
    log(`[domains] ${vercel.projectName} · no se pudo regresar la dirección de Vercel (publica de nuevo): ${err?.message ?? err}`);
    return { done: false, reason: 'error' };
  }
}
