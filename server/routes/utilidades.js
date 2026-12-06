// Utilidades de Wyrd: salud de la IA, errores del navegador, buscar fotos, proxy de documentación, estado de servicios, revisión de tipos y compilar. Rutas con sesión.
// Mudado de server.js (B5) sin cambiar lógica: el texto de cada ruta es el original. Lo que comparte con el resto de server.js llega por `deps`.
import dns from 'dns/promises';
import { createLimiter } from '../formInbox.js';
import { reportError, scrub, normalizeRoute } from '../errorLog.js';

export function registerUtilidades(app, deps) {
  const { ANTHROPIC_API_KEY, CLOUDFLARE_API_KEY, GOOGLE_PSI_KEY, RESEND_API_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL, sitesReady } = deps;

  // B4: errores del navegador (window.onerror / unhandledrejection). Con sesión; 20 por persona por hora; cuerpo de 2 KB (server/bodyLimits.js).
  const clientErrorLimit = createLimiter(20);
  app.post('/api/client-error', async (req, res) => {
    const { message, route } = req.body ?? {};
    if (typeof message !== 'string' || !message.trim()) return res.status(400).json({ error: 'message required' });
    if (!clientErrorLimit(req.userId)) return res.status(429).json({ error: 'Too many reports' });
    await reportError('navegador', scrub(message), { route: typeof route === 'string' ? normalizeRoute(route) : '', userId: req.userId });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // GET /api/proxy — server-side fetch of external documentation (CAMBIO 3).
  //
  // Censo (grep '/api/proxy' in src/): the ONLY caller is
  // ContextService.fetchDocumentation, invoked by AIOrchestrator for the
  // "Read [url]" flow — the user pastes arbitrary public documentation URLs and
  // we fetch their text server-side. Because the target host set is open-ended
  // (any docs site the user references), a fixed host allowlist would break the
  // feature; the real protection here is an SSRF guard:
  //   - only http/https schemes (https strongly preferred; http tolerated for
  //     docs that still serve plaintext, but see PROXY_ALLOW_HTTP below),
  //   - reject literal IP hosts outright,
  //   - resolve the hostname and refuse if ANY resolved address is private,
  //     loopback, link-local or otherwise non-public (anti DNS-rebinding),
  //   - 8s timeout and a 1MB response cap.
  // ---------------------------------------------------------------------------

  // Private / reserved IP ranges we must never let the proxy reach.
  function isPrivateIPv4(ip) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => Number.isNaN(n) || n < 0 || n > 255)) {
      return true; // malformed → treat as unsafe
    }
    const [a, b] = parts;
    if (a === 10) return true;                          // 10.0.0.0/8
    if (a === 127) return true;                         // 127.0.0.0/8 loopback
    if (a === 0) return true;                           // 0.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) return true;   // 172.16.0.0/12
    if (a === 192 && b === 168) return true;            // 192.168.0.0/16
    if (a === 169 && b === 254) return true;            // 169.254.0.0/16 link-local
    if (a === 100 && b >= 64 && b <= 127) return true;  // 100.64.0.0/10 CGNAT
    if (a >= 224) return true;                          // multicast / reserved
    return false;
  }

  function isPrivateIPv6(ip) {
    const addr = ip.toLowerCase().split('%')[0]; // strip zone id
    if (addr === '::1' || addr === '::') return true;   // loopback / unspecified
    if (addr.startsWith('fe80')) return true;           // link-local
    if (addr.startsWith('fc') || addr.startsWith('fd')) return true; // unique local
    // IPv4-mapped IPv6 (::ffff:a.b.c.d) → validate the embedded v4
    const mapped = addr.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIPv4(mapped[1]);
    return false;
  }

  function isPrivateAddress(ip, family) {
    return family === 6 ? isPrivateIPv6(ip) : isPrivateIPv4(ip);
  }

  // Detect whether a hostname is a bare IP literal (v4 or v6).
  function isIpLiteral(host) {
    const h = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return true;
    if (h.includes(':')) return true; // IPv6 literal
    return false;
  }

  const PROXY_ALLOW_HTTP = process.env.PROXY_ALLOW_HTTP === 'true';
  const PROXY_TIMEOUT_MS = 8000;
  const PROXY_MAX_BYTES = 1024 * 1024; // 1MB

  async function assertSafeProxyTarget(rawUrl) {
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw { status: 400, message: 'Invalid URL' };
    }

    // (c) scheme allowlist
    if (parsed.protocol !== 'https:' && !(PROXY_ALLOW_HTTP && parsed.protocol === 'http:')) {
      throw { status: 400, message: 'Only https URLs are allowed' };
    }

    const host = parsed.hostname;

    // Block obvious localhost aliases and *.internal / *.local before any lookup.
    const lowered = host.toLowerCase();
    if (
      lowered === 'localhost' ||
      lowered.endsWith('.internal') ||
      lowered.endsWith('.local')
    ) {
      throw { status: 403, message: 'Host not allowed' };
    }

    // (c) reject literal IP hosts outright — docs are served from named hosts.
    if (isIpLiteral(host)) {
      throw { status: 403, message: 'IP-literal hosts are not allowed' };
    }

    // Resolve the hostname and ensure EVERY resolved address is public. This is
    // the anti-rebinding check: a hostname that resolves to 127.0.0.1 / 10.x /
    // 169.254.x etc. is rejected here.
    let addresses;
    try {
      addresses = await dns.lookup(host, { all: true });
    } catch {
      throw { status: 502, message: 'Could not resolve host' };
    }
    if (!addresses.length) {
      throw { status: 502, message: 'Could not resolve host' };
    }
    for (const { address, family } of addresses) {
      if (isPrivateAddress(address, family)) {
        throw { status: 403, message: 'Host resolves to a private address' };
      }
    }
  }

  app.get('/api/proxy', async (req, res) => {
    const { url } = req.query;
    if (!url || typeof url !== 'string') {
      return res.status(400).json({ error: 'URL is required' });
    }

    try {
      await assertSafeProxyTarget(url);
    } catch (guard) {
      if (guard && guard.status) {
        return res.status(guard.status).json({ error: guard.message });
      }
      return res.status(400).json({ error: 'Invalid URL' });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        redirect: 'error', // don't silently follow redirects to an internal host
        headers: { 'User-Agent': 'nebu-docs-proxy/1.0' },
      });
      if (!response.ok) {
        return res.status(502).json({ error: `Upstream responded ${response.status}` });
      }

      // (d) 1MB response cap — stream and abort if the body grows past the limit.
      const reader = response.body?.getReader();
      if (!reader) {
        return res.status(502).json({ error: 'Empty response body' });
      }
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > PROXY_MAX_BYTES) {
          controller.abort();
          return res.status(413).json({ error: 'Response exceeds 1MB limit' });
        }
        chunks.push(Buffer.from(value));
      }
      res.type('text/plain').send(Buffer.concat(chunks).toString('utf8'));
    } catch (error) {
      if (error?.name === 'AbortError') {
        return res.status(504).json({ error: 'Upstream fetch timed out' });
      }
      console.error('[proxy] Error fetching URL:', error?.message || error);
      res.status(502).json({ error: 'Failed to fetch URL' });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Phase 1: Platform services check
  app.post('/api/platform-check', (req, res) => {
    res.json({
      anthropic: !!ANTHROPIC_API_KEY,
      googlePsi: !!GOOGLE_PSI_KEY,
      cloudflare: !!CLOUDFLARE_API_KEY,
      sites: Boolean(sitesReady),
      resend: !!RESEND_API_KEY,
      supabase: !!(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY),
    });
  });

}
