// Agenda de llamadas con Google (2026-11-09). Un sitio que sólo agenda llamadas guarda todo en el Google de su dueño
// (calendario con Meet, hoja, correo): no necesita nuestra base ni cuentas. Sin IA. Lo usa infraLock.allowedInfra.
import { clientSheetText } from './clientSheet.js';

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const words = (s) => norm(s).split(/[^a-z0-9ñ]+/).filter(Boolean);

const AGENDA = /\b(agend\w*|llamadas?|videollamadas?|juntas?|citas?|book(ing)? a call|schedule a (call|meeting)|calendly)\b/;
// Cosas que SÍ guardan: panel, historial, cuentas, reservas con registro, listas. «reservar» solo no cuenta (es agendar).
const NEEDS_BASE = [
  ['panel'], ['historial'], ['dashboard'], ['crm'], ['base', 'de', 'datos'], ['database'], ['login'], ['cuentas'], ['cuenta'],
  ['lista', 'de', 'espera'], ['newsletter'], ['suscripcion'], ['suscripciones'], ['pedidos'], ['inventario'], ['carrito'],
  ['iniciar', 'sesion'], ['admin'], ['administracion'], ['administrador'], ['reservaciones'], ['registro', 'de'],
];

/** ¿Alguna aparición del fragmento NO viene precedida (3 palabras antes) por «no», «sin» o «ni»? */
function mentioned(frag, w) {
  for (let i = 0; i + frag.length <= w.length; i++) {
    if (!frag.every((x, j) => w[i + j] === x)) continue;
    if (!w.slice(Math.max(0, i - 3), i).some((x) => /^(no|sin|ni|without)$/.test(x))) return true;
  }
  return false;
}

export const AGENDA_LINE = 'Agenda storage:';
// Pista débil: quiere VER o gestionar lo agendado, o habla de mesas/turnos/reservas. No decide sola: se le pregunta.
const WEAK = /\b(ver|consultar|revisar|gestionar|controlar|manage|view)\b(\W+\w+){0,3}\W+(citas|llamadas|agenda|juntas|reservas|turnos|appointments|bookings)|\b(mesas?|reserv\w*|turnos?|habitaci\w*)\b/;

/** 'google' (agenda clara, sin base) | 'base' (pidió algo que guarda) | 'unsure' (pista débil) | null (no es agenda). */
export function agendaVerdict(request, designMd) {
  const text = `${request ?? ''}
${clientSheetText(designMd)}`;
  if (!AGENDA.test(norm(text))) return null;
  const w = words(text);
  if (NEEDS_BASE.some((f) => mentioned(f, w))) return 'base';
  return WEAK.test(norm(text)) ? 'unsure' : 'google';
}

/** La respuesta del dueño a la pregunta fija, guardada en DESIGN.md («- Agenda storage: google|panel»). */
export const agendaAnswerOf = (designMd) => /^\s*-\s*Agenda storage:\s*(google|panel)\b/im.exec(String(designMd ?? ''))?.[1]?.toLowerCase() ?? null;

export const classifyAgendaAnswer = (answer) => (/panel|historial|history|dashboard/i.test(String(answer ?? '')) ? 'panel' : 'google');

/** ¿Hay que preguntar «¿dónde se guardan las citas?»? Sólo con pista débil. */
export const needsAgendaQuestion = (prompt) => agendaVerdict(prompt, '') === 'unsure';

export function agendaQuestion(prompt) {
  const es = /[áéíóúñ¿¡]|\b(quiero|para|una?|con|el|la|los|las|de|mi|que)\b/i.test(String(prompt ?? ''));
  return es
    ? { id: 'agendaStore', agendaStore: true, q: '¿Dónde se guardan las citas?', why: 'Define si las citas viven en tu Google o en un panel de tu página.',
        options: ['En mi Google: calendario, correo y hoja', 'En un panel dentro de la misma página web, con historial'] }
    : { id: 'agendaStore', agendaStore: true, q: 'Where should the bookings be kept?', why: 'Decides whether bookings live in your Google or in a panel on your site.',
        options: ['In my Google: calendar, email and sheet', 'In a panel inside the same website, with history'] };
}

/**
 * ¿El pedido es una agenda con Google (agendar llamadas/juntas) y NO pide nada que guarde en la base?
 * Mira el pedido y la ficha aprobada; «sin login ni panel» no cuenta como pedirlos. Con duda, manda lo que contestó el dueño;
 * sin respuesta, se queda con la base (lado seguro).
 */
export function agendaWithGoogle(request, designMd) {
  const answer = agendaAnswerOf(designMd);
  if (answer) return answer === 'google' && agendaVerdict(request, designMd) !== null;
  return agendaVerdict(request, designMd) === 'google';
}
