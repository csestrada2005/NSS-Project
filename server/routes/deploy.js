// Publicar un sitio: sitios importados (`static`, sin compilar), sitios generados (Vercel) y estado de la publicación. Mudado de server.js (B5.9a) sin cambiar lógica: el texto de cada ruta es el original.
// El orden importa: la ruta `static` y la de generados comparten POST /api/deploy/:projectId; la primera deja pasar (next) lo que no es `static`. Lo compartido con server.js llega por `deps` (APP_URL, como función).
import { applyProductionSupabaseClient, withProductionSupabaseEnv } from '../../src/utils/deploySupabaseClient.js';
import { withPreviewTailwindBuild } from '../../src/utils/deployTailwind.js';
import { runTypecheck } from '../typecheckPool.js';
import { describeLogFetch, fetchVercelTypeErrors } from '../vercelBuildLog.js';
import { withSpaFallback } from '../spaFallback.js';
import { DEPLOY_BUILD_COMMAND, withCurrentSiteFact, describeTypeMetric } from '../deployBuild.js';
import { pickProjectUrl } from '../vercelDeployUrl.js';
import { configureAuthSignup, signupWanted } from '../authSignup.js';
import { withFormEnv } from '../../src/utils/formDestination.js';
import { withPrivacyFixes } from '../../src/utils/privacyNotice.js';
import { refreshVendorIfConnected } from '../staticDb.js';
import { createStaticDeploy } from '../staticPublish.js';

export function registerDeploy(app, deps) {
  const { SUPABASE_MANAGEMENT_TOKEN, TYPECHECK_ENABLED, VERCEL_TOKEN, appUrl, configureAuthSiteUrl, getDbCredentialsForProject, loadCustomFavicon, refreshPendingDomains, requireProjectOwnership, runProjectSecurityCheck, sitePreviewStore, siteUrlFor, supabaseAdmin, supabaseStaticDbRepo, syncAuthSiteUrl, vercelApiUrl, withCustomFavicon } = deps;

  // A3 (2026-11-10): publicar un sitio importado ('static') SIN compilar. Va ANTES del endpoint de abajo, que no se tocó: para cualquier
  // proyecto que no sea 'static' este middleware llama a next() y todo sigue exactamente igual (server/staticPublish.js).
  app.post('/api/deploy/:projectId', createStaticDeploy({
    getKind: async (id) => {
      if (!supabaseAdmin) return null;
      const r = await supabaseAdmin.from('forge_projects').select('kind').eq('id', id).maybeSingle();
      return r.error ? null : (r.data?.kind ?? null);   // sin la columna (migración 20240150 sin aplicar): se trata como generado
    },
    requireOwner: requireProjectOwnership,
    vercel: () => (VERCEL_TOKEN ? { token: VERCEL_TOKEN, apiUrl: vercelApiUrl } : null),
    listSiteFiles: sitePreviewStore.listSiteFiles,
    beforeDeploy: async (projectId) => { const r = supabaseStaticDbRepo(supabaseAdmin); if (r) await refreshVendorIfConnected(r, projectId); },
    readBytes: async (projectId, row) => {
      const src = sitePreviewStore.makeSource({ projectId, versionId: null });
      if (row.stored_in === 'files') return src.openText(row.path);
      const obj = await src.openObject(row.path);
      if (!obj) return null;
      const chunks = [];
      for await (const c of obj.stream) chunks.push(c);   // un archivo a la vez (≤ 10 MB); el sitio completo ≤ 25 MB
      return Buffer.concat(chunks);
    },
    saveDeployment: async (id, url) => {
      if (supabaseAdmin) await supabaseAdmin.from('forge_projects').update({ deployment_url: url, last_deployed_at: new Date().toISOString() }).eq('id', id);
      // D3: el Auth del proyecto conoce la dirección publicada y su lista de direcciones permitidas (como en los generados). No bloquea ni espera.
      void Promise.resolve(siteUrlFor(id, url)).then((u) => syncAuthSiteUrl(id, /^https?:\/\//.test(u) ? u : `https://${u}`)).catch(() => {});
    },
    siteUrlFor: (id, url) => siteUrlFor(id, url),
  }));

  app.post('/api/deploy/:projectId', async (req, res) => {
    // W1b: publicar un generado (camino retirado) ya no se puede; los importados salen arriba. El resto sale en W1d.
    return res.status(410).json({ error: 'gone', reason: 'El generador de sitios se retiró.' });
    // eslint-disable-next-line no-unreachable
    if (!VERCEL_TOKEN) {
      return res.status(503).json({ error: 'Deployment service not configured' });
    }

    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    const { files, projectName } = req.body;

    if (!files || typeof files !== 'object') {
      return res.status(400).json({ error: 'files object is required' });
    }

    try {
      // G-7 Bloque 1: el dominio publicado no es el iframe sandbox del builder
      // (StudioEngine.tsx) — no hace falta el cliente Supabase modo-preview
      // (persistSession/autoRefreshToken en false) que sí es obligatorio ahí.
      // Ver src/utils/deploySupabaseClient.js para el porqué completo.
      // Bloque 1b (2026-10-01): el sitio publicado necesita la URL y la llave
      // ANON de su Supabase (en el preview las inyecta el compilador). Sin esto
      // arrancaba con supabase = null y nada con datos funcionaba publicado.
      const dbCredentials = supabaseAdmin ? await getDbCredentialsForProject(projectId) : null;
      // 2026-10-05 (Samuel): el publicado se construye con el mismo motor de
      // estilos que el preview (Tailwind 4, sin tailwind.config) — ver
      // src/utils/deployTailwind.js.
      const deployFiles = withPreviewTailwindBuild(
        // Bloque 3: el formulario por correo necesita la dirección de su buzón en Wyrd (se agrega a .env.production).
        withFormEnv(withProductionSupabaseEnv(applyProductionSupabaseClient(withPrivacyFixes(withCurrentSiteFact(files))), dbCredentials), { origin: appUrl(), projectId })
      );
      console.log(`[deploy] credenciales de Supabase en el sitio: ${deployFiles['.env.production'] ? 'incluidas' : 'no (proyecto sin base)'}`);

      // Revisión de tipos del servidor (sólo con WYRD_TYPECHECK=on): desde el
      // 2026-10-18 NO bloquea — se publica lo que el usuario vio en la vista
      // previa (server/deployBuild.js); aquí sólo queda la cuenta.
      if (TYPECHECK_ENABLED) {
        const typecheck = await runTypecheck(deployFiles, { autoFix: false });
        if (typecheck.available) console.log(`[deploy] tipos (servidor, no bloquea) ${projectId}: ${typecheck.errors.length} errores`);
      }

      // Agente de seguridad — S3 (2026-10-01, decisión de Samuel): lo GRAVE
      // bloquea la publicación. Revisa los archivos guardados del proyecto y su
      // base real. Si la base no se pudo leer, no bloquea (no lo sabemos).
      if (supabaseAdmin) {
        const security = await runProjectSecurityCheck(projectId);
        if (security.graves > 0) {
          console.warn(`[deploy] bloqueado por seguridad: ${security.graves} graves`);
          return res.status(422).json({
            error: 'security',
            findings: security.findings,
            database: security.database,
            checkedAt: security.checkedAt,
          });
        }
      }

      // Bloque 2 (2026-10-06): el ícono propio, si lo hay, entra al publicar.
      // Fail-open: si no se puede leer, se publica con el automático.
      const favicon = await loadCustomFavicon(projectId);
      // 2026-10-23: toda dirección cae en index.html (sin esto, escribir /cliente o recargar daba 404 del hosting).
      const filesToShip = withSpaFallback(favicon ? withCustomFavicon(deployFiles, favicon) : deployFiles);
      console.log(`[deploy] favicon: ${favicon ? 'propio' : 'automático'}`);
      console.log(`[deploy] rutas directas: vercel.json ${filesToShip['vercel.json'] ? 'sí' : 'no'} · 404.html ${filesToShip['public/404.html'] || filesToShip['404.html'] ? 'sí' : 'no'} · index.html ${String(filesToShip['index.html'] ?? '').includes('__spa=') ? 'con restauración' : 'SIN restauración'}`);

      // Build Vercel file list with base64 encoding
      const vercelFiles = Object.entries(filesToShip).map(([filePath, content]) => ({
        file: filePath,
        data: Buffer.from(content).toString('base64'),
        encoding: 'base64',
      }));

      // Initiate Vercel deployment
      const deployResponse = await fetch(vercelApiUrl('/v13/deployments'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${VERCEL_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: `nebu-${projectId}`,
          files: vercelFiles,
          // Se construye como la vista previa (sin revisar tipos); la revisión
          // corre después y no detiene la publicación (server/deployBuild.js).
          projectSettings: { framework: null, buildCommand: DEPLOY_BUILD_COMMAND },
          target: 'production',
        }),
      });

      if (!deployResponse.ok) {
        const errData = await deployResponse.json();
        return res.status(502).json({ error: errData.error?.message || 'Vercel deployment failed' });
      }

      const deployData = await deployResponse.json();
      const deploymentId = deployData.id;
      // Enlace al log de Vercel de esta publicación: sin él, un fallo de build
      // sólo decía "failed during build" y había que buscarlo a mano.
      const inspectorUrl = typeof deployData.inspectorUrl === 'string' ? deployData.inspectorUrl : null;

      // Poll for deployment status (max 60s, every 3s)
      let deploymentUrl = null;
      const maxAttempts = 20;
      for (let i = 0; i < maxAttempts; i++) {
        await new Promise(r => setTimeout(r, 3000));
        const statusResponse = await fetch(vercelApiUrl(`/v13/deployments/${deploymentId}`), {
          headers: { Authorization: `Bearer ${VERCEL_TOKEN}` },
        });
        const statusData = await statusResponse.json();
        if (statusData.readyState === 'READY') {
          // La dirección del proyecto (pública, fija), no la de la versión (tras
          // login de Vercel). Si los alias aún no están, se espera una vez más.
          let projectUrl = pickProjectUrl(statusData);
          if (!projectUrl) {
            await new Promise(r => setTimeout(r, 3000));
            const again = await fetch(vercelApiUrl(`/v13/deployments/${deploymentId}`), {
              headers: { Authorization: `Bearer ${VERCEL_TOKEN}` },
            }).then(r => r.json()).catch(() => null);
            projectUrl = pickProjectUrl(again);
          }
          console.log(`[deploy] dirección entregada: ${projectUrl ? 'proyecto' : 'versión (sin alias)'}`);
          deploymentUrl = projectUrl ?? `https://${statusData.url}`;
          break;
        }
        if (statusData.readyState === 'ERROR') {
          // Vercel es el revisor de tipos (2026-09-30): si su build falló por
          // `tsc`, se leen los errores de su log para mostrarlos legibles y que
          // "Arreglar ahora" se los mande a la IA. Si el log no se puede leer o
          // el fallo es otro, queda el mensaje genérico con el enlace al log.
          // Siempre deja una línea en Render: antes, un status != 200 no dejaba
          // rastro y el fallo era invisible (check de Samuel, 2026-09-30).
          const logFetch = await fetchVercelTypeErrors({
            url: vercelApiUrl(`/v3/deployments/${deploymentId}/events?limit=-1&builds=1`),
            token: VERCEL_TOKEN,
          });
          console.log(describeLogFetch(logFetch));
          const typeErrors = logFetch.typeErrors;
          if (typeErrors.length > 0) {
            return res.status(422).json({ error: 'typecheck', typeErrors, inspectorUrl });
          }
          return res.status(502).json({ error: 'Vercel deployment failed during build', inspectorUrl });
        }
      }

      if (!deploymentUrl) {
        return res.status(504).json({ error: 'Deployment timed out', inspectorUrl });
      }

      // S5 (2026-10-01): Supabase Auth del proyecto conoce el dominio publicado
      // (correos de confirmación / recuperación). No bloquea si falla.
      if (supabaseAdmin && SUPABASE_MANAGEMENT_TOKEN) {
        const { data: authProject } = await supabaseAdmin
          .from('forge_projects').select('supabase_project_ref').eq('id', projectId).single();
        if (authProject?.supabase_project_ref) {
          try {
            const siteUrl = await siteUrlFor(projectId, deploymentUrl);
            await configureAuthSiteUrl(authProject.supabase_project_ref, SUPABASE_MANAGEMENT_TOKEN, siteUrl);
            console.log(`[deploy] Supabase Auth: dominio del sitio configurado (${siteUrl})`);
          } catch (err) {
            console.warn('[deploy] Supabase Auth: no se pudo configurar el dominio:', err?.message ?? err);
          }
          // Registro público según la modalidad del módulo de cuentas (bloque C): UN campo, con lectura de vuelta.
          try {
            const { data: manifestRow } = await supabaseAdmin
              .from('forge_files').select('content').eq('project_id', projectId).eq('path', 'src/modules/manifest.json').maybeSingle();
            const wanted = signupWanted(manifestRow?.content);
            if (wanted) {
              const r = await configureAuthSignup(authProject.supabase_project_ref, SUPABASE_MANAGEMENT_TOKEN, wanted.disableSignup);
              console.log(`[deploy] Supabase Auth: registro público ${wanted.disableSignup ? 'apagado' : 'permitido'} (${r.verified ? 'confirmado' : 'NO confirmado al leerlo de vuelta'})`);
            }
          } catch (err) {
            console.warn('[deploy] Supabase Auth: no se pudo fijar el registro público:', err?.message ?? err);
          }
        }
      }

      // Update forge_projects with deployment info
      if (supabaseAdmin) {
        await supabaseAdmin
          .from('forge_projects')
          .update({ deployment_url: deploymentUrl, last_deployed_at: new Date().toISOString() })
          .eq('id', projectId);
      }

      res.json({ url: await siteUrlFor(projectId, deploymentUrl), deploymentId });

      // Métrica de tipos (no bloquea, después de responder): cuántos errores dejó
      // `tsc -b` en el log del build ya publicado.
      void fetchVercelTypeErrors({
        url: vercelApiUrl(`/v3/deployments/${deploymentId}/events?limit=-1&builds=1`),
        token: VERCEL_TOKEN,
      }).then((log) => console.log(describeTypeMetric(projectId, log)))
        .catch((err) => console.warn('[deploy] tipos: no se pudo leer el log:', err?.message ?? err));
    } catch (err) {
      console.error('[Deploy] Error:', err);
      res.status(500).json({ error: 'Deployment failed' });
    }
  });

  app.get('/api/deploy/:projectId/status', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.json({ status: 'never', url: null, lastDeployedAt: null });
    const { data } = await supabaseAdmin
      .from('forge_projects')
      .select('deployment_url, last_deployed_at')
      .eq('id', projectId)
      .single();
    // Dominio propio (2026-10-25): la URL publicada es el dominio activo; mientras se conecta se sigue mostrando la de Vercel
    // y se avisa cuál se está conectando.
    let connectingDomain = null;
    try {
      const { data: rows } = await supabaseAdmin.from('forge_domains').select('*').eq('project_id', projectId).order('created_at', { ascending: true });
      const fresh = await refreshPendingDomains(projectId, rows ?? []);
      connectingDomain = fresh.find((d) => d.status === 'pending')?.domain ?? null;
    } catch { /* sin dominios: se muestra la de Vercel */ }
    res.json({
      url: data?.deployment_url ? await siteUrlFor(projectId, data.deployment_url) : null,
      vercelUrl: data?.deployment_url ?? null,
      connectingDomain,
      lastDeployedAt: data?.last_deployed_at ?? null,
      status: data?.deployment_url ? 'deployed' : 'never',
    });
  });
}
