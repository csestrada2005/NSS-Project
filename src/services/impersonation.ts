import { SupabaseService } from './SupabaseService';

// «Ver como»: PUERTA TEMPORAL para los checks del CRM (se retira después). El servidor decide todo (server/impersonate.js);
// aquí sólo se guarda la sesión del admin para poder volver, y se canjea la entrada de un solo uso.

export interface TestAccount { email: string; name: string | null; role: string }
interface Marker { as: string; admin: { access_token: string; refresh_token: string } }

const KEY = 'nebu:imp';                       // localStorage: lo comparten todas las pestañas, igual que la sesión de Supabase
const PROFILE_CACHE_KEY = 'nebu_profile_cache';   // el mismo de AuthContext: si queda el rol de admin, la pantalla arrancaría con el rol equivocado

export const getMarker = (): Marker | null => {
  try { const m = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return m?.as && m?.admin?.refresh_token ? m : null; } catch { return null; }
};

const client = () => SupabaseService.getInstance().client;

/** Cuentas de prueba disponibles. Cualquier fallo (apagada, no admin, sin red) = lista vacía = el selector no aparece. */
export const getTestAccounts = async (): Promise<TestAccount[]> => {
  try {
    const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
    const res = await fetch('/api/impersonate/options', { headers: { Authorization } });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.accounts) ? data.accounts : [];
  } catch { return []; }
};

const reload = () => { try { localStorage.removeItem(PROFILE_CACHE_KEY); } catch { /* sin caché que borrar */ } window.location.assign('/'); };

/** Entra a la cuenta de prueba. Devuelve false si algo falló (y no se cambia nada). Si sale bien, recarga la página con la otra cuenta. */
export const startImpersonation = async (email: string): Promise<boolean> => {
  try {
    const { data: { session } } = await client().auth.getSession();
    if (!session) return false;
    const res = await fetch('/api/impersonate', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ email }) });
    if (!res.ok) return false;
    const { tokenHash } = await res.json();
    if (!tokenHash) return false;
    const marker: Marker = { as: email.toLowerCase(), admin: { access_token: session.access_token, refresh_token: session.refresh_token } };
    localStorage.setItem(KEY, JSON.stringify(marker));
    const { error } = await client().auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
    if (error) { localStorage.removeItem(KEY); return false; }
    reload();
    return true;
  } catch { localStorage.removeItem(KEY); return false; }
};

/** Vuelve a la sesión del admin. Si ya no se puede restaurar, cierra sesión para que entre de nuevo (nunca se queda en la cuenta de prueba). */
export const stopImpersonation = async (): Promise<void> => {
  const m = getMarker();
  localStorage.removeItem(KEY);
  if (m) {
    const { error } = await client().auth.setSession(m.admin);
    if (!error) return reload();
  }
  await client().auth.signOut();
  try { localStorage.removeItem(PROFILE_CACHE_KEY); } catch { /* nada */ }
  window.location.assign('/login');
};
