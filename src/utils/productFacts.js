/**
 * Qué dijo el cliente de su producto (2026-10-15, ilustración de producto).
 *
 * La línea no es "nada inventado" sino "ilustrativo, no simulado y sólo con lo
 * que el cliente dijo": la ilustración de producto sólo existe si el producto es
 * DIGITAL según el brief, y cada pieza sólo si el pedido nombra esa función
 * (pagar en la app → tarjeta de pago; notificaciones → notificación; QR o
 * escaneo → marco de escaneo). La IA no puede agregar funciones.
 */

export const PRODUCT_FEATURES = ['notifications', 'scan', 'payments'];

/** Piezas de ProductIllustration y la función que cada una necesita. */
export const ILLUSTRATION_FEATURE = { notification: 'notifications', scan: 'scan', payment: 'payments' };

/** Línea de DESIGN.md. */
export function productFactsLine({ digital, features }) {
  if (!digital) return '- **Digital product:** no';
  return `- **Digital product:** yes · **Product features (stated by the client):** ${(features ?? []).join(', ') || 'none'}`;
}

export function parseProductFacts(designMd) {
  const m = /\*\*Digital product:\*\*\s*(yes|no)(?:[^\n]*\*\*Product features \(stated by the client\):\*\*\s*([^\n]*))?/i.exec(String(designMd ?? ''));
  if (!m) return { digital: false, features: [] };
  const features = (m[2] ?? '').split(',').map((f) => f.trim()).filter((f) => PRODUCT_FEATURES.includes(f));
  return { digital: m[1].toLowerCase() === 'yes', features };
}

/** Palabras del PEDIDO que respaldan cada función (sin IA). */
const EVIDENCE = {
  notifications: /notifica|aviso|alerta|push|recordatorio|notification|alert|reminder/i,
  scan: /\bqr\b|escane|escanea|c[oó]digo|scan/i,
  payments: /\bpag(o|os|ar|as|a)\b|cobr|tarjeta|checkout|payment|\bpay\b/i,
};

/** Sólo quedan las funciones que el texto del pedido respalda. */
export function featuresStatedIn(request, features) {
  return (features ?? []).filter((f) => EVIDENCE[f]?.test(String(request ?? '')));
}
