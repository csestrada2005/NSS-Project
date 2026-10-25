/**
 * cloudflareProbe.mjs — F0 del diseño de dominios (2026-10-25): ¿sirve el token de Cloudflare y qué deja hacer?
 * SOLO LEE y consulta precios: no compra nada. La única escritura es opcional (argumento 1): crea y borra un TXT
 * `_wyrd-probe` en esa zona para comprobar el permiso de DNS.
 * Nunca imprime el token ni la llave de Resend (`show` las enmascara).
 * Uso (Shell de Render, desde la raíz):  node scripts/cloudflareProbe.mjs [zona-para-la-prueba-de-DNS] [--resend-limit]
 * Necesita CLOUDFLARE_API_KEY y CLOUDFLARE_ACCOUNT_ID; para lo de Resend, RESEND_API_KEY.
 */
const args = process.argv.slice(2);
const testZone = args.find((a) => !a.startsWith('--'));
const TOKEN = process.env.CLOUDFLARE_API_KEY;
const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID;
const RESEND = process.env.RESEND_API_KEY;
if (!TOKEN || !ACCOUNT) { console.error('Falta CLOUDFLARE_API_KEY o CLOUDFLARE_ACCOUNT_ID'); process.exit(1); }

const SECRET = /pass|secret|key|token|jwt/i;
const show = (o) => JSON.stringify(o, (k, v) => (SECRET.test(k) && v ? '***' : v));
const say = (n, msg) => console.log(`[${n}] ${msg}`);
const CF = 'https://api.cloudflare.com/client/v4';
const h = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
const call = async (url, init) => { const r = await fetch(url, init); let b = null; try { b = await r.json(); } catch {} return { status: r.status, body: b }; };
const errs = (b) => (b?.errors ?? []).map((e) => `${e.code}: ${e.message}`).join(' | ');

try {
  // 1. ¿El token es válido? (de cuenta o de usuario)
  let v = await call(`${CF}/accounts/${ACCOUNT}/tokens/verify`, { headers: h });
  if (v.status !== 200) v = await call(`${CF}/user/tokens/verify`, { headers: h });
  say('1 token', `http ${v.status}; estado ${v.body?.result?.status ?? '?'}${v.status >= 400 ? ' ' + errs(v.body) : ''}`);

  // 2. Zonas (los dominios que ya están en la cuenta)
  const z = await call(`${CF}/zones?account.id=${ACCOUNT}&per_page=50`, { headers: h });
  const zones = z.body?.result ?? [];
  say('2 zonas', `http ${z.status}; ${zones.length} zona(s)${z.status >= 400 ? ' ' + errs(z.body) : ''}`);
  for (const zn of zones) say('2 zonas', `${zn.name} · estado ${zn.status} · nameservers ${(zn.name_servers ?? []).join(', ')}`);

  // 3. Registrar: buscar y comprobar precio (sin comprar)
  const s = await call(`${CF}/accounts/${ACCOUNT}/registrar/domain-search?q=wyrd-prueba-nebu&limit=10`, { headers: h });
  say('3 registrar', `buscar http ${s.status}${s.status >= 400 ? ' ' + errs(s.body) : ''}`);
  const found = s.body?.result?.domains ?? s.body?.result ?? [];
  say('3 registrar', `resultados: ${show(Array.isArray(found) ? found.slice(0, 10) : found).slice(0, 900)}`);
  const exts = [...new Set((Array.isArray(found) ? found : []).map((d) => String(d.name ?? d.domain ?? '').split('.').slice(1).join('.')).filter(Boolean))];
  say('3 registrar', `extensiones que devolvió la búsqueda: ${exts.join(', ') || '(ninguna visible)'}`);
  const names = ['wyrd-prueba-nebu.com', 'wyrd-prueba-nebu.mx', 'wyrd-prueba-nebu.com.mx', 'wyrd-prueba-nebu.net'];
  const c = await call(`${CF}/accounts/${ACCOUNT}/registrar/domain-check`, { method: 'POST', headers: h, body: JSON.stringify({ domains: names }) });
  say('3 registrar', `comprobar http ${c.status}${c.status >= 400 ? ' ' + errs(c.body) : ''}`);
  say('3 registrar', `precios/razones: ${show(c.body?.result ?? c.body).slice(0, 1200)}`);

  // 4. Permiso de DNS (opcional): crear y borrar un TXT en la zona de prueba
  if (testZone) {
    const zone = zones.find((x) => x.name === testZone);
    if (!zone) say('4 dns', `la zona ${testZone} no está en la cuenta`);
    else {
      const mk = await call(`${CF}/zones/${zone.id}/dns_records`, { method: 'POST', headers: h, body: JSON.stringify({ type: 'TXT', name: `_wyrd-probe.${testZone}`, content: 'wyrd-probe', ttl: 120 }) });
      say('4 dns', `crear TXT http ${mk.status}${mk.status >= 400 ? ' ' + errs(mk.body) : ''}`);
      if (mk.body?.result?.id) { const d = await call(`${CF}/zones/${zone.id}/dns_records/${mk.body.result.id}`, { method: 'DELETE', headers: h }); say('4 dns', `borrar TXT http ${d.status}`); }
    }
  } else say('4 dns', 'omitido (pasa una zona como argumento para probar el permiso de DNS)');

  // 5. Resend: dominios actuales y, con --resend-limit, si hay lugar para otro
  if (RESEND) {
    const rh = { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' };
    const l = await call('https://api.resend.com/domains', { headers: rh });
    say('5 resend', `dominios http ${l.status}; ${(l.body?.data ?? []).length} dominio(s): ${(l.body?.data ?? []).map((d) => `${d.name}(${d.status})`).join(', ')}`);
    if (args.includes('--resend-limit')) {
      const mk = await call('https://api.resend.com/domains', { method: 'POST', headers: rh, body: JSON.stringify({ name: 'wyrd-limite-prueba.com' }) });
      say('5 resend', `crear dominio de prueba http ${mk.status}${mk.status >= 400 ? ' ' + show(mk.body) : ''}`);
      if (mk.body?.id) { const d = await call(`https://api.resend.com/domains/${mk.body.id}`, { method: 'DELETE', headers: rh }); say('5 resend', `borrar dominio de prueba http ${d.status}`); }
    }
  } else say('5 resend', 'omitido (falta RESEND_API_KEY)');
} catch (e) {
  console.error('ERROR del script:', e?.message || e);
}
