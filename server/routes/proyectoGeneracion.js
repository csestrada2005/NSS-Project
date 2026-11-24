// Generación en espera de elegir dirección (retomar una generación): leer, guardar, tomar, marcar fallo, reintentar, subidas y borrar. Mudado de server.js (B5.10c) sin cambiar lógica: el texto de cada ruta es el original.
// readPendingGeneration solo lo usan estas rutas, así que se mudó con ellas. Lo compartido con server.js llega por `deps`.
import { buildPending, claimPending, buildUploads, PENDING_STATUS, waitingOnly, buildFailedRetry, claimRetry } from '../pendingGeneration.js';

export function registerProyectoGeneracion(app, deps) {
  const { requireProjectOwnership, supabaseAdmin } = deps;

  // --- Generación en espera de elegir dirección (2b, 2026-10-14) --------------
  // forge_projects.pending_generation (DB principal de Wyrd). Sin la columna:
  // `available: false` y el navegador sigue sin poder retomar (como antes).
  async function readPendingGeneration(projectId) {
    const { data, error } = await supabaseAdmin.from('forge_projects').select('pending_generation').eq('id', projectId).single();
    if (error) return { available: false, pending: null };
    return { available: true, pending: data?.pending_generation ?? null };
  }

  app.get('/api/projects/:projectId/pending-generation', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const cur = await readPendingGeneration(projectId);
    res.json({ available: cur.available, pending: waitingOnly(cur.pending) });
  });

  app.put('/api/projects/:projectId/pending-generation', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { pending, error } = buildPending(req.body ?? {});
    if (error) return res.status(400).json({ error });
    const { error: saveErr } = await supabaseAdmin.from('forge_projects')
      .update({ pending_generation: pending }).eq('id', projectId);
    if (saveErr) return res.status(503).json({ error: 'column_missing' });
    console.log(`[Dirección] ${projectId} · en espera de elegir (${pending.proposal.options.length} opciones)`);
    res.json({ ok: true });
  });

  app.post('/api/projects/:projectId/pending-generation/claim', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const result = await claimPending({
      read: () => readPendingGeneration(projectId),
      updateIfWaiting: async (next) => {
        const { data, error } = await supabaseAdmin.from('forge_projects')
          .update({ pending_generation: next })
          .eq('id', projectId)
          .eq('pending_generation->>status', PENDING_STATUS)
          .select('id');
        return error ? 0 : (data?.length ?? 0);
      },
    });
    console.log(`[Dirección] ${projectId} · toma de la elección: ${result.status}`);
    if (result.status === 'taken') return res.status(409).json({ error: 'already_claimed' });
    res.json({ status: result.status });
  });

  // Primera generación fallida (2026-10-16): se guarda el pedido para "Reintentar"
  // o "Empezar de nuevo". No pisa una espera de elección (ésa se retoma sola).
  app.put('/api/projects/:projectId/pending-generation/failed', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { retry, error } = buildFailedRetry(req.body ?? {});
    if (error) return res.status(400).json({ error });
    const cur = await readPendingGeneration(projectId);
    if (!cur.available) return res.status(503).json({ error: 'column_missing' });
    if (cur.pending?.status === PENDING_STATUS) return res.status(409).json({ error: 'waiting_choice' });
    const { error: saveErr } = await supabaseAdmin.from('forge_projects')
      .update({ pending_generation: retry }).eq('id', projectId);
    if (saveErr) return res.status(500).json({ error: 'save_failed' });
    console.log(`[Reintento] ${projectId} · primera generación fallida (${retry.stage}: ${retry.reason || 'sin motivo'})`);
    res.json({ ok: true });
  });

  // Toma atómica del reintento: de dos clics, sólo uno genera y cobra.
  app.post('/api/projects/:projectId/pending-generation/retry-claim', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const result = await claimRetry({
      read: () => readPendingGeneration(projectId),
      updateIf: async (next, expected) => {
        let q = supabaseAdmin.from('forge_projects')
          .update({ pending_generation: next })
          .eq('id', projectId)
          .eq('pending_generation->>status', expected.status);
        if (expected.claimedAt) q = q.eq('pending_generation->>claimedAt', expected.claimedAt);
        const { data, error } = await q.select('id');
        return error ? 0 : (data?.length ?? 0);
      },
    });
    console.log(`[Reintento] ${projectId} · toma: ${result.status}`);
    if (result.status === 'taken') return res.status(409).json({ error: 'already_claimed' });
    if (result.status !== 'ok') return res.status(503).json({ error: result.status });
    res.json({ status: 'ok', pending: result.pending });
  });

  // Fotos del cliente durante la pausa (2026-10-15): sólo mientras siga en espera.
  app.patch('/api/projects/:projectId/pending-generation/uploads', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { uploads, error } = buildUploads(req.body ?? {});
    if (error) return res.status(400).json({ error });
    const cur = await readPendingGeneration(projectId);
    if (!cur.available) return res.status(503).json({ error: 'column_missing' });
    if (cur.pending?.status !== PENDING_STATUS) return res.status(409).json({ error: 'not_waiting' });
    const { data, error: saveErr } = await supabaseAdmin.from('forge_projects')
      .update({ pending_generation: { ...cur.pending, uploads } })
      .eq('id', projectId)
      .eq('pending_generation->>status', PENDING_STATUS)
      .select('id');
    if (saveErr) return res.status(500).json({ error: 'save_failed' });
    if (!data?.length) return res.status(409).json({ error: 'not_waiting' });
    console.log(`[Fotos] ${projectId} · ${uploads.length} foto(s) del cliente en la espera`);
    res.json({ ok: true });
  });

  app.delete('/api/projects/:projectId/pending-generation', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    await supabaseAdmin.from('forge_projects').update({ pending_generation: null }).eq('id', projectId);
    res.json({ ok: true });
  });
}
