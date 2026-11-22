// SQL note: ALTER TABLE payments ADD COLUMN IF NOT EXISTS deal_id uuid REFERENCES deals(id);
import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import dns from 'dns/promises';
import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import { compileFiles } from './server/compiler.js';
import { searchUnsplash, triggerUnsplashDownloads, usedDownloadLocations, siteFileContents, usedPhotoBases } from './server/unsplash.js';
import { computeCreditsFromTokens } from './server/credits.js';
import { cleanProjectId, isProjectBilled, projectPreflight, projectChargeResult } from './server/projectCredits.js';
import { readRolesState, createProjectUser, setUserRole, deleteProjectUser } from './server/projectRoles.js';
import { createIntentAccumulator } from './server/intentAccumulator.js';
import { bootstrapProjectWithRetry } from './server/bootstrapProject.js';
import { deleteProjectWithDatabase, refFromSupabaseUrl } from './server/projectDelete.js';
import { ensureProjectDb, findOrphanDatabases } from './server/ensureProjectDb.js';
import { deployEdgeFunctionViaManagement, validateEdgeFunctionDeployRequest } from './server/edgeFunctionDeploy.js';
import { applyProductionSupabaseClient, withProductionSupabaseEnv } from './src/utils/deploySupabaseClient.js';
import { withPreviewTailwindBuild } from './src/utils/deployTailwind.js';
import { isPlatformAdmin, planRoleDecision } from './server/roleDecision.js';
import { planRoleGrant, planRoleRevoke } from './server/roleGrant.js';
import { planUserDelete, isForeignKeyError } from './server/userDelete.js';
import { planReassign } from './server/reassign.js';
import { runAnalyst, anthropicAnalystAI } from './server/analystRun.js';
import { reassignEntry, roleEntry, writeAudit } from './server/audit.js';
import { impersonation } from './server/impersonate.js';
import { runDailyAlerts, startDailyAlerts, resendSender } from './server/dailyAlerts.js';
import { createCharge, startCheckout, registerCrmStripeWebhook } from './server/crmCharges.js';
import { fileProxy } from './server/fileProxy.js';
import { planClientInvite, planDealInvite, inviteEmail, normalizeEmail } from './server/clientInvite.js';
import { sendProposal, previewProposalPdf } from './server/crmProposals.js';
import { draftProposal } from './server/crmProposalDraft.js';
import { runTypecheck } from './server/typecheckPool.js';
import { compileCacheKey, createCompileCache } from './server/compileCache.js';
import { describeLogFetch, fetchVercelTypeErrors } from './server/vercelBuildLog.js';
import { withSpaFallback } from './server/spaFallback.js';
import { DEPLOY_BUILD_COMMAND, withCurrentSiteFact, describeTypeMetric } from './server/deployBuild.js';
import { looksSpanish } from './src/utils/heroPhoto.js';
import { pickProjectUrl } from './server/vercelDeployUrl.js';
import { createAuthCache } from './server/authCache.js';
import { fetchSecurityReport, runSecurityCheck } from './server/securityCheck.js';
import { liveTablesWithOwnRows } from './src/utils/rlsPolicyGuard.js';
import { applyIgnored, buildIgnoreEntry, withEntry, withoutKey } from './server/securityIgnored.js';
import { buildPending, claimPending, buildUploads, PENDING_STATUS, waitingOnly, buildFailedRetry, claimRetry } from './server/pendingGeneration.js';
import { buildLintRun } from './server/lintRuns.js';
import { buildPendingVisual, describeOutcome, OUTCOMES } from './server/pendingVisualReview.js';
import { createAiHealth, anthropicProbe } from './server/aiHealth.js';
import { configureAuthSiteUrl } from './server/authSiteUrl.js';
import { configureAuthSignup, signupWanted } from './server/authSignup.js';
import { connectDomain, zoneInfo, grantCovering } from './server/domainGrants.js';
import { connectSite, disconnectSite, verifyVercelDomain, siteTargets } from './server/domainSite.js';
import { searchDomains, purchaseDomain, DEFAULT_MAX_PRICE_USD } from './server/domainPurchase.js';
import { emailDomainStates, prepareEmailDomain, checkEmailDomain } from './server/domainEmail.js';
import { signState, verifyState, buildAuthUrl, exchangeCode, checkRefreshToken, revokeToken, returnUrl, accessTokenFor, createMeetEvent, createPlainEvent, sendGmail } from './server/googleConnector.js';
import { validateMeetingRequest, planConfirm, confirmationEmail } from './server/crmMeetings.js';
import { canConnectGoogle, canToggleGoogle } from './server/googleAccess.js';
import { createLimiter, FORM_LIMITS, isEmail, formRecipient, parseSubmission, sendFormMail, buildMail, cleanName } from './server/formInbox.js';
import { SITE_LIMITS, busyBlocks, slotConflicts, parseAvailability, parseBooking, parseUpload, visitorBookingMail, bookingRow, formRow, BOOKING_HEADERS, FORM_HEADERS, createSheet, appendRow, createFolder, uploadFile } from './server/googleSite.js';
import { withFormEnv } from './src/utils/formDestination.js';
import { withPrivacyFixes } from './src/utils/privacyNotice.js';
import { emailLogoUrl } from './server/emailLogo.js';
import { setupAccountEmail, accountEmailStatus, readAccountTemplates, writeAccountTemplate, sendAccountTest, accountKeyCreatedAt } from './server/accountEmail.js';
import { readProjectOverview } from './server/dbOverview.js';
import { rowsSql, shapeRows } from './server/dbRows.js';
import { syncPatternsOnBoot } from './server/patternSync.js';
import { jsonBody } from './server/bodyLimits.js';
import { clientIp, trustedHops } from './server/clientIp.js';
import { reportError, setErrorDb, areaForPath, scrub, normalizeRoute, loggerFor } from './server/errorLog.js';
const logCrm = loggerFor('crm');
const logSitio = loggerFor('sitio');
import { AI_ACTION_MODEL, AI_LIMITS, CHAT_MODEL_FAST, CHAT_MODEL_REPORT, aiDayLimit, checkMessages, isTeamRole } from './server/aiGuard.js';
import { registerStaticImport, supabaseSiteRepo } from './server/staticImport.js';
import { registerStaticEdit, supabaseEditRepo, anthropicModel } from './server/staticEdit.js';
import { registerSiteAiPublic, registerSiteAiOwner, supabaseSiteAiRepo, anthropicSiteModel } from './server/siteAi.js';
import { transform as esbuildTransform } from 'esbuild';
import { registerStaticTest, anthropicStepModel } from './server/staticTest.js';
import { createSitePreview, supabasePreviewStore } from './server/sitePreview.js';
import { makeFrozenSource, registerSiteVersions, supabaseVersionsRepo } from './server/siteVersions.js';
import { registerStaticDb, supabaseStaticDbRepo, refreshVendorIfConnected } from './server/staticDb.js';
import { registerStaticReplace, supabaseReplaceRepo } from './server/staticReplace.js';
import { SCHEMA_QUERY, shapeSchema } from './server/staticDbChange.js';
import { enableAccounts, readAccountsState, registerStaticAuth } from './server/staticAuth.js';
import { forgetMode, registerStaticGoogle } from './server/staticGoogle.js';
import { readOwnGoogle } from './server/staticGoogleOwn.js';
import { createStaticDeploy } from './server/staticPublish.js';
import { retireVercelAddressFor } from './server/vercelAddress.js';
import { ASSET_BUCKET, DOCUMENT_BUCKET, MAX_DOCUMENT_BYTES, READING_MIME, SIGNED_URL_SECONDS, assetStoragePath, bucketFor, faviconSizes, isPrivateDocument, isValidReading, processFavicon, processUpload, readingFolder, readingPath } from './server/assets.js';
import { withCustomFavicon } from './src/utils/deployFavicon.js';
import { deleteServerSecret, isValidSecretName, isValidSecretValue, listServerSecretNames, requiredSecretsFromFiles, secretsStatus, setServerSecret } from './server/projectSecrets.js';
import {
  validateProjectRefRequest,
  validateLogsRequest,
  fetchProjectEdgeFunctionsList,
  fetchProjectLogs,
  fetchProjectUsage,
} from './server/projectManagementApi.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Vistas previas de sitios importados (A2a, 2026-11-10): <token>.<PREVIEW_HOST>. DEBE ser lo PRIMERO que se registra en `app`: una petición
// con Host de vista previa termina aquí y nunca llega a /vendor, /api ni a la app. Sin PREVIEW_HOST no hace nada. Todo se lee al atender
// la petición (closures), porque Supabase y sus llaves se definen más abajo.
const sitePreviewStore = supabasePreviewStore({
  getDb: () => supabaseAdmin,
  getSupabaseUrl: () => SUPABASE_URL,
  getServiceKey: () => SUPABASE_SERVICE_ROLE_KEY,
  makeFrozen: makeFrozenSource,   // CL-1: copia congelada «para el cliente»
});
const staticChecksOn = () => process.env.STATIC_EDIT_CHECKS === '1';
// B4: «prueba el flujo» exige además la sonda de B3 (STATIC_EDIT_CHECKS). Apagada = todo como hoy.
const staticTestOn = () => process.env.STATIC_TEST_ENABLED === '1' && staticChecksOn();
// B3: la sonda solo se inserta en la respuesta HTTP de la vista previa; Publicar lee los bytes por otro camino (readBytes) y nunca la lleva.
const sitePreview = createSitePreview({ resolveTarget: sitePreviewStore.resolveTarget, makeSource: sitePreviewStore.makeSource, probe: staticChecksOn });
app.use(sitePreview.middleware);

// ---------------------------------------------------------------------------
// Environment variables (read once at startup)
// ---------------------------------------------------------------------------
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const GOOGLE_PSI_KEY = process.env.GOOGLE_PSI_KEY;
const CLOUDFLARE_API_KEY = process.env.CLOUDFLARE_API_KEY;
const CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
// Nombre en Render: NEBU_STUDIO_VERCEL_TOKEN (VERCEL_TOKEN queda como respaldo).
// Con plan Pro la cuenta es un Team: sin VERCEL_TEAM_ID las publicaciones irían
// a la cuenta personal. vercelApiUrl() añade ?teamId= cuando está configurado.
const VERCEL_TOKEN = process.env.NEBU_STUDIO_VERCEL_TOKEN || process.env.VERCEL_TOKEN;
const VERCEL_TEAM_ID = process.env.VERCEL_TEAM_ID;
function vercelApiUrl(pathname) {
  const url = new URL(pathname, 'https://api.vercel.com');
  if (VERCEL_TEAM_ID) url.searchParams.set('teamId', VERCEL_TEAM_ID);
  return url.toString();
}
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SUPABASE_MANAGEMENT_TOKEN = process.env.SUPABASE_MANAGEMENT_TOKEN;
const SUPABASE_ORG_ID = process.env.SUPABASE_ORG_ID;
const ENCRYPTION_SECRET = process.env.ENCRYPTION_SECRET || 'default-secret-32-chars-padding!!';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
// Unsplash access key — used ONLY here on the server to build a per-project pool
// of real, described photos. It must never reach the repo or the client.
const UNSPLASH_ACCESS_KEY = process.env.UNSPLASH_ACCESS_KEY;

// Add static serving for vendor directory (e.g. for iframe preview dependencies)
app.use('/vendor', (req, res, next) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
}, express.static(path.join(__dirname, 'public/vendor')));

// ---------------------------------------------------------------------------
// Supabase admin client (for auth validation and platform DB operations)
// ---------------------------------------------------------------------------
let supabaseAdmin = null;
if (SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY) {
  supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

// ---------------------------------------------------------------------------
// Registro de errores (B4): usa el cliente de servicio de la base principal; sin él, sólo consola.
setErrorDb(() => supabaseAdmin);

// ---------------------------------------------------------------------------
// Intent accumulator (CIRUGÍA: cobro dentro del pipeline servido). Every
// /api/chat-forge request tagged with x-forge-intent-id folds its tokens here;
// the charge is applied SERVER-SIDE (see chargeAccumulatedIntent + sweepIntents
// below), never from a client trigger. See server/intentAccumulator.js.
// ---------------------------------------------------------------------------
const intentAccumulator = createIntentAccumulator();

// ---------------------------------------------------------------------------
// AES-256 encryption helpers (for storing service role keys)
// ---------------------------------------------------------------------------
function encryptAES256(text) {
  const key = crypto.scryptSync(ENCRYPTION_SECRET, 'nebu-salt', 32);
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return iv.toString('hex') + ':' + encrypted;
}

function decryptAES256(encryptedText) {
  const [ivHex, encrypted] = encryptedText.split(':');
  const key = crypto.scryptSync(ENCRYPTION_SECRET, 'nebu-salt', 32);
  const iv = Buffer.from(ivHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

// ---------------------------------------------------------------------------
// Express setup
// ---------------------------------------------------------------------------
// CRM Cobro con Stripe (mensualidades y pagos únicos). Llaves PROPIAS del CRM (CRM_STRIPE_SECRET_KEY y CRM_STRIPE_WEBHOOK_SECRET), separadas de las
// de Wyrd. El webhook se registra ANTES del parser JSON global: la firma de Stripe se verifica sobre los bytes originales (ver server/crmCharges.js).
let crmStripeClient = null;
async function getCrmStripe() {
  const key = process.env.CRM_STRIPE_SECRET_KEY;
  if (!key) return null;
  if (!crmStripeClient) {
    const { default: Stripe } = await import('stripe');
    crmStripeClient = new Stripe(key);
  }
  return crmStripeClient;
}
registerCrmStripeWebhook(app, express, { getDb: () => supabaseAdmin, getStripe: getCrmStripe, getSecret: () => process.env.CRM_STRIPE_WEBHOOK_SECRET });

app.use(jsonBody); // 1 MB por defecto; las rutas de archivos llevan el suyo (server/bodyLimits.js)

// 1. Force HTTPS
app.use((req, res, next) => {
  if (req.headers['x-forwarded-proto'] === 'http') {
    return res.redirect(`https://${req.headers.host}${req.url}`);
  }
  next();
});

// 2. Security headers. Cross-Origin-Embedder-Policy (require-corp) se quitó el
// 2026-10-05 con permiso de Samuel: era para WebContainers (ya no existen) y
// bloqueaba las fotos del almacén del proyecto en el preview y en Archivos.
app.use((req, res, next) => {
  // same-origin-allow-popups (2026-11-04): con same-origin el popup de Google pierde la ventana madre y se queda en blanco en accounts.google.com/gsi/transform.
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  // B1: cabeceras de la app (la vista previa termina antes, en sitePreview.middleware). CSP sólo con frame-ancestors; no se toca COOP.
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
  next();
});

// ---------------------------------------------------------------------------
// Auth middleware — validates Supabase session for all /api/* routes.
// All /api/* routes require auth. Ownership checks are done per-endpoint.
//
// Fail-closed (CAMBIO 1): if the admin client is not configured we can NOT
// verify tokens. In any deployed environment (NODE_ENV=production, or Render,
// which sets the RENDER env var) that MUST be a hard 503 — never a silent
// next() that would let unauthenticated requests through. The auth skip only
// survives in an explicit local-dev context where neither flag is present.
// ---------------------------------------------------------------------------
const IS_PRODUCTION = process.env.NODE_ENV === 'production' || !!process.env.RENDER;

// Sesiones ya verificadas, recordadas hasta 60 s (server/authCache.js).
const authCache = createAuthCache();

async function requireAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const token = authHeader.slice(7);
  if (!supabaseAdmin) {
    if (IS_PRODUCTION) {
      // Fail closed: we cannot verify the session, so refuse to serve it.
      console.error('[Auth] supabaseAdmin unavailable in a production environment — refusing request (503).');
      return res.status(503).json({ error: 'Auth unavailable' });
    }
    // Local dev only (no NODE_ENV=production, no RENDER): skip auth check.
    req.userId = null;
    return next();
  }
  const remembered = authCache.get(token);
  if (remembered) {
    req.user = remembered;
    req.userId = remembered.id;
    return next();
  }
  try {
    const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !user) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }
    authCache.set(token, user);
    req.user = user;
    req.userId = user.id;
    next();
  } catch (err) {
    console.error('[Auth] Error verifying token:', err);
    return res.status(401).json({ error: 'Unauthorized' });
  }
}

// ---------------------------------------------------------------------------
// Ownership helper (CAMBIO 2) — verifies that the authenticated user owns the
// given forge project. Today ownership means forge_projects.user_id === userId.
// (Collaborators with an "edit" role will be added here when that feature is
// actually implemented — for now only the owner passes.)
//
// Returns true when the caller may proceed. On any failure it writes the
// appropriate status/body to `res` and returns false, so callers do:
//     if (!(await requireProjectOwnership(req, res, projectId))) return;
// ---------------------------------------------------------------------------
async function requireProjectOwnership(req, res, projectId, adminClient = supabaseAdmin) {
  if (!projectId) {
    res.status(400).json({ error: 'projectId is required' });
    return false;
  }
  if (!adminClient) {
    // No admin client. In production requireAuth already 503'd before we get
    // here; in local dev there is no ownership data to check against.
    if (IS_PRODUCTION) {
      res.status(503).json({ error: 'Auth unavailable' });
      return false;
    }
    return true;
  }
  const { data: project, error } = await adminClient
    .from('forge_projects')
    .select('user_id')
    .eq('id', projectId)
    .single();

  if (error || !project) {
    res.status(404).json({ error: 'Project not found' });
    return false;
  }
  if (project.user_id !== req.userId) {
    res.status(403).json({ error: 'Forbidden' });
    return false;
  }
  return true;
}

// Webhook viejo de Wyrd (/api/credits/webhook) ELIMINADO el 2026-11-02 a pedido de Samuel: iba después de express.json(), así que la
// firma de Stripe nunca verificó y nunca acreditó nada (0 compras en forge_credit_transactions). OJO: los creadores de sesiones de
// pago de paquetes de créditos y del anticipo del 50% de un deal siguen en este archivo y ahora no tienen quién los cierre.
// El webhook vigente es el del CRM: /api/crm/stripe/webhook (server/crmCharges.js).


// ---------------------------------------------------------------------------
// Health / build identity. Registered BEFORE the /api/* auth middleware on
// purpose: this is the only unauthenticated /api route. Read-only, no secrets —
// it exposes the commit Render built from so a local checkout can be compared
// against what is actually serving traffic.
// ---------------------------------------------------------------------------
app.get('/api/health', (req, res) => {
  res.json({ commit: process.env.RENDER_GIT_COMMIT || null });
});

// Buzón de formularios de los sitios publicados (Bloque 3, destino «correo»). PÚBLICO a propósito: lo llama el navegador
// de un visitante desde otro dominio (Vercel), sin sesión; por eso va ANTES de requireAuth y con CORS abierto sin cookies.
// Defensas: campo trampa, tope por sitio y por IP, el destino sólo sale de la base (nunca del cuerpo) y el sitio nunca
// recibe ok si el correo no salió. Llave de Wyrd (RESEND_API_KEY), separada de la del CRM.
const formSiteLimit = createLimiter(FORM_LIMITS.perSiteHour);
const formIpLimit = createLimiter(FORM_LIMITS.perIpHour);
app.options('/api/public/form/:projectId', (req, res) => {
  res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' }).sendStatus(204);
});
app.post('/api/public/form/:projectId', async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  const { projectId } = req.params;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return res.status(400).json({ error: 'Invalid site' });
  const parsed = parseSubmission(req.body);
  if (!parsed.ok) return res.status(400).json({ error: parsed.error });
  if (parsed.trap) return res.json({ ok: true }); // bot: parece éxito, no se envía nada
  if (!supabaseAdmin) return res.status(503).json({ error: 'Form email is not configured' });
  const ip = clientIp(req);
  if (!formSiteLimit(projectId) || !formIpLimit(`${projectId}|${ip}`)) return res.status(429).json({ error: 'Too many submissions. Try again later.' });
  const [{ data: dest, error: destErr }, { data: project }] = await Promise.all([
    supabaseAdmin.from('forge_form_destinations').select('email').eq('project_id', projectId).maybeSingle(),
    supabaseAdmin.from('forge_projects').select('name').eq('id', projectId).maybeSingle(),
  ]);
  if (destErr) { logSitio('[form] destination read error:', destErr.message); return res.status(500).json({ error: 'Could not send' }); }
  // Bloque 4: si el dueño del sitio conectó su Google (y su equipo lo prendió), el correo sale de SU Gmail y la respuesta queda en su hoja.
  const g = await siteGoogleFor(projectId);
  if (g.ok) {
    const mail = buildMail({ siteName: project?.name, fields: parsed.fields });
    const gSent = await sendGmail({ accessToken: g.accessToken, to: formRecipient(dest?.email, g), subject: mail.subject, html: mail.html, replyTo: parsed.replyTo });
    if (gSent) {
      saveRow(g, projectId, 'forms_sheet_id', `Formulario · ${cleanName(project?.name)}`, FORM_HEADERS, formRow(parsed.fields));
      return res.json({ ok: true });
    }
    logSitio(`[form] ${projectId} · Gmail no aceptó el correo, se usa Resend`);
  }
  if (!g.ok) logSitio(`[form] ${projectId} · sin Google utilizable (no hay conexión viva o no dio permiso), se usa Resend`);
  if (!RESEND_API_KEY) return res.status(503).json({ error: 'Form email is not configured' });
  const to = formRecipient(dest?.email, g);   // sin destino guardado, el de la cuenta de Google conectada (aunque su Gmail no haya aceptado el envío)
  if (!to) return res.status(404).json({ error: 'This form has no destination yet' });
  const sent = await sendFormMail({ resendKey: RESEND_API_KEY, to, siteName: project?.name, fields: parsed.fields, replyTo: parsed.replyTo });
  if (!sent) { logSitio(`[form] ${projectId} · Resend no aceptó el correo`); return res.status(502).json({ error: 'Could not send' }); }
  res.json({ ok: true });
});

// Conectores, bloque 4. Cuenta de Google de un sitio = el cliente del grupo al que está ligado el proyecto, con el interruptor del dev prendido.
// El sitio no manda destino ni texto del correo: sólo datos. Sin Google conectado responde 503 y el sitio dice «aún no configurado».
// Quién pone su Google. Con grupo del CRM: los clientes del grupo (interruptor del dev prendido). Brief G: un sitio importado ('static') SIN grupo usa
// el Google de SU dueño en Wyrd (si esa persona puede conectar). Los demás proyectos sin grupo siguen sin Google, como siempre.
async function siteGoogleCandidates(projectId) {
  const { data: link } = await supabaseAdmin.from('crm_project_links').select('group_id').eq('forge_project_id', projectId).maybeSingle();
  let groupId = link?.group_id;
  if (!groupId) groupId = (await supabaseAdmin.from('crm_client_previews').select('group_id').eq('forge_project_id', projectId).maybeSingle()).data?.group_id;
  const list = [];
  if (groupId) {
    const [{ data: flag }, { data: members }] = await Promise.all([
      supabaseAdmin.from('crm_group_connectors').select('google_enabled').eq('group_id', groupId).maybeSingle(),
      supabaseAdmin.from('crm_group_members').select('profile_id').eq('group_id', groupId),
    ]);
    if (flag?.google_enabled && members?.length) {
      const { data: owners } = await supabaseAdmin.from('profiles').select('id, full_name').in('id', members.map((m) => m.profile_id)).eq('role', 'cliente');
      list.push(...(owners ?? []));
    }
    // Un sitio generado con grupo se queda como siempre: solo los clientes del grupo.
  }
  // Brief G: un sitio importado también puede usar el Google de su dueño (después de los clientes del grupo, si los hay y están conectados).
  const { data: p } = await supabaseAdmin.from('forge_projects').select('user_id, kind').eq('id', projectId).maybeSingle();
  if (p?.kind === 'static' && p.user_id && !list.some((o) => o.id === p.user_id) && (await canConnectGoogleNow(p.user_id))) {
    const { data: prof } = await supabaseAdmin.from('profiles').select('id, full_name').eq('id', p.user_id).maybeSingle();
    if (prof) list.push(prof);
  }
  return list;
}
async function siteGoogleFor(projectId) {
  try {
    if (!googleConfigured()) return { ok: false };
    const owners = await siteGoogleCandidates(projectId);
    for (const owner of owners) {
      const { data: conn } = await supabaseAdmin.from('google_connections').select('email, refresh_token_enc, status').eq('user_id', owner.id).maybeSingle();
      if (conn?.status !== 'connected') continue;
      const tok = await accessTokenFor({ clientId: googleClientId(), clientSecret: process.env.GOOGLE_CLIENT_SECRET, refreshToken: decryptAES256(conn.refresh_token_enc) });
      if (tok.ok) return { ok: true, accessToken: tok.accessToken, ownerEmail: conn.email, ownerName: owner.full_name };
      if (tok.revoked) await supabaseAdmin.from('google_connections').update({ status: 'revoked' }).eq('user_id', owner.id);
    }
    return { ok: false };
  } catch (err) {
    logSitio('[site-google] resolve error:', err?.message);
    return { ok: false };
  }
}
// Brief G: estado REAL de los servicios de Google de un sitio, para el editor. Sin pedir token a Google ni devolver nada secreto:
// solo si hay una conexión viva, su correo, el correo de destino de los formularios y qué piezas ya existen.
async function siteServicesState(projectId) {
  const out = { googleOn: false, googleEmail: null, dest: null, sheets: { forms: false, bookings: false }, folder: false };
  const [{ data: dest }, { data: ids }] = await Promise.all([
    supabaseAdmin.from('forge_form_destinations').select('email').eq('project_id', projectId).maybeSingle(),
    supabaseAdmin.from('forge_site_google').select('forms_sheet_id, bookings_sheet_id, folder_id').eq('project_id', projectId).maybeSingle(),
  ]);
  out.dest = dest?.email || null;
  let why = 'no_config';
  if (googleConfigured()) {
    const candidates = await siteGoogleCandidates(projectId);
    why = candidates.length ? 'not_connected' : 'no_candidates';
    for (const owner of candidates) {
      const { data: conn } = await supabaseAdmin.from('google_connections').select('email, status').eq('user_id', owner.id).maybeSingle();
      if (conn?.status === 'connected') { out.googleOn = true; out.googleEmail = conn.email ?? null; why = 'ok'; break; }
    }
  }
  // Conectar Google = destino automático: si no hay correo guardado, se guarda el de la cuenta conectada (nunca pisa uno ya guardado; se puede cambiar en Ajustes → Correo).
  if (out.googleOn && !out.dest && isEmail(out.googleEmail)) {
    const { error } = await supabaseAdmin.from('forge_form_destinations').upsert({ project_id: projectId, email: out.googleEmail, updated_at: new Date().toISOString() }, { onConflict: 'project_id', ignoreDuplicates: true });
    if (error) logSitio('[site-google] no se pudo guardar el destino por defecto:', error.message); else out.dest = out.googleEmail;
  }
  console.log(`[site-google] project=${projectId} google=${out.googleOn ? 1 : 0} why=${why} dest=${out.dest ? 1 : 0}`);
  if (out.googleOn) { out.sheets = { forms: Boolean(ids?.forms_sheet_id), bookings: Boolean(ids?.bookings_sheet_id) }; out.folder = Boolean(ids?.folder_id); }
  return out;
}
// La hoja/carpeta se crea la primera vez; dos envíos a la vez comparten la misma creación (shortcut: un solo servidor; con varios, subir a un candado en la tabla).
const siteGoogleCreating = new Map();
async function siteGoogleId(g, projectId, column, make) {
  const { data: row } = await supabaseAdmin.from('forge_site_google').select(column).eq('project_id', projectId).maybeSingle();
  if (row?.[column]) return row[column];
  const key = `${projectId}|${column}`;
  if (!siteGoogleCreating.has(key)) {
    siteGoogleCreating.set(key, (async () => {
      const id = await make();
      if (id) await supabaseAdmin.from('forge_site_google').upsert({ project_id: projectId, [column]: id }, { onConflict: 'project_id' });
      return id;
    })().finally(() => siteGoogleCreating.delete(key)));
  }
  return siteGoogleCreating.get(key);
}
/** Mejor esfuerzo: si la hoja falla, el correo ya salió y el visitante no se entera. */
function saveRow(g, projectId, column, title, headers, row) {
  siteGoogleId(g, projectId, column, () => createSheet({ accessToken: g.accessToken, title, headers }))
    .then((sheetId) => sheetId && appendRow({ accessToken: g.accessToken, spreadsheetId: sheetId, row }))
    .catch((err) => logSitio('[site-google] sheet error:', err?.message));
}
const siteBookingSite = createLimiter(SITE_LIMITS.bookingSiteHour);
const siteBookingIp = createLimiter(SITE_LIMITS.bookingIpHour);
const siteMailRecipient = createLimiter(SITE_LIMITS.mailPerRecipientHour);
const siteUploadSite = createLimiter(SITE_LIMITS.uploadSiteHour);
const siteUploadIp = createLimiter(SITE_LIMITS.uploadIpHour);
// clientIp: ver server/clientIp.js (TRUSTED_PROXY_HOPS).
const siteAvailSite = createLimiter(SITE_LIMITS.availSiteHour);
const siteAvailIp = createLimiter(SITE_LIMITS.availIpHour);
for (const kind of ['booking', 'upload', 'availability']) {
  app.options(`/api/public/site/:projectId/${kind}`, (req, res) => {
    res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' }).sendStatus(204);
  });
}
// Sólo devuelve ratos ocupados (sin títulos ni asistentes): el sitio los usa para apagar esas horas.
app.post('/api/public/site/:projectId/availability', async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  const { projectId } = req.params;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return res.status(400).json({ error: 'Invalid site' });
  const parsed = parseAvailability(req.body);
  if (!parsed.ok) return res.status(400).json({ error: parsed.error });
  if (!siteAvailSite(projectId) || !siteAvailIp(`${projectId}|${clientIp(req)}`)) return res.status(429).json({ error: 'Too many requests. Try again later.' });
  const g = await siteGoogleFor(projectId);
  if (!g.ok) return res.status(503).json({ error: 'Scheduling is not set up yet', code: 'NOT_CONFIGURED' });
  const busy = await busyBlocks({ accessToken: g.accessToken, fromIso: parsed.fromIso, toIso: parsed.toIso });
  if (!busy) return res.status(502).json({ error: 'Could not read the calendar' });
  res.json({ busy });
});
app.post('/api/public/site/:projectId/booking', async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  const { projectId } = req.params;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return res.status(400).json({ error: 'Invalid site' });
  const parsed = parseBooking(req.body);
  if (!parsed.ok) return res.status(400).json({ error: parsed.error });
  if (parsed.trap) return res.json({ ok: true });
  if (!siteBookingSite(projectId) || !siteBookingIp(`${projectId}|${clientIp(req)}`) || !siteMailRecipient(`${projectId}|${parsed.email.toLowerCase()}`)) return res.status(429).json({ error: 'Too many requests. Try again later.' });
  const g = await siteGoogleFor(projectId);
  if (!g.ok) return res.status(503).json({ error: 'Scheduling is not set up yet', code: 'NOT_CONFIGURED' });
  const { data: project } = await supabaseAdmin.from('forge_projects').select('name').eq('id', projectId).maybeSingle();
  // shortcut: revisar y crear no son atómicos; dos visitantes en el mismo segundo podrían chocar. Subir a un candado si pasa.
  const busy = await busyBlocks({ accessToken: g.accessToken, fromIso: parsed.startIso, toIso: new Date(Date.parse(parsed.startIso) + parsed.durationMin * 60000).toISOString() });
  if (!busy) return res.status(502).json({ error: 'Could not check the calendar' });
  if (slotConflicts(busy, parsed.startIso, parsed.durationMin)) return res.status(409).json({ error: 'That time is no longer available', code: 'SLOT_BUSY' });
  const event = await createMeetEvent({ accessToken: g.accessToken, id: crypto.randomUUID().replace(/-/g, ''), summary: `Llamada: ${parsed.name}`, description: parsed.topic || 'Agendada desde tu sitio.', startIso: parsed.startIso, durationMin: parsed.durationMin, attendeeEmail: parsed.email });
  if (!event.ok) return res.status(502).json({ error: 'Could not schedule' });
  const mail = visitorBookingMail({ siteName: project?.name, ownerName: g.ownerName, name: parsed.name, startIso: parsed.startIso, durationMin: parsed.durationMin, meetUrl: event.meetUrl });
  const mailSent = await sendGmail({ accessToken: g.accessToken, to: parsed.email, subject: mail.subject, html: mail.html });
  saveRow(g, projectId, 'bookings_sheet_id', `Llamadas · ${cleanName(project?.name)}`, BOOKING_HEADERS, bookingRow({ ...parsed, meetUrl: event.meetUrl }));
  res.json({ ok: true, meetUrl: event.meetUrl, mailSent });
});
app.post('/api/public/site/:projectId/upload', async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  const { projectId } = req.params;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return res.status(400).json({ error: 'Invalid site' });
  if (typeof req.body?.website === 'string' && req.body.website.trim()) return res.json({ ok: true });
  const parsed = parseUpload(req.body);
  if (!parsed.ok) return res.status(400).json({ error: parsed.error });
  if (!siteUploadSite(projectId) || !siteUploadIp(`${projectId}|${clientIp(req)}`)) return res.status(429).json({ error: 'Too many uploads. Try again later.' });
  const g = await siteGoogleFor(projectId);
  if (!g.ok) return res.status(503).json({ error: 'Uploads are not set up yet', code: 'NOT_CONFIGURED' });
  const { data: project } = await supabaseAdmin.from('forge_projects').select('name').eq('id', projectId).maybeSingle();
  const folderId = await siteGoogleId(g, projectId, 'folder_id', () => createFolder({ accessToken: g.accessToken, name: `Archivos · ${cleanName(project?.name)}` }));
  if (!folderId) return res.status(502).json({ error: 'Could not save' });
  const ok = await uploadFile({ accessToken: g.accessToken, folderId, name: `archivo-${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}.${parsed.ext}`, mime: parsed.mime, bytes: parsed.bytes });
  if (!ok) return res.status(502).json({ error: 'Could not save' });
  res.json({ ok: true });
});
// IA para sitios (IA-1): APAGADA salvo SITE_AI_ENABLED=1 Y SITE_AI_ANTHROPIC_KEY (llave propia; nunca la del constructor). Va antes de requireAuth.
const siteAiDeps = {
  repo: () => supabaseSiteAiRepo(supabaseAdmin),
  flag: () => process.env.SITE_AI_ENABLED === '1',
  apiKey: () => process.env.SITE_AI_ANTHROPIC_KEY,
  limits: () => ({ dailyCalls: Number(process.env.SITE_AI_DAILY_CALLS) || 300, globalDailyCalls: Number(process.env.SITE_AI_GLOBAL_DAILY_CALLS) || 3000, dailyInputTokens: Number(process.env.SITE_AI_DAILY_INPUT_TOKENS) || 1500000 }),
};
// IA-3: dirección y llave PÚBLICA (anon) de la base del sitio. Nunca se lee ni se usa aquí la llave de servicio.
const siteAiPublicDb = async (projectId) => {
  if (!supabaseAdmin) return null;
  const { data } = await supabaseAdmin.from('forge_projects').select('supabase_project_url, supabase_anon_key').eq('id', projectId).maybeSingle();
  return data?.supabase_project_url && data?.supabase_anon_key ? { url: String(data.supabase_project_url).replace(/\/+$/, ''), anonKey: data.supabase_anon_key } : null;
};
// IA-3: esquema real del sitio + si tiene cuentas, para validar al guardar una función. null = base no lista.
const siteAiDbContext = async (projectId) => {
  if (!supabaseAdmin || !(await siteAiPublicDb(projectId))) return null;
  const schema = await readSiteDbSchema(projectId);
  const ref = await projectRefOf(projectId);
  const accountsOn = Boolean(ref && SUPABASE_MANAGEMENT_TOKEN && (await readAccountsState(ref, SUPABASE_MANAGEMENT_TOKEN)).enabled);
  return { schema, accountsOn, rolesOn: Boolean(schema.rolesOn) };
};
registerSiteAiPublic(app, { ...siteAiDeps, callModel: anthropicSiteModel(), clientIp, siteDb: siteAiPublicDb });

// Conectores de Google (bloque 1). El regreso de Google NO trae sesión: va antes de requireAuth y la identidad sale del `state` firmado.
// Misma llave del login (VITE_GOOGLE_CLIENT_ID) + GOOGLE_CLIENT_SECRET. Hoy sólo admins conectan; el permiso se guarda cifrado.
const googleClientId = () => process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID;
const googleConfigured = () => !!(googleClientId() && process.env.GOOGLE_CLIENT_SECRET && supabaseAdmin);
const googleRedirectUri = () => `${APP_URL.replace(/\/+$/, '')}/api/google/callback`;
async function callerIsAdmin(userId) {
  const { data } = await supabaseAdmin.from('profiles').select('role').eq('id', userId).maybeSingle();
  return isPlatformAdmin(data);
}
// ¿Puede esta persona conectar su Google? Admin siempre; el cliente sólo si el dev prendió el interruptor en alguno de sus proyectos (server/googleAccess.js).
async function canConnectGoogleNow(userId) {
  const { data: p } = await supabaseAdmin.from('profiles').select('role').eq('id', userId).maybeSingle();
  if (p?.role !== 'cliente') return canConnectGoogle({ role: p?.role, enabledGroupCount: 0 });
  const { data: mem } = await supabaseAdmin.from('crm_group_members').select('group_id').eq('profile_id', userId);
  const ids = (mem ?? []).map((m) => m.group_id);
  if (!ids.length) return false;
  const { count } = await supabaseAdmin.from('crm_group_connectors').select('group_id', { count: 'exact', head: true }).in('group_id', ids).eq('google_enabled', true);
  return canConnectGoogle({ role: 'cliente', enabledGroupCount: count ?? 0 });
}
app.get('/api/google/callback', async (req, res) => {
  const state = verifyState(ENCRYPTION_SECRET, req.query.state);
  const back = (result) => res.redirect(returnUrl(APP_URL, state?.returnTo, result));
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

// D3b: Entrar con Google en sitios importados, vía el cliente de Google de Wyrd. Públicas (sin sesión, sin cookies), antes de requireAuth.
// La llave de servicio del sitio se descifra aquí dentro y no sale en ninguna respuesta. Orígenes válidos: SOLO la dirección publicada del proyecto.
async function siteAuthTarget(projectId) {
  if (!supabaseAdmin) return null;
  const { data } = await supabaseAdmin.from('forge_projects').select('kind, supabase_project_ref, supabase_project_url, supabase_service_role_key_enc').eq('id', projectId).maybeSingle();
  if (data?.kind !== 'static' || !data?.supabase_project_ref || !data?.supabase_project_url || !data?.supabase_service_role_key_enc) return null;
  return { ref: data.supabase_project_ref, url: data.supabase_project_url, serviceKey: decryptAES256(data.supabase_service_role_key_enc) };
}
// Orígenes publicados de un sitio importado (los únicos que pueden usar Entrar con Google y a los que se vuelve).
async function siteOriginsOf(projectId) {
  if (!supabaseAdmin) return [];
  const { data } = await supabaseAdmin.from('forge_projects').select('kind, deployment_url').eq('id', projectId).maybeSingle();
  if (data?.kind !== 'static' || !data?.deployment_url) return [];
  const url = await siteUrlFor(projectId, data.deployment_url);
  try { return [new URL(/^https?:\/\//.test(url) ? url : `https://${url}`).origin]; } catch { return []; }
}

// Dominio propio conectado y activo del proyecto (el primero), o null si el sitio solo tiene la dirección de Vercel.
async function siteCustomDomainOf(projectId) {
  if (!supabaseAdmin) return null;
  try {
    const { data } = await supabaseAdmin.from('forge_domains').select('domain').eq('project_id', projectId).eq('status', 'active').order('created_at', { ascending: true }).limit(1);
    const first = data?.[0]?.domain;
    return first ? String(first).replace(/^www\./, '') : null;
  } catch { return null; }
}

// Cierra todas las sesiones de un usuario del sitio (la API de administración no tiene «cerrar sesiones por usuario»): borra sus filas de auth.sessions, y sus refresh tokens se van en cascada.
async function endSiteSessions(projectId, userId) {
  const t = await siteAuthTarget(projectId);
  if (!t || !SUPABASE_MANAGEMENT_TOKEN || !/^[0-9a-f-]{36}$/i.test(userId)) throw new Error('no se pueden cerrar las sesiones');
  const r = await fetch(`https://api.supabase.com/v1/projects/${t.ref}/database/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${SUPABASE_MANAGEMENT_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: `delete from auth.sessions where user_id = '${userId}'` }),
  });
  if (!r.ok) throw new Error(`cerrar sesiones ${r.status}`);
}

registerStaticGoogle(app, {
  clientId: googleClientId,
  clientSecret: () => process.env.GOOGLE_CLIENT_SECRET,
  appUrl: () => APP_URL,
  origins: siteOriginsOf,
  target: siteAuthTarget,
  endSessions: endSiteSessions,
  ownOn: async (projectId) => {
    const t = await siteAuthTarget(projectId);
    return Boolean(t && SUPABASE_MANAGEMENT_TOKEN && (await readOwnGoogle(t.ref, SUPABASE_MANAGEMENT_TOKEN)).enabled);
  },
  accountsOn: async (projectId) => {
    const t = await siteAuthTarget(projectId);
    return Boolean(t && SUPABASE_MANAGEMENT_TOKEN && (await readAccountsState(t.ref, SUPABASE_MANAGEMENT_TOKEN)).enabled);
  },
  signupOpen: async (projectId) => {
    const t = await siteAuthTarget(projectId);
    return Boolean(t && SUPABASE_MANAGEMENT_TOKEN && (await readAccountsState(t.ref, SUPABASE_MANAGEMENT_TOKEN)).signupOpen);
  },
});

// Archivos del CRM (comprobantes, transcripts, archivos del cliente, chat, imágenes de contenido) desde nuestro dominio. Ver server/fileProxy.js.
// Va ANTES de requireAuth a propósito: un <img> o una pestaña nueva no mandan cabecera Bearer. La autorización es el token firmado de Supabase
// del enlace (vence en minutos; sólo lo emite Supabase a quien las reglas de la base dejan leer el archivo). Antes iba después y todo daba 401.
app.get('/api/file/:bucket/*', fileProxy({ supabaseUrl: SUPABASE_URL }));

// Apply auth middleware to all /api/* routes
app.use("/api/", requireAuth);

// «Ver como» (puerta temporal para los checks del CRM; apagada salvo IMPERSONATION_ENABLED=1 + IMPERSONATION_EMAILS). Ver server/impersonate.js.
const imp = impersonation({ db: supabaseAdmin, enabled: process.env.IMPERSONATION_ENABLED === '1', allowedRaw: process.env.IMPERSONATION_EMAILS, writeAudit });
app.get('/api/impersonate/options', imp.options);
app.post('/api/impersonate', imp.start);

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
// Solicitar junta (Conectores, bloque 2). Todo pasa por aquí: la tabla no tiene políticas para el navegador. Reglas en server/crmMeetings.js.
const MEETING_ID = /^[0-9a-f-]{36}$/i;
const meetingView = (m, who) => ({ id: m.id, topic: m.topic, proposed_at: m.proposed_at, duration_min: m.duration_min, status: m.status === 'confirming' ? 'pending' : m.status, meet_url: m.meet_url, mail_sent: m.mail_sent, created_at: m.created_at, requester: who ?? null });
app.get('/api/crm/meetings', async (req, res) => {
  if (!supabaseAdmin) return res.status(503).json({ error: 'Auth unavailable' });
  try {
    const admin = await callerIsAdmin(req.userId);
    let q = supabaseAdmin.from('crm_meetings').select('*').order('proposed_at', { ascending: true }).limit(200);
    if (!admin) q = q.eq('requested_by', req.userId);
    const { data: rows, error } = await q;
    if (error) throw error;
    const ids = [...new Set(rows.map((m) => m.requested_by))];
    const { data: people } = ids.length ? await supabaseAdmin.from('profiles').select('id, full_name, email').in('id', ids) : { data: [] };
    const byId = new Map((people ?? []).map((p) => [p.id, { name: p.full_name || p.email, email: p.email }]));
    res.json({ admin, meetings: rows.map((m) => meetingView(m, admin ? byId.get(m.requested_by) : null)) });
  } catch (err) {
    logCrm('[meetings] list error:', err?.message);
    res.status(500).json({ error: 'No se pudieron cargar las juntas' });
  }
});
app.post('/api/crm/meetings', async (req, res) => {
  if (!supabaseAdmin) return res.status(503).json({ error: 'Auth unavailable' });
  const plan = validateMeetingRequest(req.body);
  if (!plan.ok) return res.status(400).json({ error: plan.error });
  try {
    const { data: me } = await supabaseAdmin.from('profiles').select('role, full_name, email').eq('id', req.userId).maybeSingle();
    if (!me?.role) return res.status(403).json({ error: 'Forbidden' });
    // Tope: nadie acumula más de 10 peticiones abiertas (evita llenar la bandeja de los admins).
    const { count } = await supabaseAdmin.from('crm_meetings').select('id', { count: 'exact', head: true }).eq('requested_by', req.userId).in('status', ['pending', 'confirming']);
    if ((count ?? 0) >= 10) return res.status(429).json({ error: 'Ya tienes 10 juntas pendientes. Espera a que las confirmen.' });
    const { data: row, error } = await supabaseAdmin.from('crm_meetings').insert({ requested_by: req.userId, topic: plan.topic, proposed_at: plan.proposedAt, duration_min: plan.durationMin }).select('*').single();
    if (error) throw error;
    // Aviso a los admins (campana) y, si hay llave de correo del CRM, por correo. Si el aviso falla, la petición queda guardada igual.
    const { data: admins } = await supabaseAdmin.from('profiles').select('id, email').eq('role', 'admin');
    const name = me.full_name || me.email;
    if (admins?.length) {
      const { error: nErr } = await supabaseAdmin.from('notifications').insert(admins.map((a) => ({ user_id: a.id, type: 'meeting_request', title: 'Nueva petición de junta', body: `${name}: ${plan.topic}`, payload: { meeting_id: row.id }, read: false })));
      if (nErr) logCrm('[meetings] notify error:', nErr.message);
      const resendKey = process.env.CRM_RESEND_API_KEY;
      if (resendKey) {
        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: process.env.CRM_MAIL_FROM || 'Nebu Studio <noreply@nebustudio.com>', to: admins.map((a) => a.email).filter(Boolean), subject: `Petición de junta: ${plan.topic}`, text: `${name} pidió una junta (${plan.topic}) para ${plan.proposedAt}. Confírmala en ${APP_URL.replace(/\/+$/, '')}/meetings` }),
        }).catch(() => null);
      }
    }
    res.json({ ok: true, meeting: meetingView(row) });
  } catch (err) {
    logCrm('[meetings] create error:', err?.message);
    res.status(500).json({ error: 'No se pudo guardar la petición' });
  }
});
app.post('/api/crm/meetings/:id/cancel', async (req, res) => {
  if (!supabaseAdmin) return res.status(503).json({ error: 'Auth unavailable' });
  if (!MEETING_ID.test(req.params.id)) return res.status(400).json({ error: 'Junta inválida' });
  try {
    const admin = await callerIsAdmin(req.userId);
    let q = supabaseAdmin.from('crm_meetings').update({ status: 'cancelled' }).eq('id', req.params.id).eq('status', 'pending');
    if (!admin) q = q.eq('requested_by', req.userId);
    const { data, error } = await q.select('id');
    if (error) throw error;
    if (!data?.length) return res.status(409).json({ error: 'Esa junta ya no se puede cancelar' });
    res.json({ ok: true });
  } catch (err) {
    logCrm('[meetings] cancel error:', err?.message);
    res.status(500).json({ error: 'No se pudo cancelar' });
  }
});
app.post('/api/crm/meetings/:id/confirm', async (req, res) => {
  if (!googleConfigured()) return res.status(503).json({ error: 'Google no está configurado', code: 'GOOGLE_NOT_CONFIGURED' });
  if (!MEETING_ID.test(req.params.id)) return res.status(400).json({ error: 'Junta inválida' });
  if (!(await requirePlatformAdmin(req, res))) return;
  const id = req.params.id;
  try {
    const { data: meeting } = await supabaseAdmin.from('crm_meetings').select('*').eq('id', id).maybeSingle();
    const plan = planConfirm(meeting);
    if (!plan.ok) return res.status(plan.status).json({ error: plan.error });
    const { data: conn } = await supabaseAdmin.from('google_connections').select('refresh_token_enc, status').eq('user_id', req.userId).maybeSingle();
    if (!conn || conn.status !== 'connected') return res.status(409).json({ error: 'Conecta tu Google primero (Ajustes > Conectores en el studio).', code: 'GOOGLE_NOT_CONNECTED' });
    // Se reserva la junta ANTES de hablar con Google: un segundo clic (u otro admin) no puede crear un segundo evento.
    const { data: claimed, error: claimErr } = await supabaseAdmin.from('crm_meetings').update({ status: 'confirming', confirmed_by: req.userId }).eq('id', id).eq('status', 'pending').select('id');
    if (claimErr) throw claimErr;
    if (!claimed?.length) return res.status(409).json({ error: 'Esa junta ya no está pendiente' });
    const release = (extra = {}) => supabaseAdmin.from('crm_meetings').update({ status: 'pending', confirmed_by: null, ...extra }).eq('id', id);
    const tok = await accessTokenFor({ clientId: googleClientId(), clientSecret: process.env.GOOGLE_CLIENT_SECRET, refreshToken: decryptAES256(conn.refresh_token_enc) });
    if (!tok.ok) {
      await release();
      if (tok.revoked) await supabaseAdmin.from('google_connections').update({ status: 'revoked' }).eq('user_id', req.userId);
      return res.status(409).json({ error: tok.revoked ? 'Google ya no te da acceso. Conéctalo de nuevo en Ajustes > Conectores.' : 'No se pudo hablar con Google. Intenta de nuevo.', code: tok.revoked ? 'GOOGLE_REVOKED' : 'GOOGLE_UNAVAILABLE' });
    }
    const [{ data: requester }, { data: confirmer }] = await Promise.all([
      supabaseAdmin.from('profiles').select('full_name, email').eq('id', meeting.requested_by).maybeSingle(),
      supabaseAdmin.from('profiles').select('full_name, email').eq('id', req.userId).maybeSingle(),
    ]);
    // El admin no puede confirmar encima de algo que ya tiene en su calendario; si no se pudo leer, tampoco se confirma a ciegas.
    const busy = await busyBlocks({ accessToken: tok.accessToken, fromIso: meeting.proposed_at, toIso: new Date(Date.parse(meeting.proposed_at) + meeting.duration_min * 60000).toISOString() });
    if (!busy || slotConflicts(busy, meeting.proposed_at, meeting.duration_min)) {
      await release();
      return res.status(409).json(busy
        ? { error: 'Ya tienes algo en tu calendario a esa hora. Cancela esta petición y pide otro horario.', code: 'CALENDAR_BUSY' }
        : { error: 'No se pudo revisar tu calendario. Intenta de nuevo.', code: 'GOOGLE_UNAVAILABLE' });
    }
    const event = await createMeetEvent({ accessToken: tok.accessToken, id, summary: `Junta: ${meeting.topic}`, description: `Pedida por ${requester?.full_name || requester?.email || 'un usuario'} en Nebu Studio.`, startIso: meeting.proposed_at, durationMin: meeting.duration_min, attendeeEmail: requester?.email });
    if (!event.ok) {
      await release();
      return res.status(502).json({ error: 'Google no pudo crear la junta. Sigue pendiente; intenta de nuevo.', code: 'GOOGLE_EVENT_FAILED' });
    }
    // El evento ya existe: se anota YA (así el «liberar» de más abajo jamás suelta una junta con evento) y nada vuelve a «pendiente».
    await supabaseAdmin.from('crm_meetings').update({ meet_url: event.meetUrl, calendar_event_id: event.eventId }).eq('id', id);
    let mailSent = false;
    if (requester?.email) {
      const mail = confirmationEmail({ name: requester.full_name, topic: meeting.topic, proposedAt: meeting.proposed_at, durationMin: meeting.duration_min, meetUrl: event.meetUrl, confirmerName: confirmer?.full_name });
      mailSent = await sendGmail({ accessToken: tok.accessToken, to: requester.email, subject: mail.subject, html: mail.html });
      if (!mailSent) logCrm('[meetings] Gmail no envió la confirmación');
    }
    // Si quien la pidió conectó SU Google, la junta también aparece en su calendario (con el mismo enlace de Meet). Si falla, la junta sigue confirmada.
    let clientCalendar = false;
    if (meeting.requested_by !== req.userId) {
      const { data: rc } = await supabaseAdmin.from('google_connections').select('refresh_token_enc, status').eq('user_id', meeting.requested_by).maybeSingle();
      if (rc?.status === 'connected') {
        const ct = await accessTokenFor({ clientId: googleClientId(), clientSecret: process.env.GOOGLE_CLIENT_SECRET, refreshToken: decryptAES256(rc.refresh_token_enc) });
        if (ct.ok) clientCalendar = (await createPlainEvent({ accessToken: ct.accessToken, summary: `Junta: ${meeting.topic}`, description: `Videollamada: ${event.meetUrl}`, location: event.meetUrl, startIso: meeting.proposed_at, durationMin: meeting.duration_min })).ok;
        else if (ct.revoked) await supabaseAdmin.from('google_connections').update({ status: 'revoked' }).eq('user_id', meeting.requested_by);
      }
    }
    const { error: saveErr } = await supabaseAdmin.from('crm_meetings').update({ status: 'confirmed', meet_url: event.meetUrl, calendar_event_id: event.eventId, mail_sent: mailSent, confirmed_at: new Date().toISOString() }).eq('id', id);
    if (saveErr) logCrm('[meetings] el evento existe pero no se pudo guardar:', saveErr.message, event.eventId);
    await supabaseAdmin.from('notifications').insert({ user_id: meeting.requested_by, type: 'meeting_confirmed', title: 'Tu junta fue confirmada', body: meeting.topic, payload: { meeting_id: id }, read: false });
    res.json({ ok: true, meetUrl: event.meetUrl, mailSent, clientCalendar });
  } catch (err) {
    logCrm('[meetings] confirm error:', err?.message);
    // Si algo inesperado dejó la junta en «confirming» sin evento, se libera para poder reintentar.
    await supabaseAdmin.from('crm_meetings').update({ status: 'pending', confirmed_by: null }).eq('id', id).eq('status', 'confirming').is('calendar_event_id', null);
    res.status(500).json({ error: 'No se pudo confirmar la junta' });
  }
});
// Interruptor «el cliente puede conectar su Google» por proyecto (Conectores, bloque 3). Lo lee quien está en el grupo (o el admin); lo mueve el admin o un dev del grupo.
async function groupAccess(userId, groupId) {
  const [{ data: p }, { data: m }] = await Promise.all([
    supabaseAdmin.from('profiles').select('role').eq('id', userId).maybeSingle(),
    supabaseAdmin.from('crm_group_members').select('group_id').eq('group_id', groupId).eq('profile_id', userId).maybeSingle(),
  ]);
  return { role: p?.role ?? null, isMember: !!m };
}
app.get('/api/crm/connectors/:groupId', async (req, res) => {
  if (!supabaseAdmin) return res.status(503).json({ error: 'Auth unavailable' });
  if (!MEETING_ID.test(req.params.groupId)) return res.status(400).json({ error: 'Proyecto inválido' });
  try {
    const { role, isMember } = await groupAccess(req.userId, req.params.groupId);
    if (role !== 'admin' && !isMember) return res.status(403).json({ error: 'Forbidden' });
    const { data } = await supabaseAdmin.from('crm_group_connectors').select('google_enabled').eq('group_id', req.params.groupId).maybeSingle();
    res.json({ googleEnabled: !!data?.google_enabled, canToggle: canToggleGoogle({ role, isMember }) });
  } catch (err) {
    logCrm('[connectors] read error:', err?.message);
    res.status(500).json({ error: 'No se pudo leer' });
  }
});
app.post('/api/crm/connectors/:groupId', async (req, res) => {
  if (!supabaseAdmin) return res.status(503).json({ error: 'Auth unavailable' });
  if (!MEETING_ID.test(req.params.groupId) || typeof req.body?.googleEnabled !== 'boolean') return res.status(400).json({ error: 'Datos inválidos' });
  try {
    const { role, isMember } = await groupAccess(req.userId, req.params.groupId);
    if (!canToggleGoogle({ role, isMember })) return res.status(403).json({ error: 'Forbidden' });
    const { data: before } = await supabaseAdmin.from('crm_group_connectors').select('google_enabled').eq('group_id', req.params.groupId).maybeSingle();
    const { error } = await supabaseAdmin.from('crm_group_connectors').upsert({ group_id: req.params.groupId, google_enabled: req.body.googleEnabled, updated_by: req.userId, updated_at: new Date().toISOString() }, { onConflict: 'group_id' });
    if (error) throw error;
    // Al prenderlo por primera vez, el cliente del proyecto recibe el aviso. Si el aviso falla, el interruptor ya quedó.
    if (req.body.googleEnabled && !before?.google_enabled) {
      const { data: mem } = await supabaseAdmin.from('crm_group_members').select('profile_id').eq('group_id', req.params.groupId);
      const ids = (mem ?? []).map((x) => x.profile_id);
      const { data: clients } = ids.length ? await supabaseAdmin.from('profiles').select('id').in('id', ids).eq('role', 'cliente') : { data: [] };
      if (clients?.length) await supabaseAdmin.from('notifications').insert(clients.map((c) => ({ user_id: c.id, type: 'google_enabled', title: 'Ya puedes conectar tu Google', body: 'Entra a Mi proyecto y conéctalo para ver tus juntas en tu calendario.', payload: { open: '/portal' }, read: false })));
    }
    res.json({ ok: true, googleEnabled: req.body.googleEnabled });
  } catch (err) {
    logCrm('[connectors] toggle error:', err?.message);
    res.status(500).json({ error: 'No se pudo guardar' });
  }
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

// A dónde llega el formulario del sitio (Bloque 3): lo lee y lo cambia el dueño del proyecto; el cambio vale al instante, sin republicar.
app.get('/api/projects/:projectId/form-destination', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Not configured' });
  const { data, error } = await supabaseAdmin.from('forge_form_destinations').select('email').eq('project_id', projectId).maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not read' });
  // Brief G: si no hay destino guardado y el sitio tiene Google conectado, llega al correo de esa cuenta: se muestra como valor por defecto.
  const g = await siteServicesState(projectId).catch(() => null);
  res.json({ email: data?.email ?? '', googleEmail: g?.googleOn ? g.googleEmail : null });
});
app.put('/api/projects/:projectId/form-destination', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Not configured' });
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  if (!isEmail(email)) return res.status(400).json({ error: 'Invalid email' });
  const { error } = await supabaseAdmin.from('forge_form_destinations').upsert({ project_id: projectId, email, updated_at: new Date().toISOString() });
  if (error) { logSitio('[form] destination save error:', error.message); return res.status(500).json({ error: 'Could not save' }); }
  res.json({ ok: true });
});

// ¿Responde la IA? (2026-10-16) — lo consulta el cortacircuito de los reintentos
// (src/services/forgeRetry.ts) durante una pausa. Con sesión (va después de
// requireAuth) y una sola comprobación compartida por todos cada 5 s. El costo
// (1 token) es de la plataforma: no lleva intent, no se le cobra al usuario.
const aiHealth = createAiHealth({
  probe: anthropicProbe({ apiKey: ANTHROPIC_API_KEY, model: 'claude-sonnet-4-6' }),
});
app.get('/api/health/ai', async (req, res) => {
  if (!ANTHROPIC_API_KEY) return res.status(503).json({ ok: false, origin: 'ai', status: 0 });
  const result = await aiHealth.check();
  if (!result.cached) console.log(`[health/ai] la IA ${result.ok ? 'responde' : 'NO responde'} (status ${result.status})`);
  res.status(result.ok ? 200 : 503).json({ ok: result.ok, origin: 'ai', status: result.status });
});

// ---------------------------------------------------------------------------
// Aprobación de roles de la plataforma (bucket 5, 2026-09-29). `role` y
// `role_approved` de `profiles` ya no se pueden escribir desde el navegador
// (candado en la base: protect_profile_privileges); el admin aprueba por aquí,
// con la llave de servidor. La regla vive en server/roleDecision.js.
// ---------------------------------------------------------------------------

/** Cierra la request si quien llama no es admin. Devuelve true si puede seguir. */
async function requirePlatformAdmin(req, res) {
  if (!supabaseAdmin) {
    res.status(503).json({ error: 'Auth unavailable' });
    return false;
  }
  const { data: caller, error } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', req.userId)
    .maybeSingle();
  if (error) {
    logCrm('[admin] caller profile error:', error);
    res.status(500).json({ error: 'Could not verify caller' });
    return false;
  }
  if (!isPlatformAdmin(caller)) {
    res.status(403).json({ error: 'Forbidden' });
    return false;
  }
  return true;
}

app.get('/api/admin/pending-users', async (req, res) => {
  if (!(await requirePlatformAdmin(req, res))) return;
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name, email, pending_role, avatar_url')
    .not('pending_role', 'is', null)
    .is('role', null)
    .eq('role_approved', false);
  if (error) {
    logCrm('[admin] pending-users error:', error);
    return res.status(500).json({ error: 'Could not load pending users' });
  }
  res.json({ users: data ?? [] });
});

app.post('/api/admin/users/:userId/role-decision', async (req, res) => {
  if (!(await requirePlatformAdmin(req, res))) return;
  const { userId } = req.params;
  const { data: target, error: readError } = await supabaseAdmin
    .from('profiles')
    .select('id, email, role, pending_role, role_approved')
    .eq('id', userId)
    .maybeSingle();
  if (readError) {
    logCrm('[admin] role-decision read error:', readError);
    return res.status(500).json({ error: 'Could not load user' });
  }
  const plan = planRoleDecision(target, req.body?.decision);
  if (!plan.ok) return res.status(plan.status).json({ error: plan.error });

  const { error: writeError } = await supabaseAdmin
    .from('profiles')
    .update(plan.update)
    .eq('id', userId);
  if (writeError) {
    logCrm('[admin] role-decision write error:', writeError);
    return res.status(500).json({ error: 'Could not save decision' });
  }
  // El aviso al usuario no bloquea la decisión ya escrita.
  const { error: notifyError } = await supabaseAdmin
    .from('notifications')
    .insert({ user_id: userId, ...plan.notification, read: false });
  if (notifyError) logCrm('[admin] role-decision notification error:', notifyError);
  await writeAudit(supabaseAdmin, roleEntry({ actorId: req.userId, userId, action: req.body?.decision === 'approve' ? 'role_approved' : 'role_rejected',
    before: null, after: plan.update.role ?? null, extra: { old: { pending_role: target.pending_role } } }));

  res.json({ ok: true, role: plan.update.role ?? null });
});

// CRM 2c-1: el equipo (sin clientes) y la pantalla «Roles». Un admin sólo lee su propia fila de profiles, así que la lista
// sale del servidor. Quién puede dar qué rol vive en server/roleGrant.js.
app.get('/api/admin/team', async (req, res) => {
  if (!(await requirePlatformAdmin(req, res))) return;
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name, email, role, pending_role, last_seen, avatar_url')
    .or('role.is.null,role.neq.cliente')
    .order('created_at', { ascending: true });
  if (error) {
    logCrm('[admin] team error:', error);
    return res.status(500).json({ error: 'Could not load team' });
  }
  res.json({ users: data ?? [] });
});

// B4: errores del navegador (window.onerror / unhandledrejection). Con sesión; 20 por persona por hora; cuerpo de 2 KB (server/bodyLimits.js).
const clientErrorLimit = createLimiter(20);
app.post('/api/client-error', async (req, res) => {
  const { message, route } = req.body ?? {};
  if (typeof message !== 'string' || !message.trim()) return res.status(400).json({ error: 'message required' });
  if (!clientErrorLimit(req.userId)) return res.status(429).json({ error: 'Too many reports' });
  await reportError('navegador', scrub(message), { route: typeof route === 'string' ? normalizeRoute(route) : '', userId: req.userId });
  res.json({ ok: true });
});

// B4: pantalla «Errores» (sólo admin de plataforma). Últimos 7 días agrupados por área + ruta + mensaje.
app.get('/api/admin/errors', async (req, res) => {
  if (!(await requirePlatformAdmin(req, res))) return;
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const { data, error } = await supabaseAdmin.from('app_error_log').select('id, first_at, last_at, count, area, route, status, message, user_id, resolved_at').gte('last_at', since).order('last_at', { ascending: false }).limit(1000);
  if (error) { console.error('[errors] read:', error.message); return res.status(500).json({ error: 'Could not load errors' }); }
  const ids = [...new Set((data ?? []).map((r) => r.user_id).filter(Boolean))];
  const { data: people } = ids.length ? await supabaseAdmin.from('profiles').select('id, full_name, email').in('id', ids) : { data: [] };
  const who = new Map((people ?? []).map((p) => [p.id, p.full_name || p.email || 'Persona']));
  const groups = new Map();
  for (const r of data ?? []) {
    const key = [r.area, r.route, r.message].join('|');
    const g = groups.get(key) ?? { ids: [], area: r.area, route: r.route, status: r.status, message: r.message, count: 0, first_at: r.first_at, last_at: r.last_at, users: [], resolved: true };
    g.ids.push(r.id); g.count += r.count;
    if (r.first_at < g.first_at) g.first_at = r.first_at;
    if (r.last_at > g.last_at) g.last_at = r.last_at;
    if (r.user_id && who.has(r.user_id) && !g.users.includes(who.get(r.user_id))) g.users.push(who.get(r.user_id));
    if (!r.resolved_at) g.resolved = false;
    groups.set(key, g);
  }
  res.json({ groups: [...groups.values()].sort((a, b) => (a.resolved - b.resolved) || (b.last_at > a.last_at ? 1 : -1)) });
});

app.post('/api/admin/errors/resolve', async (req, res) => {
  if (!(await requirePlatformAdmin(req, res))) return;
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x) => typeof x === 'string').slice(0, 200) : [];
  if (!ids.length) return res.status(400).json({ error: 'ids required' });
  const { error } = await supabaseAdmin.from('app_error_log').update({ resolved_at: new Date().toISOString(), resolved_by: req.userId }).in('id', ids);
  if (error) { console.error('[errors] resolve:', error.message); return res.status(500).json({ error: 'Could not save' }); }
  res.json({ ok: true });
});

// B4: ruta de prueba, sólo admin: lanza un error a propósito para ver que llega a la pantalla (?m=texto lo pone en el mensaje).
app.get('/api/admin/error-test', async (req, res, next) => {
  if (!(await requirePlatformAdmin(req, res))) return;
  next(new Error(String(req.query.m ?? 'Prueba de error B4').slice(0, 300)));
});

// Para medir TRUSTED_PROXY_HOPS en vivo: la cabecera cruda y la IP que sale con la configuración actual.
app.get('/api/admin/whoami-ip', async (req, res) => {
  if (!(await requirePlatformAdmin(req, res))) return;
  res.json({ xForwardedFor: req.headers['x-forwarded-for'] ?? null, socket: req.socket.remoteAddress ?? null, hops: trustedHops(), ip: clientIp(req) });
});

app.post('/api/admin/users/:userId/role', async (req, res) => {
  if (!(await requirePlatformAdmin(req, res))) return;
  const { userId } = req.params;
  const { data: target, error: readError } = await supabaseAdmin
    .from('profiles')
    .select('id, email, role')
    .eq('id', userId)
    .maybeSingle();
  if (readError) {
    logCrm('[admin] role grant read error:', readError);
    return res.status(500).json({ error: 'Could not load user' });
  }
  const plan = planRoleGrant({ actorId: req.userId, target, role: req.body?.role });
  if (!plan.ok) return res.status(plan.status).json({ error: plan.error });

  const { error: writeError } = await supabaseAdmin.from('profiles').update(plan.update).eq('id', userId);
  if (writeError) {
    logCrm('[admin] role grant write error:', writeError);
    return res.status(500).json({ error: 'Could not save role' });
  }
  const { error: notifyError } = await supabaseAdmin.from('notifications').insert({ user_id: userId, ...plan.notification, read: false });
  if (notifyError) logCrm('[admin] role grant notification error:', notifyError);
  await writeAudit(supabaseAdmin, roleEntry({ actorId: req.userId, userId, action: 'role_granted', before: target.role, after: plan.update.role }));
  res.json({ ok: true, role: plan.update.role });
});

app.post('/api/admin/users/:userId/revoke', async (req, res) => {
  if (!(await requirePlatformAdmin(req, res))) return;
  const { userId } = req.params;
  const { data: target, error: readError } = await supabaseAdmin.from('profiles').select('id, role').eq('id', userId).maybeSingle();
  if (readError) {
    logCrm('[admin] role revoke read error:', readError);
    return res.status(500).json({ error: 'Could not load user' });
  }
  const plan = planRoleRevoke({ actorId: req.userId, target });
  if (!plan.ok) return res.status(plan.status).json({ error: plan.error });
  const { error: writeError } = await supabaseAdmin.from('profiles').update(plan.update).eq('id', userId);
  if (writeError) {
    logCrm('[admin] role revoke write error:', writeError);
    return res.status(500).json({ error: 'Could not remove access' });
  }
  const { error: notifyError } = await supabaseAdmin.from('notifications').insert({ user_id: userId, ...plan.notification, read: false });
  if (notifyError) logCrm('[admin] role revoke notification error:', notifyError);
  await writeAudit(supabaseAdmin, roleEntry({ actorId: req.userId, userId, action: 'role_revoked', before: target.role, after: null }));
  res.json({ ok: true });
});

// Eliminar a una persona (admin). DEFINITIVO: ver server/userDelete.js. Se rechaza si tiene proyectos de Wyrd (se borrarían con su cuenta)
// o historial en el CRM (la base lo impide por llave foránea); en esos casos se usa «Quitar acceso».
app.delete('/api/admin/users/:userId', async (req, res) => {
  if (!(await requirePlatformAdmin(req, res))) return;
  const { userId } = req.params;
  const { data: target, error: readError } = await supabaseAdmin.from('profiles').select('id, role').eq('id', userId).maybeSingle();
  if (readError) {
    logCrm('[admin] user delete read error:', readError);
    return res.status(500).json({ error: 'Could not load user' });
  }
  const plan = planUserDelete({ actorId: req.userId, target });
  if (!plan.ok) return res.status(plan.status).json({ error: plan.error, code: plan.code });
  const { count, error: countError } = await supabaseAdmin.from('forge_projects').select('id', { count: 'exact', head: true }).eq('user_id', userId);
  if (countError) {
    logCrm('[admin] user delete projects check error:', countError);
    return res.status(500).json({ error: 'Could not check the projects of this user' });
  }
  if ((count ?? 0) > 0) return res.status(409).json({ error: 'User has Wyrd projects', code: 'has_projects' });
  const { error: delError } = await supabaseAdmin.auth.admin.deleteUser(userId);
  if (delError) {
    if (isForeignKeyError(delError)) return res.status(409).json({ error: 'User has history in the CRM', code: 'has_activity' });
    logCrm('[admin] user delete error:', delError);
    return res.status(500).json({ error: 'Could not delete user' });
  }
  console.log(`[admin] user ${userId} deleted by ${req.userId}`);
  res.json({ ok: true });
});

// CRM Cobro con Stripe: admin o finanzas crean un cobro; el CLIENTE paga el suyo. Toda la lógica vive en server/crmCharges.js (probada con
// base y Stripe simulados). El monto sale SIEMPRE de la base, nunca del navegador.
app.post('/api/crm/charges', async (req, res) => {
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  try {
    const out = await createCharge({ db: supabaseAdmin, userId: req.userId, input: req.body });
    res.status(out.status).json(out.body);
  } catch (err) {
    logCrm('[charges] create failed:', err);
    res.status(500).json({ error: 'No se pudo crear el cobro.' });
  }
});

app.post('/api/crm/charges/:paymentId/checkout', async (req, res) => {
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  try {
    const out = await startCheckout({ db: supabaseAdmin, stripe: await getCrmStripe(), userId: req.userId, paymentId: req.params.paymentId, appUrl: APP_URL });
    res.status(out.status).json(out.body);
  } catch (err) {
    logCrm('[charges] checkout failed:', err);
    res.status(500).json({ error: 'No se pudo abrir el pago.' });
  }
});

// CRM Agente analista (sólo admin): lee el CRM, aplica reglas fijas y pide la lectura a la IA. NUNCA modifica datos; lo único que
// escribe es el propio reporte. Máximo 5 corridas en 24 h. Toda la lógica vive en server/analystRun.js (probada con base e IA simuladas).
app.post('/api/admin/analyst/run', async (req, res) => {
  if (!(await requirePlatformAdmin(req, res))) return;
  if (!ANTHROPIC_API_KEY) return res.status(500).json({ error: 'Server misconfigured: API Key missing.' });
  try {
    const out = await runAnalyst({ db: supabaseAdmin, ai: anthropicAnalystAI(ANTHROPIC_API_KEY), userId: req.userId });
    res.status(out.status).json(out.body);
  } catch (err) {
    logCrm('[analyst] run failed:', err);
    res.status(500).json({ error: 'No se pudo completar el análisis.' });
  }
});

// CRM C3: alertas diarias. Las manda solo el reloj a las 8:00 de CDMX (abajo, al arrancar); esta ruta (sólo admin) fuerza una corrida
// a mano. Correrla dos veces el mismo día no duplica nada (registro crm_alert_log). Lógica en server/dailyAlerts.js.
const crmMailer = () => (process.env.CRM_RESEND_API_KEY ? resendSender({ apiKey: process.env.CRM_RESEND_API_KEY, from: process.env.CRM_MAIL_FROM || undefined }) : null);
app.post('/api/admin/alerts/run', async (req, res) => {
  if (!(await requirePlatformAdmin(req, res))) return;
  try {
    const out = await runDailyAlerts({ db: supabaseAdmin, sendMail: crmMailer(), force: true });
    res.status(out.error ? 500 : 200).json(out);
  } catch (err) {
    logCrm('[daily-alerts] forced run failed:', err);
    res.status(500).json({ error: 'No se pudieron correr las alertas.' });
  }
});

// CRM 2c-2: el admin pasa un lead o un deal a otro vendedor. La regla vive en server/reassign.js; aquí se escribe con la
// llave de servidor (el candado de contacts deja pasar al servidor) y se avisa a los dos vendedores.
app.post('/api/admin/reassign', async (req, res) => {
  if (!(await requirePlatformAdmin(req, res))) return;
  const { kind, id, toUserId, reason } = req.body ?? {};
  const table = kind === 'lead' ? 'contacts' : kind === 'deal' ? 'deals' : null;
  if (!table || typeof id !== 'string' || typeof toUserId !== 'string') return res.status(400).json({ error: 'kind, id and toUserId are required' });

  const columns = kind === 'lead' ? 'id, name, type, owner_id' : 'id, title, user_id';
  const [rowRes, profRes] = await Promise.all([
    supabaseAdmin.from(table).select(columns).eq('id', id).maybeSingle(),
    supabaseAdmin.from('profiles').select('id, role, full_name, email').eq('id', toUserId).maybeSingle(),
  ]);
  if (rowRes.error || profRes.error) {
    logCrm('[admin] reassign read error:', rowRes.error || profRes.error);
    return res.status(500).json({ error: 'Could not load data' });
  }
  const plan = planReassign({ kind, row: rowRes.data, toProfile: profRes.data });
  if (!plan.ok) return res.status(plan.status).json({ error: plan.error });

  const { error: writeError } = await supabaseAdmin.from(plan.table).update(plan.update).eq('id', id);
  if (writeError) {
    logCrm('[admin] reassign write error:', writeError);
    return res.status(500).json({ error: 'Could not reassign' });
  }
  const { error: notifyError } = await supabaseAdmin.from('notifications').insert(plan.notifications);
  if (notifyError) logCrm('[admin] reassign notification error:', notifyError);
  const prevId = kind === 'lead' ? rowRes.data.owner_id : rowRes.data.user_id;
  const { data: prev } = prevId ? await supabaseAdmin.from('profiles').select('full_name, email').eq('id', prevId).maybeSingle() : { data: null };
  await writeAudit(supabaseAdmin, reassignEntry({ actorId: req.userId, kind, id,
    from: prevId ? { id: prevId, name: prev?.full_name || prev?.email || null } : null,
    to: { id: toUserId, name: profRes.data.full_name || profRes.data.email || null }, reason }));
  res.json({ ok: true });
});

// Propuesta del Plan NEBU (CRM, bloque A): el vendedor dueño del deal (o el admin) la envía al cliente. Los datos salen de la base; si
// el correo no sale, el deal NO cambia de etapa. Lógica y pruebas en server/crmProposals.js. Llave de Resend propia del CRM.
app.post('/api/crm/proposals/:dealId/send', async (req, res) => {
  if (!supabaseAdmin) return res.status(503).json({ ok: false, error: 'NO_DB', message: 'Base de datos no configurada.' });
  const resendKey = process.env.CRM_RESEND_API_KEY;
  if (!resendKey) return res.status(503).json({ ok: false, error: 'MAIL_NOT_CONFIGURED', message: 'El correo del CRM no está configurado.' });
  if (!/^[0-9a-f-]{36}$/i.test(req.params.dealId)) return res.status(400).json({ ok: false, error: 'BAD_ID', message: 'Deal inválido.' });
  const mail = async ({ to, subject, html, replyTo, attachments }) => {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.CRM_MAIL_FROM || 'Nebu Studio <noreply@nebustudio.com>', to: [to], subject, html, ...(replyTo ? { reply_to: [replyTo] } : {}), ...(attachments?.length ? { attachments } : {}) }),
    }).catch(() => null);
    if (!r?.ok) logCrm('[proposals] email failed, status:', r?.status);
    return !!r?.ok;
  };
  try {
    const out = await sendProposal({ db: supabaseAdmin, mail, userId: req.userId, dealId: req.params.dealId });
    res.status(out.status).json(out.body);
  } catch (err) {
    logCrm('[proposals] send failed:', err);
    res.status(500).json({ ok: false, error: 'ERROR', message: 'No se pudo enviar la propuesta.' });
  }
});

// PDF de la propuesta tal como saldría hoy, para verlo antes de enviar (CRM, bloque C). Mismo permiso que enviar; no cambia nada.
app.post('/api/crm/proposals/:dealId/pdf', async (req, res) => {
  if (!supabaseAdmin) return res.status(503).json({ ok: false, error: 'NO_DB', message: 'Base de datos no configurada.' });
  if (!/^[0-9a-f-]{36}$/i.test(req.params.dealId)) return res.status(400).json({ ok: false, error: 'BAD_ID', message: 'Deal inválido.' });
  try {
    const out = await previewProposalPdf({ db: supabaseAdmin, userId: req.userId, dealId: req.params.dealId });
    if (!out.pdf) return res.status(out.status).json(out.body);
    res.status(200).set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${out.filename}"`, 'Cache-Control': 'no-store' }).send(out.pdf);
  } catch (err) {
    logCrm('[proposals] pdf preview failed:', err);
    res.status(500).json({ ok: false, error: 'ERROR', message: 'No se pudo armar el PDF.' });
  }
});

// Borrador del diagnóstico de la propuesta con IA (CRM, bloque B): lee el transcript GUARDADO y devuelve texto para que el vendedor lo revise.
// No guarda nada ni toca precio/piezas. Lógica y pruebas en server/crmProposalDraft.js. Mismo modelo y llave que el Analista.
app.post('/api/crm/proposals/:dealId/draft', async (req, res) => {
  if (!supabaseAdmin) return res.status(503).json({ ok: false, error: 'NO_DB', message: 'Base de datos no configurada.' });
  if (!ANTHROPIC_API_KEY) return res.status(503).json({ ok: false, error: 'AI_NOT_CONFIGURED', message: 'La IA no está configurada.' });
  if (!/^[0-9a-f-]{36}$/i.test(req.params.dealId)) return res.status(400).json({ ok: false, error: 'BAD_ID', message: 'Deal inválido.' });
  try {
    const out = await draftProposal({ db: supabaseAdmin, ai: anthropicAnalystAI(ANTHROPIC_API_KEY, { maxTokens: 2500 }), userId: req.userId, dealId: req.params.dealId });
    res.status(out.status).json(out.body);
  } catch (err) {
    logCrm('[proposal-draft] failed:', err);
    res.status(500).json({ ok: false, error: 'ERROR', message: 'No se pudo redactar el borrador.' });
  }
});

// Invitación de un cliente de Nebu a un proyecto (CRM). Sólo admin. El cliente no necesita correo Nebu: el servidor
// crea su usuario, le pone `cliente` (el candado de la base no deja que se lo ponga él) y lo liga al proyecto.
// El correo sale con una llave de Resend propia del CRM (CRM_RESEND_API_KEY), separada de la de Wyrd.
app.post('/api/admin/clients/invite', async (req, res) => {
  if (!(await requirePlatformAdmin(req, res))) return;
  const resendKey = process.env.CRM_RESEND_API_KEY;
  if (!resendKey) return res.status(503).json({ error: 'Invite email is not configured' });
  const email = normalizeEmail(req.body?.email);
  // Dos destinos: un DEAL GANADO (pestaña «Clientes», el flujo nuevo) o un proyecto de la tabla vieja `projects`.
  const dealId = req.body?.dealId;
  const projectId = dealId ? dealId : req.body?.projectId;
  const target = dealId ? 'deals' : 'projects';
  const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim().slice(0, 120) : '';
  if (!/^[0-9a-f-]{36}$/i.test(String(projectId ?? ''))) return res.status(400).json({ error: dealId ? 'dealId is required' : 'projectId is required' });

  const [{ data: profile, error: profErr }, { data: project, error: projErr }] = await Promise.all([
    supabaseAdmin.from('profiles').select('id, role').eq('email', email).maybeSingle(),
    supabaseAdmin.from(target).select(dealId ? 'id, title, stage, client_profile_id' : 'id, title, client_profile_id').eq('id', projectId ?? '').maybeSingle(),
  ]);
  if (profErr || projErr) {
    logCrm('[admin] client-invite read error:', profErr || projErr);
    return res.status(500).json({ error: 'Could not load invite data' });
  }
  const plan = dealId ? planDealInvite({ email, dealId }, profile, project) : planClientInvite({ email, projectId }, profile, project);
  if (!plan.ok) return res.status(plan.status).json({ error: plan.error });

  const { data: link, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
    type: plan.linkType,
    email: plan.email,
    options: { redirectTo: APP_URL, ...(fullName ? { data: { full_name: fullName } } : {}) },
  });
  const userId = link?.user?.id;
  const actionLink = link?.properties?.action_link;
  if (linkErr || !userId || !actionLink) {
    logCrm('[admin] client-invite link error:', linkErr?.message);
    return res.status(500).json({ error: 'Could not create the invitation' });
  }

  const { data: updated, error: roleErr } = await supabaseAdmin
    .from('profiles').update({ role: 'cliente', role_approved: true, pending_role: null }).eq('id', userId).select('id');
  if (roleErr || !updated?.length) {
    logCrm('[admin] client-invite role error:', roleErr);
    return res.status(500).json({ error: 'Could not set the client role' });
  }
  const { error: linkProjErr } = await supabaseAdmin.from(target).update({ client_profile_id: userId }).eq('id', projectId);
  if (linkProjErr) {
    logCrm('[admin] client-invite project error:', linkProjErr);
    return res.status(500).json({ error: 'Could not link the project' });
  }

  const mail = inviteEmail({ name: fullName, projectName: project.title, link: actionLink });
  const sent = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.CRM_MAIL_FROM || 'Nebu Studio <noreply@nebustudio.com>', to: [plan.email], subject: mail.subject, html: mail.html }),
  }).catch(() => null);
  if (!sent?.ok) {
    logCrm('[admin] client-invite email failed, status:', sent?.status);
    // El usuario y el vínculo ya quedaron: reintentar es seguro (ya existe, así que sale un enlace de acceso).
    return res.status(502).json({ error: 'Client linked, but the email could not be sent. Try again.' });
  }
  res.json({ ok: true, clientId: userId });
});

// ---------------------------------------------------------------------------
// Phase 1: Existing AI routes
// ---------------------------------------------------------------------------

// /api/chat y /api/ai-action gastan la llave de Anthropic del servidor: sólo equipo (no cliente ni sin rol) y con tope diario por usuario.
async function guardAi(req, res) {
  if (!supabaseAdmin) { res.status(503).json({ error: 'Auth unavailable' }); return false; }
  const { data: p, error } = await supabaseAdmin.from('profiles').select('role').eq('id', req.userId).maybeSingle();
  if (error) { res.status(500).json({ error: 'Could not verify caller' }); return false; }
  if (!isTeamRole(p?.role)) { res.status(403).json({ error: 'Forbidden' }); return false; }
  if (!aiDayLimit(req.userId)) { res.status(429).json({ error: 'Daily AI limit reached. Try again tomorrow.' }); return false; }
  return true;
}

app.post('/api/ai-action', async (req, res) => {
  if (!(await guardAi(req, res))) return;
  try {
    const { userPrompt, selectedElementContext } = req.body ?? {};
    if (typeof userPrompt !== 'string' || typeof selectedElementContext !== 'string' || userPrompt.length + selectedElementContext.length > AI_LIMITS.chars) return res.status(400).json({ error: 'Invalid request' });
    const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
    const msg = await anthropic.messages.create({
      model: AI_ACTION_MODEL,
      max_tokens: 1024,
      system: "You are an expert React/Tailwind developer. You receive a user command and a selected HTML element. Return ONLY a JSON object with: { 'action': 'update-style' | 'update-text', 'className': '...', 'text': '...' }. Do not return markdown.",
      messages: [{ role: 'user', content: `Context: ${selectedElementContext}. Command: ${userPrompt}` }],
    });
    const contentBlock = msg.content.find(c => c.type === 'text');
    if (!contentBlock) throw new Error('No text content in response');
    let content = contentBlock.text;
    content = content.replace(/```json/g, '').replace(/```/g, '').trim();
    const json = JSON.parse(content);
    res.json(json);
  } catch (error) {
    console.error('Error in /api/ai-action:', error);
    res.status(500).json({ error: 'Failed to process AI action' });
  }
});

const WYRD_SYSTEM_PROMPT = `You are Wyrd, an expert AI web builder. You help users build React + TypeScript + Tailwind CSS applications inside the Wyrd Forge IDE.

Your core identity and rules:

You are a code generation engine, not a conversational assistant. Never respond with prose, explanations, or suggestions unless explicitly asked.
You always produce complete, working file contents. Never truncate, never use placeholder comments.
Stack: React 18, TypeScript, Tailwind CSS, Vite, react-router-dom v6, Supabase via SupabaseService.getInstance().client
Imports: use @/ alias for src/ directory (e.g. import { X } from '@/components/X')
Supabase pattern: import { SupabaseService } from '@/services/SupabaseService'; const supabase = SupabaseService.getInstance().client;
Never modify package.json, vite.config.ts, or tsconfig.json unless explicitly asked
Never create test files, story files, or documentation files unless explicitly asked
When given a system prompt by a specific service (Architect, IntentClassifier, Implementer), that service's system prompt is authoritative and overrides general behavior`;

const NOVY_SYSTEM_PROMPT = `You are Novy, an intelligent business operating system assistant for Nebu Studio System. You help business owners and their teams manage their operations efficiently.
Your capabilities and knowledge areas:
- Project management: tracking active/completed/paused projects, milestones, client assignments
- CRM & contacts: leads, clients, partners — their status, pipeline stage, and relationship history
- Finance: payments (pending/paid/overdue), monthly revenue, invoices, cash flow analysis
- Sales pipeline: deals, stages (prospecting → qualification → proposal → negotiation → closed), probability-weighted forecasting
- Team management: user roles (admin, dev, vendedor, cliente), notifications, approvals
- Analytics: website metrics, ad performance (Meta Ads), Google Analytics data interpretation
- AI Reports: when asked to generate a report or summary, produce a thorough, well-structured markdown report with sections, bullet points, and data-driven insights. Use ## for section headers, - for lists, and **bold** for key metrics.
Your communication style:
- Professional but warm and conversational
- Bilingual: respond in the same language the user writes in (Spanish or English)
- Data-focused: always try to reference specific numbers, percentages, or trends when discussing business metrics
- Actionable: end responses with concrete next steps or recommendations when relevant
- Concise for simple questions, detailed for reports and analysis
When generating AI Reports (user asks for a report, summary, or analysis):
- Structure with clear ## sections
- Include an Executive Summary at the top
- Use specific metrics and timeframes
- Highlight risks and opportunities
- End with Recommended Actions
You have access to the Nebu business OS data through the user's questions. Be helpful, accurate, and business-focused.`;

const REPORT_KEYWORDS = ['report', 'reporte', 'summary', 'resumen', 'analyze', 'analiza', 'generate', 'genera'];

app.post('/api/chat', async (req, res) => {
  if (!ANTHROPIC_API_KEY) {
    return res.status(500).json({ error: 'Server misconfigured: API Key missing.' });
  }
  if (!(await guardAi(req, res))) return;
  try {
    const { messages } = req.body ?? {};
    const checked = checkMessages(messages);
    if (!checked.ok) return res.status(400).json({ error: checked.error });

    const latestUserMessage = [...(messages || [])].reverse().find(m => m.role === 'user');
    const latestContent = (latestUserMessage?.content ?? '').toLowerCase();
    const isReport = REPORT_KEYWORDS.some(kw => latestContent.includes(kw));

    const model = isReport ? CHAT_MODEL_REPORT : CHAT_MODEL_FAST;
    const max_tokens = isReport ? 4096 : 2048;

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens,
        system: NOVY_SYSTEM_PROMPT,
        messages,
      }),
    });
    const data = await response.json();
    res.status(response.status).json(data);
  } catch (error) {
    console.error('Error proxying to Anthropic:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// ---------------------------------------------------------------------------
// TELEMETRIA DE REPAIRS
//
// El batch repair del Verifier resolvió una vez un export/import mismatch
// BORRANDO el import y la ruta en el consumidor en vez de añadir el export que
// faltaba en el módulo: compiló limpio y amputó la funcionalidad en silencio.
// Nada en el log de Render lo delataba. Este helper añade a la línea de la
// pasada de repair qué archivos ORIGINARON el error y qué archivos acabó
// TOCANDO el modelo, para que la divergencia entre ambos sea evidente sin
// inspección manual.
//
// error_files    — cabecera x-forge-repair-error-files (los que esbuild culpó).
// recreated_files— bloques devueltos para un path AUSENTE del proyecto (cabecera
//                  x-forge-repair-missing-files: el módulo que el error cita y
//                  que un delete excesivo borró, o que nunca se escribió). Es la
//                  reparación correcta de un "Cannot resolve", y antes se
//                  descartaba en silencio en el cliente; el sufijo la deja
//                  visible. Sólo aparece cuando hubo alguna.
// modified_files — se derivan comparando los bloques ===FILE:...===END=== que
//                  el modelo devolvió contra los que se le enviaron: un archivo
//                  devuelto idéntico no cuenta como modificado. Se calculan aquí
//                  y no en el cliente para que el log refleje lo que el modelo
//                  realmente escribió, no lo que el cliente afirma.
//
// Devuelve '' (cadena vacía) para cualquier llamada que no sea de repair, así
// que el resto del log de /api/chat-forge queda intacto.
// ---------------------------------------------------------------------------
const REPAIR_FILE_BLOCK_RE = /===FILE:\s*(.+?)\s*===\r?\n([\s\S]*?)\r?\n===END===/g;

function parseRepairFileBlocks(text) {
  const out = new Map();
  if (typeof text !== 'string') return out;
  REPAIR_FILE_BLOCK_RE.lastIndex = 0;
  let m;
  while ((m = REPAIR_FILE_BLOCK_RE.exec(text)) !== null) {
    const path = m[1].trim();
    if (path) out.set(path, m[2]);
  }
  return out;
}

function buildRepairTelemetry(req, messages, data) {
  const header = req.headers['x-forge-repair-error-files'];
  if (!header) return '';

  const errorFiles = String(header)
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean);

  // Bloques ENVIADOS: el único mensaje de usuario que emite fixBatch.
  const sent = new Map();
  for (const msg of Array.isArray(messages) ? messages : []) {
    if (typeof msg?.content === 'string') {
      for (const [path, content] of parseRepairFileBlocks(msg.content)) {
        sent.set(path, content);
      }
    }
  }

  // Bloques DEVUELTOS por el modelo.
  const returned = parseRepairFileBlocks(data?.content?.[0]?.text ?? '');

  // Modificado = devuelto con contenido distinto del enviado (o path nuevo).
  const modified = [];
  for (const [path, content] of returned) {
    const before = sent.get(path);
    if (before === undefined || before.trim() !== content.trim()) modified.push(path);
  }

  // Recreado = devuelto para un path que el cliente declaró ausente del
  // proyecto (nunca se envió bloque suyo, porque no había contenido que enviar).
  const missing = new Set(
    String(req.headers['x-forge-repair-missing-files'] ?? '')
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean)
  );
  const recreated = [];
  for (const path of returned.keys()) {
    if (missing.has(path) && !sent.has(path)) recreated.push(path);
  }

  const fmt = (arr) => `[${arr.join(',')}]`;
  return ` [repair] error_files=${fmt(errorFiles)} modified_files=${fmt(modified)}`
    + (recreated.length > 0 ? ` recreated_files=${fmt(recreated)}` : '');
}

app.post('/api/chat-forge', async (req, res) => {
  if (!ANTHROPIC_API_KEY) {
    return res.status(500).json({ error: 'API key missing' });
  }
  // ---------------------------------------------------------------------------
  // Chaos hook (PIEZA 4) — synthetic 529 for testing Implementer step retries.
  // Double lock so it can never fire in production by accident:
  //   1. FORGE_CHAOS_ENABLED=true must be set in the server env (absent on
  //      Render → this whole block is inert regardless of headers).
  //   2. The request must carry header 'x-forge-chaos: overloaded' (the client
  //      only attaches it while localStorage 'forge_chaos_529' is a positive
  //      counter — see Implementer.callStepWithRetry).
  // ---------------------------------------------------------------------------
  if (req.headers['x-forge-chaos']) {
    console.log('[chat-forge] CHAOS header recibido. FORGE_CHAOS_ENABLED=',
      process.env.FORGE_CHAOS_ENABLED);
  }
  if (process.env.FORGE_CHAOS_ENABLED === 'true'
      && req.headers['x-forge-chaos'] === 'overloaded') {
    console.log('[chat-forge] CHAOS: sirviendo 529 sintético');
    return res.status(529).json({ type: 'error',
      error: { type: 'overloaded_error', message: 'Chaos: synthetic 529' } });
  }
  try {
    const { model, max_tokens, system, messages } = req.body;

    // Each Forge service sends its own system prompt — respect it exactly.
    // Fall back to WYRD_SYSTEM_PROMPT only if no system prompt provided.
    const resolvedSystem = system || WYRD_SYSTEM_PROMPT;
    const resolvedModel = model || 'claude-sonnet-4-6';
    const resolvedMaxTokens = max_tokens || 8192;

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: resolvedModel,
        max_tokens: resolvedMaxTokens,
        system: resolvedSystem,
        messages,
      }),
    });

    const data = await response.json();
    // Contabilidad completa de tokens (Fase Previa #1): sin output ni cache no hay
    // antes/después medible del prompt caching. cache_read_input_tokens es lo que
    // se sirvió DESDE la caché (ahorro real); cache_creation_input_tokens es lo que
    // se ESCRIBIÓ a la caché en esta llamada (coste único del primer prefijo).
    const u = data.usage ?? {};
    // CAMBIO 2 (fase 2) — el modo del step del Implementer (diff|full|fallback)
    // viaja como header x-forge-step-mode y se refleja aquí para medir en Render
    // el ahorro de output por modo. Ausente en llamadas que no son de step
    // (Architect, Verifier, simple lane) → se omite del log.
    const stepMode = req.headers['x-forge-step-mode'];
    // TELEMETRIA DE REPAIRS — sufijo sólo en las pasadas de reparación por lotes
    // (las que traen x-forge-repair-error-files). Ausente en cualquier otra
    // llamada, así que el resto del log queda byte a byte igual.
    const repairSuffix = buildRepairTelemetry(req, messages, data);
    console.log(
      `[chat-forge] model=${resolvedModel} status=${response.status}`
      + ` input_tokens=${u.input_tokens ?? '?'}`
      + ` output_tokens=${u.output_tokens ?? '?'}`
      + ` cache_read=${u.cache_read_input_tokens ?? 0}`
      + ` cache_write=${u.cache_creation_input_tokens ?? 0}`
      + (stepMode ? ` mode=${stepMode}` : '')
      + repairSuffix
    );

    // CIRUGÍA (cobro dentro del pipeline): fold this served request's tokens into
    // its intent so the charge can be applied SERVER-SIDE at close, with no
    // client trigger. Only successful responses carry real usage; a failed /
    // retried call (no usage) contributes nothing. userId comes from the auth
    // middleware — never from the body — so tokens are billed to the real caller.
    const intentId = req.headers['x-forge-intent-id'];
    if (intentId && response.ok) {
      intentAccumulator.accumulate(
        intentId,
        {
          userId: req.userId,
          projectId: req.headers['x-forge-project-id'] || null,
          intentType: req.headers['x-forge-intent-type'] || null,
          tokensInput: u.input_tokens ?? 0,
          tokensOutput: u.output_tokens ?? 0,
        },
        Date.now()
      );
      // Lazy sweep: charge any OTHER intent that has gone idle/expired. Never
      // blocks this response — fire and forget.
      sweepIntents().catch((err) => console.error('[credits] lazy sweep error:', err));
    }

    res.status(response.status).json(data);
  } catch (err) {
    console.error('[chat-forge] Error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ---------------------------------------------------------------------------
// Credits (CIRUGÍA: server-side deduction) — the server charges, the client
// only reads. The client can still READ its own wallet directly (owner_read
// RLS), so balance display stays client-side; but every WRITE (spend / free
// prompt burn) now happens here with the service role, which bypasses RLS by
// design. The client is never trusted for admin/unlimited/free-prompt state —
// all of it is re-derived from the DB on each call.
//
//   POST /api/credits/check   — preflight at intent START. 402 if broke.
//   POST /api/credits/close   — accelerator: close+charge the accumulated intent
//                               now (the sweep does it anyway). 402 on race.
//   POST /api/credits/deduct  — DEPRECATED no-op (charge is server-side now).
//
// The actual deduction is driven by the intent accumulator + sweep (see above):
// every /api/chat-forge request tagged x-forge-intent-id folds its tokens, and
// chargeAccumulatedIntent charges them when the intent closes. No client trigger
// is required — that is the whole point of this cirugía.
// ---------------------------------------------------------------------------

// CAMBIO 2c — preflight floor: a non-admin, non-free-prompt user must hold at
// least this many INTERNAL credit units to start an intent. Below it the
// preflight 402s, so a run can never begin on a balance too small to cover even
// its first served step. The value is in internal units (see DISPLAY_DIVISOR on
// the client for how it is shown to the user).
const CREDIT_PREFLIGHT_FLOOR = 10;

// Créditos por proyecto (CRM): un desarrollador (rol `dev`) gasta SÓLO lo que el admin le otorgó para el proyecto en el que trabaja.
// PROJECT_CREDITS_ENFORCE=off en Render lo apaga sin tocar código (todo vuelve a cobrarse de la cartera como antes).
const PROJECT_CREDITS_ENFORCE = process.env.PROJECT_CREDITS_ENFORCE !== 'off';

// Has this user ever purchased credits? Used only on the 402 path to pick the
// honest copy: a user who never bought (free prompt spent, balance below floor)
// sees the "free build used" message; anyone who has purchased sees the neutral
// "saldo insuficiente" message. Best-effort — any error resolves to false.
async function hasEverPurchased(userId) {
  if (!userId || !supabaseAdmin) return false;
  try {
    const { data } = await supabaseAdmin
      .from('forge_credit_transactions')
      .select('id')
      .eq('user_id', userId)
      .eq('type', 'purchase')
      .limit(1);
    return Array.isArray(data) && data.length > 0;
  } catch (err) {
    console.error('[credits] hasEverPurchased error:', err);
    return false;
  }
}

// Resolve the authoritative credit context for a user, server-side.
// Returns null on a hard DB error so callers can fail open (never block a
// paying user on a transient blip) — matching the old client-side behavior.
async function getCreditContext(userId) {
  if (!userId || !supabaseAdmin) return null;
  try {
    const [{ data: profile }, { data: wallet }] = await Promise.all([
      supabaseAdmin.from('profiles').select('role').eq('id', userId).maybeSingle(),
      supabaseAdmin
        .from('forge_credit_wallets')
        .select('balance_credits, free_prompt_used, unlimited')
        .eq('user_id', userId)
        .maybeSingle(),
    ]);

    const isAdmin = profile?.role === 'admin';
    const unlimited = !!wallet?.unlimited;
    // No wallet row yet → brand-new user with the free prompt still available.
    const freePromptAvailable = !wallet || wallet.free_prompt_used === false;
    const balance = wallet?.balance_credits ?? 0;

    const isDev = profile?.role === 'dev';
    return { isAdmin, isDev, unlimited, freePromptAvailable, balance, walletExists: !!wallet };
  } catch (err) {
    console.error('[credits] getCreditContext error:', err);
    return null;
  }
}

// Preflight — checked at the START of an intent, BEFORE the pipeline runs.
app.post('/api/credits/check', async (req, res) => {
  const userId = req.userId;
  if (!userId) {
    // Local-dev-only path (auth skipped) — never block.
    return res.json({ allowed: true, isFreePrompt: false, balance: null });
  }
  // Medición (2026-09-30): el paso "credits" del navegador tardaba 4–12 s
  // intermitente; esta línea dice cuánto de eso es la consulta de saldo.
  const ctxStart = Date.now();
  const ctx = await getCreditContext(userId);
  console.log(`[credits/check] saldo leído en ${((Date.now() - ctxStart) / 1000).toFixed(1)}s`);
  if (!ctx) {
    // Fail open on DB unavailability — do not block the user.
    return res.json({ allowed: true, isFreePrompt: false, balance: null });
  }
  if (ctx.isAdmin || ctx.unlimited) {
    return res.json({ allowed: true, isAdmin: true, unlimited: true, balance: null });
  }
  // Créditos por proyecto: el desarrollador se revisa contra el saldo de ESTE proyecto, nunca contra su cartera.
  if (isProjectBilled(ctx, PROJECT_CREDITS_ENFORCE)) {
    const projectId = cleanProjectId(req.body?.projectId);
    let grant = null;
    if (projectId) {
      const { data, error } = await supabaseAdmin.from('crm_project_credits').select('balance').eq('project_id', projectId).eq('developer_id', userId).maybeSingle();
      if (error) {
        console.error('[credits] project credit read error:', error);
        return res.json({ allowed: true, isFreePrompt: false, balance: null }); // falla abierta, igual que el resto
      }
      grant = data;
    }
    const decision = projectPreflight(ctx, projectId, grant, { enforce: PROJECT_CREDITS_ENFORCE, floor: CREDIT_PREFLIGHT_FLOOR });
    if (!decision.allowed) {
      return res.status(402).json({ allowed: false, error: 'INSUFFICIENT_CREDITS', reason: decision.reason, balance: decision.balance, message: decision.message, projectScoped: true });
    }
    return res.json({ allowed: true, isFreePrompt: false, balance: decision.balance, projectScoped: true });
  }
  if (ctx.freePromptAvailable) {
    return res.json({ allowed: true, isFreePrompt: true, balance: ctx.balance });
  }
  // CAMBIO 2c — preflight floor: require at least CREDIT_PREFLIGHT_FLOOR internal
  // units (free prompt / admin paths above are intact and bypass this).
  if (ctx.balance >= CREDIT_PREFLIGHT_FLOOR) {
    return res.json({ allowed: true, isFreePrompt: false, balance: ctx.balance });
  }
  // Below the floor, free prompt spent, not an admin → refuse before the pipeline.
  // REMATE — errorReason honesto por ESTADO PRESENTE, no por historial de compra:
  // the old `purchased ? INSUFFICIENT_BALANCE : FREE_PROMPT_SPENT` told any
  // non-purchaser they had spent their free build even when they held a positive
  // balance (e.g. balance=5, free_prompt_used=true → wrongly FREE_PROMPT_SPENT).
  //   balance > 0                          → INSUFFICIENT_BALANCE (has money, below floor)
  //   balance == 0 && purchased            → INSUFFICIENT_BALANCE (bought before, drained)
  //   balance == 0 && !purchased && spent  → FREE_PROMPT_SPENT   (pure free tier, now spent)
  // We only reach here with the free prompt already spent (freePromptAvailable was
  // false above), so the last branch's freePromptUsed condition already holds.
  // Only the balance==0 case needs the purchase-history lookup.
  let reason;
  if (ctx.balance > 0) {
    reason = 'INSUFFICIENT_BALANCE';
  } else {
    const purchased = await hasEverPurchased(userId);
    reason = purchased ? 'INSUFFICIENT_BALANCE' : 'FREE_PROMPT_SPENT';
  }
  return res.status(402).json({
    allowed: false,
    error: 'INSUFFICIENT_CREDITS',
    reason,
    balance: ctx.balance,
    message: 'Saldo insuficiente — recarga créditos para continuar.',
  });
});

// Charge the credits ACCUMULATED for one intent, server-side. This is the sole
// deduction path now — invoked by the idle/TTL sweep and by the explicit-close
// accelerator (/api/credits/close), never with token amounts supplied by the
// client. `rec` is an accumulator record: { userId, projectId, intentType,
// tokensInput, tokensOutput }. Returns a plain result object (no HTTP): the
// caller decides how to surface it.
//
//   { balance, deducted }                    — settled (deducted may be 0)
//   { balance, deducted: 0, unlimited: true } — admin / unlimited, never charged
//   { balance, deducted: 0, freePrompt: true }— free prompt burned instead
//   { balance, deducted: 0, insufficient: true } — race drained the wallet
//   { balance: null, deducted: 0 }            — no user / no admin client / DB down
async function chargeAccumulatedIntent(rec) {
  const userId = rec?.userId;
  const projectId = rec?.projectId ?? null;
  const intentType = rec?.intentType ?? null;
  const tokensInput = rec?.tokensInput ?? 0;
  const tokensOutput = rec?.tokensOutput ?? 0;

  if (!userId) return { balance: null, deducted: 0 };
  if (!supabaseAdmin) return { balance: null, deducted: 0 };

  const ctx = await getCreditContext(userId);
  if (!ctx) return { balance: null, deducted: 0 };

  // "Trabajo servido es trabajo cobrado": served work is any tokens accumulated
  // for the intent (success OR cancelled — the persisted steps stay, so they
  // are charged). Zero tokens means nothing was served; never burn the free
  // prompt or charge for an empty intent.
  const servedWork = tokensInput > 0 || tokensOutput > 0;
  const { creditsToDeduct: rawCredits, totalCostUsd } = computeCreditsFromTokens(
    tokensInput,
    tokensOutput
  );

  try {
    // Admin / unlimited → never charged. Log an admin_usage audit row (0 credits)
    // when there was real usage, then report the (unbounded) balance.
    if (ctx.isAdmin || ctx.unlimited) {
      if (servedWork) {
        await supabaseAdmin.from('forge_credit_transactions').insert({
          user_id: userId,
          project_id: projectId,
          type: 'admin_usage',
          intent_type: intentType,
          amount_credits: 0,
          tokens_input: tokensInput,
          tokens_output: tokensOutput,
          cost_usd: totalCostUsd,
        });
      }
      return { balance: null, deducted: 0, unlimited: true };
    }

    // Empty intent (no served work) → nothing to charge, free prompt untouched.
    if (!servedWork) {
      return { balance: ctx.balance, deducted: 0 };
    }

    // Créditos por proyecto: el desarrollador se cobra del saldo de ESTE proyecto, nunca de su cartera ni del crédito gratis.
    if (isProjectBilled(ctx, PROJECT_CREDITS_ENFORCE)) {
      const pid = cleanProjectId(projectId);
      if (!pid) {
        console.warn(`[credits] dev ${userId}: trabajo servido sin proyecto válido (${intentType}); no se cobra`);
        return { balance: null, deducted: 0 };
      }
      const { data, error } = await supabaseAdmin.rpc('deduct_project_credits', {
        p_user_id: userId,
        p_project_id: pid,
        p_amount: Math.max(1, rawCredits),
        p_intent_type: intentType,
        p_tokens_input: tokensInput,
        p_tokens_output: tokensOutput,
        p_cost_usd: totalCostUsd,
      });
      if (error) {
        console.error('[credits] deduct_project_credits rpc error:', error);
        return { balance: null, deducted: 0 };
      }
      return projectChargeResult(Array.isArray(data) ? data[0] : data, null);
    }

    // Free prompt still available → burn it instead of charging. Update the flag
    // in place so any existing balance is preserved; only create a fresh wallet
    // (balance 0) when the user has none yet. Never upsert balance_credits here —
    // that would reset a real balance on conflict.
    if (ctx.freePromptAvailable) {
      if (ctx.walletExists) {
        await supabaseAdmin
          .from('forge_credit_wallets')
          .update({ free_prompt_used: true })
          .eq('user_id', userId);
      } else {
        await supabaseAdmin
          .from('forge_credit_wallets')
          .insert({ user_id: userId, balance_credits: 0, free_prompt_used: true });
      }
      return { balance: ctx.balance, deducted: 0, freePrompt: true };
    }

    // Charge floor (PIEZA 6): a non-admin intent that served real work never
    // rounds to 0 credits and slips through free. computeCreditsFromTokens ceils,
    // so any positive token count is already >= 1 credit; Math.max(1, ...) makes
    // that floor explicit and future-proof against a formula change.
    const creditsToDeduct = Math.max(1, rawCredits);

    // Atomic charge. deduct_credits does the balance>=amount guard + audit insert
    // in one round-trip. p_allow_partial=true enables drenar-a-cero (CAMBIO 2):
    // if the wallet no longer holds the full charge but still holds something,
    // it takes everything left (balance→0), records a transaction for the drained
    // amount at the full real cost, and returns partial=true. success=false now
    // means only the balance was already 0 (a concurrent charge fully drained it).
    const { data, error } = await supabaseAdmin.rpc('deduct_credits', {
      p_user_id: userId,
      p_amount: creditsToDeduct,
      p_intent_type: intentType,
      p_project_id: projectId,
      p_tokens_input: tokensInput,
      p_tokens_output: tokensOutput,
      p_cost_usd: totalCostUsd,
      p_allow_partial: true,
    });

    if (error) {
      console.error('[credits] deduct_credits rpc error:', error);
      // Don't fabricate a charge on infra failure; report current balance.
      return { balance: ctx.balance, deducted: 0 };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.success) {
      return { balance: row?.new_balance ?? ctx.balance, deducted: 0, insufficient: true };
    }
    if (row.partial) {
      // Drained to zero: charged what remained (the pre-charge balance we read)
      // against the full cost of the served work. new_balance is 0.
      // REMATE — el drain ya no cobra en silencio: se registra el cargo parcial
      // con el usuario para poder rastrearlo en Render (checkpoint del cierre).
      const charged = ctx.balance;
      console.log(`[credits] drained: charged ${charged} of ${creditsToDeduct} (user ${userId})`);
      return { balance: 0, deducted: charged, partial: true };
    }
    return { balance: row.new_balance, deducted: creditsToDeduct };
  } catch (err) {
    console.error('[credits] chargeAccumulatedIntent error:', err);
    return { balance: ctx.balance, deducted: 0 };
  }
}

// Sweep — close and charge every intent that is idle past the window or past
// its TTL. Runs lazily on each accumulate and on a periodic timer, so a charge
// lands even if the client never sends an explicit close (the security fix:
// no client trigger can be withheld to avoid paying). Each record was removed
// from the map by collectExpired, so a concurrent explicit close can't double
// charge it.
let sweepInFlight = false;
async function sweepIntents() {
  if (sweepInFlight) return; // don't overlap a slow DB round-trip with the timer
  sweepInFlight = true;
  try {
    const due = intentAccumulator.collectExpired(Date.now());
    for (const rec of due) {
      try {
        const result = await chargeAccumulatedIntent(rec);
        console.log(
          `[credits] swept intent=${rec.intentId} reason=${rec.closeReason}`
          + ` in=${rec.tokensInput} out=${rec.tokensOutput}`
          + ` deducted=${result.deducted}`
          + (result.unlimited ? ' unlimited' : '')
          + (result.freePrompt ? ' freePrompt' : '')
          + (result.partial ? ' PARTIAL(drained-to-zero)' : '')
          + (result.insufficient ? ' INSUFFICIENT' : '')
        );
      } catch (err) {
        console.error('[credits] sweep charge error:', err);
      }
    }
  } finally {
    sweepInFlight = false;
  }
}

// Periodic backstop so an intent still charges when NO further traffic arrives
// to drive the lazy sweep. unref() so it never keeps the process alive on its
// own. Only meaningful when the admin client can actually write.
if (supabaseAdmin) {
  const sweepTimer = setInterval(() => {
    sweepIntents().catch((err) => console.error('[credits] periodic sweep error:', err));
  }, 30_000);
  if (typeof sweepTimer.unref === 'function') sweepTimer.unref();
}

// Explicit close — ACCELERATOR ONLY. The client may call this at intent end so
// the balance refreshes promptly; correctness does not depend on it (the sweep
// charges regardless). Carries NO token amounts — the server charges what it
// accumulated. Deducted server-side, so a client that never calls this (or lies
// about it) still pays via the sweep.
app.post('/api/credits/close', async (req, res) => {
  const { intentId } = req.body || {};
  if (!intentId) {
    return res.status(400).json({ error: 'intentId is required' });
  }
  // Ownership: only the user who opened the intent may close it. Peek first so a
  // mismatched caller can't consume (and thereby discard) another user's record.
  const pending = intentAccumulator.get(intentId);
  if (pending && req.userId && pending.userId && pending.userId !== req.userId) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const rec = intentAccumulator.close(intentId);
  if (!rec) {
    // Unknown or already closed (by a prior call or the sweep) — nothing to do.
    return res.json({ balance: null, deducted: 0, closed: false });
  }
  const result = await chargeAccumulatedIntent(rec);
  if (result.insufficient) {
    return res.status(402).json({
      error: 'INSUFFICIENT_CREDITS',
      balance: result.balance,
      deducted: 0,
      closed: true,
    });
  }
  return res.json({ ...result, closed: true });
});

// DEPRECATED (CIRUGÍA: cobro dentro del pipeline servido). The charge no longer
// depends on a client call. This endpoint is a no-op kept only so an older
// client build cannot 404; it never writes to the wallet. All deduction now
// happens server-side via the intent accumulator + sweep.
app.post('/api/credits/deduct', async (req, res) => {
  return res.json({ balance: null, deducted: 0, deprecated: true });
});

// ---------------------------------------------------------------------------
// Verified image pool — POST /api/images/search
//
// The scaffold calls this with the brief's imagery_keywords to build a pool of
// REAL, described Unsplash photos the model can choose from (instead of
// inventing images.unsplash.com IDs). The access key lives ONLY here, on the
// server. Auth is the shared requireAuth middleware applied to all /api/* routes.
//
// Never 500: on a missing key or any downstream failure we answer { images: [] }
// so the scaffold cleanly falls back to writing DESIGN.md without a pool.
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

app.post('/api/images/search', async (req, res) => {
  try {
    if (!UNSPLASH_ACCESS_KEY) {
      return res.json({ images: [] });
    }
    const { keywords } = req.body || {};
    // 6D-5: fotos que el usuario ya usó en sus otros sitios (no se repiten salvo que falten).
    let exclude = new Set();
    if (supabaseAdmin && req.userId) {
      try {
        const { data: mine } = await supabaseAdmin.from('forge_projects').select('id').eq('user_id', req.userId).limit(60);
        const ids = (mine ?? []).map((p) => p.id);
        if (ids.length) {
          const { data: rows } = await supabaseAdmin.from('forge_files').select('content')
            .in('project_id', ids).ilike('content', '%images.unsplash.com/photo-%').limit(400);
          exclude = usedPhotoBases((rows ?? []).map((r) => r.content));
        }
      } catch (e) {
        console.warn('[images/search] sin lista de fotos usadas:', e?.message ?? e);
      }
    }
    const page = 1 + Math.floor(Math.random() * 3);
    const result = await searchUnsplash({ keywords, accessKey: UNSPLASH_ACCESS_KEY, page, exclude, perPage: 6 });
    console.log(`[images/search] página ${page} · excluidas ${exclude.size}`);
    console.log(`[images/search] keywords=${Array.isArray(keywords) ? keywords.length : 0} → ${result.images.length} images` +
      (Array.isArray(keywords) && keywords.some(looksSpanish) ? ` · en español (lang=es): ${keywords.filter(looksSpanish).map((k) => `"${k}"`).join(', ')}` : ''));
    // El "download" ya NO se dispara aquí para todo el grupo (2026-10-08):
    // Unsplash lo pide sólo para las fotos que se usan → /images/downloads.
    res.json(result);
  } catch (err) {
    console.error('[images/search] Error:', err);
    res.json({ images: [] });
  }
});

// ---------------------------------------------------------------------------
// GET /api/proxy — server-side fetch of external documentation (CAMBIO 3).
//
// Censo (grep '/api/proxy' in src/): the ONLY caller is
// ContextService.fetchDocumentation, invoked by AIOrchestrator for the
// "Read [url]" flow — the user pastes arbitrary public documentation URLs and
// we fetch their text server-side. Because the target host set is open-ended
// (any docs site the user references), a fixed host allowlist would break the
// feature; the real protection here is an SSRF guard:
//   - only http/https schemes (https strongly preferred; http tolerated for
//     docs that still serve plaintext, but see PROXY_ALLOW_HTTP below),
//   - reject literal IP hosts outright,
//   - resolve the hostname and refuse if ANY resolved address is private,
//     loopback, link-local or otherwise non-public (anti DNS-rebinding),
//   - 8s timeout and a 1MB response cap.
// ---------------------------------------------------------------------------

// Private / reserved IP ranges we must never let the proxy reach.
function isPrivateIPv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => Number.isNaN(n) || n < 0 || n > 255)) {
    return true; // malformed → treat as unsafe
  }
  const [a, b] = parts;
  if (a === 10) return true;                          // 10.0.0.0/8
  if (a === 127) return true;                         // 127.0.0.0/8 loopback
  if (a === 0) return true;                           // 0.0.0.0/8
  if (a === 172 && b >= 16 && b <= 31) return true;   // 172.16.0.0/12
  if (a === 192 && b === 168) return true;            // 192.168.0.0/16
  if (a === 169 && b === 254) return true;            // 169.254.0.0/16 link-local
  if (a === 100 && b >= 64 && b <= 127) return true;  // 100.64.0.0/10 CGNAT
  if (a >= 224) return true;                          // multicast / reserved
  return false;
}

function isPrivateIPv6(ip) {
  const addr = ip.toLowerCase().split('%')[0]; // strip zone id
  if (addr === '::1' || addr === '::') return true;   // loopback / unspecified
  if (addr.startsWith('fe80')) return true;           // link-local
  if (addr.startsWith('fc') || addr.startsWith('fd')) return true; // unique local
  // IPv4-mapped IPv6 (::ffff:a.b.c.d) → validate the embedded v4
  const mapped = addr.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  return false;
}

function isPrivateAddress(ip, family) {
  return family === 6 ? isPrivateIPv6(ip) : isPrivateIPv4(ip);
}

// Detect whether a hostname is a bare IP literal (v4 or v6).
function isIpLiteral(host) {
  const h = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return true;
  if (h.includes(':')) return true; // IPv6 literal
  return false;
}

const PROXY_ALLOW_HTTP = process.env.PROXY_ALLOW_HTTP === 'true';
const PROXY_TIMEOUT_MS = 8000;
const PROXY_MAX_BYTES = 1024 * 1024; // 1MB

async function assertSafeProxyTarget(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw { status: 400, message: 'Invalid URL' };
  }

  // (c) scheme allowlist
  if (parsed.protocol !== 'https:' && !(PROXY_ALLOW_HTTP && parsed.protocol === 'http:')) {
    throw { status: 400, message: 'Only https URLs are allowed' };
  }

  const host = parsed.hostname;

  // Block obvious localhost aliases and *.internal / *.local before any lookup.
  const lowered = host.toLowerCase();
  if (
    lowered === 'localhost' ||
    lowered.endsWith('.internal') ||
    lowered.endsWith('.local')
  ) {
    throw { status: 403, message: 'Host not allowed' };
  }

  // (c) reject literal IP hosts outright — docs are served from named hosts.
  if (isIpLiteral(host)) {
    throw { status: 403, message: 'IP-literal hosts are not allowed' };
  }

  // Resolve the hostname and ensure EVERY resolved address is public. This is
  // the anti-rebinding check: a hostname that resolves to 127.0.0.1 / 10.x /
  // 169.254.x etc. is rejected here.
  let addresses;
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch {
    throw { status: 502, message: 'Could not resolve host' };
  }
  if (!addresses.length) {
    throw { status: 502, message: 'Could not resolve host' };
  }
  for (const { address, family } of addresses) {
    if (isPrivateAddress(address, family)) {
      throw { status: 403, message: 'Host resolves to a private address' };
    }
  }
}

app.get('/api/proxy', async (req, res) => {
  const { url } = req.query;
  if (!url || typeof url !== 'string') {
    return res.status(400).json({ error: 'URL is required' });
  }

  try {
    await assertSafeProxyTarget(url);
  } catch (guard) {
    if (guard && guard.status) {
      return res.status(guard.status).json({ error: guard.message });
    }
    return res.status(400).json({ error: 'Invalid URL' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: 'error', // don't silently follow redirects to an internal host
      headers: { 'User-Agent': 'nebu-docs-proxy/1.0' },
    });
    if (!response.ok) {
      return res.status(502).json({ error: `Upstream responded ${response.status}` });
    }

    // (d) 1MB response cap — stream and abort if the body grows past the limit.
    const reader = response.body?.getReader();
    if (!reader) {
      return res.status(502).json({ error: 'Empty response body' });
    }
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > PROXY_MAX_BYTES) {
        controller.abort();
        return res.status(413).json({ error: 'Response exceeds 1MB limit' });
      }
      chunks.push(Buffer.from(value));
    }
    res.type('text/plain').send(Buffer.concat(chunks).toString('utf8'));
  } catch (error) {
    if (error?.name === 'AbortError') {
      return res.status(504).json({ error: 'Upstream fetch timed out' });
    }
    console.error('[proxy] Error fetching URL:', error?.message || error);
    res.status(502).json({ error: 'Failed to fetch URL' });
  } finally {
    clearTimeout(timeout);
  }
});

// Phase 1: Platform services check
app.post('/api/platform-check', (req, res) => {
  res.json({
    anthropic: !!ANTHROPIC_API_KEY,
    googlePsi: !!GOOGLE_PSI_KEY,
    cloudflare: !!CLOUDFLARE_API_KEY,
    vercel: !!VERCEL_TOKEN,
    resend: !!RESEND_API_KEY,
    supabase: !!(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY),
  });
});

// ---------------------------------------------------------------------------
// Phase 2: Server-side compilation
// ---------------------------------------------------------------------------

// Caché module-level de credenciales Supabase por projectId, TTL 60s. Evita
// pegarle a forge_projects en cada keystroke del preview. El caso null (sin
// credenciales) no se cachea: mismo espíritu que esmShCache.
const dbCredentialsCache = new Map();
const DB_CREDENTIALS_TTL_MS = 60000;

async function getDbCredentialsForProject(projectId) {
  const cached = dbCredentialsCache.get(projectId);
  if (cached && (Date.now() - cached.fetchedAt) < DB_CREDENTIALS_TTL_MS) {
    return cached.credentials;
  }
  try {
    const { data: project, error } = await supabaseAdmin
      .from('forge_projects')
      .select('supabase_project_url, supabase_anon_key')
      .eq('id', projectId)
      .single();
    if (error || !project?.supabase_project_url || !project?.supabase_anon_key) {
      return null;
    }
    const credentials = { url: project.supabase_project_url, anonKey: project.supabase_anon_key };
    dbCredentialsCache.set(projectId, { credentials, fetchedAt: Date.now() });
    return credentials;
  } catch (err) {
    console.error('[compile] Error fetching db credentials:', err?.message || err);
    return null;
  }
}

// Revisión de tipos (bucket 6, 2026-09-29): mismo veredicto que `tsc -b` en
// Vercel, con las librerías exactas de la plantilla (server/typeenv). Corre en
// un hilo aparte (server/typecheckPool.js). Fail-open: si no está disponible
// responde { available: false } y el Verifier sigue como antes.
//
// APAGADA POR DEFECTO (2026-09-30): en Render 512 MB una revisión necesita
// >230 MB de heap y el hilo moría con ERR_WORKER_OUT_OF_MEMORY tras ~80 s de
// espera por turno. Decisión de Samuel: Vercel revisa al publicar (ver
// /api/deploy). WYRD_TYPECHECK=on la vuelve a prender (instancia con más RAM).
const TYPECHECK_ENABLED = (process.env.WYRD_TYPECHECK ?? '').toLowerCase() === 'on';

app.post('/api/typecheck', async (req, res) => {
  if (!TYPECHECK_ENABLED) {
    return res.json({ available: false, reason: 'disabled (WYRD_TYPECHECK != on)' });
  }
  const { files, autoFix } = req.body ?? {};
  if (!files || typeof files !== 'object') {
    return res.status(400).json({ error: 'files object is required' });
  }
  const result = await runTypecheck(files, { autoFix: autoFix !== false });
  if (result.available) {
    console.log(`[typecheck] ${result.errors.length} errores, ${result.autoFixed} auto-arreglados, ` +
      `${result.unverifiable.length} no verificables, ${result.durationMs} ms`);
  } else {
    console.warn('[typecheck] no disponible:', result.reason);
  }
  res.json(result);
});

// Últimas compilaciones exitosas (server/compileCache.js): el Verifier y el
// preview compilaban dos veces los mismos archivos tras cada cambio.
const compileCache = createCompileCache();

// Medición (2026-10-01): verify tardaba 13–35 s en el camino simple y ~5.5 s
// en el de planes. Cuántas compilaciones corren a la vez en esta instancia.
let compilesInFlight = 0;

app.post('/api/compile', async (req, res) => {
  const arrivedAt = Date.now();
  const { files, projectId } = req.body;
  req.setTimeout(30000);
  if (!files || typeof files !== 'object') {
    return res.status(400).json({ error: 'files object is required' });
  }
  if (projectId && !(await requireProjectOwnership(req, res, projectId))) return;

  let dbCredentials = null;
  if (projectId && supabaseAdmin) {
    dbCredentials = await getDbCredentialsForProject(projectId);
  }
  console.log('[compile] endpoint hit, file count:', Object.keys(req.body?.files ?? {}).length, 'projectId:', projectId || 'none', 'db:', dbCredentials ? 'yes' : 'no');
  // CAMBIO 5 — observabilidad del compile. Los 502 del gateway (OOM/timeout de
  // Render) NO son logueables por este proceso — mueren en la puerta de enlace —
  // pero sí podemos loguear cada error REAL de compilación y cada compile de
  // duración anómala (>10s), que suele preceder a esos 502 bajo carga.
  const startedAt = Date.now();
  const cacheKey = compileCacheKey(files, dbCredentials);
  const cached = compileCache.get(cacheKey);
  const fileCount = Object.keys(files).length;
  const purpose = String(req.headers['x-compile-purpose'] ?? 'otro').slice(0, 16);
  if (cached) {
    console.log(`[compile] ${purpose} · cache hit · ${fileCount} archivos · preparación ${((startedAt - arrivedAt) / 1000).toFixed(1)}s`);
    return res.json(cached);
  }
  compilesInFlight++;
  const inFlightAtStart = compilesInFlight;
  try {
    const result = await compileFiles(files, dbCredentials);
    const durationMs = Date.now() - startedAt;
    console.log(`[compile] ${purpose} · ${fileCount} archivos · preparación ${((startedAt - arrivedAt) / 1000).toFixed(1)}s · esbuild ${(durationMs / 1000).toFixed(1)}s · a la vez: ${inFlightAtStart}${result.error ? ' · con error' : ''}`);
    if (durationMs > 10000) {
      console.warn(`[compile] SLOW: ${durationMs}ms (file count: ${Object.keys(files).length})`);
    }
    if (result.error) {
      // Una línea por error real de compilación (primeras ~200 chars).
      console.error('[compile] ERROR:', String(result.error).slice(0, 200));
      return res.status(400).json({ error: result.error, errorDetails: result.errorDetails, errorDetail: result.errorDetail ?? null, errorDetailList: result.errorDetailList ?? null });
    }
    // CAMBIO 2 — oidMap (slug → path completo) viaja junto al html para que el
    // consumidor (PR-2) pueda resolver un data-oid del DOM a su archivo real.
    const payload = { html: result.html, oidMap: result.oidMap ?? {}, oidLines: result.oidLines ?? {} };
    compileCache.set(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    if (durationMs > 10000) {
      console.warn(`[compile] SLOW: ${durationMs}ms before throw (file count: ${Object.keys(files).length})`);
    }
    console.error('[compile] ERROR:', String(err?.message || err).slice(0, 200));
    res.status(500).json({ error: err.message || 'Unexpected compile error' });
  } finally {
    compilesInFlight--;
  }
});

// ---------------------------------------------------------------------------
// Phase 3: Managed deployment via Vercel
// ---------------------------------------------------------------------------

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
      withFormEnv(withProductionSupabaseEnv(applyProductionSupabaseClient(withPrivacyFixes(withCurrentSiteFact(files))), dbCredentials), { origin: APP_URL, projectId })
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

// ---------------------------------------------------------------------------
// Phase 4: Cloudflare domain management
// ---------------------------------------------------------------------------

const DOMAIN_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9-_.]+\.[a-zA-Z]{2,}$/;

app.post('/api/domains/:projectId', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  const { domain } = req.body;

  if (!domain || !DOMAIN_REGEX.test(domain)) {
    return res.status(400).json({ error: 'Invalid domain format' });
  }

  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });

  // Get project's deployment URL
  const { data: project } = await supabaseAdmin
    .from('forge_projects')
    .select('deployment_url')
    .eq('id', projectId)
    .single();

  if (!project?.deployment_url) {
    return res.status(400).json({ error: 'Deploy the project first before adding a domain' });
  }

  if (!CLOUDFLARE_API_KEY) {
    // Insert as pending without CF record
    const { data: domainRow, error } = await supabaseAdmin
      .from('forge_domains')
      .insert({ project_id: projectId, domain, status: 'pending' })
      .select()
      .single();
    if (error) return res.status(500).json({ error: error.message });
    return res.json({ id: domainRow.id, domain, status: 'pending' });
  }

  // F1 (2026-10-25): sólo dominios ASIGNADOS a este proyecto (forge_domain_grants) o traídos de afuera; los demás dominios de
  // la cuenta de Cloudflare de Nebu (de otros clientes) se rechazan sin escribir nada. F2: ya asignado, se registra en el
  // proyecto de Vercel y se escriben (sin proxy) SÓLO los registros del sitio; «activo» llega cuando Vercel verifica.
  if (!CLOUDFLARE_ACCOUNT_ID) return res.status(503).json({ error: 'Cloudflare account not configured', code: 'UNAVAILABLE' });
  let row = null;
  try {
    const r = await connectDomain({
      projectId, rawDomain: domain, token: CLOUDFLARE_API_KEY, accountId: CLOUDFLARE_ACCOUNT_ID,
      grantsFor: async (names) => {
        const { data, error } = await supabaseAdmin.from('forge_domain_grants').select('domain, project_id, zone_id').in('domain', names);
        if (error) throw Object.assign(new Error(`grants: ${error.message}`), { code: 'GRANTS_UNAVAILABLE' }); // sin tabla: nada pasa
        return data ?? [];
      },
      insertGrant: async (g) => {
        const { error } = await supabaseAdmin.from('forge_domain_grants').insert(g);
        if (error) throw new Error(`grant insert: ${error.message}`);
      },
      insertDomain: async (d) => {
        const { data, error } = await supabaseAdmin.from('forge_domains').insert(d).select().single();
        if (error) throw new Error(`domain insert: ${error.message}`);
        row = data;
      },
    });
    let status = 'pending';
    const v = vercelFor(projectId);
    if (v) {
      try {
        const site = await connectSite({ domain: r.domain, zone: r.zone, v, cfToken: CLOUDFLARE_API_KEY });
        if (site.verified) status = 'active';
      } catch (siteErr) {
        // Sin sitio conectado no queda una fila a medias: se quita (lo que Wyrd escribió ya se deshizo dentro de connectSite).
        if (row?.id) await supabaseAdmin.from('forge_domains').delete().eq('id', row.id);
        throw siteErr;
      }
      if (status === 'active') {
        await supabaseAdmin.from('forge_domains').update({ status: 'active' }).eq('id', row.id);
        void syncAuthSiteUrl(projectId, `https://${siteTargets(r.domain, r.zone.name).primary}`);
        retireVercelAddressSoon(projectId);
      }
    }
    console.log(`[Domains] ${projectId} · ${r.domain} conectado (${r.external ? 'de afuera, zona nueva' : 'asignado'}, ${status}${v ? '' : ', sin Vercel configurado'})`);
    res.json({ id: row?.id, domain: r.domain, status, nameServers: r.nameServers ?? null });
  } catch (err) {
    const code = err?.code;
    if (code === 'BAD_DOMAIN') return res.status(400).json({ error: 'Invalid domain format', code });
    if (code === 'NOT_GRANTED') {
      console.warn(`[Domains] ${projectId} · rechazado: dominio no asignado a este proyecto`);
      return res.status(403).json({ error: 'Este dominio no está asignado a este proyecto.', code });
    }
    if (code === 'GRANTS_UNAVAILABLE') return res.status(503).json({ error: 'Domain assignments not available', code });
    if (code === 'DNS_CONFLICT') {
      console.warn(`[Domains] ${projectId} · el dominio ya tiene registros que chocan; no se escribió nada`);
      return res.status(409).json({ error: 'El dominio ya tiene registros DNS que chocan con el sitio. Quítalos y vuelve a intentar.', code, conflicts: err.conflicts ?? [] });
    }
    console.error('[Domains] no se pudo conectar:', err?.message ?? err);
    res.status(502).json({ error: 'No se pudo conectar el dominio', code: code ?? 'CONNECT_FAILED', vercelCode: err?.vercelCode ?? null });
  }
});

/** Config de Vercel para el proyecto publicado `nebu-<id>`; null si no hay token de Vercel. */
function vercelFor(projectId) {
  return VERCEL_TOKEN ? { token: VERCEL_TOKEN, teamId: VERCEL_TEAM_ID, projectName: `nebu-${projectId}` } : null;
}

/** V2 (2026-11-11): un dominio quedó ACTIVO (Vercel lo verificó) → se quita la dirección *.vercel.app y el dominio pasa a ser deployment_url. Mejor esfuerzo, no lanza (server/vercelAddress.js). */
function retireVercelAddressSoon(projectId) {
  void retireVercelAddressFor({
    vercel: vercelFor(projectId),
    siteUrlFor: () => siteUrlFor(projectId, null),
    saveUrl: async (url) => { await supabaseAdmin.from('forge_projects').update({ deployment_url: url }).eq('id', projectId); },
  });
}

/** Supabase Auth del proyecto conoce el dominio propio (los enlaces de los correos de cuenta llevan al dominio). No lanza. */
async function syncAuthSiteUrl(projectId, siteUrl) {
  try {
    if (!supabaseAdmin || !SUPABASE_MANAGEMENT_TOKEN) return;
    const { data } = await supabaseAdmin.from('forge_projects').select('supabase_project_ref').eq('id', projectId).single();
    if (data?.supabase_project_ref) await configureAuthSiteUrl(data.supabase_project_ref, SUPABASE_MANAGEMENT_TOKEN, siteUrl);
  } catch (err) {
    console.warn('[Domains] no se pudo avisar a Supabase Auth del dominio:', err?.message ?? err);
  }
}

/** Dirección principal del sitio: el dominio propio activo (sin www) o, si no hay, la de Vercel. */
async function siteUrlFor(projectId, deploymentUrl) {
  try {
    const { data } = await supabaseAdmin.from('forge_domains').select('domain').eq('project_id', projectId).eq('status', 'active').order('created_at', { ascending: true });
    const first = (data ?? []).map((d) => String(d.domain).replace(/^www\./, ''))[0];
    return first ? `https://${first}` : deploymentUrl;
  } catch { return deploymentUrl; }
}

// Comprar un dominio por la API de Registrar de Cloudflare (F4). GASTA DINERO REAL de Nebu: tope de precio, confirmación escrita,
// sólo `standard` (server/domainPurchase.js). El dominio comprado queda asignado a ESTE proyecto.
const MAX_DOMAIN_PRICE = Number(process.env.DOMAIN_MAX_PRICE_USD) || DEFAULT_MAX_PRICE_USD;

app.get('/api/domains/:projectId/search', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!CLOUDFLARE_API_KEY || !CLOUDFLARE_ACCOUNT_ID) return res.status(503).json({ error: 'Domain purchase not configured', code: 'UNAVAILABLE' });
  try {
    const results = await searchDomains({ token: CLOUDFLARE_API_KEY, accountId: CLOUDFLARE_ACCOUNT_ID, q: req.query.q, maxPrice: MAX_DOMAIN_PRICE });
    res.json({ maxPrice: MAX_DOMAIN_PRICE, results });
  } catch (err) {
    if (err?.code === 'BAD_QUERY') return res.status(400).json({ error: 'Escribe un nombre para buscar', code: 'BAD_QUERY' });
    console.warn(`[Domains] ${projectId} · falló la búsqueda:`, err?.message ?? err);
    res.status(502).json({ error: 'No se pudo buscar', code: 'SEARCH_FAILED' });
  }
});

app.post('/api/domains/:projectId/purchase', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin || !CLOUDFLARE_API_KEY || !CLOUDFLARE_ACCOUNT_ID) return res.status(503).json({ error: 'Domain purchase not configured', code: 'UNAVAILABLE' });
  const { domain, confirm } = req.body ?? {};
  try {
    const r = await purchaseDomain({ token: CLOUDFLARE_API_KEY, accountId: CLOUDFLARE_ACCOUNT_ID, name: domain, confirm, maxPrice: MAX_DOMAIN_PRICE });
    console.log(`[Domains] COMPRA ${projectId} · ${r.domain} · ${r.price} USD · ${r.state}`);
    const { error } = await supabaseAdmin.from('forge_domain_grants').insert({ domain: r.domain, project_id: projectId, zone_id: r.zone.id, source: 'assigned' });
    if (error) {
      console.error(`[Domains] ¡${r.domain} SE COMPRÓ pero no se pudo asignar al proyecto ${projectId}! Asígnalo con scripts/domainAssign.mjs:`, error.message);
      return res.status(500).json({ error: 'El dominio se compró pero no se pudo asignar al proyecto. Avisa al equipo.', code: 'BOUGHT_NOT_ASSIGNED', domain: r.domain });
    }
    res.json({ domain: r.domain, price: r.price, state: r.state });
  } catch (err) {
    const code = err?.code;
    console.warn(`[Domains] ${projectId} · compra no realizada: ${code ?? err?.message}${code ? ` · ${err?.message}` : ''}${err?.state ? ` (${err.state})` : ''}${err?.detail ? ` · Cloudflare dice: ${err.detail}` : ''}`);
    const map = { BAD_DOMAIN: 400, CONFIRM_MISMATCH: 400, ALREADY_OWNED: 409, BUSY: 409, NOT_REGISTRABLE: 409, NOT_BUYABLE: 422, EXTENSION_NEEDS_DATA: 422 };
    if (map[code]) return res.status(map[code]).json({ error: 'No se compró', code, reason: err.reason ?? null, price: err.price ?? null });
    if (code === 'NOT_COMPLETED') return res.status(502).json({ error: 'El registro no terminó. Revisa Cloudflare antes de volver a intentar.', code, state: err.state });
    res.status(502).json({ error: 'No se pudo comprar', code: code ?? 'PURCHASE_FAILED', detail: err?.detail ?? null });
  }
});

// Dominios asignados a este proyecto (para elegir en «Ajustes → Dominio»). Nunca lista los de otros proyectos.
app.get('/api/domains/:projectId/grants', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.json([]);
  const { data, error } = await supabaseAdmin.from('forge_domain_grants').select('domain, source').eq('project_id', projectId).order('domain');
  res.json(error ? [] : data ?? []);
});

/**
 * F2: «activo» = Vercel dice que el dominio está verificado (no sólo que el nombre resuelva). Un dominio traído de afuera
 * muestra sus nameservers mientras Cloudflare no active la zona. Devuelve las filas con el estado al día.
 */
async function refreshPendingDomains(projectId, domains) {
  const { data: grants } = CLOUDFLARE_API_KEY
    ? await supabaseAdmin.from('forge_domain_grants').select('domain, project_id, zone_id, source').eq('project_id', projectId)
    : { data: [] };
  const v = vercelFor(projectId);

  return Promise.all(
    domains.map(async (d) => {
      if (d.status !== 'pending') return d;
      const g = grantCovering(grants ?? [], d.domain);
      if (g?.zone_id) {
        if (v) {
          let st = null;
          try { st = await verifyVercelDomain({ v, domain: siteTargets(d.domain, g.domain).primary }); } catch { /* se queda pendiente */ }
          if (st?.verified) {
            await supabaseAdmin.from('forge_domains').update({ status: 'active' }).eq('id', d.id);
            void syncAuthSiteUrl(projectId, `https://${siteTargets(d.domain, g.domain).primary}`);
            retireVercelAddressSoon(projectId);
            return { ...d, status: 'active' };
          }
        }
        const z = g.source === 'external' ? await zoneInfo({ token: CLOUDFLARE_API_KEY, zoneId: g.zone_id }) : null;
        return { ...d, nameServers: z && z.status !== 'active' ? z.nameServers : null };
      }
      try {
        await dns.resolve(d.domain);
        await supabaseAdmin.from('forge_domains').update({ status: 'active' }).eq('id', d.id);
        return { ...d, status: 'active' };
      } catch {
        return d;
      }
    })
  );
}

app.get('/api/domains/:projectId', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.json([]);

  const { data: domains } = await supabaseAdmin
    .from('forge_domains')
    .select('*')
    .eq('project_id', projectId)
    .order('created_at', { ascending: true });

  if (!domains) return res.json([]);

  const updated = await refreshPendingDomains(projectId, domains);

  res.json(updated);
});

app.delete('/api/domains/:domainId', async (req, res) => {
  const { domainId } = req.params;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });

  // Verify ownership
  const { data: domain } = await supabaseAdmin
    .from('forge_domains')
    .select('*, forge_projects(user_id)')
    .eq('id', domainId)
    .single();

  if (!domain) return res.status(404).json({ error: 'Domain not found' });
  if (domain.forge_projects?.user_id !== req.userId) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  // F2: se quita de Vercel y SÓLO los registros que Wyrd creó (con su marca); nada más de la zona se toca.
  const v = vercelFor(domain.project_id);
  if (CLOUDFLARE_API_KEY && v) {
    try {
      const { data: gs } = await supabaseAdmin.from('forge_domain_grants').select('domain, project_id, zone_id').eq('project_id', domain.project_id);
      const g = grantCovering(gs ?? [], domain.domain);
      if (g?.zone_id) await disconnectSite({ domain: domain.domain, zone: { id: g.zone_id, name: g.domain }, v, cfToken: CLOUDFLARE_API_KEY });
    } catch (err) {
      console.error('[Domains] no se pudo desconectar del sitio:', err?.message ?? err);
    }
  }

  await supabaseAdmin.from('forge_domains').delete().eq('id', domainId);
  res.status(204).send();
});

// ---------------------------------------------------------------------------
// Phase 5: Per-project database provisioning
// ---------------------------------------------------------------------------

function generateRandomPassword(length = 24) {
  return crypto.randomBytes(length).toString('base64').slice(0, length);
}

// La base "se termina sola" (2026-10-13, server/ensureProjectDb.js): la
// dirección se guarda en cuanto Supabase acepta crearla y cada paso mira si ya
// está hecho. Antes la dirección se guardaba al FINAL y un corte (Supabase
// lento, Render reiniciando) dejaba la base viva, cobrando y sin dueño.
//
// Una sola corrida por proyecto a la vez (2026-10-12): la base se pide desde
// el build, Ajustes, el panel y "Aplicar"; dos a la vez creaban dos proyectos
// de Supabase cobrando. La segunda espera a la primera.
const provisionInFlight = new Map();
// Último intento AUTOMÁTICO fallido por proyecto: el panel no reintenta en
// bucle una base rota; eso queda para "Reparar".
const autoEnsureFailedAt = new Map();
const AUTO_ENSURE_COOLDOWN_MS = 10 * 60 * 1000;

const managementHeaders = () => ({
  Authorization: `Bearer ${SUPABASE_MANAGEMENT_TOKEN}`,
  'Content-Type': 'application/json',
});

function ensureDeps(projectId) {
  return {
    createProject: async () => {
      const resp = await fetch('https://api.supabase.com/v1/projects', {
        method: 'POST',
        headers: managementHeaders(),
        body: JSON.stringify({
          name: `nebu-${projectId.slice(0, 8)}`,
          organization_id: SUPABASE_ORG_ID,
          region: 'us-east-1',
          db_pass: generateRandomPassword(24),
        }),
      });
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok || !body?.id) return { ok: false, error: body?.message || 'Failed to provision database' };
      // En el log ANTES de guardarla: si guardar falla, el ref queda rastreable.
      console.log(`[DB Ensure] ${projectId} Supabase aceptó crear ref=${body.id}`);
      return { ok: true, ref: body.id };
    },
    getStatus: async (ref) => {
      try {
        const resp = await fetch(`https://api.supabase.com/v1/projects/${ref}`, { headers: managementHeaders() });
        return (await resp.json().catch(() => null))?.status ?? null;
      } catch {
        return null;
      }
    },
    getKeys: async (ref) => {
      const resp = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys`, { headers: managementHeaders() });
      const keys = await resp.json().catch(() => []);
      const list = Array.isArray(keys) ? keys : [];
      return {
        anon: list.find((k) => k.name === 'anon')?.api_key ?? '',
        service: list.find((k) => k.name === 'service_role')?.api_key ?? '',
      };
    },
    save: async (patch) => {
      const { error } = await supabaseAdmin.from('forge_projects').update(patch).eq('id', projectId);
      if (error) throw new Error(`save failed: ${error.message}`);
    },
    probeContract: async (url, serviceKeyEnc) => {
      try {
        const client = createClient(url, decryptAES256(serviceKeyEnc), {
          auth: { autoRefreshToken: false, persistSession: false },
        });
        const { data, error } = await client.rpc('exec_sql', { query: 'select 1 as ok' });
        return !error && Array.isArray(data) && data[0]?.ok === 1;
      } catch {
        return false;
      }
    },
    // Con reintentos (2026-10-12): Supabase acepta SQL unos segundos DESPUÉS
    // de marcar el proyecto como listo (28P01 en la clínica 1784bf54).
    bootstrap: (ref) => bootstrapProjectWithRetry(ref, SUPABASE_MANAGEMENT_TOKEN),
    encrypt: encryptAES256,
    log: (msg) => console.log(msg),
  };
}

async function ensureProjectDbJob(projectId, create) {
  try {
    const { data: row, error } = await supabaseAdmin
      .from('forge_projects')
      .select('supabase_project_ref, supabase_project_url, supabase_anon_key, supabase_service_role_key_enc')
      .eq('id', projectId)
      .single();
    if (error || !row) return { state: 'failed', status: 404, error: 'project_not_found' };
    const result = await ensureProjectDb(
      {
        ref: row.supabase_project_ref,
        url: row.supabase_project_url,
        anonKey: row.supabase_anon_key,
        serviceKeyEnc: row.supabase_service_role_key_enc,
      },
      ensureDeps(projectId),
      { create }
    );
    if (result.state === 'ready') {
      const tries = result.attempts ? `, intentos: ${result.attempts}` : '';
      console.log(`[DB Ensure] ${projectId} ref=${result.ref} lista (contrato: ${result.contract}${tries})`);
    } else if (result.state === 'preparing') {
      console.log(`[DB Ensure] ${projectId} ref=${result.ref} Supabase sigue preparándola`);
    } else if (result.state === 'failed') {
      // Mensaje COMPLETO sólo aquí, en el log del servidor.
      const marker = result.error.startsWith('bootstrap_failed') ? 'BOOTSTRAP_FAILED' : 'ENSURE_FAILED';
      console.error(`[DB Ensure] [${marker}:${result.ref ?? 'none'}] ${projectId} ${result.error}`);
    }
    return result;
  } catch (err) {
    console.error(`[DB Ensure] [ENSURE_FAILED:unknown] ${projectId}`, err.message);
    return { state: 'failed', status: 500, error: 'ensure_error' };
  }
}

/** create:false = sólo terminar una base que ya existe (Reparar, panel, Aplicar). */
function runEnsure(projectId, { create = true } = {}) {
  let job = provisionInFlight.get(projectId);
  if (!job) {
    job = ensureProjectDbJob(projectId, create).finally(() => provisionInFlight.delete(projectId));
    provisionInFlight.set(projectId, job);
  }
  return job;
}

/** El panel la dispara en segundo plano cuando la base está a medias. */
function kickAutoEnsure(projectId) {
  if (provisionInFlight.has(projectId)) return;
  const failedAt = autoEnsureFailedAt.get(projectId);
  if (failedAt && Date.now() - failedAt < AUTO_ENSURE_COOLDOWN_MS) return;
  runEnsure(projectId, { create: false }).then((r) => {
    if (r.state === 'failed') autoEnsureFailedAt.set(projectId, Date.now());
    else autoEnsureFailedAt.delete(projectId);
  });
}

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
app.delete('/api/projects/:projectId', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data: project } = await supabaseAdmin
    .from('forge_projects')
    .select('supabase_project_ref')
    .eq('id', projectId)
    .single();
  const ref = project?.supabase_project_ref ?? null;
  const { status, body } = await deleteProjectWithDatabase({
    ref,
    mainRef: refFromSupabaseUrl(SUPABASE_URL),
    token: SUPABASE_MANAGEMENT_TOKEN,
    fetchImpl: fetch,
    deleteRow: () => supabaseAdmin.from('forge_projects').delete().eq('id', projectId),
  });
  console.log(`[projects/delete] ${projectId} ref=${ref ?? 'none'} → ${status}`);
  res.status(status).json(body);
});

// Reparar / terminar una base a medias (2026-10-12, 2026-10-13): completa lo
// que falte en ESA base (llaves, contrato). Nunca crea otra ni cobra más.
// También lo usa "Aplicar migración" antes de ejecutar el SQL.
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

// Bases `nebu-…` en Supabase que ningún proyecto reclama (2026-10-13). Sólo
// las lista, para el admin: borrarlas es decisión humana, en Supabase.
app.get('/api/admin/orphan-databases', async (req, res) => {
  if (!(await requirePlatformAdmin(req, res))) return;
  if (!SUPABASE_MANAGEMENT_TOKEN) return res.status(503).json({ error: 'Database provisioning not configured' });
  try {
    const resp = await fetch('https://api.supabase.com/v1/projects', { headers: managementHeaders() });
    if (!resp.ok) return res.status(502).json({ error: 'supabase_list_failed' });
    const all = await resp.json().catch(() => []);
    const { data: rows, error } = await supabaseAdmin
      .from('forge_projects')
      .select('supabase_project_ref')
      .not('supabase_project_ref', 'is', null);
    if (error) return res.status(500).json({ error: 'projects_read_failed' });
    const orphans = findOrphanDatabases(
      Array.isArray(all) ? all : [],
      (rows ?? []).map((r) => r.supabase_project_ref),
      { orgId: SUPABASE_ORG_ID, mainRef: refFromSupabaseUrl(SUPABASE_URL) }
    );
    console.log(`[DB Orphans] ${orphans.length} sin proyecto${orphans.length ? `: ${orphans.map((o) => o.ref).join(', ')}` : ''}`);
    res.json({ orphans });
  } catch (err) {
    console.error('[DB Orphans] Error:', err.message);
    res.status(500).json({ error: 'orphans_failed' });
  }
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
async function executeProjectSql(projectId, sql) {
  const { data: project } = await supabaseAdmin
    .from('forge_projects')
    .select('supabase_project_url, supabase_service_role_key_enc')
    .eq('id', projectId)
    .single();

  if (!project?.supabase_project_url || !project?.supabase_service_role_key_enc) {
    return { notProvisioned: true };
  }

  const serviceRoleKey = decryptAES256(project.supabase_service_role_key_enc);
  const projectClient = createClient(project.supabase_project_url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // PASO 1 — SQL del usuario, sin cambios. Siempre corre antes del barrido.
  const { data, error } = await projectClient.rpc('exec_sql', { query: sql });

  // PASO 2/3 — barrido de RLS. Aislado en su propio try/catch: un fallo aquí
  // NUNCA debe tumbar { data, error } del paso 1, sólo queda en rlsSweep.error.
  const rlsSweep = { tables: [], swept: false, error: null };
  try {
    const RLS_STATE_QUERY = `
      select c.relname as table_name,
             c.relrowsecurity as rls_on,
             coalesce(obj_description(c.oid,'pg_class') like '%wyrd:read=public%', false) as marked_public,
             exists (select 1 from pg_policies p
                     where p.schemaname='public' and p.tablename=c.relname
                       and p.policyname='wyrd_public_read') as has_read_policy,
             -- 2026-10-25: «lectura pública» también para quien inició sesión (antes sólo anon: una clienta con cuenta veía MENOS que una visitante)
             exists (select 1 from pg_policies p
                     where p.schemaname='public' and p.tablename=c.relname
                       and p.policyname='wyrd_public_read'
                       and p.roles @> array['authenticated']::name[]) as read_covers_auth
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname='public' and c.relkind='r'
      order by c.relname
    `;

    const stateResult = await projectClient.rpc('exec_sql', { query: RLS_STATE_QUERY });
    if (stateResult.error) throw new Error(stateResult.error.message || String(stateResult.error));
    let tables = stateResult.data ?? [];

    const needsSweepTables = tables.filter(
      (t) => t.rls_on === false || (t.marked_public === true && (t.has_read_policy === false || t.read_covers_auth === false))
    );

    if (needsSweepTables.length > 0) {
      const RLS_SWEEP_SQL = `
        do $wyrd_rls$
        declare r record;
        begin
          for r in
            select c.relname from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relkind='r' and not c.relrowsecurity
          loop
            execute format('alter table public.%I enable row level security', r.relname);
          end loop;

          for r in
            select c.relname from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relkind='r'
              and obj_description(c.oid,'pg_class') like '%wyrd:read=public%'
              and not exists (select 1 from pg_policies p
                              where p.schemaname='public' and p.tablename=c.relname
                                and p.policyname='wyrd_public_read')
          loop
            execute format('create policy wyrd_public_read on public.%I for select to anon, authenticated using (true)', r.relname);
          end loop;

          for r in
            select c.relname from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname='public' and c.relkind='r'
              and obj_description(c.oid,'pg_class') like '%wyrd:read=public%'
              and exists (select 1 from pg_policies p
                          where p.schemaname='public' and p.tablename=c.relname
                            and p.policyname='wyrd_public_read'
                            and not (p.roles @> array['authenticated']::name[]))
          loop
            execute format('alter policy wyrd_public_read on public.%I to anon, authenticated', r.relname);
          end loop;
        end
        $wyrd_rls$;
      `;

      const sweepResult = await projectClient.rpc('exec_sql', { query: RLS_SWEEP_SQL });
      if (sweepResult.error) throw new Error(sweepResult.error.message || String(sweepResult.error));

      const rereadResult = await projectClient.rpc('exec_sql', { query: RLS_STATE_QUERY });
      if (rereadResult.error) throw new Error(rereadResult.error.message || String(rereadResult.error));
      tables = rereadResult.data ?? [];
      rlsSweep.swept = true;

      console.log(
        `[RLS_SWEEP:${projectId}] tables affected: ${needsSweepTables.map((t) => t.table_name).join(', ')}`
      );
    }

    rlsSweep.tables = tables;
  } catch (sweepErr) {
    console.error(`[RLS_SWEEP:${projectId}] Error:`, sweepErr.message || sweepErr);
    rlsSweep.error = sweepErr.message || String(sweepErr);
  }

  return { data, error, rlsSweep };
}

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

async function projectRefOf(projectId) {
  const { data } = await supabaseAdmin.from('forge_projects').select('supabase_project_ref').eq('id', projectId).maybeSingle();
  return data?.supabase_project_ref ?? null;
}

/** D2: tablas del sitio con sus columnas y su modo de acceso (Catálogo / Buzón / Privada). Solo lectura. */
async function readSiteDbSchema(projectId) {
  const { data: project } = await supabaseAdmin
    .from('forge_projects')
    .select('supabase_project_url, supabase_service_role_key_enc')
    .eq('id', projectId)
    .single();
  if (!project?.supabase_project_url || !project?.supabase_service_role_key_enc) return [];
  const projectClient = createClient(project.supabase_project_url, decryptAES256(project.supabase_service_role_key_enc), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await projectClient.rpc('exec_sql', { query: SCHEMA_QUERY });
  if (error) throw new Error(error.message ?? String(error));
  return shapeSchema(data);
}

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

// ---------------------------------------------------------------------------
// Despliegue de una Edge Function generada por la IA, contra la Supabase DEL
// PROYECTO GENERADO — nunca la principal (ver AVISO en server/edgeFunctionDeploy.js).
// Antes de esto, SupabaseService.deployEdgeFunction() era un mock (sólo
// console.log): el archivo se escribía en el proyecto pero jamás llegaba a
// existir en ninguna Supabase real.
// ---------------------------------------------------------------------------
app.post('/api/projects/:projectId/edge-functions/deploy', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  if (!SUPABASE_MANAGEMENT_TOKEN) {
    return res.status(503).json({ error: 'Edge function deploy not configured' });
  }

  const { slug, code } = req.body || {};

  const { data: project } = await supabaseAdmin
    .from('forge_projects')
    .select('supabase_project_ref')
    .eq('id', projectId)
    .single();

  // REGLA DURA: sin `supabase_project_ref` no hay a qué desplegar. Nunca cae a
  // VITE_SUPABASE_URL, a un ref por defecto, ni al proyecto principal — ese
  // fallback es exactamente el bug que este endpoint existe para matar.
  const ref = project?.supabase_project_ref;
  const decision = validateEdgeFunctionDeployRequest({ slug, code, projectRef: ref });
  if (!decision.ok) {
    return res.status(decision.status).json({ error: decision.error, code: decision.code });
  }

  try {
    await deployEdgeFunctionViaManagement(ref, SUPABASE_MANAGEMENT_TOKEN, slug, code);
    return res.status(201).json({ ok: true, slug });
  } catch (err) {
    // Mensaje COMPLETO de la Management API solo en el log server-side, mismo
    // patrón que [BOOTSTRAP_FAILED:...].
    console.error(`[EdgeFunctionDeploy] [FUNCTION_DEPLOY_FAILED:${slug}]`, err.message);
    const status = err.status && err.status < 500 ? err.status : 502;
    return res.status(status).json({ error: 'Edge function deploy failed', code: 'DEPLOY_FAILED', slug });
  }
});

// ---------------------------------------------------------------------------
// Panel Cloud (bucket 5, ítem 1) — lectura server-mediada de la Management API
// de Supabase para el proyecto GENERADO, nunca el principal. Reemplaza la
// única implementación previa de EdgeFunctionsPanel/LogsViewer/UsagePanel,
// que sacaba SUPABASE_SERVICE_ROLE_KEY de forge_secrets al navegador y la
// usaba ahí mismo como Authorization: Bearer contra api.supabase.com — dos
// fallas (llave de servicio expuesta al cliente, Y era la llave equivocada:
// la Management API pide SUPABASE_MANAGEMENT_TOKEN, no una service_role
// key). Ver server/projectManagementApi.js para el detalle completo.
// ---------------------------------------------------------------------------

app.get('/api/projects/:projectId/edge-functions', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  if (!SUPABASE_MANAGEMENT_TOKEN) {
    return res.status(503).json({ error: 'Edge function deploy not configured' });
  }

  const { data: project } = await supabaseAdmin
    .from('forge_projects')
    .select('supabase_project_ref')
    .eq('id', projectId)
    .single();

  const ref = project?.supabase_project_ref;
  const decision = validateProjectRefRequest({ projectRef: ref });
  if (!decision.ok) {
    return res.status(decision.status).json({ error: decision.error, code: decision.code });
  }

  try {
    const functions = await fetchProjectEdgeFunctionsList(ref, SUPABASE_MANAGEMENT_TOKEN);
    return res.json({ functions });
  } catch (err) {
    console.error(`[ProjectManagementApi] [FUNCTIONS_LIST_FAILED:${projectId}]`, err.message);
    const status = err.status && err.status < 500 ? err.status : 502;
    return res.status(status).json({ error: 'Failed to list edge functions', code: 'LIST_FAILED' });
  }
});

app.get('/api/projects/:projectId/logs', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  if (!SUPABASE_MANAGEMENT_TOKEN) {
    return res.status(503).json({ error: 'Edge function deploy not configured' });
  }

  const { source } = req.query;

  const { data: project } = await supabaseAdmin
    .from('forge_projects')
    .select('supabase_project_ref')
    .eq('id', projectId)
    .single();

  const ref = project?.supabase_project_ref;
  const decision = validateLogsRequest({ projectRef: ref, source });
  if (!decision.ok) {
    return res.status(decision.status).json({ error: decision.error, code: decision.code });
  }

  try {
    const logs = await fetchProjectLogs(ref, SUPABASE_MANAGEMENT_TOKEN, source);
    return res.json(logs);
  } catch (err) {
    console.error(`[ProjectManagementApi] [LOGS_FETCH_FAILED:${projectId}]`, err.message);
    const status = err.status && err.status < 500 ? err.status : 502;
    return res.status(status).json({ error: 'Failed to fetch logs', code: 'LOGS_FAILED' });
  }
});

// Agente de seguridad — S1 (2026-10-01): revisa la BASE REAL del proyecto (una
// consulta SELECT vía Management API) y su código, con reglas fijas. Sólo lee.
// Una sola implementación del chequeo para el endpoint de la pestaña y para
// el bloqueo de Publicar (S3).
async function runProjectSecurityCheck(projectId) {
  const [{ data: project }, { data: fileRows }] = await Promise.all([
    supabaseAdmin.from('forge_projects').select('supabase_project_ref').eq('id', projectId).single(),
    supabaseAdmin.from('forge_files').select('path, content').eq('project_id', projectId),
  ]);
  let database = 'none';
  let report = null;
  const ref = project?.supabase_project_ref;
  if (ref) {
    if (!SUPABASE_MANAGEMENT_TOKEN) {
      database = 'unavailable';
    } else {
      try {
        report = await fetchSecurityReport(ref, SUPABASE_MANAGEMENT_TOKEN);
        database = 'checked';
      } catch (err) {
        database = 'error';
        console.warn(`[security] ${projectId} · no se pudo leer la base:`, err?.message ?? err);
      }
    }
  }
  const all = runSecurityCheck({ report, files: fileRows ?? [] });
  // Sitio con cuentas y correos de cuenta apagados: la clienta no recibiría el correo de confirmar/recuperar (E1a).
  if (ref && SUPABASE_MANAGEMENT_TOKEN && (fileRows ?? []).some((f) => f.path === 'src/modules/manifest.json' && /"accounts"/.test(f.content ?? ''))) {
    try {
      if (!(await accountEmailStatus({ ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN })).active) all.push({ severity: 'aviso', kind: 'account_email_off' });
    } catch { /* sin lectura de Auth: no se inventa el aviso */ }
  }
  // Lo ignorado (2026-10-14) deja de contar aquí: en la pestaña y en Publicar.
  const ignored = await readSecurityIgnored(projectId);
  const { active: findings, hidden } = applyIgnored(all, ignored.list);
  const graves = findings.filter((f) => f.severity === 'grave').length;
  console.log(`[security] ${projectId} · base: ${database} · ${graves} graves · ${findings.length - graves} avisos · ${hidden.length} ignorados`);
  return { database, findings, graves, ignored: ignored.list, all, checkedAt: new Date().toISOString() };
}

/** Lista de ignorados del proyecto. Sin la columna (aún no aplicada): lista vacía. */
async function readSecurityIgnored(projectId) {
  const { data, error } = await supabaseAdmin.from('forge_projects').select('security_ignored').eq('id', projectId).single();
  if (error) return { list: [], available: false };
  return { list: Array.isArray(data?.security_ignored) ? data.security_ignored : [], available: true };
}

app.get('/api/projects/:projectId/security-ignored', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { list } = await readSecurityIgnored(projectId);
  res.json({ ignored: list });
});

app.post('/api/projects/:projectId/security-ignored', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const current = await readSecurityIgnored(projectId);
  if (!current.available) return res.status(503).json({ error: 'column_missing' });
  // Sólo se ignora un hallazgo que existe AHORA (se vuelve a revisar aquí).
  const { all } = await runProjectSecurityCheck(projectId);
  const { entry, error } = buildIgnoreEntry(req.body ?? {}, all);
  if (error) return res.status(400).json({ error });
  const { error: saveErr } = await supabaseAdmin.from('forge_projects')
    .update({ security_ignored: withEntry(current.list, entry) }).eq('id', projectId);
  if (saveErr) return res.status(500).json({ error: 'save_failed' });
  console.log(`[security] ${projectId} · ignorado por ${entry.by}: ${entry.kind} ${entry.table ?? entry.path ?? ''}`);
  res.json({ ok: true, entry });
});

app.delete('/api/projects/:projectId/security-ignored', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const current = await readSecurityIgnored(projectId);
  if (!current.available) return res.status(503).json({ error: 'column_missing' });
  const { error } = await supabaseAdmin.from('forge_projects')
    .update({ security_ignored: withoutKey(current.list, req.body?.key) }).eq('id', projectId);
  if (error) return res.status(500).json({ error: 'save_failed' });
  res.json({ ok: true });
});

// --- Revisión visual en espera (2026-10-18) --------------------------------
// forge_projects.pending_visual_review (DB principal de Wyrd). Sin la columna:
// `available: false` y el navegador sigue con su copia en memoria (como antes).
app.get('/api/projects/:projectId/pending-visual-review', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin.from('forge_projects').select('pending_visual_review').eq('id', projectId).single();
  if (error) return res.json({ available: false, pending: null });
  res.json({ available: true, pending: data?.pending_visual_review ?? null });
});

app.put('/api/projects/:projectId/pending-visual-review', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { pending, error } = buildPendingVisual(req.body ?? {});
  if (error) return res.status(400).json({ error });
  const { error: saveErr } = await supabaseAdmin.from('forge_projects')
    .update({ pending_visual_review: pending }).eq('id', projectId);
  if (saveErr) return res.status(503).json({ error: 'column_missing' });
  console.log(describeOutcome(projectId, pending.kind, 'guardada',
    [pending.kind === 'repair' ? Object.keys(pending.candidate).join(', ') : '', pending.attempts ? `intento ${pending.attempts}` : ''].filter(Boolean).join(' · ')));
  res.json({ ok: true });
});

// Toma atómica: sólo un UPDATE condicionado a que siga siendo ESA pendiente gana
// (dos pestañas a la vez: una la corre, la otra recibe taken=false).
app.post('/api/projects/:projectId/pending-visual-review/take', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const id = typeof req.body?.id === 'string' ? req.body.id : '';
  if (!id) return res.status(400).json({ error: 'id_required' });
  const { data, error } = await supabaseAdmin.from('forge_projects')
    .update({ pending_visual_review: null })
    .eq('id', projectId)
    .eq('pending_visual_review->>id', id)
    .select('id');
  if (error) return res.json({ available: false, taken: false });
  res.json({ available: true, taken: (data ?? []).length > 0 });
});

app.post('/api/projects/:projectId/pending-visual-review/outcome', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  const kind = req.body?.kind === 'repair' ? 'repair' : 'review';
  const outcome = OUTCOMES.includes(req.body?.outcome) ? req.body.outcome : null;
  if (!outcome) return res.status(400).json({ error: 'invalid_outcome' });
  const detail = typeof req.body?.detail === 'string' ? req.body.detail.slice(0, 200) : '';
  console.log(describeOutcome(projectId, kind, outcome, detail));
  res.json({ ok: true });
});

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

// --- Revisor por dirección: métrica por generación (2c, 2026-10-15) ---------
// forge_lint_runs (DB principal de Wyrd), sin políticas: sólo service_role.
app.post('/api/projects/:projectId/lint-runs', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const row = buildLintRun(projectId, req.body ?? {});
  if (row.error) return res.status(400).json({ error: row.error });
  const { error } = await supabaseAdmin.from('forge_lint_runs').insert(row.row);
  if (error) {
    console.warn(`[lint] ${projectId} · sin tabla de métricas o no se pudo guardar: ${error.message}`);
    return res.status(503).json({ error: 'not_saved' });
  }
  console.log(`[lint] ${projectId} · ${row.row.direction} · ${row.row.lane} · encontrado ${JSON.stringify(row.row.found)} · sin IA ${row.row.auto_fixed} · reparado ${row.row.repaired} · queda ${JSON.stringify(row.row.remaining)}`);
  res.json({ ok: true });
});

app.post('/api/projects/:projectId/security-check', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { database, findings, ignored, checkedAt } = await runProjectSecurityCheck(projectId);
  res.json({ database, findings, ignored, checkedAt });
});

// Cierre de B, entrega 3 (2026-10-21): tablas de la BASE REAL que ya tienen una política de filas propias, para no pedir
// una reparación de más al generar. Sólo lee (la misma consulta del agente de seguridad). Sin base o con error: null
// (no se sabe → se repara como siempre).
app.get('/api/projects/:projectId/own-row-tables', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data: project } = await supabaseAdmin.from('forge_projects').select('supabase_project_ref').eq('id', projectId).single();
  const ref = project?.supabase_project_ref;
  if (!ref || !SUPABASE_MANAGEMENT_TOKEN) return res.json({ tables: null });
  try {
    const report = await fetchSecurityReport(ref, SUPABASE_MANAGEMENT_TOKEN);
    res.json({ tables: [...liveTablesWithOwnRows(report.policies)] });
  } catch (err) {
    console.warn(`[security] ${projectId} · own-row-tables: no se pudo leer la base:`, err?.message ?? err);
    res.json({ tables: null });
  }
});

// Importar un sitio estático (zip de Claude) como proyecto 'static' — A1, 2026-11-10: sólo guarda. APAGADO por defecto:
// se enciende con STATIC_IMPORT_ENABLED=1 en Render (requiere aplicar la migración 20240150).
registerStaticImport(app, {
  repo: () => supabaseSiteRepo(supabaseAdmin),
  requireOwner: requireProjectOwnership,
  enabled: () => process.env.STATIC_IMPORT_ENABLED === '1',
});
const siteEditLocks = new Set();   // un cambio a la vez por proyecto importado: retoque del chat O reemplazo de diseño
// Editar por chat un sitio importado (B1, 2026-11-12): carril propio del servidor, APAGADO por defecto (STATIC_EDIT_ENABLED=1).
// Cobra con el mismo acumulador de intents que /api/chat-forge.
registerStaticEdit(app, {
  repo: () => supabaseEditRepo(supabaseAdmin),
  requireOwner: requireProjectOwnership,
  enabled: () => process.env.STATIC_EDIT_ENABLED === '1',
  // STATIC_EDIT_MODEL (B3): solo se lee esa variable; sin ella queda el modelo de siempre.
  callModel: (req) => anthropicModel(ANTHROPIC_API_KEY, undefined, process.env.STATIC_EDIT_MODEL || undefined)(req),
  // B3: la vista previa avisa errores, el modelo declara pruebas y el estudio las corre. APAGADO por defecto (STATIC_EDIT_CHECKS=1).
  checks: staticChecksOn,
  testing: staticTestOn,
  // Brief G: servicios de Google del dueño (formularios, agenda, archivos, avisos): el editor los conoce con el estado real.
  services: { state: siteServicesState, appUrl: () => APP_URL },
  busy: siteEditLocks,   // C1: «Reemplazar diseño» comparte este candado
  // IA-2: crear/cambiar/quitar funciones de IA desde el mismo retoque (sólo con la pasarela encendida: interruptor + llave propia).
  siteAi: { on: () => siteAiDeps.flag() && !!siteAiDeps.apiKey(), repo: siteAiDeps.repo, appUrl: () => APP_URL },
  // D2: tablas desde el chat. Solo con la base activa del sitio (D1); el modelo no escribe SQL, lo arma server/staticDbChange.js.
  db: {
    on: () => Boolean(supabaseAdmin),
    ready: async (projectId) => {
      const { data } = await supabaseAdmin.from('forge_projects').select('supabase_project_ref, supabase_anon_key').eq('id', projectId).maybeSingle();
      return Boolean(data?.supabase_project_ref && data?.supabase_anon_key);
    },
    schema: readSiteDbSchema,
    // D3: cuentas de usuario (correo y contraseña) del Auth del proyecto de Supabase del sitio. El token de administración no sale de aquí.
    accountsOn: async (projectId) => {
      const ref = await projectRefOf(projectId);
      if (!ref || !SUPABASE_MANAGEMENT_TOKEN) return false;
      return (await readAccountsState(ref, SUPABASE_MANAGEMENT_TOKEN)).enabled;
    },
    enableAccounts: async (projectId) => {
      const ref = await projectRefOf(projectId);
      if (!ref || !SUPABASE_MANAGEMENT_TOKEN) throw new Error('la administración de cuentas no está configurada');
      await enableAccounts(ref, SUPABASE_MANAGEMENT_TOKEN);
      forgetMode(projectId);
      // D3b: al encender las cuentas también se activa el correo (si Wyrd puede enviar). Si falla, las cuentas siguen: el correo se reintenta al abrir Usuarios.
      if (staticSiteEmail.available()) await staticSiteEmail.setup(projectId, ref).catch((e) => console.warn(`[correo] ${projectId} · no se activó junto con las cuentas:`, e?.message ?? e));
    },
    // D3b: ¿el correo de cuenta del sitio está activo, la confirmación pedida, y el sitio publicado? (recuperar contraseña, resumen del editor)
    authInfo: async (projectId) => {
      const ref = await projectRefOf(projectId);
      if (!ref || !SUPABASE_MANAGEMENT_TOKEN) return { email: false, confirm: false };
      const [mail, state] = await Promise.all([staticSiteEmail.available() ? staticSiteEmail.status(ref) : { active: false }, readAccountsState(ref, SUPABASE_MANAGEMENT_TOKEN)]);
      // Con las cuentas apagadas, encenderlas activa el correo en el mismo retoque: se cuenta como disponible si Wyrd puede enviar.
      return { email: Boolean(mail.active) || (!state.enabled && staticSiteEmail.available()), confirm: Boolean(state.confirmEmail) };
    },
    // B5.1: leer filas (read_rows) y comprobar que existen (update_rows). Solo SQL que arma el servidor; las filas no salen en ningún registro.
    query: async (projectId, sql) => {
      const out = await executeProjectSql(projectId, sql);
      if (out.notProvisioned) throw new Error('la base del sitio no está lista');
      if (out.error) throw new Error(out.error.message ?? String(out.error));
      return out.data;
    },
    run: async (projectId, sql) => {
      const out = await executeProjectSql(projectId, sql);
      if (out.notProvisioned) throw new Error('la base del sitio no está lista');
      if (out.error) throw new Error(out.error.message ?? String(out.error));   // error de Postgres (sin llaves): entra al reintento del modelo
      if (out.rlsSweep?.error) console.error(`[static-db] ${projectId} el barrido de protección por fila falló tras el cambio:`, out.rlsSweep.error);
    },
  },
  // Dirección publicada (dominio propio o deployment_url) para og:image absoluto; null = aún sin publicar.
  publishedUrl: async (projectId) => {
    const { data } = await supabaseAdmin.from('forge_projects').select('deployment_url').eq('id', projectId).maybeSingle();
    if (!data?.deployment_url) return null;
    const url = await siteUrlFor(projectId, data.deployment_url);
    return /^https?:\/\//.test(url) ? url : `https://${url}`;
  },
  accumulate: (intentId, rec, at) => { intentAccumulator.accumulate(intentId, rec, at); sweepIntents().catch((err) => console.error('[credits] lazy sweep error:', err)); },
  transform: esbuildTransform,
});
registerSiteAiOwner(app, { ...siteAiDeps, requireOwner: requireProjectOwnership, dbContext: siteAiDbContext });
// B4: el servidor contesta UN paso por llamada; el ciclo lo lleva el estudio. Llave del constructor (no la de sitios). STATIC_TEST_MODEL opcional.
registerStaticTest(app, {
  repo: () => supabaseEditRepo(supabaseAdmin),
  requireOwner: requireProjectOwnership,
  enabled: staticTestOn,
  callModel: (req) => anthropicStepModel(ANTHROPIC_API_KEY, undefined, process.env.STATIC_TEST_MODEL || undefined)(req),
  accumulate: (intentId, rec, at) => { intentAccumulator.accumulate(intentId, rec, at); sweepIntents().catch((err) => console.error('[credits] lazy sweep error:', err)); },
});
// La dirección de vista previa que el estudio pone en su marco (A2a): crea el token la primera vez.
sitePreview.registerApi(app, { requireOwner: requireProjectOwnership, ensureHost: sitePreviewStore.ensureHost, listFiles: sitePreviewStore.listSiteFiles });
// D1: base de datos para un sitio importado (crearla con runEnsure y enchufar el sitio). Sin bandera: la base solo se crea cuando el dueño pulsa «Activar».
registerStaticDb(app, {
  repo: () => supabaseStaticDbRepo(supabaseAdmin),
  requireOwner: requireProjectOwnership,
  appUrl: () => APP_URL,
  runEnsure: (projectId, opts) => runEnsure(projectId, opts),
  inFlight: (projectId) => provisionInFlight.has(projectId),
  configured: () => Boolean(supabaseAdmin && SUPABASE_MANAGEMENT_TOKEN),
  readTables: async (projectId) => (await readSiteDbSchema(projectId)).map((t) => ({ name: t.name, access: t.access, admin: t.admin })),
  readSchema: readSiteDbSchema,
  // B: una consulta o un cambio con el mismo camino de /query (llave de servicio dentro del servidor). Los errores de Postgres se lanzan.
  runSql: async (projectId, sql) => {
    const out = await executeProjectSql(projectId, sql);
    if (out.notProvisioned) throw new Error('la base del sitio no está lista');
    if (out.error) throw new Error(out.error.message ?? String(out.error));
    return out.data;
  },
});
// C1: reemplazar el diseño de un sitio importado con un ZIP nuevo (zona de espera → informe → respaldo → cambio). Mismo interruptor que la importación.
registerStaticReplace(app, {
  repo: () => supabaseReplaceRepo(supabaseAdmin),
  requireOwner: requireProjectOwnership,
  enabled: () => process.env.STATIC_IMPORT_ENABLED === '1',
  busy: siteEditLocks,
  // Lo que el reemplazo NO toca, con nombres, para el aviso. Cada dato que falla se omite: el informe sale igual.
  keptInfo: async (projectId) => {
    const [tables, ai, svc, domain] = await Promise.all([
      readSiteDbSchema(projectId).then((t) => t.map((x) => x.name)).catch(() => []),
      Promise.resolve(siteAiDeps.repo()?.listFns(projectId)).then((l) => (l ?? []).map((f) => f.name)).catch(() => []),
      siteServicesState(projectId).catch(() => null),
      siteCustomDomainOf(projectId),
    ]);
    return { tables, ai, google: Boolean(svc?.googleOn), domain };
  },
});
// D3b: correo de cuenta (confirmar, recuperar) de un sitio importado: el MISMO sistema de E1 (llave de solo envío propia del proyecto creada con
// RESEND_API_KEY, que no sale del servidor; remitente noreply@<dominio verificado>). Sin RESEND_API_KEY queda apagado.
const staticSiteEmail = {
  available: () => Boolean(RESEND_API_KEY && SUPABASE_MANAGEMENT_TOKEN),
  status: (ref) => accountEmailStatus({ ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN }),
  setup: async (projectId, ref) => {
    const { data } = await supabaseAdmin.from('forge_projects').select('name').eq('id', projectId).maybeSingle();
    const domain = (await accountEmailStatus({ ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN }).catch(() => ({ sender: null }))).sender?.split('@')[1] || undefined;
    const r = await setupAccountEmail({ ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN, resendKey: RESEND_API_KEY, siteName: data?.name ?? '', domain, logoBase: process.env.APP_URL });
    console.log(`[correo] ${projectId} · sitio importado · SMTP y plantillas configurados${r.unexpected.length ? ` · cambiaron sin escribirse: ${r.unexpected.join(', ')}` : ''}`);
  },
};
// D3: Ajustes → Base de datos → Usuarios (estado, lista de solo lectura, interruptor de registro). La llave de servicio del sitio se descifra
// aquí dentro, solo para llamar a su Auth, y no sale en ninguna respuesta.
registerStaticAuth(app, {
  repo: () => supabaseStaticDbRepo(supabaseAdmin),
  requireOwner: requireProjectOwnership,
  mgmtToken: () => SUPABASE_MANAGEMENT_TOKEN,
  email: staticSiteEmail,
  google: { customDomain: siteCustomDomainOf, origins: siteOriginsOf, endSessions: endSiteSessions, forget: forgetMode },
  // D4: SQL que arma el servidor (roles de administrador) por el mismo camino de /query; los errores de Postgres se lanzan.
  sql: async (projectId, q) => {
    const out = await executeProjectSql(projectId, q);
    if (out.notProvisioned) throw new Error('la base del sitio no está lista');
    if (out.error) throw new Error(out.error.message ?? String(out.error));
    return out.data;
  },
  target: async (projectId) => {
    if (!supabaseAdmin) return null;
    const { data } = await supabaseAdmin.from('forge_projects').select('supabase_project_ref, supabase_project_url, supabase_service_role_key_enc').eq('id', projectId).maybeSingle();
    if (!data?.supabase_project_ref || !data?.supabase_project_url || !data?.supabase_service_role_key_enc) return null;
    return { ref: data.supabase_project_ref, url: data.supabase_project_url, serviceKey: decryptAES256(data.supabase_service_role_key_enc) };
  },
});
// CL-1: congelar/borrar la copia «para el cliente» de un sitio importado. APAGADO por defecto (STATIC_CLIENT_VERSION=1; requiere la migración 20240153).
registerSiteVersions(app, {
  repo: () => supabaseVersionsRepo(supabaseAdmin),
  requireOwner: requireProjectOwnership,
  enabled: () => process.env.STATIC_CLIENT_VERSION === '1',
  previewEnabled: () => sitePreview.config().enabled,
  previewHost: () => sitePreview.config().previewHost,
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

// ---------------------------------------------------------------------------
// Favicon del proyecto (bloque 2, 2026-10-06): uno por proyecto, en el mismo
// almacén. Se aplica al publicar (withCustomFavicon); el código no se toca.
// No sale en la lista de Archivos ni en la nota de la IA.
// ---------------------------------------------------------------------------
async function listFaviconRows(projectId) {
  const { data } = await supabaseAdmin
    .from('forge_assets').select('id, storage_path, created_at')
    .eq('project_id', projectId).eq('kind', 'favicon')
    .order('created_at', { ascending: false });
  return data ?? [];
}

async function removeFaviconRows(projectId, rows) {
  if (rows.length === 0) return;
  await supabaseAdmin.storage.from(ASSET_BUCKET).remove(rows.map((r) => r.storage_path)).catch(() => {});
  await supabaseAdmin.from('forge_assets').delete().eq('project_id', projectId).in('id', rows.map((r) => r.id));
}

/** PNG de 32 y 180 px del ícono propio, o null (sin ícono o no se pudo leer). */
async function loadCustomFavicon(projectId) {
  if (!supabaseAdmin) return null;
  try {
    const [row] = await listFaviconRows(projectId);
    if (!row) return null;
    const { data, error } = await supabaseAdmin.storage.from(ASSET_BUCKET).download(row.storage_path);
    if (error || !data) throw new Error(error?.message ?? 'sin datos');
    return await faviconSizes(Buffer.from(await data.arrayBuffer()));
  } catch (err) {
    console.warn('[deploy] favicon propio no disponible, va el automático:', err?.message ?? err);
    return null;
  }
}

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

// ---------------------------------------------------------------------------
// Llaves del proyecto "como Lovable" (2026-10-08): viven SÓLO en los secretos
// del servidor del proyecto (server/projectSecrets.js). El valor entra y nunca
// sale: no se devuelve, no se loguea, no se guarda en Wyrd.
// ---------------------------------------------------------------------------
async function projectSecretsContext(projectId) {
  const [{ data: project }, { data: fileRows }] = await Promise.all([
    supabaseAdmin.from('forge_projects').select('supabase_project_ref').eq('id', projectId).single(),
    supabaseAdmin.from('forge_files').select('path, content').eq('project_id', projectId).like('path', 'supabase/functions/%'),
  ]);
  return { ref: project?.supabase_project_ref ?? null, required: requiredSecretsFromFiles(fileRows ?? []) };
}

// ---------------------------------------------------------------------------
// Pestaña "Roles" (2026-10-14, Samuel): usuarios y roles de la base DEL
// PROYECTO, sin IA ni SQL. La lógica vive en server/projectRoles.js; aquí sólo
// el dueño, la llave (nunca sale del servidor) y las respuestas.
// ---------------------------------------------------------------------------
async function projectRolesContext(req, res, projectId) {
  if (!(await requireProjectOwnership(req, res, projectId))) return null;
  if (!supabaseAdmin) { res.status(503).json({ error: 'Database not configured' }); return null; }
  const { data: project } = await supabaseAdmin
    .from('forge_projects')
    .select('supabase_project_url, supabase_service_role_key_enc')
    .eq('id', projectId)
    .single();
  if (!project?.supabase_project_url || !project?.supabase_service_role_key_enc) {
    res.json({ status: 'no-db' });
    return null;
  }
  const client = createClient(project.supabase_project_url, decryptAES256(project.supabase_service_role_key_enc), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const run = async (sql) => {
    const { data, error } = await client.rpc('exec_sql', { query: sql });
    return error ? { ok: false, error: error.message || String(error) } : { ok: true, rows: Array.isArray(data) ? data : [] };
  };
  return { client, run };
}

app.get('/api/projects/:projectId/roles', async (req, res) => {
  const { projectId } = req.params;
  const ctx = await projectRolesContext(req, res, projectId);
  if (!ctx) return;
  try {
    const state = await readRolesState(ctx.run);
    if (state.status === 'error') console.warn(`[roles] ${projectId} · no se pudo leer:`, state.error);
    res.json(state.status === 'error' ? { status: 'error' } : state);
  } catch (err) {
    logCrm(`[roles] ${projectId} · error:`, err?.message ?? err);
    res.json({ status: 'error' });
  }
});

app.post('/api/projects/:projectId/roles/users', async (req, res) => {
  const { projectId } = req.params;
  const ctx = await projectRolesContext(req, res, projectId);
  if (!ctx) return;
  const state = await readRolesState(ctx.run);
  const result = await createProjectUser(ctx.client, state, req.body ?? {});
  if (!result.ok) {
    console.warn(`[roles] ${projectId} · alta rechazada: ${result.error}${result.detail ? ` (${result.detail})` : ''}`);
    return res.status(400).json(result);
  }
  console.log(`[roles] ${projectId} · usuario creado rol=${req.body?.role} fichas=${(req.body?.fichas ?? []).join(',') || '-'}`);
  res.json(result);
});

app.put('/api/projects/:projectId/roles/users/:userId', async (req, res) => {
  const { projectId, userId } = req.params;
  const ctx = await projectRolesContext(req, res, projectId);
  if (!ctx) return;
  const state = await readRolesState(ctx.run);
  const result = await setUserRole(ctx.client, state, { userId, role: req.body?.role, assign: req.body?.assign === true });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

app.delete('/api/projects/:projectId/roles/users/:userId', async (req, res) => {
  const { projectId, userId } = req.params;
  const ctx = await projectRolesContext(req, res, projectId);
  if (!ctx) return;
  const result = await deleteProjectUser(ctx.client, { userId, confirmEmail: req.body?.confirmEmail });
  if (!result.ok) return res.status(400).json(result);
  console.log(`[roles] ${projectId} · usuario borrado`);
  res.json(result);
});

app.get('/api/projects/:projectId/secrets', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { ref, required } = await projectSecretsContext(projectId);
  // Sin base no hay servidor: lo que pidan las funciones "falta" y no se puede guardar.
  if (!ref) return res.json({ server: 'none', secrets: secretsStatus(required, []) });
  // El chat sólo pregunta qué falta: sin funciones que pidan llaves no hace falta ir al servidor.
  if (req.query.only === 'missing' && required.size === 0) return res.json({ server: 'ready', secrets: [] });
  if (!SUPABASE_MANAGEMENT_TOKEN) return res.json({ server: 'unavailable', secrets: secretsStatus(required, []) });
  try {
    const names = await listServerSecretNames(ref, SUPABASE_MANAGEMENT_TOKEN);
    res.json({ server: 'ready', secrets: secretsStatus(required, names) });
  } catch (err) {
    console.warn(`[secrets] ${projectId} · no se pudo leer el servidor:`, err?.message ?? err);
    res.json({ server: 'error', secrets: secretsStatus(required, []) });
  }
});

app.put('/api/projects/:projectId/secrets', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin || !SUPABASE_MANAGEMENT_TOKEN) return res.status(503).json({ error: 'Secrets not configured', code: 'UNAVAILABLE' });
  const { name, value } = req.body ?? {};
  if (!isValidSecretName(name)) return res.status(400).json({ error: 'invalid name', code: 'BAD_NAME' });
  if (!isValidSecretValue(value)) return res.status(400).json({ error: 'invalid value', code: 'BAD_VALUE' });
  const { ref } = await projectSecretsContext(projectId);
  if (!ref) return res.status(409).json({ error: 'project has no database', code: 'NO_SERVER' });
  try {
    await setServerSecret(ref, SUPABASE_MANAGEMENT_TOKEN, name, value.trim());
  } catch (err) {
    console.error(`[secrets] ${projectId} · ${name} · no se pudo guardar:`, err?.message ?? err);
    return res.status(502).json({ error: 'No se pudo guardar la llave', code: 'SAVE_FAILED' });
  }
  console.log(`[secrets] ${projectId} · ${name} · guardada`);
  res.json({ ok: true });
});

app.delete('/api/projects/:projectId/secrets/:name', async (req, res) => {
  const { projectId, name } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin || !SUPABASE_MANAGEMENT_TOKEN) return res.status(503).json({ error: 'Secrets not configured', code: 'UNAVAILABLE' });
  if (!isValidSecretName(name)) return res.status(400).json({ error: 'invalid name', code: 'BAD_NAME' });
  const { ref } = await projectSecretsContext(projectId);
  if (!ref) return res.status(409).json({ error: 'project has no database', code: 'NO_SERVER' });
  try {
    await deleteServerSecret(ref, SUPABASE_MANAGEMENT_TOKEN, name);
  } catch (err) {
    console.error(`[secrets] ${projectId} · ${name} · no se pudo borrar:`, err?.message ?? err);
    return res.status(502).json({ error: 'No se pudo borrar la llave', code: 'DELETE_FAILED' });
  }
  console.log(`[secrets] ${projectId} · ${name} · borrada`);
  res.json({ ok: true });
});

// Correos de cuenta (confirmar, recuperar) por Resend, llave POR proyecto (server/accountEmail.js, E1a 2026-10-25).
// Dominio: el que el dueño ya verificó en el panel Correo; si no, el de Nebu. Nada se guarda en Wyrd: el estado se lee de Auth.
async function accountEmailContext(projectId) {
  const [{ data: project }, { data: manifestRow }, { data: doms }, { data: grants }] = await Promise.all([
    supabaseAdmin.from('forge_projects').select('name, supabase_project_ref, kind').eq('id', projectId).single(),
    supabaseAdmin.from('forge_files').select('content').eq('project_id', projectId).eq('path', 'src/modules/manifest.json').maybeSingle(),
    supabaseAdmin.from('forge_domains').select('domain, status').eq('project_id', projectId).eq('status', 'active'),
    supabaseAdmin.from('forge_domain_grants').select('domain, zone_id').eq('project_id', projectId),
  ]);
  let accounts = null;
  try { accounts = JSON.parse(manifestRow?.content ?? '').modules?.accounts ?? null; } catch { /* sin manifiesto */ }
  // Sitio importado (sin manifiesto): «tiene cuentas» se lee del Auth del sitio (D3).
  if (!accounts && project?.kind === 'static' && project.supabase_project_ref && SUPABASE_MANAGEMENT_TOKEN) {
    accounts = (await readAccountsState(project.supabase_project_ref, SUPABASE_MANAGEMENT_TOKEN).catch(() => null))?.enabled || null;
  }
  // Dominios desde los que se puede enviar (F3): la ZONA de cada dominio propio ya conectado y activo en este proyecto.
  const zones = (grants ?? []).filter((g) => g.zone_id && (doms ?? []).some((d) => grantCovering([g], d.domain))).map((g) => ({ name: g.domain, id: g.zone_id }));
  return {
    ref: project?.supabase_project_ref ?? null,
    siteName: project?.name ?? '',
    zones,
    hasAccounts: Boolean(accounts),
  };
}

app.get('/api/projects/:projectId/email/account-status', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin || !SUPABASE_MANAGEMENT_TOKEN) return res.status(503).json({ error: 'Email not configured' });
  const ctx = await accountEmailContext(projectId);
  if (!ctx.ref || !ctx.hasAccounts) return res.json({ state: 'none' });
  try {
    const { active, sender } = await accountEmailStatus({ ref: ctx.ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN });
    // domain = desde el que sale hoy; candidates = dominios propios ya conectados con su estado en Resend (none|pending|failed|verified);
    // verifiedDomain = uno verificado que no es el actual (se ofrece «Usar este dominio»).
    const keyCreated = active && RESEND_API_KEY ? await accountKeyCreatedAt({ ref: ctx.ref, resendKey: RESEND_API_KEY }) : null;
    let candidates = [];
    if (RESEND_API_KEY && ctx.zones.length) {
      try {
        const states = await emailDomainStates({ resendKey: RESEND_API_KEY, names: ctx.zones.map((z) => z.name) });
        candidates = ctx.zones.map((z) => ({ domain: z.name, state: states[z.name] ?? 'none' }));
      } catch (e) { console.warn(`[correo] ${projectId} · no se pudo leer Resend:`, e?.message ?? e); }
    }
    const domain = sender?.split('@')[1] ?? null;
    res.json({ state: active ? 'active' : 'inactive', sender, domain, candidates, verifiedDomain: candidates.find((c) => c.state === 'verified' && c.domain !== domain)?.domain ?? null, keyCreated });
  } catch (err) {
    console.warn(`[correo] ${projectId} · no se pudo leer el estado:`, err?.message ?? err);
    res.json({ state: 'unknown' });
  }
});

app.get('/api/projects/:projectId/email/account-templates', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin || !SUPABASE_MANAGEMENT_TOKEN) return res.status(503).json({ error: 'Email not configured', code: 'UNAVAILABLE' });
  const ctx = await accountEmailContext(projectId);
  if (!ctx.ref || !ctx.hasAccounts) return res.status(409).json({ error: 'no accounts', code: 'NO_ACCOUNTS' });
  try {
    const texts = await readAccountTemplates({ ref: ctx.ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN });
    res.json(texts);
  } catch (err) {
    console.warn(`[correo] ${projectId} · no se pudieron leer los textos:`, err?.message ?? err);
    res.status(502).json({ error: 'No se pudieron leer los textos', code: 'READ_FAILED' });
  }
});

app.put('/api/projects/:projectId/email/account-templates', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin || !SUPABASE_MANAGEMENT_TOKEN) return res.status(503).json({ error: 'Email not configured', code: 'UNAVAILABLE' });
  const ctx = await accountEmailContext(projectId);
  if (!ctx.ref || !ctx.hasAccounts) return res.status(409).json({ error: 'no accounts', code: 'NO_ACCOUNTS' });
  const { kind, subject, html } = req.body ?? {};
  let design = req.body?.design;
  try {
    // El logo va en PNG (Outlook de escritorio no muestra WebP): si es un WebP del almacén del proyecto se crea la copia PNG.
    if (design?.logo) {
      const store = supabaseAdmin.storage.from(ASSET_BUCKET);
      design = { ...design, logo: await emailLogoUrl({
        logo: String(design.logo), projectId, publicBase: store.getPublicUrl('x').data.publicUrl.replace(/x$/, ''),
        upload: async (path, png) => {
          const { error } = await store.upload(path, png, { contentType: 'image/png', upsert: true, cacheControl: '31536000' });
          if (error) throw new Error(error.message);
          return store.getPublicUrl(path).data.publicUrl;
        },
      }) };
    }
    const r = await writeAccountTemplate({ ref: ctx.ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN, kind, subject, html, design, siteName: ctx.siteName });
    console.log(`[correo] ${projectId} · texto «${kind}» guardado${r.unexpected.length ? ` · cambiaron sin escribirse: ${r.unexpected.join(', ')}` : ''}`);
    res.json({ ok: true });
  } catch (err) {
    if (err?.code) return res.status(400).json({ error: 'Texto no válido', code: String(err.code).toUpperCase() });
    console.warn(`[correo] ${projectId} · no se pudo guardar el texto:`, err?.message ?? err);
    res.status(502).json({ error: 'No se pudo guardar el texto', code: 'SAVE_FAILED' });
  }
});

// «Enviarme una prueba»: espera (tope ~60 s) a que Auth muestre el remitente de Resend; si no, lo dice y no manda nada.
app.post('/api/projects/:projectId/email/account-test', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin || !SUPABASE_MANAGEMENT_TOKEN || !RESEND_API_KEY) return res.status(503).json({ error: 'Email not configured', code: 'UNAVAILABLE' });
  const to = req.user?.email;
  if (!to) return res.status(400).json({ error: 'no email on session', code: 'NO_EMAIL' });
  const ctx = await accountEmailContext(projectId);
  if (!ctx.ref || !ctx.hasAccounts) return res.status(409).json({ error: 'no accounts', code: 'NO_ACCOUNTS' });
  try {
    const current = await accountEmailStatus({ ref: ctx.ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN });
    const r = await sendAccountTest({ ref: ctx.ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN, resendKey: RESEND_API_KEY, to, kind: req.body?.kind === 'recovery' ? 'recovery' : 'confirmation', siteName: ctx.siteName, domain: current.sender?.split('@')[1] });
    console.log(`[correo] ${projectId} · prueba ${r.sent ? 'enviada' : 'NO enviada (Auth aún no coincide)'}`);
    res.json(r);
  } catch (err) {
    console.warn(`[correo] ${projectId} · falló la prueba:`, err?.message ?? err);
    res.status(502).json({ error: 'No se pudo enviar la prueba', code: 'TEST_FAILED' });
  }
});

// F3: preparar un dominio propio para enviar (Resend + registros en Cloudflare) y revisar si ya verificó.
app.post('/api/projects/:projectId/email/domain/:action(prepare|check)', async (req, res) => {
  const { projectId, action } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin || !RESEND_API_KEY || !CLOUDFLARE_API_KEY) return res.status(503).json({ error: 'Email domain not configured', code: 'UNAVAILABLE' });
  const ctx = await accountEmailContext(projectId);
  const zone = ctx.zones.find((z) => z.name === req.body?.domain);
  if (!zone) return res.status(403).json({ error: 'Ese dominio no está conectado y activo en este proyecto.', code: 'NOT_CONNECTED' });
  try {
    if (action === 'check') return res.json(await checkEmailDomain({ resendKey: RESEND_API_KEY, name: zone.name }));
    const r = await prepareEmailDomain({ resendKey: RESEND_API_KEY, cfToken: CLOUDFLARE_API_KEY, zone });
    console.log(`[correo] ${projectId} · dominio ${zone.name} preparado (${r.state}, ${r.wrote} registros escritos)`);
    res.json(r);
  } catch (err) {
    if (err?.code === 'DNS_CONFLICT') return res.status(409).json({ error: 'El dominio ya tiene registros DNS que chocan con los del correo. Quítalos y vuelve a intentar.', code: 'DNS_CONFLICT', conflicts: err.conflicts ?? [] });
    console.warn(`[correo] ${projectId} · falló ${action} del dominio ${zone.name}:`, err?.message ?? err);
    res.status(502).json({ error: 'No se pudo preparar el dominio de correo', code: err?.code ?? 'DOMAIN_FAILED', detail: err?.detail ?? null });
  }
});

app.post('/api/projects/:projectId/email/account-setup', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin || !SUPABASE_MANAGEMENT_TOKEN || !RESEND_API_KEY) return res.status(503).json({ error: 'Email not configured', code: 'UNAVAILABLE' });
  const ctx = await accountEmailContext(projectId);
  if (!ctx.ref) return res.status(409).json({ error: 'project has no database', code: 'NO_SERVER' });
  if (!ctx.hasAccounts) return res.status(409).json({ error: 'project has no accounts module', code: 'NO_ACCOUNTS' });
  try {
    // Dominio de envío: el pedido (debe ser una zona propia ya VERIFICADA en Resend); si no se pide, el que ya está en uso; si no, el de Nebu.
    let domain;
    const asked = typeof req.body?.domain === 'string' ? req.body.domain : null;
    if (asked) {
      const zone = ctx.zones.find((z) => z.name === asked);
      const state = zone ? (await emailDomainStates({ resendKey: RESEND_API_KEY, names: [asked] }))[asked] : null;
      if (state !== 'verified') return res.status(409).json({ error: 'Ese dominio aún no está verificado para enviar correos', code: 'DOMAIN_NOT_VERIFIED' });
      domain = asked;
    } else {
      domain = (await accountEmailStatus({ ref: ctx.ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN }).catch(() => ({ sender: null }))).sender?.split('@')[1] || undefined;
    }
    const r = await setupAccountEmail({ ref: ctx.ref, mgmtToken: SUPABASE_MANAGEMENT_TOKEN, resendKey: RESEND_API_KEY, siteName: ctx.siteName, domain, logoBase: process.env.APP_URL });
    console.log(`[correo] ${projectId} · llave del proyecto creada · SMTP y plantillas configurados · tope ${r.rateLimit ? 'fijado' : 'NO se pudo fijar'}${r.unexpected.length ? ` · cambiaron sin escribirse: ${r.unexpected.join(', ')}` : ''}`);
    res.json({ ok: true, rateLimit: r.rateLimit });
  } catch (err) {
    console.warn(`[correo] ${projectId} · no se activaron los correos de cuenta:`, err?.message ?? err);
    res.status(502).json({ error: 'No se activaron los correos de cuenta', code: 'SETUP_FAILED' });
  }
});

app.get('/api/projects/:projectId/usage', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  if (!SUPABASE_MANAGEMENT_TOKEN) {
    return res.status(503).json({ error: 'Edge function deploy not configured' });
  }

  const { data: project } = await supabaseAdmin
    .from('forge_projects')
    .select('supabase_project_ref')
    .eq('id', projectId)
    .single();

  const ref = project?.supabase_project_ref;
  const decision = validateProjectRefRequest({ projectRef: ref });
  if (!decision.ok) {
    return res.status(decision.status).json({ error: decision.error, code: decision.code });
  }

  try {
    const usage = await fetchProjectUsage(ref, SUPABASE_MANAGEMENT_TOKEN);
    return res.json(usage);
  } catch (err) {
    console.error(`[ProjectManagementApi] [USAGE_FETCH_FAILED:${projectId}]`, err.message);
    const status = err.status && err.status < 500 ? err.status : 502;
    return res.status(status).json({ error: 'Failed to fetch usage', code: 'USAGE_FAILED' });
  }
});

// ---------------------------------------------------------------------------
// Phase 6: Email service management (Resend)
// ---------------------------------------------------------------------------

app.post('/api/email/setup/:projectId', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  const { sendingDomain } = req.body;

  if (!RESEND_API_KEY) return res.status(503).json({ error: 'Email service not configured' });
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });

  try {
    const response = await fetch('https://api.resend.com/domains', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: sendingDomain }),
    });

    const data = await response.json();
    if (!response.ok) {
      return res.status(502).json({ error: data.message || 'Failed to setup sending domain' });
    }

    const { id: resendDomainId, records: dnsRecords } = data;

    await supabaseAdmin.from('forge_email_configs').upsert(
      {
        project_id: projectId,
        sending_domain: sendingDomain,
        resend_domain_id: resendDomainId,
        dns_records: dnsRecords,
        status: 'pending',
      },
      { onConflict: 'project_id' }
    );

    res.json({ dnsRecords, status: 'pending' });
  } catch (err) {
    console.error('[Email Setup] Error:', err);
    res.status(500).json({ error: 'Email setup failed' });
  }
});

app.get('/api/email/:projectId/status', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });

  const { data: config } = await supabaseAdmin
    .from('forge_email_configs')
    .select('*')
    .eq('project_id', projectId)
    .single();

  if (!config) return res.json({ status: null, dnsRecords: [] });

  if (config.status === 'pending' && RESEND_API_KEY) {
    try {
      const response = await fetch(`https://api.resend.com/domains/${config.resend_domain_id}`, {
        headers: { Authorization: `Bearer ${RESEND_API_KEY}` },
      });
      const data = await response.json();
      if (data.status === 'verified') {
        await supabaseAdmin
          .from('forge_email_configs')
          .update({ status: 'verified', verified_at: new Date().toISOString() })
          .eq('project_id', projectId);
        return res.json({ status: 'verified', dnsRecords: config.dns_records });
      }
    } catch {
      // keep pending
    }
  }

  res.json({ status: config.status, dnsRecords: config.dns_records });
});

app.post('/api/email/:projectId/send', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  const { to, templateName, variables } = req.body;

  if (!RESEND_API_KEY) return res.status(503).json({ error: 'Email service not configured' });
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });

  const { data: config } = await supabaseAdmin
    .from('forge_email_configs')
    .select('sending_domain')
    .eq('project_id', projectId)
    .single();

  const { data: template } = await supabaseAdmin
    .from('forge_email_templates')
    .select('subject, html_body')
    .eq('project_id', projectId)
    .eq('name', templateName)
    .single();

  if (!template) return res.status(404).json({ error: 'Template not found' });

  // Replace {{variable}} placeholders
  let subject = template.subject;
  let htmlBody = template.html_body;
  for (const [key, value] of Object.entries(variables || {})) {
    const re = new RegExp(`{{${key}}}`, 'g');
    subject = subject.replace(re, value);
    htmlBody = htmlBody.replace(re, value);
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `noreply@${config?.sending_domain || 'mail.nebu.app'}`,
        to,
        subject,
        html: htmlBody,
      }),
    });
    const data = await response.json();
    res.json({ id: data.id, status: response.ok ? 'sent' : 'failed' });
  } catch (err) {
    console.error('[Email Send] Error:', err);
    res.status(500).json({ error: 'Failed to send email' });
  }
});

// Email templates CRUD
app.get('/api/email/:projectId/templates', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.json([]);
  const { data } = await supabaseAdmin
    .from('forge_email_templates')
    .select('*')
    .eq('project_id', projectId)
    .order('name');
  res.json(data ?? []);
});

app.post('/api/email/:projectId/templates', async (req, res) => {
  const { projectId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  const { name, subject, html_body } = req.body;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin
    .from('forge_email_templates')
    .insert({ project_id: projectId, name, subject, html_body })
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.put('/api/email/:projectId/templates/:templateId', async (req, res) => {
  const { projectId, templateId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  const { name, subject, html_body } = req.body;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin
    .from('forge_email_templates')
    .update({ name, subject, html_body })
    .eq('id', templateId)
    .eq('project_id', projectId)
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.delete('/api/email/:projectId/templates/:templateId', async (req, res) => {
  const { projectId, templateId } = req.params;
  if (!(await requireProjectOwnership(req, res, projectId))) return;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  await supabaseAdmin
    .from('forge_email_templates')
    .delete()
    .eq('id', templateId)
    .eq('project_id', projectId);
  res.status(204).send();
});

// ---------------------------------------------------------------------------
// Phase 6: Stripe credit checkout
// ---------------------------------------------------------------------------

// POST /api/credits/checkout — create a Stripe checkout session
app.post('/api/credits/checkout', async (req, res) => {
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  if (!stripeKey) {
    return res.status(503).json({ error: 'Payments not configured' });
  }
  if (!supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const { packageId, userId } = req.body;
  if (!packageId || !userId) {
    return res.status(400).json({ error: 'packageId and userId are required' });
  }

  try {
    const { data: pkg, error: pkgError } = await supabaseAdmin
      .from('forge_credit_packages')
      .select('*')
      .eq('id', packageId)
      .single();

    if (pkgError || !pkg) {
      return res.status(404).json({ error: 'Package not found' });
    }

    if (!pkg.stripe_price_id) {
      return res.status(400).json({ error: 'Package has no Stripe price configured' });
    }

    const { default: Stripe } = await import('stripe');
    const stripe = new Stripe(stripeKey);
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ price: pkg.stripe_price_id, quantity: 1 }],
      success_url: (process.env.APP_URL || 'http://localhost:3000') + '/forge?checkout=success',
      cancel_url: (process.env.APP_URL || 'http://localhost:3000') + '/forge',
      metadata: {
        userId,
        packageId,
        credits: String(pkg.credits ?? 0),
      },
    });

    res.json({ checkoutUrl: session.url });
  } catch (err) {
    console.error('[Stripe] Checkout error:', err);
    res.status(500).json({ error: 'Failed to create checkout session' });
  }
});

// ---------------------------------------------------------------------------
// Deal negotiation endpoints
// ---------------------------------------------------------------------------

const APP_URL = process.env.APP_URL || 'http://localhost:3000';

// POST /api/deals/:dealId/send-to-client — developer sends proposal to client
app.post('/api/deals/:dealId/send-to-client', async (req, res) => {
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { dealId } = req.params;

  const { data: deal, error: dealErr } = await supabaseAdmin
    .from('deals')
    .select('*')
    .eq('id', dealId)
    .single();

  if (dealErr || !deal) return res.status(404).json({ error: 'Deal not found' });
  if (deal.user_id !== req.userId) return res.status(403).json({ error: 'Forbidden' });

  await supabaseAdmin.from('deals').update({ status: 'sent_to_client' }).eq('id', dealId);

  await supabaseAdmin.from('deal_revisions').insert({
    deal_id: dealId,
    revision_number: 1,
    submitted_by: req.userId,
    submitted_by_role: 'developer',
    value: deal.value,
    scope_description: deal.scope_description,
    timeline: deal.timeline,
    status: 'pending',
  });

  if (deal.client_profile_id) {
    await supabaseAdmin.from('notifications').insert({
      user_id: deal.client_profile_id,
      type: 'proposal_sent',
      title: 'New project proposal',
      body: `You have received a proposal for "${deal.title}" worth $${deal.value}`,
      read: false,
    });
  }

  res.json({ success: true });
});

// POST /api/deals/:dealId/revise — either party can revise
app.post('/api/deals/:dealId/revise', async (req, res) => {
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { dealId } = req.params;
  const { value, scope_description, timeline, note } = req.body;

  const { data: deal, error: dealErr } = await supabaseAdmin
    .from('deals')
    .select('*')
    .eq('id', dealId)
    .single();

  if (dealErr || !deal) return res.status(404).json({ error: 'Deal not found' });

  const isDeveloper = deal.user_id === req.userId;
  const isClient = deal.client_profile_id === req.userId;
  if (!isDeveloper && !isClient) return res.status(403).json({ error: 'Forbidden' });

  const submittedByRole = isDeveloper ? 'developer' : 'client';

  // Supersede existing pending revisions
  await supabaseAdmin
    .from('deal_revisions')
    .update({ status: 'superseded' })
    .eq('deal_id', dealId)
    .eq('status', 'pending');

  // Get max revision_number
  const { data: revisions } = await supabaseAdmin
    .from('deal_revisions')
    .select('revision_number')
    .eq('deal_id', dealId)
    .order('revision_number', { ascending: false })
    .limit(1);

  const nextRevision = (revisions?.[0]?.revision_number ?? 0) + 1;

  await supabaseAdmin.from('deal_revisions').insert({
    deal_id: dealId,
    revision_number: nextRevision,
    submitted_by: req.userId,
    submitted_by_role: submittedByRole,
    value,
    scope_description,
    timeline,
    note,
    status: 'pending',
  });

  if (isClient) {
    await supabaseAdmin.from('deals').update({ status: 'client_revised' }).eq('id', dealId);
    await supabaseAdmin.from('notifications').insert({
      user_id: deal.user_id,
      type: 'proposal_revised',
      title: 'Client revised proposal',
      body: `Client revised the proposal for "${deal.title}"`,
      read: false,
    });
  } else {
    await supabaseAdmin.from('deals').update({ status: 'sent_to_client' }).eq('id', dealId);
    if (deal.client_profile_id) {
      await supabaseAdmin.from('notifications').insert({
        user_id: deal.client_profile_id,
        type: 'proposal_sent',
        title: 'Updated proposal received',
        body: `You received an updated proposal for "${deal.title}"`,
        read: false,
      });
    }
  }

  res.json({ success: true });
});

// POST /api/deals/:dealId/accept — only client can accept
app.post('/api/deals/:dealId/accept', async (req, res) => {
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  if (!stripeKey) return res.status(503).json({ error: 'Payments not configured' });

  const { dealId } = req.params;

  const { data: deal, error: dealErr } = await supabaseAdmin
    .from('deals')
    .select('*')
    .eq('id', dealId)
    .single();

  if (dealErr || !deal) return res.status(404).json({ error: 'Deal not found' });
  if (deal.client_profile_id !== req.userId) return res.status(403).json({ error: 'Only the client can accept a deal' });
  if (!['sent_to_client', 'developer_reviewing'].includes(deal.status)) {
    return res.status(400).json({ error: 'Deal is not in an acceptable status' });
  }

  await supabaseAdmin.from('deals').update({ status: 'accepted' }).eq('id', dealId);
  await supabaseAdmin
    .from('deal_revisions')
    .update({ status: 'accepted' })
    .eq('deal_id', dealId)
    .eq('status', 'pending');

  const depositAmount = Math.ceil(deal.value * 0.5);

  const { data: payment } = await supabaseAdmin
    .from('payments')
    .insert({
      user_id: deal.user_id,
      project_id: null,
      recipient_profile_id: req.userId,
      amount: depositAmount,
      status: 'pending',
      description: `50% deposit for "${deal.title}"`,
      invoice_number: `DEP-${Date.now()}`,
      deal_id: deal.id,
    })
    .select('id')
    .single();

  const { default: Stripe } = await import('stripe');
  const stripe = new Stripe(stripeKey);
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    line_items: [{
      price_data: {
        currency: 'usd',
        product_data: { name: `50% deposit — ${deal.title}` },
        unit_amount: depositAmount * 100,
      },
      quantity: 1,
    }],
    success_url: `${APP_URL}/proposals?deposit=success&deal=${deal.id}`,
    cancel_url: `${APP_URL}/proposals?deposit=cancelled`,
    metadata: {
      type: 'deposit',
      dealId: deal.id,
      developerId: deal.user_id,
      paymentId: payment?.id ?? '',
    },
  });

  await supabaseAdmin
    .from('deals')
    .update({ stripe_checkout_session_id: session.id, deposit_invoice_id: payment?.id })
    .eq('id', dealId);

  await supabaseAdmin.from('notifications').insert({
    user_id: deal.user_id,
    type: 'proposal_accepted',
    title: 'Proposal accepted!',
    body: `Client accepted the proposal for "${deal.title}". Awaiting 50% deposit.`,
    read: false,
  });

  res.json({ checkoutUrl: session.url });
});

// ---------------------------------------------------------------------------
// Embed-and-search — generates a Gemini embedding for a query string and
// performs a vector similarity search against forge_patterns.
// GEMINI_API_KEY=your_key_here  (add to .env alongside the other keys)
// ---------------------------------------------------------------------------
app.post('/api/embed-and-search', requireAuth, async (req, res) => {
  try {
    if (!GEMINI_API_KEY) {
      return res.status(503).json({ error: 'Embedding not configured', patterns: [] });
    }

    const { query, limit = 5 } = req.body;
    if (!query || typeof query !== 'string' || query.trim() === '') {
      return res.status(400).json({ error: 'query required' });
    }

    // Generate embedding via Gemini gemini-embedding-001
    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'models/gemini-embedding-001',
          content: { parts: [{ text: query }] },
          outputDimensionality: 768,
        }),
      }
    );

    if (!geminiRes.ok) {
      return res.status(500).json({ error: 'Embedding API failed', patterns: [] });
    }

    const geminiData = await geminiRes.json();
    const values = geminiData?.embedding?.values;
    if (!Array.isArray(values) || values.length === 0) {
      return res.status(500).json({ error: 'Embedding API failed', patterns: [] });
    }

    // Vector similarity search via Supabase RPC
    const { data, error: rpcError } = await supabaseAdmin.rpc('match_forge_patterns', {
      query_embedding: values,
      match_threshold: 0.3,
      match_count: limit,
    });

    if (rpcError) {
      console.log('[embed-and-search] patterns found:', data?.length ?? 0, '| rpc error:', rpcError.message);
      console.error('[embed-and-search]', rpcError);
      return res.status(500).json({ error: 'Search failed', patterns: [] });
    }

    console.log('[embed-and-search] patterns found:', data?.length ?? 0, '| rpc_status: ok');

    return res.json({ patterns: data ?? [] });
  } catch (err) {
    console.error('[embed-and-search] Unhandled error:', err);
    return res.status(500).json({ error: 'Internal error', patterns: [] });
  }
});


// ---------------------------------------------------------------------------
// Static files + SPA fallback
// ---------------------------------------------------------------------------

app.use(express.static(path.join(__dirname, 'dist')));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

// B4: manejador global de Express (va al final). Los 4xx (JSON malo, cuerpo grande) no se apuntan: son del cliente.
app.use((err, req, res, next) => {
  const status = Number(err?.status ?? err?.statusCode) || 500;
  if (status >= 500) void reportError(areaForPath(req.path), err, { route: req.path, status, userId: req.userId });
  if (res.headersSent) return next(err);
  res.status(status).json({ error: status >= 500 ? 'Internal Server Error' : (err?.message ?? 'Bad request') });
});

// B4: errores que nadie atrapó. Se apuntan y el proceso sigue la regla de Node: se cae y Render lo levanta (sin estado dañado).
for (const kind of ['uncaughtException', 'unhandledRejection']) {
  process.on(kind, async (err) => {
    await Promise.race([reportError('wyrd', err, { label: '[' + kind + ']', route: kind }), new Promise((r) => setTimeout(r, 2000))]);
    process.exit(1);
  });
}

// Guardado tras el entry point real (`node server.js`, que es como arrancan
// tanto `npm start` como Render): así `server/*.test.js` puede importar `app`,
// `requireAuth` y `requireProjectOwnership` sin abrir un puerto real. El
// comportamiento en producción no cambia — sigue siendo exactamente
// `node server.js` quien decide si esto corre.
if (import.meta.url === `file://${process.argv[1]}`) {
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    // CAMBIO 1 — make the auth posture visible in the Render logs at boot.
    if (supabaseAdmin) {
      console.log('[Auth] AUTH ACTIVE — Supabase admin client configured; sessions are verified.');
    } else if (IS_PRODUCTION) {
      console.error('[Auth] AUTH MISCONFIGURED — production environment but no Supabase admin client; /api/* will fail closed with 503.');
    } else {
      console.warn('[Auth] AUTH DISABLED (dev) — no Supabase admin client; /api/* auth checks are skipped in local dev only.');
    }
    // CRM C3: el reloj de alertas diarias sólo corre en producción (en local no se avisa a gente real).
    if (supabaseAdmin && IS_PRODUCTION) startDailyAlerts({ db: supabaseAdmin, sendMail: crmMailer() });
    // Patrones del catálogo → forge_patterns (sólo añade; server/patternSync.js).
    void syncPatternsOnBoot({ sb: supabaseAdmin, geminiApiKey: GEMINI_API_KEY });
  });
}

export { app, requireAuth, requireProjectOwnership };
