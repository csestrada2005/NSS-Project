// Contenido FIJO y reglas de la propuesta del Plan NEBU que comparten el PDF y el correo (bloque C, 2026-11-03).
// Todo sale de la cotización de Oribela (diseño) y del manual de ventas (lo que manda si difieren). Datos puros: se prueban sin dibujar nada.
//
// Decisiones de Samuel: la «garantía de devolución» de la cotización de Oribela NO va (no es estándar); la mensualidad después de los
// 3 meses se renegocia; el cronograma de anuncios es el de la cotización (lanzamiento en la semana 4 del mes 2).

import { COMPONENTS } from '../src/utils/proposalPricing.js';

export const PAYMENT_NOTE = 'Los pagos son por transferencia bancaria (recomendada) o en efectivo en las oficinas de NEBU en Puebla. Se emite factura por cada pago. La inversión en anuncios no está incluida: la pagas directo a cada plataforma.';
export const HOSTING_NOTE = 'Incluye hosting y mantenimiento de uso normal. Tus datos, dominio, cuentas de anuncios y redes son tuyos siempre.';
export const NEXT_STEPS = (validLong) => [
  `Confirmas la forma de pago antes del ${validLong}.`,
  'Te enviamos el contrato.',
  'En las siguientes 24 horas recibes el plan de acción y agendamos la sesión de arranque.',
];

const MONTH_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** '2026-10-28' -> '28 de octubre de 2026' */
export const longDate = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return `${d} de ${MONTH_ES[m - 1]} de ${y}`; };
const WEEKDAY_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
/** '2026-10-28' -> 'miércoles' */
export const weekdayEs = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return WEEKDAY_ES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; };
/** '2026-10-28' -> '28 DE OCT.' */
export const shortDateUpper = (iso) => { const [, m, d] = String(iso).slice(0, 10).split('-').map(Number); return `${d} DE ${MONTH_ES[m - 1].slice(0, 3).toUpperCase()}.`; };

/** Las piezas que SÍ se vendieron, en el orden del plan. */
export const includedComponents = (components) => COMPONENTS.filter((c) => components?.[c.key] !== false);

// Cronograma: 12 semanas (mes 1 a 3, 4 semanas cada uno) y «Fin» = índice 12. kind: work (negro), hito (rojo), continuo (gris).
export function ganttRows(components) {
  const on = (k) => components?.[k] !== false;
  const rows = [{ label: 'Diagnóstico y plan de acción', kind: 'work', cells: [0, 1, 2] }];
  if (on('web')) rows.push({ label: 'Página web', kind: 'work', cells: [0, 1, 2, 3] });
  if (on('sistema')) rows.push({ label: 'Sistema NEBU', kind: 'work', cells: [3, 4, 5, 6, 7] });
  if (on('anuncios')) {
    rows.push({ label: 'Anuncios: lanzamiento', kind: 'hito', cells: [7] });
    rows.push({ label: 'Anuncios: entrenamiento Meta', kind: 'work', cells: [8, 9, 10, 11] });
  }
  if (on('mejoras')) rows.push({ label: 'Mejoras, pruebas y medición', kind: 'work', cells: [7, 8, 9, 10, 11] });
  if (on('capacitacion')) rows.push({ label: 'Capacitación en IA', kind: 'work', cells: [1, 5, 9] });
  rows.push({ label: 'Reporte y junta mensual', kind: 'work', cells: [3, 7, 11] });
  rows.push({ label: 'Entrega completa y decisión', kind: 'hito', cells: [12] });
  return rows;
}

/** «Qué recibes y cuándo»: sólo lo que de verdad se vendió. [cuándo, qué]. */
export function deliverables(components) {
  const on = (k) => components?.[k] !== false;
  const join = (...parts) => parts.filter(Boolean).join(' ');
  return [
    ['Mes 1, semana 1', 'Sesión de arranque, diagnóstico, definición de indicadores y plan de acción modificable.'],
    ['Mes 1, semanas 2 y 3', join('Plan de acción ajustado.', on('web') && 'Avance de la web.')],
    ['Mes 1, semana 4', join(on('web') && 'Web terminada.', on('sistema') && 'Primera demo del sistema.', 'Reporte y junta del mes.')],
    ['Mes 2', join(on('sistema') && 'Sistema terminado (semanas 2 a 4, según complejidad).', on('anuncios') && 'Anuncios lanzados en la semana 4.', 'Reporte y junta del mes.')],
    ['Mes 3', join(on('mejoras') && 'Mejoras, pruebas y medición.', on('anuncios') && 'Entrenamiento de Meta con presupuesto bajo. Datos reales de anuncios.', !on('mejoras') && !on('anuncios') && 'Medición y ajustes con datos reales.')],
    ['Mes 3, semana 4', 'Reporte de resultados y propuesta para seguir.'],
    ['Mes 4', 'Entrega completa de lo contratado. Tú decides si continúas con el plan (la mensualidad se define contigo) o paras.'],
  ];
}

/** Numera sólo las secciones que existen: 01, 02, 03… (la cotización de Oribela tenía 8 porque llevaba todo). */
export function sectionNumbers(present) {
  let n = 0;
  return Object.fromEntries(Object.entries(present).map(([k, v]) => [k, v ? String(++n).padStart(2, '0') : null]));
}
