// Conectar el Google de cada persona (Conectores): regreso de Google, estado, conectar y desconectar. El regreso va antes de requireAuth; lo demás, con sesión.
// Mudado de server.js (B5) sin cambiar lógica: el texto de cada ruta es el original. Lo que comparte con el resto de server.js llega por `deps`.
import { signState, verifyState, buildAuthUrl, exchangeCode, checkRefreshToken, revokeToken, returnUrl, safeReturnTo } from '../googleConnector.js';
import { addToUserList, searchConsoleClient, serviceAccount } from '../searchConsole.js';

/** B9c-3: anota en el proyecto que esta persona ya lo tiene en su Search Console (solo si la dirección sigue siendo la misma). */
export async function rememberMine(db, state, email) {
  if (!db || !/^[0-9a-f-]{36}$/i.test(state.gp ?? '')) return;
  const { data, error } = await db.from('forge_projects').select('search_console').eq('id', state.gp).maybeSingle();
  if (error) throw error;
  const sc = data?.search_console;
  if (sc?.site !== state.gsc) return;
  const { error: e2 } = await db.from('forge_projects').update({ search_console: { ...sc, mine: { ...(sc.mine ?? {}), [state.uid]: { email, at: new Date().toISOString() } } } }).eq('id', state.gp);
  if (e2) throw e2;
}

export function registerGoogleCallback(app, deps) {
  const { appUrl, ENCRYPTION_SECRET, canConnectGoogleNow, encryptAES256, googleClientId, googleConfigured, googleRedirectUri, supabaseAdmin } = deps;

  app.get('/api/google/callback', async (req, res) => {
    const state = verifyState(ENCRYPTION_SECRET, req.query.state);
    const back = (result) => res.redirect(returnUrl(appUrl(), state?.returnTo, result));
    // B9c-2: regreso de «Agregarlo a mi Search Console» (permiso corto, no se guarda). Vuelve con ?gsc=ok|denied|scopes|failed.
    if (state?.gsc) {
      const gscBack = (result) => { const u = new URL(safeReturnTo(state.returnTo), appUrl()); u.searchParams.set('gsc', result); res.redirect(u.toString()); };
      const sa = serviceAccount();
      if (!sa || !googleConfigured()) return gscBack('failed');
      if (req.query.error || typeof req.query.code !== 'string') return gscBack('denied');
      try {
        return gscBack(await addToUserList({ client: searchConsoleClient({ sa }), clientId: googleClientId(), clientSecret: process.env.GOOGLE_CLIENT_SECRET, redirectUri: googleRedirectUri(), code: req.query.code, url: state.gsc, log: (m) => console.error(`[search-console] mi lista: ${m}`),
          onAdded: (email) => rememberMine(supabaseAdmin, state, email) }));
      } catch (err) {
        console.error('[search-console] mi lista error:', err?.message);
        return gscBack('failed');
      }
    }
    if (!state || !googleConfigured()) return back('state');
    if (req.query.error || typeof req.query.code !== 'string') return back('denied');
    try {
      if (!(await canConnectGoogleNow(state.uid))) return back('forbidden');
      const got = await exchangeCode({ clientId: googleClientId(), clientSecret: process.env.GOOGLE_CLIENT_SECRET, redirectUri: googleRedirectUri(), code: req.query.code });
      if (!got.ok) {
        // Si Google ya entregó un permiso incompleto, se devuelve a Google: no queda nada vivo sin conexión guardada.
        if (got.refreshToken || got.accessToken) await revokeToken(got.refreshToken || got.accessToken);
        return back(got.reason === 'scopes' ? 'scopes' : 'failed');
      }
      const { error } = await supabaseAdmin.from('google_connections').upsert({
        user_id: state.uid, email: got.email, refresh_token_enc: encryptAES256(got.refreshToken), scopes: got.scope, status: 'connected', connected_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });
      if (error) { console.error('[google] save error:', error.message); await revokeToken(got.refreshToken); return back('failed'); }
      return back('ok');
    } catch (err) {
      console.error('[google] callback error:', err?.message);
      return back('failed');
    }
  });

}

export function registerGoogle(app, deps) {
  const { ENCRYPTION_SECRET, canConnectGoogleNow, decryptAES256, googleClientId, googleConfigured, googleRedirectUri, supabaseAdmin } = deps;

  // Estado de MI conexión (nunca devuelve el permiso). Si Google dice que ya no vale, la marca «revoked».
  app.get('/api/google/status', async (req, res) => {
    if (!googleConfigured()) return res.json({ configured: false, canConnect: false, connected: false });
    try {
      const canConnect = await canConnectGoogleNow(req.userId);
      const { data: row } = await supabaseAdmin.from('google_connections').select('email, refresh_token_enc, status').eq('user_id', req.userId).maybeSingle();
      if (!row) return res.json({ configured: true, canConnect, connected: false });
      let status = row.status;
      if (status === 'connected') {
        const check = await checkRefreshToken({ clientId: googleClientId(), clientSecret: process.env.GOOGLE_CLIENT_SECRET, refreshToken: decryptAES256(row.refresh_token_enc) });
        if (check === 'revoked') {
          status = 'revoked';
          await supabaseAdmin.from('google_connections').update({ status }).eq('user_id', req.userId);
        }
      }
      return res.json({ configured: true, canConnect, connected: status === 'connected', revoked: status === 'revoked', email: row.email });
    } catch (err) {
      console.error('[google] status error:', err?.message);
      return res.status(500).json({ error: 'Could not read status' });
    }
  });
  app.post('/api/google/connect', async (req, res) => {
    if (!googleConfigured()) return res.status(503).json({ error: 'Google no está configurado' });
    if (!(await canConnectGoogleNow(req.userId))) return res.status(403).json({ error: 'Forbidden' });
    const state = signState(ENCRYPTION_SECRET, { uid: req.userId, returnTo: req.body?.returnTo });
    res.json({ url: buildAuthUrl({ clientId: googleClientId(), redirectUri: googleRedirectUri(), state }) });
  });

  app.delete('/api/google/connection', async (req, res) => {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Auth unavailable' });
    try {
      const { data: row } = await supabaseAdmin.from('google_connections').select('refresh_token_enc').eq('user_id', req.userId).maybeSingle();
      if (row) {
        await revokeToken(decryptAES256(row.refresh_token_enc));
        const { error } = await supabaseAdmin.from('google_connections').delete().eq('user_id', req.userId);
        if (error) throw error;
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('[google] disconnect error:', err?.message);
      res.status(500).json({ error: 'Could not disconnect' });
    }
  });

}
