/**
 * ¿Responde la IA? (2026-10-16, cortacircuito de los reintentos). Lo usa
 * GET /api/health/ai cuando una generación pausada necesita saber si la IA
 * volvió. UNA comprobación sirve para todos: el resultado se guarda `ttlMs`
 * y, mientras una comprobación está en curso, las demás esperan esa misma
 * (con 30 generaciones en pausa sale como mucho 1 llamada a la IA cada 5 s).
 *
 * `probe()` → `{ ok: boolean, status: number }`. Nunca lanza hacia fuera: un
 * fallo de red cuenta como IA caída (status 0).
 */
export function createAiHealth({ probe, ttlMs = 5000, now = () => Date.now() }) {
  let cached = null; // { at, result }
  let inFlight = null;

  async function check() {
    if (cached && now() - cached.at < ttlMs) return { ...cached.result, cached: true };
    if (inFlight) return inFlight;
    inFlight = (async () => {
      let result;
      try {
        result = await probe();
      } catch {
        result = { ok: false, status: 0 };
      }
      cached = { at: now(), result };
      return { ...result, cached: false };
    })();
    try {
      return await inFlight;
    } finally {
      inFlight = null;
    }
  }

  return { check };
}

/** Llamada mínima a la IA: mismo modelo que la generación, 1 token, sin datos del usuario. */
export function anthropicProbe({ apiKey, model, fetchImpl = fetch }) {
  return async () => {
    const response = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ model, max_tokens: 1, messages: [{ role: 'user', content: 'ok' }] }),
      signal: AbortSignal.timeout(15_000),
    });
    // Leer el cuerpo libera la conexión; su contenido no importa.
    await response.text().catch(() => '');
    return { ok: response.ok, status: response.status };
  };
}
