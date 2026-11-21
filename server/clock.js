// ---------------------------------------------------------------------------
// Reloj del servidor: tareas que se repiten cada tanto, sin cron externo.
// registerClock({ name, everyMs, run }) → devuelve stop(). Nunca se encima (si la corrida anterior sigue, se salta el
// tick), nunca tumba el servidor (el error sólo se registra) y no mantiene vivo el proceso (unref).
// ---------------------------------------------------------------------------

export function registerClock({ name, everyMs, run }) {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await run(); } catch (err) { console.error(`[clock:${name}] failed:`, err?.message || err); } finally { busy = false; }
  }, everyMs);
  if (typeof timer.unref === 'function') timer.unref();
  return () => clearInterval(timer);
}

/** Día (AAAA-MM-DD) y hora (0-23) en Ciudad de México, sin depender de la zona del servidor. */
export function mexicoClock(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(now).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}
