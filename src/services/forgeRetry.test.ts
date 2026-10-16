import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { callWithRetry, CircuitBreaker, classifyResponse, parseRetryAfter, PAUSE_LIMIT_MS } from './forgeRetry';

// Reintentos compartidos (2026-10-16, bloque A). Reloj y servidor simulados:
// sleep avanza el reloj falso al instante, así que los minutos de pausa no
// cuestan tiempo real.

const ok = () => new Response(JSON.stringify({ content: [{ text: 'hecho' }] }), { status: 200 });
const aiError = (status: number, type = 'overloaded_error') =>
  new Response(JSON.stringify({ type: 'error', error: { type, message: 'x' } }), { status });
const htmlError = (status: number) => new Response('<html>Bad gateway</html>', { status });
const serverError = () => new Response(JSON.stringify({ error: 'Internal server error' }), { status: 500 });

function harness(opts: { server?: boolean[]; ai?: boolean[] } = {}) {
  let t = 0;
  const sleeps: number[] = [];
  const serverAnswers = [...(opts.server ?? [])];
  const aiAnswers = [...(opts.ai ?? [])];
  const probes = { server: 0, ai: 0 };
  const breaker = new CircuitBreaker({
    probeServer: async () => { probes.server++; return serverAnswers.length ? serverAnswers.shift()! : true; },
    probeAI: async () => { probes.ai++; return aiAnswers.length ? aiAnswers.shift()! : true; },
    sleep: async (ms) => { sleeps.push(ms); t += ms; },
    now: () => t,
    random: () => 0.5,
  });
  return { breaker, sleeps, probes, elapsed: () => t };
}

function scripted(responses: Array<Response | Error>) {
  let calls = 0;
  const doCall = async () => {
    const r = responses[Math.min(calls, responses.length - 1)];
    calls++;
    if (r instanceof Error) throw r;
    return r.clone();
  };
  return { doCall, calls: () => calls };
}

const run = (h: ReturnType<typeof harness>, doCall: () => Promise<Response>, extra: Partial<Parameters<typeof callWithRetry>[0]> = {}) =>
  callWithRetry({ label: '[test] paso 1', breaker: h.breaker, doCall, timeoutMs: 90_000, ...extra });

describe('callWithRetry', () => {
  beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('A-1: un 520 y luego un 200 → sale bien con 1 reintento', async () => {
    const h = harness();
    const s = scripted([htmlError(520), ok()]);
    const r = await run(h, s.doCall);
    expect(r).toEqual({ data: { content: [{ text: 'hecho' }] } });
    expect(s.calls()).toBe(2);
    expect(h.sleeps).toEqual([3000]);
    expect(String((console.warn as any).mock.calls[0][0])).toContain('reintento 1/3 tras HTTP 520 (servidor o IA)');
  });

  it('A-2: 501 y 400 fallan sin reintentar', async () => {
    for (const resp of [htmlError(501), aiError(400, 'invalid_request_error')]) {
      const h = harness();
      const s = scripted([resp, ok()]);
      const r = await run(h, s.doCall);
      expect('finalError' in r).toBe(true);
      expect(s.calls()).toBe(1);
    }
  });

  it('A-3: un TypeError de red y luego un 200 → sale bien', async () => {
    const h = harness();
    const s = scripted([new TypeError('Failed to fetch'), ok()]);
    const r = await run(h, s.doCall);
    expect('data' in r).toBe(true);
    expect(s.calls()).toBe(2);
  });

  it('A-4: 429 con Retry-After: 2 → espera 2 s, no la espera base', async () => {
    const h = harness();
    const r429 = new Response(JSON.stringify({ type: 'error', error: { type: 'rate_limit_error' } }), { status: 429, headers: { 'retry-after': '2' } });
    const s = scripted([r429, ok()]);
    await run(h, s.doCall);
    expect(h.sleeps).toEqual([2000]);
  });

  it('Retry-After de más de 30 s se recorta a 30 s', async () => {
    const h = harness();
    const r503 = new Response('down', { status: 503, headers: { 'retry-after': '120' } });
    const s = scripted([r503, ok()]);
    await run(h, s.doCall);
    expect(h.sleeps).toEqual([30_000]);
  });

  it('A-5: tres 529 de la IA → pausa → /api/health/ai falla 2 veces y vuelve → el paso se repite y sale bien', async () => {
    const h = harness({ ai: [false, false, false, true] });
    const s = scripted([aiError(529), aiError(529), aiError(529), ok()]);
    const r = await run(h, s.doCall);
    expect('data' in r).toBe(true);
    expect(s.calls()).toBe(4);
    expect(h.probes.server).toBe(0); // origen IA: sólo se comprueba la IA
    expect(h.probes.ai).toBe(4);
  });

  it('bucle 1: 500 constante con el servidor sano → falla sin pausa, una sola comprobación', async () => {
    const h = harness();
    const s = scripted([serverError()]);
    const r = await run(h, s.doCall);
    expect(r).toEqual({ finalError: 'HTTP 500' });
    expect(s.calls()).toBe(4); // 3 + un último intento tras la comprobación sana
    expect(h.probes.server + h.probes.ai).toBeLessThanOrEqual(2); // ambiguo: servidor y luego IA, una vez cada uno
    expect(h.probes.server).toBe(1);
    // sin pausa: sólo las dos esperas entre intentos
    expect(h.sleeps).toEqual([3000, 9000]);
  });

  it('bucle 2: caída que se recupera y el paso vuelve a fallar → una pausa y luego fallo', async () => {
    const h = harness({ ai: [false, true] });
    const s = scripted([aiError(529)]);
    const r = await run(h, s.doCall);
    expect(r).toEqual({ finalError: 'HTTP 529' });
    expect(s.calls()).toBe(6); // 3 antes de la pausa + 3 después
    expect(h.probes.ai).toBe(2); // una al disparar + una durante la pausa; el 2.º disparo no comprueba
  });

  it('caída de 25 s que termina justo antes de la comprobación → el paso se salva', async () => {
    const h = harness(); // la comprobación ya responde
    const s = scripted([htmlError(502), htmlError(502), htmlError(502), ok()]);
    const r = await run(h, s.doCall);
    expect('data' in r).toBe(true);
    expect(s.calls()).toBe(4);
    expect(h.sleeps).toEqual([3000, 9000]); // sin pausa
  });

  it('A-8: sigue caído tras 5 min → falla y las llamadas siguientes fallan al instante', async () => {
    const h = harness({ server: Array(500).fill(false) });
    const s = scripted([htmlError(502)]);
    const r = await run(h, s.doCall);
    expect(r).toEqual({ finalError: 'servidor caído' });
    expect(h.elapsed()).toBeGreaterThanOrEqual(PAUSE_LIMIT_MS);
    const next = scripted([ok()]);
    expect(await run(h, next.doCall)).toEqual({ finalError: 'servidor caído' });
    expect(next.calls()).toBe(0);
  });

  it('A-9: cancelar durante la pausa corta al momento', async () => {
    const controller = new AbortController();
    let t = 0;
    const breaker = new CircuitBreaker({
      probeServer: async () => false,
      probeAI: async () => false,
      sleep: async (ms) => { t += ms; if (t > 60_000) controller.abort(); },
      now: () => t,
      random: () => 0.5,
    });
    const s = scripted([htmlError(502)]);
    const r = await callWithRetry({ label: '[test]', breaker, doCall: s.doCall, timeoutMs: 90_000, signal: controller.signal });
    expect(r).toEqual({ finalError: 'cancelled' });
    expect(t).toBeLessThan(PAUSE_LIMIT_MS);
  });

  it('A-14: tres 520, servidor sano y la IA caída → pausa esperando a la IA y sale bien cuando vuelve', async () => {
    const h = harness({ server: [true, true], ai: [false, true] });
    const s = scripted([htmlError(520), htmlError(520), htmlError(520), ok()]);
    const r = await run(h, s.doCall);
    expect('data' in r).toBe(true);
    expect(h.probes.ai).toBe(2);
  });

  it('A-15: tres 520 con servidor e IA sanos → falla sin pausa, una comprobación de cada uno', async () => {
    const h = harness();
    const s = scripted([htmlError(520)]);
    const r = await run(h, s.doCall);
    expect(r).toEqual({ finalError: 'HTTP 520' });
    expect(h.probes).toEqual({ server: 1, ai: 1 });
    expect(s.calls()).toBe(4);
  });

  it('401: renueva una vez sin gastar intento; sin renovación, falla', async () => {
    const h = harness();
    const renew = vi.fn(async () => {});
    const s = scripted([new Response('', { status: 401 }), ok()]);
    expect('data' in (await run(h, s.doCall, { onAuthExpired: renew }))).toBe(true);
    expect(renew).toHaveBeenCalledTimes(1);
    const h2 = harness();
    const s2 = scripted([new Response('', { status: 401 })]);
    expect(await run(h2, s2.doCall)).toEqual({ finalError: 'HTTP 401' });
  });

  it('el resumen cuenta reintentos y pausas', async () => {
    const h = harness({ ai: [false, true] });
    await run(h, scripted([aiError(529), aiError(529), aiError(529), ok()]).doCall);
    expect(h.breaker.summary()).toMatch(/^reintentos: 3 \(HTTP 529×3\) · pausas: 1 \(\d+ s\)$/);
  });
});

describe('classifyResponse', () => {
  it('A-11: una página HTML de Render es origen servidor, no IA', async () => {
    const r = await classifyResponse(htmlError(502));
    expect(r).toMatchObject({ kind: 'fail', origin: 'server', retryable: true });
  });
  it('el formato de error de Anthropic es origen IA', async () => {
    expect(await classifyResponse(aiError(529))).toMatchObject({ origin: 'ai', retryable: true });
  });
  it('un 200 con el cuerpo cortado se reintenta como ambiguo', async () => {
    expect(await classifyResponse(new Response('{"content": [', { status: 200 }))).toMatchObject({ retryable: true, origin: 'ambiguous' });
  });
  it('Retry-After como fecha HTTP', () => {
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 4_000)).toBe(6_000);
    expect(parseRetryAfter('basura', 0)).toBeUndefined();
  });
});
