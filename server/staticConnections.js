// C1 (2026-12-15): el chat del editor sabe qué día es y qué tiene conectado el proyecto, para no pedir lo que ya está hecho
// ni inventar fechas. Solo sí/no y nombres públicos (dominio, proveedor): nunca llaves ni tokens.

/** Fecha de hoy en Ciudad de México (YYYY-MM-DD). */
export const todayMx = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });

// Las pestañas de Ajustes que existen (SettingsModal). El chat solo manda a estas.
export const SETTINGS_TABS = ['Secretos', 'Conectores', 'Publicar', 'Seguridad', 'Dominios', 'Base de datos', 'Correo', 'Analíticas', 'IA', 'Diseño', 'Notas'];

const GSC = {
  connected: 'connected and verified',
  needs_publish: 'started, waits for the next publish to verify (Ajustes → Publicar)',
  failed: 'connection failed last time (Ajustes → Analíticas → Search Console, try again)',
};

/**
 * Bloque de sistema. `c` = { site: { url, lastDeployedAt, domains: [{ domain, status }], searchConsole: { status, sitemap } | null } | null,
 * googleOn, hasDest, whatsapp, dbReady, accounts, pay: { provider } | null, buyerMails: string[], aiCount }.
 * `site: null` = no se pudo leer: se dice «unknown» y el chat no afirma nada de eso.
 */
export function connectionsText(today, c) {
  const s = c.site;
  const yes = (v, on, off) => (v ? on : off);
  const lines = [];
  if (!s) {
    lines.push('- Published / domains / Google Search Console: unknown right now (could not be read). Do not claim either way.');
  } else {
    const active = (s.domains ?? []).filter((d) => d.status === 'active').map((d) => d.domain);
    const pending = (s.domains ?? []).filter((d) => d.status !== 'active').map((d) => `${d.domain} (${d.status})`);
    lines.push(s.url
      ? `- Published: yes, at ${s.url}${s.lastDeployedAt ? ` (last published ${String(s.lastDeployedAt).slice(0, 10)})` : ''}. Changes go live only when the owner publishes again (Ajustes → Publicar).`
      : '- Published: no. Publishing needs an active domain (Ajustes → Dominios), then Ajustes → Publicar.');
    lines.push(`- Domains: ${active.length ? active.join(', ') + ' (active)' : 'none active'}${pending.length ? `; not ready: ${pending.join(', ')}` : ''}.`);
    const sc = s.searchConsole;
    const scText = sc?.status && GSC[sc.status]
      ? `${GSC[sc.status]}${sc.status === 'connected' ? (sc.sitemap === 'sent' ? ', sitemap already sent' : ', sitemap not sent') : ''}`
      : 'not connected (Ajustes → Analíticas → Search Console: Wyrd adds and verifies the site and sends the sitemap)';
    lines.push(`- Google Search Console: ${scText}.`);
  }
  lines.push(`- Google account for forms, bookings and files: ${yes(c.googleOn, 'connected', 'not connected (Ajustes → Conectores)')}.`);
  lines.push(`- E-mail that receives the site forms: ${yes(c.hasDest, 'set', 'not set (Ajustes → Correo)')}.`);
  lines.push(`- Business WhatsApp: ${yes(c.whatsapp, 'set', 'not set (Ajustes → Correo)')}.`);
  lines.push(`- Site database: ${yes(c.dbReady, 'active', 'not active (Ajustes → Base de datos)')}.`);
  if (c.dbReady) lines.push(`- User accounts (sign up / log in): ${yes(c.accounts, 'on', 'off')}.`);
  lines.push(`- Card payments: ${c.pay?.provider ? `set up with ${c.pay.provider === 'stripe' ? 'Stripe' : 'Mercado Pago'}` : c.dbReady ? 'not set up (you can set it up when the owner asks)' : 'not set up (needs the site database first)'}.`);
  lines.push(`- Buyer e-mails saved: ${c.buyerMails?.length ? c.buyerMails.join(', ') : 'none'} (Ajustes → Correo).`);
  lines.push(`- AI functions of the site: ${c.aiCount ? c.aiCount : 'none'}${c.aiCount ? '' : ' (Ajustes → IA)'}.`);
  return [
    `TODAY: ${today} (Mexico City). Use it for "today", "yesterday", "last week" and any date you write (sitemap lastmod, "updated on"…). Never guess today's date from dates inside the files.`,
    '',
    'PROJECT CONNECTIONS (real state, read by Wyrd for this message). Never tell the owner to set up something listed here as done or connected; never say something is set up when it says not. For what is missing, say where it is turned on.',
    ...lines,
    '',
    `Wyrd settings tabs that exist: ${SETTINGS_TABS.join(', ')}. Never point the owner to a screen, panel or file manager that is not in this list.`,
  ].join('\n');
}
