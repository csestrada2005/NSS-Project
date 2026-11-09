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

/**
 * ¿El pedido es una agenda con Google (agendar llamadas/juntas) y NO pide nada que guarde en la base?
 * Mira el pedido y la ficha aprobada; «sin login ni panel» no cuenta como pedirlos.
 */
export function agendaWithGoogle(request, designMd) {
  const text = `${request ?? ''}\n${clientSheetText(designMd)}`;
  if (!AGENDA.test(norm(text))) return false;
  const w = words(text);
  return !NEEDS_BASE.some((f) => mentioned(f, w));
}
