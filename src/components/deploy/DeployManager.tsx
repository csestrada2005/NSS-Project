import { useEffect, useRef, useState } from 'react';
import { Rocket, ExternalLink, Copy, RefreshCw, CheckCircle, Wrench, ShieldAlert, AlertTriangle, Store } from 'lucide-react';
import { platformService } from '../../services/PlatformService';
import LoadingSquares from '../brand/LoadingSquares';
import { FaviconPicker } from './FaviconPicker';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { formatRelativeDate } from '@/i18n/forge/format';
import type { ForgeKey } from '@/i18n/forge/en';
import type { TypeIssue } from '../../services/PlatformService';
import { buildTypeFixPrompt } from '../chat/ResultCards';
import { saveSecurityResult } from '../settings/SecurityPanel';
import type { SecurityFinding } from '../../services/PlatformService';
import { useBusy } from '@/utils/busyRegistry';
import { prePublishCheck, type PrePublish } from '@/utils/siteData.js';
import { pendingFieldsList } from '@/utils/siteFactsText';

export interface TypeFixProgress {
  step: number;
  total: number;
  summary?: string;
}

interface DeployManagerProps {
  files?: Map<string, string>;
  projectId?: string | null;
  /**
   * "Arreglar ahora" (2026-09-30, pedido de Samuel: todo desde Publicar): corre
   * el arreglo de los errores de tipos con el pipeline normal, sin salir de
   * esta pestaña. Resuelve con cuántos archivos cambió.
   */
  onFixTypeErrors?: (
    prompt: string,
    onProgress: (progress: TypeFixProgress) => void
  ) => Promise<{ success: boolean; changed: number }>;
  /** S3: "Ir a Seguridad" cuando la publicación se bloquea por hallazgos graves. */
  onOpenSecurity?: () => void;
  /** K3: "Llenarlos" del aviso de datos pendientes. */
  onOpenBusinessData?: () => void;
  /** B1: sitio importado. Su aviso de seguridad no manda a «Seguridad» (allí no hay arreglo automático). */
  isStatic?: boolean;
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

type DeployStage = 'idle' | 'fixing' | 'packaging' | 'uploading' | 'building' | 'live' | 'error';

const STAGE_MESSAGES: Partial<Record<DeployStage, ForgeKey>> = {
  fixing: 'deploy.stage.fixing',
  packaging: 'deploy.stage.packaging',
  uploading: 'deploy.stage.uploading',
  building: 'deploy.stage.building',
  live: 'deploy.stage.live',
};

export function DeployManager({ files, projectId: propProjectId, onFixTypeErrors, onOpenSecurity, onOpenBusinessData, isStatic }: DeployManagerProps) {
  const [stage, setStage] = useState<DeployStage>('idle');
  useBusy('publish', ['fixing', 'packaging', 'uploading', 'building'].includes(stage));
  const { t, tn, lang } = useForgeLang();
  const stageMessage = STAGE_MESSAGES[stage] ? t(STAGE_MESSAGES[stage]!) : '';
  const projectId = propProjectId ?? sessionStorage.getItem('forge_project_id');
  const [saved] = useState(() => readSavedStatus(projectId));
  const [deploymentUrl, setDeploymentUrl] = useState<string | null>(saved?.url ?? null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [typeErrors, setTypeErrors] = useState<TypeIssue[]>([]);
  const [securityBlock, setSecurityBlock] = useState<SecurityFinding[]>([]);
  const [fixProgress, setFixProgress] = useState<TypeFixProgress | null>(null);
  const [copied, setCopied] = useState(false);
  // K3: aviso de datos pendientes / de ejemplo antes de publicar. Sólo avisa:
  // "Publicar de todas formas" sigue (lo grave de seguridad sí bloquea, aparte).
  const [prePublish, setPrePublish] = useState<PrePublish>(null);
  const warnedRef = useRef(false);
  // H (2026-10-18, Samuel): un error de tipos al publicar no debe sentirse como
  // un fallo de Wyrd. La primera vez en cada publicación se arregla solo (un
  // intento, el mismo "Arreglar ahora") y se vuelve a publicar; sólo si eso
  // falla se le muestra algo al usuario.
  const autoFixTriedRef = useRef(false);
  const [autoFixing, setAutoFixing] = useState(false);
  // Última publicación guardada (forge_projects): si existe, el botón es
  // "Actualizar" y la URL publicada se ve desde que se abre la pestaña.
  const [lastDeployedAt, setLastDeployedAt] = useState<string | null>(saved?.lastDeployedAt ?? null);
  // Hasta saber si el proyecto ya se publicó, el botón no ofrece "Publicar"
  // (2026-09-30, Samuel: decía "Publicar" 5 s y luego "Actualizar").
  const [statusKnown, setStatusKnown] = useState(saved !== null || !projectId);
  // Dominio propio que se está conectando (Vercel aún no lo verifica): mientras tanto se muestra la URL de Vercel.
  const [connecting, setConnecting] = useState<string | null>(null);
  // Los archivos por ref: tras "Arreglar ahora" se vuelve a publicar desde el
  // mismo handler, cuyo closure vería los archivos de ANTES del arreglo.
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
        if (status?.connectingDomain) timer = setTimeout(load, 10000); // se vuelve a mirar hasta que el dominio quede activo
      })
      .catch(() => { /* sin estado: se ofrece "Publicar" como siempre */ })
      .finally(() => { if (!cancelled) setStatusKnown(true); });
    load();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [projectId]);

  const handleDeploy = async (confirmed = false, afterFix = false) => {
    if (!afterFix) autoFixTriedRef.current = false;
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

    setStage('packaging');
    setErrorMessage(null);
    setTypeErrors([]);
    setSecurityBlock([]);

    try {
      const current = filesRef.current;
      const filesObj = current ? Object.fromEntries(current) : {};

      setStage('uploading');
      const result = await platformService.deployProject(projectId, filesObj, `nebu-${projectId}`);

      if (result.error) {
        // El build de Vercel falló por tipos: la lista viene de su propio log.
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
        } else if (result.error === 'typecheck' && result.typeErrors?.length) {
          setTypeErrors(result.typeErrors);
          if (onFixTypeErrors && !autoFixTriedRef.current) {
            autoFixTriedRef.current = true;
            await handleFix(result.typeErrors, true);
            return;
          }
          setErrorMessage(t('deploy.typecheckFailedVercel'));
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

  const handleFix = async (errors: TypeIssue[] = typeErrors, auto = false) => {
    if (!onFixTypeErrors || errors.length === 0) return;
    const prompt = buildTypeFixPrompt(errors);
    setStage('fixing');
    setAutoFixing(auto);
    setFixProgress(null);
    setErrorMessage(null);
    const result = await onFixTypeErrors(prompt, setFixProgress);
    setFixProgress(null);
    setAutoFixing(false);
    if (!result.success || result.changed === 0) {
      // No se toca nada más: la lista sigue a la vista y se puede reintentar.
      setErrorMessage(t(auto ? 'deploy.typecheckFailedVercel' : 'deploy.fixFailed'));
      setStage('error');
      return;
    }
    // Un turno del bucle de eventos para que el editor entregue los archivos
    // recién escritos (filesRef) antes de volver a publicar.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await handleDeploy(false, true);
  };

  const handleCopy = () => {
    if (deploymentUrl) {
      navigator.clipboard.writeText(deploymentUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const isBusy = stage === 'fixing' || stage === 'packaging' || stage === 'uploading' || stage === 'building';

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-background/50 p-4 rounded-lg border border-border border-l-4 border-l-primary">
        <h3 className="text-lg font-semibold text-foreground mb-2 flex items-center gap-2">
          <Rocket className="text-primary" size={20} />
          {t('deploy.title')}
        </h3>
        <p className="text-muted-foreground text-sm mb-4">
          {t('deploy.intro')}
        </p>

        {/* Progress indicator */}
        {isBusy && (
          <div className="mb-4 flex items-center gap-3 p-3 bg-muted border border-border rounded-lg">
            <LoadingSquares size={16} />
            <span className="text-sm text-foreground">
              {autoFixing ? t('deploy.autoFixing') : stageMessage}
              {stage === 'fixing' && fixProgress && (
                <span className="text-muted-foreground">
                  {' '}{t('deploy.fixStep', { step: fixProgress.step, total: fixProgress.total })}
                  {fixProgress.summary ? ` — ${fixProgress.summary}` : ''}
                </span>
              )}
            </span>
          </div>
        )}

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
              {prePublish.kind === 'pending' && (prePublish.fields.length > 0 || prePublish.privacyMissing) && onOpenBusinessData && (
                <button
                  type="button"
                  onClick={onOpenBusinessData}
                  className="nebu-cta inline-flex items-center gap-2 px-3 py-1.5 bg-primary hover:bg-primary/90 text-white rounded text-xs font-medium"
                >
                  <Store size={12} />
                  {t('deploy.fillThem')}
                </button>
              )}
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
          <div className={typeErrors.length > 0
            ? 'mb-4 p-3 bg-amber-950/40 border border-amber-700/40 rounded-lg text-sm text-amber-200 space-y-2'
            : 'mb-4 p-3 bg-red-950/60 border border-red-800/40 rounded-lg text-sm text-red-300 space-y-2'}>
            <p>{errorMessage}</p>
            {typeErrors.length > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer text-amber-200/80">{t('deploy.technicalDetails')}</summary>
                <ul className="list-disc pl-5 mt-2 font-mono space-y-1">
                  {typeErrors.slice(0, 8).map((e, i) => (
                    <li key={i}>{e.file ?? '?'}{e.line ? `:${e.line}` : ''} — {e.message}</li>
                  ))}
                  {typeErrors.length > 8 && <li className="list-none">{t('chat.types.more', { count: typeErrors.length - 8 })}</li>}
                </ul>
              </details>
            )}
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
            {typeErrors.length > 0 && onFixTypeErrors && (
              <button
                type="button"
                onClick={() => { void handleFix(); }}
                className="nebu-cta inline-flex items-center gap-2 px-3 py-1.5 bg-primary hover:bg-primary/90 text-white rounded text-xs font-medium"
              >
                <Wrench size={12} />
                {t('chat.types.fix')}
              </button>
            )}
            {/* Sin "Ver el log de Vercel" (2026-10-01, Samuel): sólo el admin
                tiene acceso a Vercel; los desarrolladores no. El arreglo va por
                "Arreglar ahora". */}
          </div>
        )}

        <div className="flex items-center gap-3 flex-wrap">
          <button
            onClick={() => { void handleDeploy(); }}
            disabled={isBusy || !statusKnown}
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

      {projectId && <FaviconPicker projectId={projectId} autoSvg={files?.get('public/favicon.svg')} />}
    </div>
  );
}
