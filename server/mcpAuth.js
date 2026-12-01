// WN6 M0: inicio de sesión del conector MCP (OAuth 2.1 + PKCE S256 + registro automático DCR). El protocolo, PKCE y los
// metadatos los pone el SDK oficial (@modelcontextprotocol/sdk, mcpAuthRouter); aquí solo vive dónde se guarda cada cosa.
// Las fichas son NUESTRAS (aleatorias, solo su huella en la base) y valen solo para /mcp: nunca se reenvían a otro servicio.
// Para que la base aplique las reglas por rol de la persona, al aprobar se abre una sesión normal de Supabase a su nombre
// (opción C de Samuel) y se guarda cifrada; cada llamada usa esa sesión, no la llave de servicio.
import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import {
  InvalidClientMetadataError, InvalidGrantError, InvalidTargetError, InvalidTokenError, AccessDeniedError,
} from '@modelcontextprotocol/sdk/server/auth/errors.js';

export const MCP_SCOPES = ['wyrd:read', 'wyrd:write', 'crm:read', 'crm:write'];
export const ACCESS_TTL_S = 3600;
export const REFRESH_TTL_S = 30 * 24 * 3600;
export const REQUEST_TTL_S = 600;

export const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const newSecret = () => crypto.randomBytes(32).toString('base64url');
const sameUrl = (a, b) => String(a).replace(/#.*$/, '').replace(/\/$/, '') === String(b).replace(/#.*$/, '').replace(/\/$/, '');

// Solo Claude (web) y clientes locales (Claude Code) pueden registrarse: evita que alguien registre un cliente con su propia
// dirección de retorno y use la pantalla de Wyrd para robar códigos.
export function isAllowedRedirect(uri) {
  let u;
  try { u = new URL(uri); } catch { return false; }
  if (u.protocol === 'https:' && ['claude.ai', 'claude.com'].includes(u.hostname) && u.pathname === '/api/mcp/auth_callback') return true;
  return u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname);
}

// Qué permisos recibe la persona. Cliente no conecta. Wyrd solo para quien puede usar Wyrd en la app (sin rol, admin, dev);
// CRM solo para quien tiene rol de equipo. Lo pedido fuera de la lista se ignora; si no pidió nada, se ofrece todo lo suyo.
export function planGrant(role, requested = []) {
  if (role === 'cliente') return { ok: false, reason: 'Las cuentas de cliente no pueden conectar Claude.' };
  const wanted = requested.filter((s) => MCP_SCOPES.includes(s));
  const base = wanted.length ? wanted : MCP_SCOPES;
  const wyrd = !role || role === 'admin' || role === 'dev';
  const scopes = base.filter((s) => (s.startsWith('wyrd:') ? wyrd : !!role));
  if (!scopes.length) return { ok: false, reason: 'Tu cuenta no tiene permisos que dar a Claude.' };
  return { ok: true, scopes };
}

/**
 * @param {{ db: any, mcpUrl: string, supabaseUrl: string, anonKey: () => string | undefined, encrypt: (s: string) => string,
 *   decrypt: (s: string) => string, appUrl: string, now?: () => number, openSession?: (email: string) => Promise<any>,
 *   userClient?: (accessToken: string) => any }} deps  openSession/userClient: solo las pruebas los cambian (sin red).
 */
export function createMcpAuth({ db, mcpUrl, supabaseUrl, anonKey, encrypt, decrypt, appUrl, now = () => Date.now(), openSession, userClient }) {
  const iso = (msFromNow) => new Date(now() + msFromNow).toISOString();
  const expired = (at) => !at || Date.parse(at) <= now();
  const checkResource = (resource) => {
    if (resource && !sameUrl(resource, mcpUrl)) throw new InvalidTargetError('resource no es este servidor');
  };
  const plainClient = (headers) => {
    const key = anonKey();
    if (!key) throw new Error('Falta la llave pública de Supabase en el servidor (VITE_SUPABASE_ANON_KEY).');
    return createClient(supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false }, ...(headers ? { global: { headers } } : {}) });
  };

  const clientsStore = {
    async getClient(clientId) {
      const { data } = await db.from('mcp_oauth_clients').select('info').eq('client_id', clientId).maybeSingle();
      return data?.info ?? undefined;
    },
    async registerClient(client) {
      if (!client.redirect_uris?.length || !client.redirect_uris.every(isAllowedRedirect)) {
        throw new InvalidClientMetadataError('redirect_uri no permitido');
      }
      const { error } = await db.from('mcp_oauth_clients').insert({ client_id: client.client_id, info: client });
      if (error) throw new Error('No se pudo registrar el cliente');
      return client;
    },
  };

  async function issueTokens(connectionId, scopes) {
    const access = newSecret();
    const refresh = newSecret();
    const { error } = await db.from('mcp_tokens').insert([
      { token_hash: hashToken(access), connection_id: connectionId, kind: 'access', expires_at: iso(ACCESS_TTL_S * 1000) },
      { token_hash: hashToken(refresh), connection_id: connectionId, kind: 'refresh', expires_at: iso(REFRESH_TTL_S * 1000) },
    ]);
    if (error) throw new Error('No se pudieron guardar las fichas');
    return { access_token: access, token_type: 'bearer', expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: scopes.join(' ') };
  }

  async function findRequestByCode(clientId, code) {
    const { data } = await db.from('mcp_auth_requests').select('*').eq('code_hash', hashToken(code)).maybeSingle();
    if (!data || data.client_id !== clientId || expired(data.expires_at)) throw new InvalidGrantError('Código inválido o vencido');
    return data;
  }

  async function connectionOf(id) {
    const { data } = await db.from('mcp_connections').select('id, user_id, client_id, scopes, revoked_at, db_session_enc').eq('id', id).maybeSingle();
    return data;
  }

  async function revokeConnection(id) {
    const conn = await connectionOf(id);
    if (!conn) return;
    await db.from('mcp_tokens').delete().eq('connection_id', id);
    await db.from('mcp_connections').update({ revoked_at: new Date(now()).toISOString(), db_session_enc: null }).eq('id', id);
    if (conn.db_session_enc) {
      try { await plainClient({ Authorization: `Bearer ${JSON.parse(decrypt(conn.db_session_enc)).access_token}` }).auth.signOut({ scope: 'local' }); } catch { /* ya vencida */ }
    }
  }

  const provider = {
    get clientsStore() { return clientsStore; },

    // Guarda el pedido y manda a la persona a la pantalla «Conectar con Claude» de la app (usa su sesión del navegador).
    async authorize(client, params, res) {
      checkResource(params.resource?.href);
      const { data, error } = await db.from('mcp_auth_requests').insert({
        client_id: client.client_id, redirect_uri: params.redirectUri, code_challenge: params.codeChallenge,
        scopes: params.scopes ?? [], state: params.state ?? null, resource: params.resource?.href ?? null,
        expires_at: iso(REQUEST_TTL_S * 1000),
      }).select('id').single();
      if (error || !data) throw new Error('No se pudo guardar el pedido');
      res.redirect(302, `${appUrl.replace(/\/+$/, '')}/conectar-claude?solicitud=${data.id}`);
    },

    async challengeForAuthorizationCode(client, code) {
      return (await findRequestByCode(client.client_id, code)).code_challenge;
    },

    async exchangeAuthorizationCode(client, code, _verifier, redirectUri, resource) {
      const req = await findRequestByCode(client.client_id, code);
      if (redirectUri && redirectUri !== req.redirect_uri) throw new InvalidGrantError('redirect_uri no coincide');
      checkResource(resource?.href);
      // Un solo uso: solo canjea quien logra borrar la fila.
      const { data: gone } = await db.from('mcp_auth_requests').delete().eq('id', req.id).select('id');
      if (!gone?.length || !req.connection_id) throw new InvalidGrantError('Código ya usado');
      const conn = await connectionOf(req.connection_id);
      if (!conn || conn.revoked_at) throw new InvalidGrantError('Conexión revocada');
      return issueTokens(conn.id, conn.scopes);
    },

    async exchangeRefreshToken(client, refreshToken, _scopes, resource) {
      checkResource(resource?.href);
      const h = hashToken(refreshToken);
      const { data: row } = await db.from('mcp_tokens').select('connection_id, kind, expires_at').eq('token_hash', h).maybeSingle();
      if (!row || row.kind !== 'refresh' || expired(row.expires_at)) throw new InvalidGrantError('Ficha de renovación inválida');
      const { data: gone } = await db.from('mcp_tokens').delete().eq('token_hash', h).select('token_hash');
      if (!gone?.length) throw new InvalidGrantError('Ficha de renovación ya usada');
      const conn = await connectionOf(row.connection_id);
      if (!conn || conn.revoked_at || conn.client_id !== client.client_id) throw new InvalidGrantError('Conexión revocada');
      return issueTokens(conn.id, conn.scopes);
    },

    async verifyAccessToken(token) {
      const { data: row } = await db.from('mcp_tokens').select('connection_id, kind, expires_at').eq('token_hash', hashToken(token)).maybeSingle();
      if (!row || row.kind !== 'access' || expired(row.expires_at)) throw new InvalidTokenError('Ficha inválida o vencida');
      const conn = await connectionOf(row.connection_id);
      if (!conn || conn.revoked_at) throw new InvalidTokenError('Conexión revocada');
      return {
        token, clientId: conn.client_id, scopes: conn.scopes, expiresAt: Math.floor(Date.parse(row.expires_at) / 1000),
        resource: new URL(mcpUrl), extra: { userId: conn.user_id, connectionId: conn.id },
      };
    },

    // Claude la llama al desconectar: se cae la conexión completa (fichas y sesión de base).
    async revokeToken(client, { token }) {
      const { data: row } = await db.from('mcp_tokens').select('connection_id').eq('token_hash', hashToken(token)).maybeSingle();
      if (!row) return;
      const conn = await connectionOf(row.connection_id);
      if (conn?.client_id === client.client_id) await revokeConnection(conn.id);
    },
  };

  // La persona aprobó en la app (sesión del navegador ya verificada por requireAuth). Devuelve a dónde regresar a Claude.
  async function approve({ requestId, user, role, issuer }) {
    const { data: req } = await db.from('mcp_auth_requests').select('*').eq('id', requestId).maybeSingle();
    if (!req || req.code_hash || expired(req.expires_at)) return { status: 404, error: 'El pedido venció. Vuelve a conectar desde Claude.' };
    const plan = planGrant(role, req.scopes);
    if (!plan.ok) {
      await db.from('mcp_auth_requests').delete().eq('id', requestId);
      return { status: 403, error: plan.reason, redirect: errorRedirect(req, new AccessDeniedError(plan.reason), issuer) };
    }
    const session = await (openSession ?? openDbSession)(user.email);
    const { data: conn, error } = await db.from('mcp_connections').insert({
      user_id: user.id, client_id: req.client_id, scopes: plan.scopes, db_session_enc: encrypt(JSON.stringify(session)),
    }).select('id').single();
    if (error || !conn) throw new Error('No se pudo guardar la conexión');
    const code = newSecret();
    await db.from('mcp_auth_requests').update({ code_hash: hashToken(code), user_id: user.id, connection_id: conn.id }).eq('id', requestId);
    const back = new URL(req.redirect_uri);
    back.searchParams.set('code', code);
    if (req.state) back.searchParams.set('state', req.state);
    back.searchParams.set('iss', issuer);
    return { status: 200, redirect: back.href, scopes: plan.scopes };
  }

  async function deny({ requestId, issuer }) {
    const { data: req } = await db.from('mcp_auth_requests').select('*').eq('id', requestId).maybeSingle();
    if (!req || req.code_hash) return { status: 404, error: 'El pedido venció.' };
    await db.from('mcp_auth_requests').delete().eq('id', requestId);
    return { status: 200, redirect: errorRedirect(req, new AccessDeniedError('La persona no dio permiso'), issuer) };
  }

  async function describeRequest(requestId) {
    const { data: req } = await db.from('mcp_auth_requests').select('client_id, scopes, expires_at, code_hash').eq('id', requestId).maybeSingle();
    if (!req || req.code_hash || expired(req.expires_at)) return null;
    const client = await clientsStore.getClient(req.client_id);
    return { clientName: client?.client_name ?? 'Claude', scopes: req.scopes };
  }

  // Sesión normal de Supabase a nombre de la persona, abierta por el servidor (enlace mágico generado y canjeado aquí mismo;
  // no se manda ningún correo). Con ella la base aplica las mismas reglas por rol que en la app.
  async function openDbSession(email) {
    const { data, error } = await db.auth.admin.generateLink({ type: 'magiclink', email });
    if (error || !data?.properties?.hashed_token) throw new Error('No se pudo abrir la sesión de base');
    const { data: s, error: e2 } = await plainClient().auth.verifyOtp({ type: 'magiclink', token_hash: data.properties.hashed_token });
    if (e2 || !s?.session) throw new Error('No se pudo abrir la sesión de base');
    return { access_token: s.session.access_token, refresh_token: s.session.refresh_token, expires_at: s.session.expires_at };
  }

  const renewing = new Map();
  // La sesión de base de la persona (nunca la llave de servicio). Renueva la sesión si está por vencer. → ficha de acceso.
  async function userToken(connectionId) {
    const conn = await connectionOf(connectionId);
    if (!conn?.db_session_enc || conn.revoked_at) throw new Error('La conexión ya no es válida. Vuelve a conectar Claude.');
    let s = JSON.parse(decrypt(conn.db_session_enc));
    if (!s.expires_at || s.expires_at * 1000 - now() < 60_000) {
      if (!renewing.has(connectionId)) {
        renewing.set(connectionId, (async () => {
          const { data, error } = await plainClient().auth.refreshSession({ refresh_token: s.refresh_token });
          if (error || !data?.session) {
            await revokeConnection(connectionId); // la próxima llamada da 401 y Claude pide volver a conectar
            throw new Error('La sesión venció. Vuelve a conectar Claude.');
          }
          const next = { access_token: data.session.access_token, refresh_token: data.session.refresh_token, expires_at: data.session.expires_at };
          await db.from('mcp_connections').update({ db_session_enc: encrypt(JSON.stringify(next)) }).eq('id', connectionId);
          return next;
        })().finally(() => renewing.delete(connectionId)));
      }
      s = await renewing.get(connectionId);
    }
    return s.access_token;
  }
  // Cliente de base con la identidad de la persona.
  async function userDb(connectionId) {
    const token = await userToken(connectionId);
    return userClient ? userClient(token) : plainClient({ Authorization: `Bearer ${token}` });
  }

  return { provider, approve, deny, describeRequest, userDb, userToken, revokeConnection };
}

function errorRedirect(req, err, issuer) {
  const u = new URL(req.redirect_uri);
  u.searchParams.set('error', err.errorCode);
  u.searchParams.set('error_description', err.message);
  if (req.state) u.searchParams.set('state', req.state);
  u.searchParams.set('iss', issuer);
  return u.href;
}
