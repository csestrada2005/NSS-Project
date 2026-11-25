import { useEffect, useMemo, useState } from 'react';
import { ShieldAlert, ShieldCheck, AlertTriangle, RefreshCw, EyeOff } from 'lucide-react';
import { platformService, type SecurityFinding, type SecurityCheckResult } from '../../services/PlatformService';
import LoadingSquares from '../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';
import { filesFingerprint } from '@/utils/securityFix.js';
import { useBusy } from '@/utils/busyRegistry';

/**
 * Agente de seguridad (decisiones de Samuel, 2026-10-01).
 *  S1 — "Chequeo de seguridad": base REAL + código, reglas fijas, sólo lee
 *       (server/securityCheck.js).
 *  S2 — el último chequeo se guarda (en este navegador) con la huella de los
 *       archivos: si el proyecto cambió después, se avisa. "Arreglar" usa el
 *       mismo mecanismo que "Arreglar ahora" en Publicar; si el arreglo crea
 *       una migración, se aplica AQUÍ mismo y se vuelve a revisar solo.
 *  Ignorar (2026-10-14, opción A): antes de arreglar, la IA revisa cada
 *       hallazgo (SecurityTriage). Lo intencional y no grave lo ignora sola y
 *       lo explica; lo grave que rompería algo lo pregunta; el resto se arregla.
 */
const STORAGE_PREFIX = 'wyrd_security:';
interface Saved { result: SecurityCheckResult; fingerprint: string }

function loadSaved(projectId?: string | null): Saved | null {
  if (!projectId) return null;
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + projectId);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

/** Para Publicar (S3): guarda el resultado del chequeo con que se bloqueó. */
export function saveSecurityResult(projectId: string, result: SecurityCheckResult, files?: Map<string, string>) {
  saveResult(projectId, { result, fingerprint: files ? filesFingerprint(files) : '' });
}

function saveResult(projectId: string, saved: Saved) {
  try {
    localStorage.setItem(STORAGE_PREFIX + projectId, JSON.stringify(saved));
  } catch { /* sin storage: sólo se pierde el recuerdo */ }
}

export function SecurityPanel({
  projectId,
  files,
}: {
  projectId?: string | null;
  files?: Map<string, string>;
}) {
  const { t, lang } = useForgeLang();
  const [saved, setSaved] = useState<Saved | null>(() => loadSaved(projectId));
  const [state, setState] = useState<'idle' | 'checking' | 'error'>('idle');
  useBusy('security', state === 'checking');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setSaved(loadSaved(projectId)); }, [projectId]);

  const fingerprint = useMemo(() => (files ? filesFingerprint(files) : ''), [files]);
  const result = saved?.result ?? null;
  const stale = !!saved && !!fingerprint && saved.fingerprint !== fingerprint;

  const run = async () => {
    if (!projectId) return;
    setState('checking');
    setError(null);
    try {
      const next = await platformService.securityCheck(projectId);
      const entry = { result: next, fingerprint };
      saveResult(projectId, entry);
      setSaved(entry);
      setState('idle');
    } catch (e) {
      setError(t('security.failed', { message: e instanceof Error ? e.message : String(e) }));
      setState('error');
    }
  };

  const unignore = async (key: string) => {
    if (!projectId) return;
    try {
      await platformService.unignoreSecurityFinding(projectId, key);
      await run();
    } catch {
      setError(t('security.ignoreFailed'));
      setState('error');
    }
  };

  const graves = result?.findings.filter((f) => f.severity === 'grave') ?? [];
  const avisos = result?.findings.filter((f) => f.severity === 'aviso') ?? [];
  const busy = state === 'checking';

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-background/50 p-4 rounded-lg border border-border border-l-4 border-l-primary">
        <h3 className="text-lg font-semibold text-foreground mb-2 flex items-center gap-2">
          <ShieldCheck className="text-primary" size={20} />
          {t('security.title')}
        </h3>
        <p className="text-muted-foreground text-sm mb-4">{t('security.intro')}</p>
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={run}
            disabled={!projectId || busy}
            className="nebu-cta px-4 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg text-sm font-medium transition-colors flex items-center gap-2"
          >
            {state === 'checking' ? <LoadingSquares size={16} /> : result ? <RefreshCw size={16} /> : <ShieldCheck size={16} />}
            {state === 'checking' ? t('security.checking') : result ? t('security.recheck') : t('security.check')}
          </button>
        </div>
      </div>

      {state === 'error' && error && (
        <div className="p-3 bg-red-950/60 border border-red-800/40 rounded-lg text-sm text-red-300">
          {error}
        </div>
      )}

      {result && (
        <div className="flex flex-col gap-3">
          {stale && (
            <p className="text-xs text-amber-300 flex items-center gap-2">
              <AlertTriangle size={12} /> {t('security.stale')}
            </p>
          )}
          {result.database !== 'checked' && (
            <p className="text-xs text-muted-foreground">
              {t(result.database === 'none' ? 'security.db.none' : 'security.db.unreadable')}
            </p>
          )}
          {result.findings.length === 0 ? (
            <div className="p-3 bg-emerald-950/60 border border-emerald-800/40 rounded-lg text-sm text-emerald-300 flex items-center gap-2">
              <ShieldCheck size={16} /> {t('security.clean')}
            </div>
          ) : (
            <>
              <p className="text-sm text-foreground">
                {t('security.summary', { graves: graves.length, avisos: avisos.length })}
              </p>
              <ul className="flex flex-col gap-2">
                {[...graves, ...avisos].map((f, i) => (
                  <FindingRow key={i} finding={f} t={t} />
                ))}
              </ul>
            </>
          )}
          {(result.ignored?.length ?? 0) > 0 && (
            <details className="rounded-lg border border-border p-3 text-sm">
              <summary className="cursor-pointer text-muted-foreground flex items-center gap-2">
                <EyeOff size={14} /> {t('security.ignored.title', { count: result.ignored!.length })}
              </summary>
              <ul className="mt-2 flex flex-col gap-2">
                {result.ignored!.map((i) => (
                  <li key={i.key} className="flex flex-wrap items-start gap-2 text-xs">
                    <div className="mr-auto min-w-0">
                      <p className="text-foreground">{t(`security.kind.${i.kind}` as ForgeKey, findingParams(i))}</p>
                      <p className="text-muted-foreground">{i.reason}</p>
                      <p className="text-muted-foreground/70">
                        {t(i.by === 'ai' ? 'security.ignored.byAi' : 'security.ignored.byUser')} · {new Date(i.at).toLocaleDateString(lang)}
                      </p>
                    </div>
                    <button type="button" disabled={busy} onClick={() => void unignore(i.key)}
                      className="px-2 py-1 border border-border hover:bg-accent disabled:opacity-50 rounded-md">
                      {t('security.ignored.undo')}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <p className="text-xs text-muted-foreground">
            {t('security.checkedAt', { when: new Date(result.checkedAt).toLocaleString(lang) })}
          </p>
        </div>
      )}
    </div>
  );
}

function findingParams(finding: { table?: string | null; policy?: string | null; path?: string | null; columns?: string[]; identifier?: string | null }) {
  return {
    table: finding.table ?? '',
    policy: finding.policy ?? '',
    columns: (finding.columns ?? []).join(', '),
    path: finding.path ?? '',
    identifier: finding.identifier ?? '',
  };
}

function FindingRow({ finding, t }: { finding: SecurityFinding; t: (k: ForgeKey, p?: Record<string, string | number>) => string }) {
  const grave = finding.severity === 'grave';
  const params = findingParams(finding);
  const key = `security.kind.${finding.kind}` as ForgeKey;
  return (
    <li className={`p-3 rounded-lg border text-sm ${grave ? 'bg-red-950/40 border-red-800/40' : 'bg-amber-950/30 border-amber-800/30'}`}>
      <div className={`flex items-center gap-2 font-medium ${grave ? 'text-red-300' : 'text-amber-300'}`}>
        {grave ? <ShieldAlert size={14} /> : <AlertTriangle size={14} />}
        {t(grave ? 'security.grave' : 'security.aviso')} · {t(key, params)}
      </div>
      <p className="mt-1 text-muted-foreground text-xs">{t(`${key}.why` as ForgeKey, params)}</p>
      <p className="mt-1 font-mono text-xs text-muted-foreground">
        {finding.path ?? (finding.policy ? `${finding.table} · "${finding.policy}"` : finding.table)}
      </p>
    </li>
  );
}
