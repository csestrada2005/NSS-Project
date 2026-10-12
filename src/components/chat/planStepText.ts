import { getForgeLang, t as tNow } from '@/i18n/forge/lang';
import { progressHeadline } from '../../utils/progressHeadline.js';
import type { ChatPlanStep } from './types';

// Cómo se escribe un paso del plan para el usuario. Compartido por la tarjeta
// de progreso del chat y la pantalla "Generando tu proyecto…" (2026-10-12), para
// que las dos digan lo mismo.

// El verbo de la línea de progreso sale de `step.action`, que el plan ya trae y
// hasta ahora nadie leía: cada línea rezaba "Creating", también las de un
// borrado. Anunciar un delete como "Creating" ataca justo el mecanismo que el
// gate de aprobación sostiene — el usuario aprueba un plan y ve ejecutarse otro.
export const actionVerb = (action: ChatPlanStep['action']): string =>
  tNow(action === 'delete' ? 'chat.verb.delete' : action === 'modify' ? 'chat.verb.modify' : 'chat.verb.create');

// Label de una línea de progreso: la description real del step truncada a 60
// chars y, si no hay description (callers viejos), el nombre de archivo.
export const progressLabel = (description: string | undefined, file: string): string =>
  description && description.trim()
    ? (description.length > 60 ? `${description.slice(0, 60)}…` : description)
    : file;

// El resumen del Architect ya es una acción ("Crea la sección…"): anteponerle
// "Creando" la duplicaba; se pasa a gerundio ("Creando la sección…", Samuel
// 2026-10-01). Sin resumen, verbo + descripción.
export const planStepText = (step: ChatPlanStep): string => {
  if (step.summary) {
    const label = progressLabel(step.summary, step.file_path);
    return progressHeadline(label, getForgeLang()) ?? label;
  }
  return `${actionVerb(step.action)} ${progressLabel(step.description, step.file_path)}`;
};
