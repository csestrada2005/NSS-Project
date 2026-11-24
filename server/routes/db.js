// Base de datos de cada proyecto: crear, reparar, credenciales, ejecutar SQL, estructura, filas y resumen. Mudado de server.js (B5.9b) sin cambiar lógica: el texto de cada ruta es el original.
// Los ayudantes que también usan otras partes de server.js (executeProjectSql, runEnsure, kickAutoEnsure) y los mapas compartidos (provisionInFlight, autoEnsureFailedAt: la MISMA referencia) llegan por `deps`.
import { createClient } from '@supabase/supabase-js';
import { readProjectOverview } from '../dbOverview.js';
import { rowsSql, shapeRows } from '../dbRows.js';

export function registerDb(app, deps) {
  const { SUPABASE_MANAGEMENT_TOKEN, autoEnsureFailedAt, decryptAES256, executeProjectSql, kickAutoEnsure, provisionInFlight, requireProjectOwnership, runEnsure, supabaseAdmin } = deps;

  app.post('/api/db/provision/:projectId', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    if (!SUPABASE_MANAGEMENT_TOKEN) return res.status(503).json({ error: 'Database provisioning not configured' });
    const r = await runEnsure(projectId);
    if (r.state === 'ready') {
      autoEnsureFailedAt.delete(projectId);
      return res.json({ projectUrl: r.url, anonKey: r.anonKey, provisioned: true, created: r.created });
    }
    if (r.state === 'preparing') return res.status(202).json({ provisioned: false, preparing: true });
    // Sanitizado: el detalle del contrato nunca sale al navegador.
    const error = r.error?.startsWith('bootstrap_failed') ? 'Database provisioned but bootstrap failed' : r.error;
    return res.status(r.status ?? 500).json({ error, provisioned: false });
  });

  // Borrar un proyecto borra también su base de Supabase (2026-10-12). Primero la
  // base y después la fila: si Supabase falla, el proyecto sigue visible y se
  // puede reintentar, en vez de dejar una base huérfana cobrando.

  app.post('/api/db/repair/:projectId', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    if (!SUPABASE_MANAGEMENT_TOKEN) return res.status(503).json({ error: 'Database provisioning not configured' });
    const r = await runEnsure(projectId, { create: false });
    if (r.state === 'none') return res.status(409).json({ error: 'no_database' });
    if (r.state === 'preparing') return res.status(202).json({ preparing: true });
    if (r.state === 'failed') {
      autoEnsureFailedAt.set(projectId, Date.now());
      return res.status(502).json({ error: 'repair_failed' });
    }
    autoEnsureFailedAt.delete(projectId);
    return res.json({ repaired: true, contract: r.contract });
  });


  app.get('/api/db/:projectId/credentials', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { data } = await supabaseAdmin
      .from('forge_projects')
      .select('supabase_project_url, supabase_anon_key')
      .eq('id', projectId)
      .single();
    // Sin llave anónima la base aún se está terminando (2026-10-13: la dirección
    // ya se guarda al pedirla): para el navegador todavía no hay base usable.
    const ready = !!data?.supabase_anon_key;
    res.json({ projectUrl: ready ? data.supabase_project_url : null, anonKey: ready ? data.supabase_anon_key : null });
  });

  // D2: el camino de /query (llave de servicio del sitio + SQL + barrido de protección por fila) como función compartida. El endpoint se
  // comporta igual; el carril de edición por chat de un sitio importado ejecuta el SQL que ARMA EL SERVIDOR por aquí mismo.
  // La llave de servicio se descifra aquí dentro y no sale: ni a la respuesta, ni al modelo, ni a los logs.

  app.post('/api/db/:projectId/query', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    const { sql } = req.body;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });

    try {
      const out = await executeProjectSql(projectId, sql);
      if (out.notProvisioned) return res.status(400).json({ error: 'Project database not provisioned' });
      res.json({ data: out.data, error: out.error, rlsSweep: out.rlsSweep });
    } catch (err) {
      console.error('[DB Query] Error:', err);
      res.status(500).json({ error: 'Query failed' });
    }
  });


  app.get('/api/db/:projectId/schema', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });

    const { data: project } = await supabaseAdmin
      .from('forge_projects')
      .select('supabase_project_url, supabase_service_role_key_enc')
      .eq('id', projectId)
      .single();

    if (!project?.supabase_project_url || !project?.supabase_service_role_key_enc) {
      return res.status(400).json({ error: 'Project database not provisioned' });
    }

    try {
      const serviceRoleKey = decryptAES256(project.supabase_service_role_key_enc);
      const projectClient = createClient(project.supabase_project_url, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      // information_schema NO es alcanzable por PostgREST: `.from('information_schema.columns')`
      // se interpreta como una tabla llamada así DENTRO de public y devuelve
      // PGRST205 ("Could not find the table 'public.information_schema.columns'").
      // Confirmado empíricamente contra producción. La lectura del catálogo va por
      // exec_sql, que sí corre SQL de verdad.
      //
      // El shape { data: Column[], error } se preserva intacto porque SchemaViewer.tsx
      // consume exactamente eso (table_name, column_name, data_type, is_nullable).
      const { data, error } = await projectClient.rpc('exec_sql', {
        query: `
          select table_name, column_name, data_type, is_nullable
          from information_schema.columns
          where table_schema = 'public'
          order by table_name, ordinal_position
        `,
      });
      res.json({ data, error });
    } catch (err) {
      console.error('[DB Schema] Error:', err);
      res.status(500).json({ error: 'Schema fetch failed' });
    }
  });

  // Filas de una tabla de public DEL PROYECTO (server/dbRows.js): sólo lectura, tope de filas.
  app.get('/api/db/:projectId/rows', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    const sql = rowsSql(req.query.table);
    if (!sql) return res.status(400).json({ error: 'invalid_table' });
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });

    const { data: project } = await supabaseAdmin
      .from('forge_projects')
      .select('supabase_project_url, supabase_service_role_key_enc')
      .eq('id', projectId)
      .single();
    if (!project?.supabase_project_url || !project?.supabase_service_role_key_enc) {
      return res.status(400).json({ error: 'Project database not provisioned' });
    }

    try {
      const serviceRoleKey = decryptAES256(project.supabase_service_role_key_enc);
      const projectClient = createClient(project.supabase_project_url, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { data, error } = await projectClient.rpc('exec_sql', { query: sql });
      if (error) return res.json({ data: null, error: error.message || String(error) });
      res.json({ data: shapeRows(data), error: null });
    } catch (err) {
      console.error('[DB Rows] Error:', err.message || err);
      res.status(500).json({ error: 'Rows fetch failed' });
    }
  });

  // Resumen de la base DEL PROYECTO (server/dbOverview.js). Sin base propia
  // responde provisioned:false; nunca toca la base principal.
  app.get('/api/db/:projectId/overview', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });

    const { data: project } = await supabaseAdmin
      .from('forge_projects')
      .select('supabase_project_ref, supabase_project_url, supabase_service_role_key_enc')
      .eq('id', projectId)
      .single();

    if (!project?.supabase_project_ref) return res.json({ provisioned: false });

    // A medias (2026-10-13): se termina sola en segundo plano y el panel dice
    // "terminando de preparar" en vez de "no responde".
    const offline = { provisioned: true, connected: false, latencyMs: null, tables: null, users: null };
    const halfDone = () => {
      kickAutoEnsure(projectId);
      return { ...offline, preparing: provisionInFlight.has(projectId) };
    };
    if (!project.supabase_project_url || !project.supabase_service_role_key_enc) {
      const body = halfDone();
      console.log(`[DB Overview] ${projectId} sin llaves aún, preparing=${body.preparing}`);
      return res.json(body);
    }

    try {
      const serviceRoleKey = decryptAES256(project.supabase_service_role_key_enc);
      const projectClient = createClient(project.supabase_project_url, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const overview = await readProjectOverview((sql) => projectClient.rpc('exec_sql', { query: sql }));
      const body = overview.connected ? { ...overview, preparing: false } : { ...overview, ...halfDone() };
      console.log(`[DB Overview] ${projectId} connected=${body.connected} tables=${body.tables} users=${body.users} preparing=${body.preparing}`);
      res.json(body);
    } catch (err) {
      console.error('[DB Overview] Error:', err);
      res.json(halfDone());
    }
  });
}
