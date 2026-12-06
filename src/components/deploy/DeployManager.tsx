import { useEffect, useRef, useState } from 'react';
import { Rocket, ExternalLink, Copy, RefreshCw, CheckCircle, ShieldAlert, AlertTriangle, Globe } from 'lucide-react';
import { platformService } from '../../services/PlatformService';
import LoadingSquares from '../brand/LoadingSquares';
import { SiteIconPicker } from './SiteIconPicker';
import { FaviconPicker } from './FaviconPicker';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { formatRelativeDate } from '@/i18n/forge/format';
import type { ForgeKey } from '@/i18n/forge/en';
import { saveSecurityResult } from '../settings/SecurityPanel';
import type { SecurityFinding, SiteAudit } from '../../services/PlatformService';
import { SiteAuditReport } from './SiteAuditReport';
import { SiteHealthPanel } from './SiteHealthPanel';
import { useBusy } from '@/utils/busyRegistry';
import { prePublishCheck, type PrePublish } from '@/utils/siteData.js';
import { pendingFieldsList } from '@/utils/siteFactsText';

interface DeployManagerProps {
  files?: Map<string, string>;
  projectId?: string | null;
  /** S3: "Ir a Seguridad" cuando la publicación se bloquea por hallazgos graves. */
  onOpenSecurity?: () => void;
  /** B1: sitio importado. Su aviso de seguridad no manda a «Seguridad» (allí no hay arreglo automático). */
  isStatic?: boolean;
  /** W3: «Arreglar con el chat» deja el pedido escrito en la caja del chat, sin enviarlo. */
  onDraftInChat?: (text: string) => void;
  /** CF2: «Ir a Dominio» cuando el proyecto aún no tiene dominio (sin dominio no se publica). */
  onOpenDomains?: () => void;
}

// Lo último que se supo de la publicación de cada proyecto, por sesión del
// navegador: al reabrir Publicar, "Actualizar" aparece sin esperar al servidor.
const STATUS_CACHE_PREFIX = 'wyrd_deploy_status:';
type SavedStatus = { url: string | null; lastDeployedAt: string | null };

function readSavedStatus(projectId: string | null): SavedStatus | null {
  if (!projectId) return null;
  try {
    const raw = sessionStorage.getItem(STATUS_CACHE_PREFIX + projectId);
    return raw ? (JSON.parse(raw) as SavedStatus) : null;
  } catch {
    return null;
  }
}

function writeSavedStatus(projectId: string, status: SavedStatus) {
  try {
    sessionStorage.setItem(STATUS_CACHE_PREFIX + projectId, JSON.stringify(status));
  } catch { /* sin storage: sólo se pierde el atajo */ }
}

type DeployStage = 'idle' | 'packaging' | 'uploading' | 'building' | 'live' | 'error';

const STAGE_MESSAGES: Partial<Record<DeployStage, ForgeKey>> = {
  packaging: 'deploy.stage.packaging',
  uploading: 'deploy.stage.uploading',
  building: 'deploy.stage.building',
  live: 'deploy.stage.live',
};

export function DeployManager({ files, projectId: propProjectId, onOpenSecurity, isStatic, onDraftInChat, onOpenDomains }: DeployManagerProps) {
  const [stage, setStage] = useState<DeployStage>('idle');
  useBusy('publish', ['packaging', 'uploading', 'building'].includes(stage));
  const { t, tn, lang } = useForgeLang();
  const stageMessage = STAGE_MESSAGES[stage] ? t(STAGE_MESSAGES[stage]!) : '';
  const projectId = propProjectId ?? sessionStorage.getItem('forge_project_id');
  const [saved] = useState(() => readSavedStatus(projectId));
  const [deploymentUrl, setDeploymentUrl] = useState<string | null>(saved?.url ?? null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [securityBlock, setSecurityBlock] = useState<SecurityFinding[]>([]);
  const [copied, setCopied] = useState(false);
  // W3: informe de la revisión. fromPublish = salió al dar Publicar (ofrece «Publicar de todos modos»).
  const [audit, setAudit] = useState<{ report: SiteAudit; fromPublish: boolean } | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [auditFailed, setAuditFailed] = useState(false);
  // K3: aviso de datos pendientes / de ejemplo antes de publicar. Sólo avisa:
  // "Publicar de todas formas" sigue (lo grave de seguridad sí bloquea, aparte).
  const [prePublish, setPrePublish] = useState<PrePublish>(null);
  const warnedRef = useRef(false);
  // Última publicación guardada (forge_projects): si existe, el botón es
  // "Actualizar" y la URL publicada se ve desde que se abre la pestaña.
  const [lastDeployedAt, setLastDeployedAt] = useState<string | null>(saved?.lastDeployedAt ?? null);
  // Hasta saber si el proyecto ya se publicó, el botón no ofrece "Publicar"
  // (2026-09-30, Samuel: decía "Publicar" 5 s y luego "Actualizar").
  const [statusKnown, setStatusKnown] = useState(saved !== null || !projectId);
  // Dominio propio que se está conectando (Vercel aún no lo verifica): mientras tanto se muestra la URL de Vercel.
  const [connecting, setConnecting] = useState<string | null>(null);
  // CF2: nunca publicado y sin dominio activo → en vez de «Publicar», el aviso para conectar el dominio.
  const [needsDomain, setNeedsDomain] = useState(false);
  // Los archivos por ref: el handler los lee al publicar, no los del primer render.
  const filesRef = useRef(files);
  filesRef.current = files;

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => platformService.getDeploymentStatus(projectId)
      .then((status) => {
        if (cancelled) return;
        const next = { url: status?.url ?? null, lastDeployedAt: status?.lastDeployedAt ?? null };
        writeSavedStatus(projectId, next);
        if (next.url) {
          setDeploymentUrl(next.url);
          setLastDeployedAt(next.lastDeployedAt);
        }
        setConnecting(status?.connectingDomain ?? null);
        setNeedsDomain(status?.needsDomain === true);
        if (status?.needsDomain) { setDeploymentUrl(null); setLastDeployedAt(null); }   // la dirección guardada ya no sirve (se quitó el dominio)
        if (status?.connectingDomain) timer = setTimeout(load, 10000); // se vuelve a mirar hasta que el dominio quede activo
      })
      .catch(() => { /* sin estado: se ofrece "Publicar" como siempre */ })
      .finally(() => { if (!cancelled) setStatusKnown(true); });
    load();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [projectId]);

  const runAudit = async (): Promise<SiteAudit | null> => {
    if (!projectId) return null;
    setAuditing(true);
    setAuditFailed(false);
    try { return await platformService.auditSite(projectId); } catch { return null; } finally { setAuditing(false); }
  };

  const handleReview = async () => {
    const report = await runAudit();
    if (report) setAudit({ report, fromPublish: false }); else { setAudit(null); setAuditFailed(true); }
  };

  const handleDeploy = async (confirmed = false, audited = false) => {
    if (!projectId) {
      setErrorMessage(t('deploy.noProject'));
      setStage('error');
      return;
    }
    // E-A: sin el aviso de privacidad un sitio con formulario no se publica; ni «publicar así» lo salta.
    const blocking = prePublishCheck(filesRef.current ?? new Map());
    if (blocking?.kind === 'pending' && blocking.privacyMissing) {
      setPrePublish(blocking);
      return;
    }
    if (!confirmed && !warnedRef.current) {
      const check = blocking;
      if (check) {
        setPrePublish(check);
        return;
      }
    }
    warnedRef.current = true;
    setPrePublish(null);
    setAudit(null);
    // W3: sitio importado → primero la revisión; si encuentra algo, se muestra y se espera la decisión. Si la revisión falla, se publica como siempre.
    if (isStatic && !audited) {
      const report = await runAudit();
      if (report && report.findings.length > 0) {
        setAudit({ report, fromPublish: true });
        return;
      }
    }

    setStage('packaging');
    setErrorMessage(null);
    setSecurityBlock([]);

    try {
      const current = filesRef.current;
      const filesObj = current ? Object.fromEntries(current) : {};

      setStage('uploading');
      const result = await platformService.deployProject(projectId, filesObj, `nebu-${projectId}`);

      if (result.error) {
        if (result.error === 'security' && result.findings?.length) {
          // Lo grave bloquea la publicación (S3). El resultado queda guardado
          // para que la pestaña Seguridad lo muestre al abrirla.
          const graves = result.findings.filter((f) => f.severity === 'grave');
          setSecurityBlock(graves);
          setErrorMessage(t(isStatic ? 'deploy.securityBlockedStatic' : 'deploy.securityBlocked', { count: graves.length }));
          saveSecurityResult(projectId, {
            database: result.database ?? 'checked',
            findings: result.findings,
            checkedAt: result.checkedAt ?? new Date().toISOString(),
          }, filesRef.current);
        } else {
          setErrorMessage(result.error);
        }
        setStage('error');
        return;
      }

      setStage('building');

      // The deploy endpoint polls until READY, so by the time we get a response it's done
      const now = new Date().toISOString();
      setDeploymentUrl(result.url ?? null);
      setLastDeployedAt(now);
      writeSavedStatus(projectId, { url: result.url ?? null, lastDeployedAt: now });
      setStage('live');
    } catch (err: any) {
      setErrorMessage(err?.message || t('deploy.failed'));
      setStage('error');
    }
  };

  const handleCopy = () => {
    if (deploymentUrl) {
      navigator.clipboard.writeText(deploymentUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const isBusy = stage === 'packaging' || stage === 'uploading' || stage === 'building';

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-background/50 p-4 rounded-lg border border-border border-l-4 border-l-primary">
        <h3 className="text-lg font-semibold text-foreground mb-2 flex items-center gap-2">
          <Rocket className="text-primary" size={20} />
          {t('deploy.title')}
        </h3>

        {/* Progress indicator */}
        {isBusy && (
          <div className="mb-4 flex items-center gap-3 p-3 bg-muted border border-border rounded-lg">
            <LoadingSquares size={16} />
            <span className="text-sm text-foreground">
              {stageMessage}
            </span>
          </div>
        )}

        {audit && !isBusy && (
          <SiteAuditReport
            audit={audit.report}
            onPublishAnyway={audit.fromPublish ? () => { void handleDeploy(true, true); } : undefined}
            onDraftInChat={onDraftInChat}
          />
        )}
        {auditFailed && !isBusy && <p className="mb-4 text-sm text-red-400">{t('siteCheck.failed')}</p>}

        {prePublish && !isBusy && (
          <div className="mb-4 p-3 bg-amber-950/40 border border-amber-700/40 rounded-lg text-sm text-amber-200 space-y-2">
            <p className="flex items-start gap-2">
              <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-400" />
              <span>
                {prePublish.kind === 'examples'
                  ? t('deploy.examples', { samples: prePublish.samples.join(', ') })
                  : prePublish.fields.length === 0 && !prePublish.noContact
                  ? null
                  : [
                      prePublish.fields.length > 0
                        ? tn('deploy.pending', prePublish.fields.length, { list: pendingFieldsList(prePublish.fields) })
                        : '',
                      prePublish.noContact ? t('deploy.noContact') : '',
                    ].filter(Boolean).join(' ')}
              </span>
            </p>
            {prePublish.kind === 'pending' && prePublish.fields.includes('country') && (
              <p className="text-xs text-amber-200/80">{t('deploy.countryHint')}</p>
            )}
            {prePublish.kind === 'pending' && prePublish.fields.includes('waCode') && (
              <p className="text-xs text-amber-200/80">{t('deploy.waCodeHint')}</p>
            )}
            {prePublish.kind === 'pending' && prePublish.fields.length > 0 && (
              <p className="text-xs text-amber-200/80">{t('deploy.pendingHint')}</p>
            )}
            {prePublish.kind === 'pending' && prePublish.privacyMissing && (
              <p data-testid="privacy-block">{t('deploy.privacyMissing')}</p>
            )}
            {prePublish.kind === 'pending' && prePublish.productPhotos > 0 && (
              <p>{tn('deploy.productPhotos', prePublish.productPhotos)}</p>
            )}
            {prePublish.kind === 'pending' && prePublish.claims.length > 0 && (
              <p>{t('deploy.claims', { list: prePublish.claims.map((c) => `"${c}"`).join(', ') })}</p>
            )}
            <div className="flex items-center gap-2 flex-wrap">
              {!(prePublish.kind === 'pending' && prePublish.privacyMissing) && (
              <button
                type="button"
                onClick={() => { void handleDeploy(true); }}
                className="inline-flex items-center gap-2 px-3 py-1.5 bg-muted hover:bg-accent text-foreground rounded text-xs font-medium border border-border"
              >
                <Rocket size={12} />
                {t('deploy.publishAnyway')}
              </button>
              )}
              {prePublish.kind === 'examples' && (
                <button
                  type="button"
                  onClick={() => setPrePublish(null)}
                  className="px-3 py-1.5 text-muted-foreground hover:text-foreground text-xs font-medium"
                >
                  {t('common.cancel')}
                </button>
              )}
            </div>
          </div>
        )}

        {stage === 'live' && deploymentUrl && (
          <div className="mb-4 flex items-center gap-3 p-3 bg-emerald-950/60 border border-emerald-800/40 rounded-lg">
            <CheckCircle size={16} className="text-emerald-400 shrink-0" />
            <span className="text-sm text-emerald-300">{t('deploy.success')}</span>
          </div>
        )}

        {stage === 'error' && errorMessage && (
          <div className="mb-4 p-3 bg-red-950/60 border border-red-800/40 rounded-lg text-sm text-red-300 space-y-2">
            <p>{errorMessage}</p>
            {securityBlock.length > 0 && (
              <>
                <ul className="list-disc pl-5 text-xs space-y-1">
                  {securityBlock.map((f, i) => (
                    <li key={i}>
                      {t(`security.kind.${f.kind}` as ForgeKey, {
                        table: f.table ?? '', policy: f.policy ?? '', columns: (f.columns ?? []).join(', '),
                        path: f.path ?? '', identifier: f.identifier ?? '',
                      })}
                    </li>
                  ))}
                </ul>
                {onOpenSecurity && (
                  <button
                    type="button"
                    onClick={onOpenSecurity}
                    className="nebu-cta inline-flex items-center gap-2 px-3 py-1.5 bg-primary hover:bg-primary/90 text-white rounded text-xs font-medium"
                  >
                    <ShieldAlert size={12} />
                    {t('deploy.goToSecurity')}
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {needsDomain && !isBusy && (
          <div data-testid="needs-domain" className="mb-4 p-3 bg-amber-950/40 border border-amber-700/40 rounded-lg text-sm text-amber-200 space-y-2">
            <p className="flex items-start gap-2"><Globe size={16} className="shrink-0 mt-0.5 text-amber-400" />{t('deploy.needsDomain')}</p>
            {connecting && <p className="text-xs">{t('deploy.connectingDomain', { domain: connecting })}</p>}
            {onOpenDomains && (
              <button type="button" onClick={onOpenDomains} className="nebu-cta inline-flex items-center gap-2 px-3 py-1.5 bg-primary hover:bg-primary/90 text-white rounded text-xs font-medium">
                <Globe size={12} />
                {t('deploy.goToDomain')}
              </button>
            )}
          </div>
        )}

        <div className="flex items-center gap-3 flex-wrap">
          {!needsDomain && (
          <button
            onClick={() => { void handleDeploy(); }}
            disabled={isBusy || !statusKnown || auditing}
            className="nebu-cta px-4 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg text-sm font-medium transition-colors flex items-center gap-2"
          >
            {isBusy || !statusKnown
              ? <LoadingSquares size={16} />
              : stage === 'error'
              ? <RefreshCw size={16} />
              : <Rocket size={16} />}
            {isBusy
              ? stageMessage
              : !statusKnown
              ? t('deploy.checking')
              : stage === 'error'
              ? t('common.retry')
              : deploymentUrl
              ? t('deploy.update')
              : t('settings.tab.deploy')}
          </button>
          )}

          {isStatic && (
            <button
              type="button"
              onClick={() => { void handleReview(); }}
              disabled={isBusy || auditing}
              className="flex items-center gap-2 text-foreground hover:text-primary disabled:opacity-50 text-sm font-medium bg-muted px-3 py-1 rounded border border-border transition-colors"
            >
              {auditing ? <LoadingSquares size={14} /> : <AlertTriangle size={14} />}
              {auditing ? t('siteCheck.reviewing') : t('siteCheck.review')}
            </button>
          )}

          {deploymentUrl && (
            <>
              <a
                href={deploymentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-foreground hover:text-primary text-sm font-medium bg-muted px-3 py-1 rounded border border-border transition-colors"
              >
                <ExternalLink size={14} />
                {t('deploy.openSite')}
              </a>
              <button
                onClick={handleCopy}
                className="flex items-center gap-2 text-muted-foreground hover:text-foreground text-sm bg-muted hover:bg-accent px-3 py-1 rounded border border-border transition-colors"
              >
                {copied ? <CheckCircle size={14} className="text-emerald-500" /> : <Copy size={14} />}
                {copied ? t('deploy.copied') : t('deploy.copyUrl')}
              </button>
            </>
          )}
        </div>
      </div>

      {deploymentUrl && (
        <div className="bg-background/50 rounded-lg border border-border border-l-4 border-l-primary p-3">
          <p className="text-xs text-muted-foreground mb-1">{t('deploy.url')}</p>
          <p className="text-sm font-mono text-foreground break-all">{deploymentUrl}</p>
          {connecting && (
            <p role="status" className="mt-2 flex items-center gap-2 text-xs text-amber-400">
              <LoadingSquares size={12} />
              {t('deploy.connectingDomain', { domain: connecting })}
            </p>
          )}
          {lastDeployedAt && (
            <p className="text-xs text-muted-foreground mt-2">
              {t('deploy.lastDeployed', { when: formatRelativeDate(lastDeployedAt, lang) })}
            </p>
          )}
        </div>
      )}

      {projectId && isStatic && lastDeployedAt && <SiteHealthPanel projectId={projectId} />}

      {projectId && (isStatic ? <SiteIconPicker projectId={projectId} /> : <FaviconPicker projectId={projectId} autoSvg={files?.get('public/favicon.svg')} />)}
    </div>
  );
}
