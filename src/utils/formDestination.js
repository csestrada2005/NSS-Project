// Bloque 3 (2026-11-05): «¿A dónde llega el formulario?». Una landing con formulario simple NO crea base: el dueño elige
// correo (B), WhatsApp (A) o panel con base (D). Este archivo es la parte sin IA: cuándo se pregunta, cómo se lee la
// respuesta y cómo viaja a DESIGN.md (línea «Form destination:» en User overrides, que el código lee después).

/** Formulario simple: contacto / cotización. Reservas, listas de espera y suscripciones siguen guardando (no se preguntan). */
const SIMPLE_FORM = /\b(formularios?|forms?|cotiza\w*)\b/i;
/** Si el pedido ya pide panel, historial o cuentas, el destino es D y no se pregunta. */
const WANTS_PANEL = /\b(panel|historial|dashboard|base de datos|database|admin\w*|login|inici\w* sesi[oó]n|cuentas?|reserv\w*|lista de espera|waitlist|suscr\w*|newsletter|inscri\w*|sign ?up)\b/i;

export const FORM_DEST_LINE = 'Form destination:';

export function needsFormDestQuestion(prompt) {
  const text = String(prompt ?? '');
  return SIMPLE_FORM.test(text) && !WANTS_PANEL.test(text);
}

const SPANISH = /[áéíóúñ¿¡]|\b(quiero|para|una?|con|el|la|los|las|de|mi|que)\b/i;

/** La pregunta fija (la primera opción es la recomendada). Va en el idioma del pedido. */
export function formDestQuestion(prompt) {
  const es = SPANISH.test(String(prompt ?? ''));
  return es
    ? { id: 'formDest', formDest: true, q: '¿A dónde debe llegar lo que escriban en el formulario?', why: 'Define si el formulario envía un correo, abre WhatsApp o guarda en un panel.',
        options: ['Que me llegue por correo', 'Que se abra mi WhatsApp con el mensaje', 'Que se guarde en un panel con historial'] }
    : { id: 'formDest', formDest: true, q: 'Where should the form messages go?', why: 'Decides whether the form sends an email, opens WhatsApp or saves to a panel.',
        options: ['Email it to me', 'Open my WhatsApp with the message', 'Save it in a panel with history'] };
}

/** 'whatsapp' | 'panel' | 'email' (lo escrito a mano que no dice otra cosa cuenta como correo). */
export function classifyFormAnswer(answer) {
  const a = String(answer ?? '');
  if (/whats\s?app|wasap|guasap/i.test(a)) return 'whatsapp';
  if (/panel|historial|base|history|database|dashboard/i.test(a)) return 'panel';
  return 'email';
}

/** El destino que quedó en DESIGN.md, o null si no se preguntó (proyectos viejos y pedidos con panel: nada cambia). */
export function formDestinationOf(designMd) {
  const m = new RegExp(`^\\s*-\\s*${FORM_DEST_LINE}\\s*(email|whatsapp|panel)\\b`, 'im').exec(String(designMd ?? ''));
  return m ? m[1].toLowerCase() : null;
}

/** ¿El formulario va por correo o WhatsApp (sin base)? */
export const formWithoutDatabase = (designMd) => ['email', 'whatsapp'].includes(formDestinationOf(designMd));

const ENV_PATH = '.env.production';
/** Al publicar: el sitio recibe la dirección de su buzón en Wyrd. Se AGREGA a .env.production (no pisa lo que ya trae). */
export function withFormEnv(files, { origin, projectId }) {
  if (!files || typeof files !== 'object') return files;
  if (!/^https:\/\/[\w.-]+(:\d+)?$/.test(String(origin ?? '')) || !/^[0-9a-f-]{36}$/i.test(String(projectId ?? ''))) return files;
  // Bloque 4: la misma dirección base sirve para agenda y archivos de Google (/booking, /upload).
  const line = `VITE_WYRD_FORM_URL=${origin}/api/public/form/${projectId}\nVITE_WYRD_SITE_URL=${origin}/api/public/site/${projectId}\n`;
  const current = typeof files[ENV_PATH] === 'string' ? files[ENV_PATH] : '';
  return { ...files, [ENV_PATH]: current.replace(/^VITE_WYRD_(FORM|SITE)_URL=.*\r?\n?/gm, '') + (current && !current.endsWith('\n') ? '\n' : '') + line };
}
