import { SupabaseService } from '@/services/SupabaseService';

// B4: errores del navegador → POST /api/client-error. Con sesión (sin sesión no manda nada), tope de 5 por carga de página, nunca lanza.
// El servidor además limita a 20 por persona por hora y limpia llaves/tokens/correos; aquí sólo se recorta (cuerpo máximo 2 KB).
const MAX_PER_PAGE = 5;
const IGNORED = /ResizeObserver loop|^Script error\.?$/i;
let sent = 0;
let installed = false;

async function send(message: string) {
  if (sent >= MAX_PER_PAGE || !message || IGNORED.test(message)) return;
  sent += 1;
  try {
    const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
    await fetch('/api/client-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization },
      body: JSON.stringify({ message: message.slice(0, 500), route: window.location.pathname.slice(0, 200) }),
    });
  } catch { /* sin sesión o sin red: no hay nada que hacer, y jamás debe causar otro error */ }
}

const text = (v: unknown) => (v instanceof Error ? `${v.name}: ${v.message}` : typeof v === 'string' ? v : (v as { message?: string } | null)?.message ?? '');

export function installClientErrorReporting() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (e) => { void send(text(e.error) || e.message); });
  window.addEventListener('unhandledrejection', (e) => { void send(text(e.reason)); });
}
