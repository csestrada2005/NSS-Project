// Archivos del proyecto: aviso de descargas a Unsplash, fotos y documentos (assets) y favicon. Mudado de server.js (B5.10d) sin cambiar lógica: el texto de cada ruta es el original.
// listFaviconRows, removeFaviconRows y loadCustomFavicon se quedan en server.js (deploy.js usa loadCustomFavicon) y llegan por `deps`.
import { triggerUnsplashDownloads, usedDownloadLocations, siteFileContents } from '../unsplash.js';
import { ASSET_BUCKET, DOCUMENT_BUCKET, MAX_DOCUMENT_BYTES, READING_MIME, SIGNED_URL_SECONDS, assetStoragePath, bucketFor, isPrivateDocument, isValidReading, processFavicon, processUpload, readingFolder, readingPath } from '../assets.js';

export function registerProyectoArchivos(app, deps) {
  const { UNSPLASH_ACCESS_KEY, listFaviconRows, removeFaviconRows, requireProjectOwnership, supabaseAdmin } = deps;

  // ---------------------------------------------------------------------------
  // "Download" de Unsplash sólo por las fotos que el sitio usa (2026-10-08). El
  // cliente manda el grupo que se buscó al crear el proyecto; el servidor mira
  // en los archivos GUARDADOS cuáles quedaron de verdad y avisa sólo por ésas.
  app.post('/api/projects/:id/images/downloads', async (req, res) => {
    try {
      const projectId = req.params.id;
      if (!(await requireProjectOwnership(req, res, projectId))) return;
      if (!UNSPLASH_ACCESS_KEY) return res.json({ used: 0, triggered: 0, failed: 0 });
      const pool = Array.isArray(req.body?.pool) ? req.body.pool.slice(0, 60) : [];
      const { data: rows, error } = await supabaseAdmin
        .from('forge_files').select('path, content').eq('project_id', projectId);
      if (error) throw error;
      const locations = usedDownloadLocations(pool, siteFileContents(rows));
      const { triggered, failed } = await triggerUnsplashDownloads({ downloadLocations: locations, accessKey: UNSPLASH_ACCESS_KEY });
      console.log(`[images/downloads] ${projectId} · grupo ${pool.length} · usadas ${locations.length} · triggered=${triggered} failed=${failed}`);
      res.json({ used: locations.length, triggered, failed });
    } catch (err) {
      console.error('[images/downloads] Error:', err?.message ?? err);
      res.status(500).json({ error: 'No se pudo avisar a Unsplash' });
    }
  });

  // ---------------------------------------------------------------------------
  // Archivos del proyecto (bloque 1, 2026-10-05): fotos y documentos en el
  // almacén de Wyrd (bucket project-assets + tabla forge_assets, sin políticas:
  // sólo el servidor). Las fotos se convierten a WebP (server/assets.js).
  // Subir no usa IA: no gasta créditos.
  // ---------------------------------------------------------------------------
  const ASSET_COLUMNS = 'id, kind, public_url, mime_type, size_bytes, original_size, original_name, width, height, created_at';

  app.post('/api/projects/:projectId/assets', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Storage not configured' });
    const { name, type, data } = req.body ?? {};
    if (typeof name !== 'string' || typeof type !== 'string' || typeof data !== 'string') {
      return res.status(400).json({ error: 'name, type and data (base64) are required' });
    }
    let processed;
    try {
      processed = await processUpload({ name, type, buffer: Buffer.from(data, 'base64') });
    } catch (err) {
      return res.status(err.status ?? 400).json({ error: err.message, code: err.code ?? 'BAD_FILE' });
    }
    const storagePath = assetStoragePath(projectId, name, processed.ext);
    // Documentos: almacén PRIVADO por defecto (2026-10-08); fotos: el público.
    const isDocument = processed.kind === 'document';
    const bucket = isDocument ? DOCUMENT_BUCKET : ASSET_BUCKET;
    if (isDocument && !(await ensureDocumentBucket())) {
      return res.status(503).json({ error: 'No se pudo preparar el almacén privado', code: 'UPLOAD_FAILED' });
    }
    const { error: uploadError } = await supabaseAdmin.storage
      .from(bucket)
      .upload(storagePath, processed.buffer, { contentType: processed.mime, upsert: false, cacheControl: '31536000' });
    if (uploadError) {
      console.error('[assets] upload failed:', uploadError.message);
      return res.status(502).json({ error: 'No se pudo guardar el archivo', code: 'UPLOAD_FAILED' });
    }
    const publicUrl = isDocument ? '' : supabaseAdmin.storage.from(ASSET_BUCKET).getPublicUrl(storagePath).data.publicUrl;
    const { data: row, error: insertError } = await supabaseAdmin
      .from('forge_assets')
      .insert({
        project_id: projectId,
        kind: processed.kind,
        storage_path: storagePath,
        public_url: publicUrl,
        mime_type: processed.mime,
        size_bytes: processed.buffer.length,
        original_size: processed.originalSize,
        original_name: name.slice(0, 200),
        width: processed.width ?? null,
        height: processed.height ?? null,
        created_by: req.userId ?? null,
      })
      .select(ASSET_COLUMNS)
      .single();
    if (insertError) {
      await supabaseAdmin.storage.from(bucket).remove([storagePath]).catch(() => {});
      console.error('[assets] insert failed:', insertError.message);
      return res.status(500).json({ error: 'No se pudo registrar el archivo', code: 'INSERT_FAILED' });
    }
    console.log(`[assets] ${projectId} · ${processed.kind}${isDocument ? ' (privado)' : ''} · ${name} · ${processed.originalSize} → ${processed.buffer.length} bytes`);
    res.json(row);
  });

  // El almacén privado se crea solo la primera vez (sin políticas: sólo el servidor).
  let documentBucketReady = null;
  function ensureDocumentBucket() {
    if (!documentBucketReady) {
      documentBucketReady = (async () => {
        // PDFs + las lecturas guardadas (JSON). Un almacén creado antes sólo
        // aceptaba PDF: se le añade JSON sin hacerlo público.
        const options = { public: false, fileSizeLimit: MAX_DOCUMENT_BYTES, allowedMimeTypes: ['application/pdf', READING_MIME] };
        const { data } = await supabaseAdmin.storage.getBucket(DOCUMENT_BUCKET);
        if (data) {
          if (!(data.allowed_mime_types ?? []).includes(READING_MIME)) {
            const { error: updateError } = await supabaseAdmin.storage.updateBucket(DOCUMENT_BUCKET, options);
            if (updateError) throw updateError;
            console.log(`[assets] almacén privado ${DOCUMENT_BUCKET} ahora acepta lecturas guardadas`);
          }
          return true;
        }
        const { error } = await supabaseAdmin.storage.createBucket(DOCUMENT_BUCKET, options);
        if (error && !/already exists/i.test(error.message)) throw error;
        console.log(`[assets] almacén privado ${DOCUMENT_BUCKET} listo`);
        return true;
      })().catch((err) => {
        console.error('[assets] no se pudo crear el almacén privado:', err?.message ?? err);
        documentBucketReady = null;
        return false;
      });
    }
    return documentBucketReady;
  }

  async function readAssetRow(projectId, assetId) {
    const { data } = await supabaseAdmin
      .from('forge_assets').select(`${ASSET_COLUMNS}, storage_path`)
      .eq('id', assetId).eq('project_id', projectId).single();
    return data ?? null;
  }

  // Dirección para abrir un archivo: la pública, o una que caduca (documento privado).
  app.get('/api/projects/:projectId/assets/:assetId/url', async (req, res) => {
    const { projectId, assetId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Storage not configured' });
    const row = await readAssetRow(projectId, assetId);
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (!isPrivateDocument(row)) return res.json({ url: row.public_url, expiresIn: null });
    const { data, error } = await supabaseAdmin.storage.from(DOCUMENT_BUCKET).createSignedUrl(row.storage_path, SIGNED_URL_SECONDS);
    if (error || !data?.signedUrl) {
      console.error('[assets] dirección temporal falló:', error?.message);
      return res.status(502).json({ error: 'No se pudo abrir el documento', code: 'SIGN_FAILED' });
    }
    res.json({ url: data.signedUrl, expiresIn: SIGNED_URL_SECONDS });
  });

  // Hacer público / privado un documento: se MUEVE entre almacenes.
  app.patch('/api/projects/:projectId/assets/:assetId', async (req, res) => {
    const { projectId, assetId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Storage not configured' });
    const visibility = req.body?.visibility;
    if (visibility !== 'public' && visibility !== 'private') return res.status(400).json({ error: 'visibility must be public|private' });
    const row = await readAssetRow(projectId, assetId);
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (row.kind !== 'document') return res.status(400).json({ error: 'Only documents change visibility', code: 'NOT_DOCUMENT' });
    const { storage_path: storagePath, ...publicRow } = row;
    const isPrivate = isPrivateDocument(row);
    if ((visibility === 'private') === isPrivate) return res.json(publicRow);
    if (visibility === 'private' && !(await ensureDocumentBucket())) {
      return res.status(503).json({ error: 'No se pudo preparar el almacén privado', code: 'MOVE_FAILED' });
    }
    const from = isPrivate ? DOCUMENT_BUCKET : ASSET_BUCKET;
    const to = isPrivate ? ASSET_BUCKET : DOCUMENT_BUCKET;
    try {
      const { data: blob, error: downloadError } = await supabaseAdmin.storage.from(from).download(storagePath);
      if (downloadError || !blob) throw new Error(downloadError?.message ?? 'sin datos');
      const { error: uploadError } = await supabaseAdmin.storage.from(to)
        .upload(storagePath, Buffer.from(await blob.arrayBuffer()), { contentType: row.mime_type, upsert: true, cacheControl: '31536000' });
      if (uploadError) throw new Error(uploadError.message);
    } catch (err) {
      console.error(`[assets] ${projectId} · no se pudo mover ${row.original_name}:`, err?.message ?? err);
      return res.status(502).json({ error: 'No se pudo cambiar el documento', code: 'MOVE_FAILED' });
    }
    const newUrl = visibility === 'public' ? supabaseAdmin.storage.from(ASSET_BUCKET).getPublicUrl(storagePath).data.publicUrl : '';
    const { data: updated, error: updateError } = await supabaseAdmin
      .from('forge_assets').update({ public_url: newUrl })
      .eq('id', assetId).eq('project_id', projectId)
      .select(ASSET_COLUMNS).single();
    if (updateError) {
      // La fila sigue apuntando al almacén de origen: se quita la copia nueva.
      await supabaseAdmin.storage.from(to).remove([storagePath]).catch(() => {});
      console.error('[assets] no se pudo actualizar la fila:', updateError.message);
      return res.status(500).json({ error: 'No se pudo cambiar el documento', code: 'MOVE_FAILED' });
    }
    // Sólo al final se borra el de origen: si algo falló antes, el documento sigue donde estaba.
    await supabaseAdmin.storage.from(from).remove([storagePath]).catch(() => {});
    console.log(`[assets] ${projectId} · ${row.original_name} · ahora ${visibility === 'public' ? 'público' : 'privado'}`);
    res.json(updated);
  });

  app.get('/api/projects/:projectId/assets', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.json([]);
    const [{ data, error }, readings] = await Promise.all([
      supabaseAdmin
        .from('forge_assets').select(ASSET_COLUMNS)
        .eq('project_id', projectId).neq('kind', 'favicon').order('created_at', { ascending: false }),
      // Qué archivos ya tienen lectura guardada (reusarlos no gasta créditos).
      supabaseAdmin.storage.from(DOCUMENT_BUCKET).list(readingFolder(projectId), { limit: 1000 })
        .then(({ data: files }) => new Set((files ?? []).map((f) => f.name)))
        .catch(() => new Set()),
    ]);
    if (error) return res.status(500).json({ error: error.message });
    res.json((data ?? []).map((row) => ({ ...row, has_reading: readings.has(`${row.id}.json`) })));
  });

  // Lectura guardada de un archivo (lo que la IA entendió la primera vez).
  app.get('/api/projects/:projectId/assets/:assetId/reading', async (req, res) => {
    const { projectId, assetId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Storage not configured' });
    if (!(await readAssetRow(projectId, assetId))) return res.status(404).json({ error: 'Not found' });
    const { data: blob, error } = await supabaseAdmin.storage.from(DOCUMENT_BUCKET).download(readingPath(projectId, assetId));
    if (error || !blob) return res.status(404).json({ error: 'No reading', code: 'NO_READING' });
    try {
      const body = JSON.parse(await blob.text());
      if (!isValidReading(body)) throw new Error('lectura inválida');
      res.json({ text: body.text, truncated: Boolean(body.truncated) });
    } catch {
      res.status(404).json({ error: 'No reading', code: 'NO_READING' });
    }
  });

  app.put('/api/projects/:projectId/assets/:assetId/reading', async (req, res) => {
    const { projectId, assetId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Storage not configured' });
    if (!isValidReading(req.body)) return res.status(400).json({ error: 'invalid reading', code: 'BAD_READING' });
    const row = await readAssetRow(projectId, assetId);
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (!(await ensureDocumentBucket())) return res.status(503).json({ error: 'No se pudo preparar el almacén privado' });
    const payload = JSON.stringify({ text: req.body.text, truncated: Boolean(req.body.truncated), savedAt: new Date().toISOString() });
    const { error } = await supabaseAdmin.storage.from(DOCUMENT_BUCKET)
      .upload(readingPath(projectId, assetId), Buffer.from(payload), { contentType: READING_MIME, upsert: true });
    if (error) {
      console.error('[assets] no se pudo guardar la lectura:', error.message);
      return res.status(502).json({ error: 'No se pudo guardar la lectura', code: 'SAVE_FAILED' });
    }
    console.log(`[assets] ${projectId} · ${row.original_name} · lectura guardada (${req.body.text.length} caracteres)`);
    res.json({ ok: true });
  });

  app.delete('/api/projects/:projectId/assets/:assetId', async (req, res) => {
    const { projectId, assetId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Storage not configured' });
    const row = await readAssetRow(projectId, assetId);
    if (!row) return res.status(404).json({ error: 'Not found' });
    await supabaseAdmin.storage.from(bucketFor(row)).remove([row.storage_path]);
    // Su lectura guardada se va con él.
    await supabaseAdmin.storage.from(DOCUMENT_BUCKET).remove([readingPath(projectId, assetId)]).catch(() => {});
    await supabaseAdmin.from('forge_assets').delete().eq('id', assetId).eq('project_id', projectId);
    res.json({ ok: true });
  });

  app.get('/api/projects/:projectId/favicon', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.json(null);
    const { data, error } = await supabaseAdmin
      .from('forge_assets').select(ASSET_COLUMNS)
      .eq('project_id', projectId).eq('kind', 'favicon')
      .order('created_at', { ascending: false }).limit(1);
    if (error) return res.status(500).json({ error: error.message });
    res.json(data?.[0] ?? null);
  });

  app.put('/api/projects/:projectId/favicon', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Storage not configured' });
    const { name, type, data } = req.body ?? {};
    if (typeof name !== 'string' || typeof type !== 'string' || typeof data !== 'string') {
      return res.status(400).json({ error: 'name, type and data (base64) are required' });
    }
    let processed;
    try {
      processed = await processFavicon({ name, type, buffer: Buffer.from(data, 'base64') });
    } catch (err) {
      return res.status(err.status ?? 400).json({ error: err.message, code: err.code ?? 'BAD_FILE' });
    }
    const previous = await listFaviconRows(projectId);
    const storagePath = assetStoragePath(projectId, `favicon-${name}`, processed.ext);
    const { error: uploadError } = await supabaseAdmin.storage
      .from(ASSET_BUCKET)
      .upload(storagePath, processed.buffer, { contentType: processed.mime, upsert: false, cacheControl: '31536000' });
    if (uploadError) {
      console.error('[favicon] upload failed:', uploadError.message);
      return res.status(502).json({ error: 'No se pudo guardar el ícono', code: 'UPLOAD_FAILED' });
    }
    const { data: urlData } = supabaseAdmin.storage.from(ASSET_BUCKET).getPublicUrl(storagePath);
    const { data: row, error: insertError } = await supabaseAdmin
      .from('forge_assets')
      .insert({
        project_id: projectId,
        kind: 'favicon',
        storage_path: storagePath,
        public_url: urlData.publicUrl,
        mime_type: processed.mime,
        size_bytes: processed.buffer.length,
        original_size: processed.originalSize,
        original_name: name.slice(0, 200),
        width: processed.width,
        height: processed.height,
        created_by: req.userId ?? null,
      })
      .select(ASSET_COLUMNS)
      .single();
    if (insertError) {
      await supabaseAdmin.storage.from(ASSET_BUCKET).remove([storagePath]).catch(() => {});
      console.error('[favicon] insert failed:', insertError.message);
      return res.status(500).json({ error: 'No se pudo registrar el ícono', code: 'INSERT_FAILED' });
    }
    // El anterior se borra sólo cuando el nuevo ya quedó guardado.
    await removeFaviconRows(projectId, previous);
    console.log(`[favicon] ${projectId} · ${name} · ${processed.originalSize} → ${processed.buffer.length} bytes · reemplazó ${previous.length}`);
    res.json(row);
  });

  app.delete('/api/projects/:projectId/favicon', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Storage not configured' });
    const rows = await listFaviconRows(projectId);
    await removeFaviconRows(projectId, rows);
    console.log(`[favicon] ${projectId} · vuelve al automático (borrados ${rows.length})`);
    res.json({ ok: true });
  });
}
