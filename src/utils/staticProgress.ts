// B5.1: mientras el servidor edita, el estudio le pregunta cada segundo qué paso lleva (el `doing` de cada herramienta) y lo muestra en el chat.
export interface ProgressReport { steps: string[]; /** E4: tipo de cada paso (mismo orden). */ kinds?: string[]; done: boolean }

/** Un id corto y seguro por mensaje (el servidor solo acepta letras, números, _ y -; de 8 a 64). */
export function newRunId(): string {
  const raw = globalThis.crypto?.randomUUID?.() ?? `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
}

/**
 * Corre `run` (la llamada larga) y, mientras espera, avisa de cada paso nuevo UNA sola vez y en orden. Al terminar hace una última
 * lectura para no perder los pasos del final. Si la consulta falla, simplemente no hay pasos nuevos: el retoque no se ve afectado.
 */
export async function withProgress<T>(
  run: (runId: string) => Promise<T>,
  poll: (runId: string) => Promise<ProgressReport | null>,
  onStep: (text: string, n: number, kind?: string) => void,
  everyMs = 1000,
): Promise<T> {
  const runId = newRunId();
  let seen = 0;
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const p = await poll(runId).catch(() => null);
      if (p) for (; seen < p.steps.length; seen++) onStep(p.steps[seen], seen + 1, p.kinds?.[seen]);
    } finally { busy = false; }
  };
  const timer = setInterval(() => { void tick(); }, everyMs);
  try {
    return await run(runId);
  } finally {
    clearInterval(timer);
    for (let i = 0; busy && i < 50; i++) await new Promise((r) => setTimeout(r, 20));
    await tick();
  }
}
