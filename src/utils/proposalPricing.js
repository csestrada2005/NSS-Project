// Cuentas de la propuesta del Plan NEBU (todo en pesos MXN, más IVA). Una sola fuente: la pantalla de Propuesta, el correo y las pruebas
// la usan igual, para que ninguna cifra dependa de que la pantalla la calcule bien.
//
// Regla (cotización de Oribela, comprobada con sus cifras): el contrato mínimo es de 3 mensualidades.
//   · 3 pagos mensuales = la mensualidad.   · 2 pagos = el total entre 2.   · De contado = el total con 20% menos.
// Hay dos mensualidades: la de PROMO (mientras dura la vigencia) y la de LISTA (después).

export const MONTHS = 3;
export const CASH_DISCOUNT = 0.2;
export const DEFAULT_PROMO_MONTHLY = 25000;
export const DEFAULT_LIST_MONTHLY = 30000;
export const DEFAULT_VALID_DAYS = 5;

const cents = (n) => Math.round(n * 100) / 100;

/** Las tres formas de pago de UNA mensualidad. `each` = lo de cada pago; `total` = lo que se paga en total. */
export function schemesFor(monthly) {
  const m = Number(monthly);
  if (!Number.isFinite(m) || m <= 0) throw new Error('monthly must be a positive number');
  const contract = cents(m * MONTHS);
  const cash = cents(contract * (1 - CASH_DISCOUNT));
  return {
    tres: { payments: 3, each: cents(m), total: contract },
    dos: { payments: 2, each: cents(contract / 2), total: contract },
    contado: { payments: 1, each: cash, total: cash, saves: cents(contract - cash) },
  };
}

/** La tabla completa de la propuesta. `monthlySavings` = lo que ahorra por mes pagando dentro de la vigencia. */
export function proposalPricing({ promo, list }) {
  return { promo: schemesFor(promo), list: schemesFor(list), monthlySavings: cents(Number(list) - Number(promo)) };
}

export const SCHEME_KEYS = ['tres', 'dos', 'contado'];

/** `n` días hábiles (lunes a viernes, sin contar festivos) después de `from`. Devuelve 'YYYY-MM-DD'. */
export function addBusinessDays(from, n) {
  const d = new Date(Date.UTC(from.getFullYear(), from.getMonth(), from.getDate()));
  let left = Math.max(0, Math.floor(n));
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return d.toISOString().slice(0, 10);
}

/** `from` + `n` meses (si el día no existe en ese mes, el último día del mes). 'YYYY-MM-DD'. */
export function addMonths(from, n) {
  const y = from.getFullYear();
  const m = from.getMonth() + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(from.getDate(), last))).toISOString().slice(0, 10);
}

/** Las piezas del Plan NEBU. `legacy` = ya no se venden (bloque 3, 2026-11-20): sólo salen en propuestas que las traen en true. Reporte, junta y hosting van siempre. */
export const COMPONENTS = [
  { key: 'web', es: 'Página web', detail: 'Web nueva o rediseño; queda terminada al cierre del mes 1.', benefit: 'Quien llega entiende en segundos qué ofreces y qué hacer.' },
  { key: 'sistema', es: 'Sistema NEBU con IA', detail: 'Plataforma configurada a tu negocio; las funciones exactas se validan con el equipo técnico en el diagnóstico.', benefit: 'Tu equipo trabaja en un solo sistema y deja de depender de herramientas separadas.' },
  { key: 'anuncios', es: 'Anuncios', detail: 'Estrategia, creación, lanzamiento, gestión y optimización en Google, Meta y ChatGPT Ads (si tu giro es elegible). Incluye pixel, analítica y conversiones.', benefit: 'Sabes de dónde viene cada cliente y cuánto cuesta.' },
  { key: 'mejoras', legacy: true, es: 'Mejoras tecnológicas', detail: 'Bolsa de 8 horas al mes para integraciones, automatizaciones y cambios. No acumulables.', benefit: 'El sistema crece con tu operación.' },
  { key: 'capacitacion', legacy: true, es: 'Capacitación en IA', detail: '1 sesión de 2 horas al mes para tu equipo, presencial en Puebla o en línea.', benefit: 'Tu equipo usa IA en el día a día.' },
];

export const DEFAULT_COMPONENTS = Object.fromEntries(COMPONENTS.map((c) => [c.key, !c.legacy]));

/** ¿La pieza va en esta propuesta? Las normales salen salvo que estén en false; las legacy sólo si están en true (las propuestas ya enviadas las conservan). */
export const pieceOn = (components, key) => (COMPONENTS.find((c) => c.key === key)?.legacy ? components?.[key] === true : components?.[key] !== false);

/** Texto del alcance del deal a partir de las piezas incluidas (es lo que ve el dev en su brief). */
export function scopeText(components) {
  const on = COMPONENTS.filter((c) => pieceOn(components, c.key)).map((c) => c.es);
  return `Plan NEBU, contrato de ${MONTHS} meses. Incluye: ${on.length ? on.join(', ') : 'sin piezas marcadas'}. Más reporte y junta mensual, hosting y mantenimiento de uso normal.`;
}
