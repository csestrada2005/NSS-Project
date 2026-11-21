// ---------------------------------------------------------------------------
// impersonate — «Ver como»: el admin entra a una CUENTA DE PRUEBA real para medir permisos con la sesión y los datos de esa cuenta.
// PUERTA TEMPORAL Y PODEROSA (decisión de Samuel, 2026-11-21): se retira después de los checks grandes del CRM.
//   · APAGADA por defecto: IMPERSONATION_ENABLED=1 la enciende; IMPERSONATION_EMAILS = lista de correos de cuentas de prueba (separados por coma).
//     Borrar esas dos variables en Render la cierra.
//   · Sólo la pide un admin REAL (se lee su rol en la base, no en el token): desde una cuenta de prueba ya no se puede encadenar otra.
//   · Sólo cuentas de la lista y NUNCA una cuenta admin. Cada entrada queda en crm_audit_log (si no se puede registrar, no se entra).
//   · No se manda ningún correo: se pide una entrada de un solo uso y el navegador la canjea.
// ---------------------------------------------------------------------------

export const parseAllowed = (raw) => [...new Set(String(raw ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))];

export function impersonation({ db, enabled, allowedRaw, writeAudit }) {
  const allowed = parseAllowed(allowedRaw);

  /** Responde y devuelve false si no pasa; true si es admin real y la puerta está abierta. */
  const gate = async (req, res) => {
    if (!enabled || allowed.length === 0) { res.status(404).json({ error: 'Not found' }); return false; }
    if (!db) { res.status(503).json({ error: 'Auth unavailable' }); return false; }
    const { data: caller, error } = await db.from('profiles').select('role').eq('id', req.userId).maybeSingle();
    if (error) { res.status(500).json({ error: 'Could not verify caller' }); return false; }
    if (caller?.role !== 'admin') { res.status(403).json({ error: 'Forbidden' }); return false; }
    return true;
  };

  const targetOf = async (email) => {
    const { data } = await db.from('profiles').select('id, email, full_name, role').eq('email', email).maybeSingle();
    return data && data.role && data.role !== 'admin' ? data : null;
  };

  return {
    /** Qué cuentas de prueba existen (con su rol) para llenar el selector. */
    options: async (req, res) => {
      if (!(await gate(req, res))) return;
      const { data, error } = await db.from('profiles').select('email, full_name, role').in('email', allowed);
      if (error) return res.status(500).json({ error: 'Could not load accounts' });
      return res.json({ accounts: (data ?? []).filter((p) => p.role && p.role !== 'admin').map((p) => ({ email: p.email, name: p.full_name, role: p.role })) });
    },

    start: async (req, res) => {
      if (!(await gate(req, res))) return;
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      if (!allowed.includes(email)) return res.status(403).json({ error: 'Not a test account' });
      const target = await targetOf(email);
      if (!target) return res.status(403).json({ error: 'Not a test account' });
      const audited = await writeAudit(db, {
        actor_id: req.userId, action: 'impersonate_start', subject_type: 'person', subject_id: target.id, lead_id: null, deal_id: null,
        old_value: null, new_value: { email, role: target.role }, reason: null,
      });
      if (!audited) return res.status(503).json({ error: 'Could not record the entry' });
      const { data, error } = await db.auth.admin.generateLink({ type: 'magiclink', email });
      const tokenHash = data?.properties?.hashed_token;
      if (error || !tokenHash) return res.status(502).json({ error: 'Could not create the entry' });
      return res.json({ tokenHash, email });
    },
  };
}
