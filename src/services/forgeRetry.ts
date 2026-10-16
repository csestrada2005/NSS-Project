/**
 * Reintentos de las llamadas a /api/chat-forge (2026-10-16, bloque A). UNA sola
 * lista de errores, esperas y cortacircuito para el Implementer y el Architect
 * (el Verifier todavía no). Cada uno conserva su propio fetch (la bifurcación
 * PlatformService / Implementer es intencional): aquí sólo se decide qué hacer
 * con la respuesta.
 *
 * - Se reintentan 429, 500, 502, 503, 504, 520–524, 529 y los errores de red
 *   (conexión cortada, timeout, respuesta que llega cortada). 501, 505 y los
 *   4xx fallan al instante. 401 se renueva una vez si el llamador sabe hacerlo.
 * - 4 intentos; esperas base ~3 / 9 / 20 s ± 50 % al azar, o el Retry-After
 *   del servidor (máx. 30 s).
 * - Cortacircuito: 3 llamadas seguidas con error de servidor (sin un éxito
 *   entre medias) → se comprueba el origen. Si ya responde, UN último intento
 *   sin pausa (la caída pudo terminar justo antes); si también falla, el
 *   problema es la petición y el paso falla. Si no, pausa hasta que vuelva (máx. 5 min) y el
 *   paso se repite UNA vez; un segundo disparo es fallo del paso.
 */
import { withTimeout, isAbortError } from '../utils/abort';

/** De dónde vino el error: la IA (formato de Anthropic), el servidor/Render, o no se sabe. */
export type FailOrigin = 'ai' | 'server' | 'ambiguous';

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504, 520, 521, 522, 523, 524, 529]);
const RETRYABLE_ERROR_TYPES = new Set(['overloaded_error', 'api_error', 'rate_limit_error']);
const BASE_WAITS_MS = [3000, 9000, 20000];
export const MAX_ATTEMPTS = 4;
const RETRY_AFTER_CAP_MS = 30_000;
const PROBE_EVERY_MS = 5000;
export const PAUSE_LIMIT_MS = 5 * 60_000;
const TRIP_AFTER = 3;

export type AttemptResult =
  | { kind: 'ok'; data: any }
  | { kind: 'auth' }
  | { kind: 'fail'; retryable: boolean; origin: FailOrigin; reason: string; retryAfterMs?: number };

/** Retry-After en segundos o como fecha HTTP; undefined si no viene o no se entiende. */
export function parseRetryAfter(value: string | null, now: number): number | undefined {
  if (!value) return undefined;
  const secs = Number(value);
  if (Number.isFinite(secs) && secs >= 0) return secs * 1000;
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

/** Lee la respuesta y decide: éxito, sesión caducada, o fallo (reintentable o no) con su origen. */
export async function classifyResponse(response: Response, now = Date.now()): Promise<AttemptResult> {
  const text = await response.text();
  let body: any;
  try { body = JSON.parse(text); } catch { body = undefined; }

  if (response.ok) {
    // 200 con un cuerpo a medias: la conexión se cortó mientras llegaba.
    if (body === undefined) return { kind: 'fail', retryable: true, origin: 'ambiguous', reason: 'respuesta cortada' };
    if (body?.error) {
      const type: string = body.error.type ?? 'unknown';
      return { kind: 'fail', retryable: RETRYABLE_ERROR_TYPES.has(type), origin: 'ai', reason: `error:${type}` };
    }
    return { kind: 'ok', data: body };
  }

  const status = response.status;
  if (status === 401) return { kind: 'auth' };
  const aiShaped = body?.type === 'error' && body?.error && typeof body.error === 'object';
  const origin: FailOrigin = aiShaped
    ? 'ai'
    // 520–524 y el 500 genérico de nuestro servidor pueden ser un corte de la IA
    // a mitad de respuesta: se comprueban los dos.
    : (status >= 520 && status <= 524) || status === 500
      ? 'ambiguous'
      : 'server';
  return {
    kind: 'fail',
    retryable: RETRYABLE_STATUS.has(status),
    origin,
    reason: `HTTP ${status}`,
    retryAfterMs: parseRetryAfter(response.headers.get('retry-after'), now),
  };
}

export interface BreakerDeps {
  /** ¿Responde nuestro servidor? (GET /api/health) */
  probeServer: () => Promise<boolean>;
  /** ¿Responde la IA? (GET /api/health/ai, comprobación compartida en el servidor) */
  probeAI: () => Promise<boolean>;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
  random?: () => number;
  /** La generación entra en pausa / sale de ella (para el progreso que ve el usuario). */
  onPause?: () => void;
  onResume?: () => void;
}

export type TripOutcome = 'request' | 'recovered' | 'down' | 'cancelled';

/** Espera abortable: una cancelación corta el sleep al momento. */
export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });
}

const ORIGIN_LABEL: Record<FailOrigin, string> = { ai: 'IA', server: 'servidor', ambiguous: 'servidor o IA' };

/**
 * Un cortacircuito por corrida (una generación del Implementer, una
 * planificación del Architect). Cuenta llamadas fallidas seguidas, no pasos.
 */
export class CircuitBreaker {
  private consecutive = 0;
  /** 'servidor caído' | 'IA caída' tras 5 min de pausa: el resto falla al instante. */
  downReason: string | null = null;
  private retries = new Map<string, number>();
  private pauses = 0;
  private pausedMs = 0;
  readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly now: () => number;
  readonly random: () => number;

  private readonly deps: BreakerDeps;

  constructor(deps: BreakerDeps) {
    this.deps = deps;
    this.sleep = deps.sleep ?? abortableSleep;
    this.now = deps.now ?? (() => Date.now());
    this.random = deps.random ?? Math.random;
  }

  recordSuccess(): void { this.consecutive = 0; }

  /** Un fallo reintentable más. true = salta el cortacircuito (3 seguidos). */
  recordFailure(reason: string): boolean {
    this.retries.set(reason, (this.retries.get(reason) ?? 0) + 1);
    this.consecutive += 1;
    if (this.consecutive >= TRIP_AFTER) {
      this.consecutive = 0;
      return true;
    }
    return false;
  }

  /** Comprueba en orden; devuelve la primera comprobación que falla, o null si todo responde. */
  private async firstDown(origin: FailOrigin): Promise<'server' | 'ai' | null> {
    const order: Array<'server' | 'ai'> = origin === 'ai' ? ['ai'] : origin === 'server' ? ['server'] : ['server', 'ai'];
    for (const which of order) {
      const ok = await (which === 'server' ? this.deps.probeServer() : this.deps.probeAI()).catch(() => false);
      if (!ok) return which;
    }
    return null;
  }

  async handleTrip(origin: FailOrigin, label: string, signal?: AbortSignal): Promise<TripOutcome> {
    const down = await this.firstDown(origin);
    if (down === null) {
      console.warn(`[Retry] cortacircuito en ${label}: 3 fallos seguidos (${ORIGIN_LABEL[origin]}), pero ya responde → un último intento sin pausa`);
      return 'request';
    }
    const who = down === 'server' ? 'servidor' : 'IA';
    console.warn(`[Retry] cortacircuito en ${label}: 3 fallos seguidos, el ${who === 'IA' ? 'servicio de IA' : 'servidor'} no responde → pausa`);
    this.pauses += 1;
    this.deps.onPause?.();
    const start = this.now();
    try {
      while (true) {
        if (signal?.aborted) return 'cancelled';
        if (this.now() - start >= PAUSE_LIMIT_MS) {
          this.downReason = down === 'server' ? 'servidor caído' : 'IA caída';
          console.warn(`[Retry] ${who} sin responder tras 5 min: ${this.downReason}, el resto falla al instante`);
          return 'down';
        }
        await this.sleep(PROBE_EVERY_MS * (0.8 + this.random() * 0.4), signal);
        if (signal?.aborted) return 'cancelled';
        if ((await this.firstDown(origin)) === null) {
          const secs = Math.round((this.now() - start) / 1000);
          console.warn(`[Retry] ${who} de vuelta tras ${secs} s → repito ${label}`);
          return 'recovered';
        }
      }
    } finally {
      this.pausedMs += this.now() - start;
      this.deps.onResume?.();
    }
  }

  /** `reintentos: 3 (HTTP 520×2, timeout×1) · pausas: 1 (31 s)` — '' si no hubo nada. */
  summary(): string {
    const total = [...this.retries.values()].reduce((a, b) => a + b, 0);
    if (total === 0 && this.pauses === 0) return '';
    const detail = [...this.retries.entries()].map(([r, n]) => `${r}×${n}`).join(', ');
    return `reintentos: ${total}${detail ? ` (${detail})` : ''} · pausas: ${this.pauses}` +
      (this.pauses > 0 ? ` (${Math.round(this.pausedMs / 1000)} s)` : '');
  }
}

/** Comprobaciones reales: /api/health (sin sesión) y /api/health/ai (con sesión). */
export function healthProbes(getAuthorization: () => Promise<string>): Pick<BreakerDeps, 'probeServer' | 'probeAI'> {
  return {
    probeServer: async () => {
      try { return (await fetch('/api/health', { cache: 'no-store' })).ok; } catch { return false; }
    },
    probeAI: async () => {
      try {
        const Authorization = await getAuthorization();
        return (await fetch('/api/health/ai', { headers: { Authorization }, cache: 'no-store' })).ok;
      } catch { return false; }
    },
  };
}

/**
 * Chaos (PIEZA 4): mientras localStorage 'forge_chaos_529' tenga un contador
 * positivo, la llamada lleva 'x-forge-chaos: overloaded' y el contador baja.
 * El servidor sólo lo obedece con FORGE_CHAOS_ENABLED=true (ausente en Render).
 */
export function takeChaosHeader(): Record<string, string> {
  try {
    const raw = localStorage.getItem('forge_chaos_529');
    const remaining = raw ? parseInt(raw, 10) : 0;
    if (Number.isFinite(remaining) && remaining > 0) {
      localStorage.setItem('forge_chaos_529', String(remaining - 1));
      console.log('[Chaos] header x-forge-chaos adjuntado. Restantes:', remaining - 1);
      return { 'x-forge-chaos': 'overloaded' };
    }
  } catch {
    // sin localStorage (tests): chaos inerte
  }
  return {};
}

export interface RetryOptions {
  /** Para la consola: '[Implementer] paso 12', '[Architect] plan'. */
  label: string;
  doCall: (signal: AbortSignal) => Promise<Response>;
  breaker: CircuitBreaker;
  signal?: AbortSignal;
  timeoutMs: number;
  /** 401: renovar la sesión UNA vez y repetir sin gastar intento. Sin esto, 401 falla. */
  onAuthExpired?: () => Promise<void>;
}

export async function callWithRetry(opts: RetryOptions): Promise<{ data: any } | { finalError: string }> {
  const { label, doCall, breaker, signal } = opts;
  let attempt = 0;
  let authRenewed = false;
  let recoveredOnce = false;
  // La comprobación salió bien justo tras 3 fallos: o la caída acaba de
  // terminar, o la petición está mal. Un último intento sin pausa lo decide.
  let lastChance = false;
  let lastReason = 'unknown error';

  while (true) {
    if (signal?.aborted) return { finalError: 'cancelled' };
    if (breaker.downReason) return { finalError: breaker.downReason };
    attempt += 1;

    let result: AttemptResult;
    const { signal: attemptSignal, cleanup } = withTimeout(signal, opts.timeoutMs);
    try {
      result = await classifyResponse(await doCall(attemptSignal), breaker.now());
    } catch (e: any) {
      if (signal?.aborted || isAbortError(e)) return { finalError: 'cancelled' };
      const isTimeout = e?.name === 'TimeoutError' || attemptSignal.reason?.name === 'TimeoutError';
      result = {
        kind: 'fail', retryable: true, origin: 'ambiguous',
        reason: isTimeout ? 'timeout' : `network:${e?.message ?? 'fetch failed'}`,
      };
    } finally {
      cleanup();
    }

    if (result.kind === 'ok') {
      breaker.recordSuccess();
      return { data: result.data };
    }
    if (result.kind === 'auth') {
      if (opts.onAuthExpired && !authRenewed) {
        authRenewed = true;
        console.warn(`${label}: sesión caducada (401): renuevo y repito`);
        await opts.onAuthExpired();
        attempt -= 1;
        continue;
      }
      return { finalError: 'HTTP 401' };
    }

    lastReason = result.reason;
    if (!result.retryable) return { finalError: lastReason };
    if (lastChance) {
      console.warn(`${label}: el último intento también falla (${lastReason}) → es esta petición, fallo del paso`);
      return { finalError: lastReason };
    }

    if (breaker.recordFailure(lastReason)) {
      // Tras una recuperación el paso se repite UNA vez: un segundo disparo es
      // fallo del paso (evita el bucle con una petición que siempre da 500).
      if (recoveredOnce) {
        console.warn(`${label}: vuelve a fallar tras la pausa (${lastReason}) → fallo del paso`);
        return { finalError: lastReason };
      }
      const outcome = await breaker.handleTrip(result.origin, label, signal);
      if (outcome === 'cancelled') return { finalError: 'cancelled' };
      if (outcome === 'request') {
        lastChance = true;
        continue;
      }
      if (outcome === 'down') return { finalError: breaker.downReason ?? lastReason };
      recoveredOnce = true;
      attempt = 0;
      continue;
    }

    if (attempt >= MAX_ATTEMPTS) return { finalError: lastReason };
    const fromHeader = result.retryAfterMs !== undefined;
    const wait = fromHeader
      ? Math.min(result.retryAfterMs as number, RETRY_AFTER_CAP_MS)
      : BASE_WAITS_MS[attempt - 1] * (0.5 + breaker.random());
    console.warn(
      `${label}: reintento ${attempt}/${MAX_ATTEMPTS - 1} tras ${lastReason} (${ORIGIN_LABEL[result.origin]})` +
      ` · espero ${(wait / 1000).toFixed(1)} s${fromHeader ? ' (Retry-After)' : ''}`
    );
    await breaker.sleep(wait, signal);
  }
}
