// Utilidades de Wyrd: salud de la IA, errores del navegador, buscar fotos, proxy de documentación, estado de servicios, revisión de tipos y compilar. Rutas con sesión.
// Mudado de server.js (B5) sin cambiar lógica: el texto de cada ruta es el original. Lo que comparte con el resto de server.js llega por `deps`.
import dns from 'dns/promises';
import { createAiHealth, anthropicProbe } from '../aiHealth.js';
import { createLimiter } from '../formInbox.js';
import { reportError, scrub, normalizeRoute } from '../errorLog.js';
import { searchUnsplash, usedPhotoBases } from '../unsplash.js';
import { looksSpanish } from '../../src/utils/heroPhoto.js';
import { runTypecheck } from '../typecheckPool.js';
import { compileCacheKey, createCompileCache } from '../compileCache.js';
import { compileFiles } from '../compiler.js';

export function registerUtilidades(app, deps) {
  const { ANTHROPIC_API_KEY, CLOUDFLARE_API_KEY, GOOGLE_PSI_KEY, RESEND_API_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL, TYPECHECK_ENABLED, UNSPLASH_ACCESS_KEY, VERCEL_TOKEN, getDbCredentialsForProject, requireProjectOwnership, supabaseAdmin } = deps;

  // ¿Responde la IA? (2026-10-16) — lo consulta el cortacircuito de los reintentos
  // (src/services/forgeRetry.ts) durante una pausa. Con sesión (va después de
  // requireAuth) y una sola comprobación compartida por todos cada 5 s. El costo
  // (1 token) es de la plataforma: no lleva intent, no se le cobra al usuario.
  const aiHealth = createAiHealth({
    probe: anthropicProbe({ apiKey: ANTHROPIC_API_KEY, model: 'claude-sonnet-4-6' }),
  });
  app.get('/api/health/ai', async (req, res) => {
    if (!ANTHROPIC_API_KEY) return res.status(503).json({ ok: false, origin: 'ai', status: 0 });
    const result = await aiHealth.check();
    if (!result.cached) console.log(`[health/ai] la IA ${result.ok ? 'responde' : 'NO responde'} (status ${result.status})`);
    res.status(result.ok ? 200 : 503).json({ ok: result.ok, origin: 'ai', status: result.status });
  });

  // B4: errores del navegador (window.onerror / unhandledrejection). Con sesión; 20 por persona por hora; cuerpo de 2 KB (server/bodyLimits.js).
  const clientErrorLimit = createLimiter(20);
  app.post('/api/client-error', async (req, res) => {
    const { message, route } = req.body ?? {};
    if (typeof message !== 'string' || !message.trim()) return res.status(400).json({ error: 'message required' });
    if (!clientErrorLimit(req.userId)) return res.status(429).json({ error: 'Too many reports' });
    await reportError('navegador', scrub(message), { route: typeof route === 'string' ? normalizeRoute(route) : '', userId: req.userId });
    res.json({ ok: true });
  });

  app.post('/api/images/search', async (req, res) => {
    try {
      if (!UNSPLASH_ACCESS_KEY) {
        return res.json({ images: [] });
      }
      const { keywords } = req.body || {};
      // 6D-5: fotos que el usuario ya usó en sus otros sitios (no se repiten salvo que falten).
      let exclude = new Set();
      if (supabaseAdmin && req.userId) {
        try {
          const { data: mine } = await supabaseAdmin.from('forge_projects').select('id').eq('user_id', req.userId).limit(60);
          const ids = (mine ?? []).map((p) => p.id);
          if (ids.length) {
            const { data: rows } = await supabaseAdmin.from('forge_files').select('content')
              .in('project_id', ids).ilike('content', '%images.unsplash.com/photo-%').limit(400);
            exclude = usedPhotoBases((rows ?? []).map((r) => r.content));
          }
        } catch (e) {
          console.warn('[images/search] sin lista de fotos usadas:', e?.message ?? e);
        }
      }
      const page = 1 + Math.floor(Math.random() * 3);
      const result = await searchUnsplash({ keywords, accessKey: UNSPLASH_ACCESS_KEY, page, exclude, perPage: 6 });
      console.log(`[images/search] página ${page} · excluidas ${exclude.size}`);
      console.log(`[images/search] keywords=${Array.isArray(keywords) ? keywords.length : 0} → ${result.images.length} images` +
        (Array.isArray(keywords) && keywords.some(looksSpanish) ? ` · en español (lang=es): ${keywords.filter(looksSpanish).map((k) => `"${k}"`).join(', ')}` : ''));
      // El "download" ya NO se dispara aquí para todo el grupo (2026-10-08):
      // Unsplash lo pide sólo para las fotos que se usan → /images/downloads.
      res.json(result);
    } catch (err) {
      console.error('[images/search] Error:', err);
      res.json({ images: [] });
    }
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
      vercel: !!VERCEL_TOKEN,
      resend: !!RESEND_API_KEY,
      supabase: !!(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY),
    });
  });

  app.post('/api/typecheck', async (req, res) => {
    if (!TYPECHECK_ENABLED) {
      return res.json({ available: false, reason: 'disabled (WYRD_TYPECHECK != on)' });
    }
    const { files, autoFix } = req.body ?? {};
    if (!files || typeof files !== 'object') {
      return res.status(400).json({ error: 'files object is required' });
    }
    const result = await runTypecheck(files, { autoFix: autoFix !== false });
    if (result.available) {
      console.log(`[typecheck] ${result.errors.length} errores, ${result.autoFixed} auto-arreglados, ` +
        `${result.unverifiable.length} no verificables, ${result.durationMs} ms`);
    } else {
      console.warn('[typecheck] no disponible:', result.reason);
    }
    res.json(result);
  });

  // Últimas compilaciones exitosas (server/compileCache.js): el Verifier y el
  // preview compilaban dos veces los mismos archivos tras cada cambio.
  const compileCache = createCompileCache();

  // Medición (2026-10-01): verify tardaba 13–35 s en el camino simple y ~5.5 s
  // en el de planes. Cuántas compilaciones corren a la vez en esta instancia.
  let compilesInFlight = 0;

  app.post('/api/compile', async (req, res) => {
    const arrivedAt = Date.now();
    const { files, projectId } = req.body;
    req.setTimeout(30000);
    if (!files || typeof files !== 'object') {
      return res.status(400).json({ error: 'files object is required' });
    }
    if (projectId && !(await requireProjectOwnership(req, res, projectId))) return;

    let dbCredentials = null;
    if (projectId && supabaseAdmin) {
      dbCredentials = await getDbCredentialsForProject(projectId);
    }
    console.log('[compile] endpoint hit, file count:', Object.keys(req.body?.files ?? {}).length, 'projectId:', projectId || 'none', 'db:', dbCredentials ? 'yes' : 'no');
    // CAMBIO 5 — observabilidad del compile. Los 502 del gateway (OOM/timeout de
    // Render) NO son logueables por este proceso — mueren en la puerta de enlace —
    // pero sí podemos loguear cada error REAL de compilación y cada compile de
    // duración anómala (>10s), que suele preceder a esos 502 bajo carga.
    const startedAt = Date.now();
    const cacheKey = compileCacheKey(files, dbCredentials);
    const cached = compileCache.get(cacheKey);
    const fileCount = Object.keys(files).length;
    const purpose = String(req.headers['x-compile-purpose'] ?? 'otro').slice(0, 16);
    if (cached) {
      console.log(`[compile] ${purpose} · cache hit · ${fileCount} archivos · preparación ${((startedAt - arrivedAt) / 1000).toFixed(1)}s`);
      return res.json(cached);
    }
    compilesInFlight++;
    const inFlightAtStart = compilesInFlight;
    try {
      const result = await compileFiles(files, dbCredentials);
      const durationMs = Date.now() - startedAt;
      console.log(`[compile] ${purpose} · ${fileCount} archivos · preparación ${((startedAt - arrivedAt) / 1000).toFixed(1)}s · esbuild ${(durationMs / 1000).toFixed(1)}s · a la vez: ${inFlightAtStart}${result.error ? ' · con error' : ''}`);
      if (durationMs > 10000) {
        console.warn(`[compile] SLOW: ${durationMs}ms (file count: ${Object.keys(files).length})`);
      }
      if (result.error) {
        // Una línea por error real de compilación (primeras ~200 chars).
        console.error('[compile] ERROR:', String(result.error).slice(0, 200));
        return res.status(400).json({ error: result.error, errorDetails: result.errorDetails, errorDetail: result.errorDetail ?? null, errorDetailList: result.errorDetailList ?? null });
      }
      // CAMBIO 2 — oidMap (slug → path completo) viaja junto al html para que el
      // consumidor (PR-2) pueda resolver un data-oid del DOM a su archivo real.
      const payload = { html: result.html, oidMap: result.oidMap ?? {}, oidLines: result.oidLines ?? {} };
      compileCache.set(cacheKey, payload);
      res.json(payload);
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      if (durationMs > 10000) {
        console.warn(`[compile] SLOW: ${durationMs}ms before throw (file count: ${Object.keys(files).length})`);
      }
      console.error('[compile] ERROR:', String(err?.message || err).slice(0, 200));
      res.status(500).json({ error: err.message || 'Unexpected compile error' });
    } finally {
      compilesInFlight--;
    }
  });

}
