// ---------------------------------------------------------------------------
// authSignup — registro público de Supabase Auth del proyecto, según la modalidad del módulo de cuentas
// (2026-10-22, diseño «Formularios, cuentas y preparación para correos», bloque C).
//
//  - modalidad «admin» (solo el dueño crea cuentas): registro público APAGADO (`disable_signup: true`);
//  - modalidad «clientes»: registro permitido (`disable_signup: false`);
//  - sin modalidad (proyecto viejo, sin el campo `mode` en el manifiesto): no se toca nada.
//
// Condiciones de seguridad (Samuel, 2026-10-22), porque SUPABASE_MANAGEMENT_TOKEN controla TODOS los proyectos:
//  1. el token sólo se usa aquí como cabecera: ningún mensaje de error ni registro lo lleva (sólo el código HTTP);
//  2. el que llama verifica ANTES que el usuario es dueño del proyecto (requireProjectOwnership en la ruta de publicar);
//  3. se manda UN solo campo (PATCH parcial), nunca la configuración completa leída antes: no pisa lo que fijó
//     authSiteUrl.js. Después se lee de vuelta para confirmar que el cambio quedó (SIN verificar contra Supabase real
//     que acepte `disable_signup`: si no lo acepta, `verified` sale false y se registra, no se publica a medias).
//  Rotación del token: se cambia SOLO en las variables de entorno de Render; al cambiarlo se rompen, hasta el siguiente
//  arranque, el aprovisionamiento, las funciones, los secretos, la lectura de seguridad y esta llamada.
// ---------------------------------------------------------------------------

/** Qué hacer con el registro público según el manifiesto del proyecto. null = no tocar. */
export function signupWanted(manifestText) {
  let manifest;
  try { manifest = JSON.parse(manifestText ?? ''); } catch { return null; }
  const mode = manifest?.modules?.accounts?.mode;
  if (mode === 'admin') return { disableSignup: true };
  if (mode === 'clientes') return { disableSignup: false };
  return null;
}

/**
 * @param {string} ref    proyecto Supabase
 * @param {string} token  Management API
 * @param {boolean} disableSignup
 * @returns {Promise<{ verified: boolean }>} lanza con el código HTTP, nunca con el token
 */
export async function configureAuthSignup(ref, token, disableSignup, fetchImpl = fetch) {
  const base = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const updated = await fetchImpl(base, { method: 'PATCH', headers, body: JSON.stringify({ disable_signup: disableSignup }) });
  if (!updated.ok) throw new Error(`PATCH config/auth ${updated.status}`);
  const back = await fetchImpl(base, { headers });
  if (!back.ok) throw new Error(`GET config/auth ${back.status}`);
  return { verified: (await back.json())?.disable_signup === disableSignup };
}
