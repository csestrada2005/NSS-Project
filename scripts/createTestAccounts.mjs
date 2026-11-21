/**
 * createTestAccounts.mjs — crea las cuentas de PRUEBA para «Ver como» (puerta temporal de los checks del CRM).
 * Uso (Shell de Render, donde está la llave; no imprime ninguna variable de entorno):
 *   node scripts/createTestAccounts.mjs <correo-base>@gmail.com [vendedor,dev,cliente]
 * Con el correo base «ana@gmail.com» crea ana+prueba-vendedor@gmail.com, ana+prueba-dev@gmail.com... (alias: los avisos llegan a tu bandeja).
 * Cada cuenta: sin contraseña, correo ya confirmado, nombre «PRUEBA <rol>» y su rol aprobado. Si ya existe, sólo le pone el nombre y el rol.
 * Al final imprime la lista para la variable IMPERSONATION_EMAILS de Render. NUNCA crea una cuenta admin.
 */
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const base = String(process.argv[2] ?? '').trim().toLowerCase();
const roles = String(process.argv[3] ?? 'vendedor,dev,cliente').split(',').map((r) => r.trim()).filter(Boolean);
const ALLOWED = ['vendedor', 'dev', 'cliente', 'finanzas', 'marketing', 'disenadora', 'socio'];

if (!url || !key || !/^[^@\s+]+@[^@\s]+$/.test(base) || roles.length === 0) {
  console.error('Uso: node scripts/createTestAccounts.mjs <correo-base> [vendedor,dev,cliente]  (y la llave de Supabase en el entorno)');
  process.exit(1);
}
const bad = roles.filter((r) => !ALLOWED.includes(r));
if (bad.length) { console.error(`Rol no permitido: ${bad.join(', ')}. Permitidos: ${ALLOWED.join(', ')} (nunca admin).`); process.exit(1); }

const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
const [user, domain] = base.split('@');
const made = [];

for (const role of roles) {
  const email = `${user}+prueba-${role}@${domain}`;
  let { data: profile } = await db.from('profiles').select('id').eq('email', email).maybeSingle();
  if (!profile) {
    const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: `PRUEBA ${role}` } });
    if (error) { console.error(`No se pudo crear ${email}: ${error.message}`); process.exit(1); }
    // El perfil lo crea un disparador de la base; si tarda, se reintenta unos segundos.
    for (let i = 0; i < 10 && !profile; i++) {
      ({ data: profile } = await db.from('profiles').select('id').eq('id', data.user.id).maybeSingle());
      if (!profile) await new Promise((r) => setTimeout(r, 500));
    }
    if (!profile) { console.error(`El perfil de ${email} no apareció; revisa en Equipo.`); process.exit(1); }
  }
  const { error } = await db.from('profiles').update({ role, role_approved: true, pending_role: null, full_name: `PRUEBA ${role}` }).eq('id', profile.id);
  if (error) { console.error(`No se pudo dar el rol a ${email}: ${error.message}`); process.exit(1); }
  made.push(email);
  console.log(`listo: ${email} → ${role}`);
}
console.log(`\nIMPERSONATION_EMAILS=${made.join(',')}`);
console.log('(Pon esa línea en Render junto con IMPERSONATION_ENABLED=1. Para cerrar la puerta: borra las dos variables.)');
