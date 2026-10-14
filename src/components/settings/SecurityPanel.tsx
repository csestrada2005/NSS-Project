import { useEffect, useMemo, useState } from 'react';
import { ShieldAlert, ShieldCheck, AlertTriangle, RefreshCw, Wrench, Database, EyeOff, Info } from 'lucide-react';
import { platformService, type SecurityFinding, type SecurityCheckResult } from '../../services/PlatformService';
import LoadingSquares from '../brand/LoadingSquares';
import { DDLApprovalButton } from '../forge/DDLApprovalButton';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';
import { buildSecurityFixPrompt, filesFingerprint } from '@/utils/securityFix.js';
import type { DdlProposal, ProposalSourceMessage } from '@/utils/ddlProposalState.js';
import type { TypeFixProgress } from '../deploy/DeployManager';
import { useBusy } from '@/utils/busyRegistry';
import { runSecurityTriage } from '../../services/SecurityTriage';
import { findingKey } from '@/utils/securityTriage.js';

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
  onFix,
  ddl,
}: {
  projectId?: string | null;
  files?: Map<string, string>;
  onFix?: (prompt: string, onProgress: (p: TypeFixProgress) => void) => Promise<{ success: boolean; changed: number }>;
  ddl?: {
    proposal: DdlProposal | null;
    getMessages: () => ProposalSourceMessage[];
    onOutcome: (content: string) => void;
  };
}) {
  const { t, lang } = useForgeLang();
  const [saved, setSaved] = useState<Saved | null>(() => loadSaved(projectId));
  const [state, setState] = useState<'idle' | 'checking' | 'triaging' | 'fixing' | 'error'>('idle');
  useBusy('security', state === 'checking' || state === 'triaging' || state === 'fixing');
  // Lo que la IA decidió no cambiar (avisos intencionales) y lo grave que pregunta.
  const [notices, setNotices] = useState<{ finding: SecurityFinding; reason: string }[]>([]);
  const [ask, setAsk] = useState<{ finding: SecurityFinding; reason: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [fixProgress, setFixProgress] = useState<TypeFixProgress | null>(null);
  const [beforeCount, setBeforeCount] = useState<number | null>(null);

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

  const describe = (f: SecurityFinding) => t(`security.kind.${f.kind}` as ForgeKey, findingParams(f));

  const fix = async () => {
    if (!onFix || !result || !projectId || result.findings.length === 0) return;
    setBeforeCount(result.findings.length);
    setState('triaging');
    setError(null);
    setNotices([]);
    setAsk([]);
    const decision = await runSecurityTriage(projectId, result.findings, files ?? new Map(), describe, lang);
    const ignoredNow: { finding: SecurityFinding; reason: string }[] = [];
    for (const item of decision.ignore) {
      try {
        await platformService.ignoreSecurityFinding(projectId, findingKey(item.finding), item.reason, 'ai');
        ignoredNow.push(item);
      } catch {
        // Si no se pudo guardar como ignorado, se arregla como antes.
        decision.fix.push({ finding: item.finding, note: '' });
      }
    }
    setNotices(ignoredNow);
    setAsk(decision.ask);
    if (decision.fix.length === 0) {
      setState('idle');
      await run();
      return;
    }
    await applyFix(decision.fix);
  };

  const applyFix = async (items: { finding: SecurityFinding; note: string }[]) => {
    if (!onFix) return;
    setState('fixing');
    setError(null);
    setFixProgress(null);
    const notes = items.filter((i) => i.note).map((i) => `- ${describe(i.finding)}: ${i.note}`).join('\n');
    const prompt = buildSecurityFixPrompt(items.map((i) => i.finding), (k, p) => t(k as ForgeKey, p)) +
      (notes ? `\n\nReviewer notes (keep every feature working):\n${notes}` : '');
    const outcome = await onFix(prompt, setFixProgress);
    setFixProgress(null);
    if (!outcome.success || outcome.changed === 0) {
      setError(t('security.fixFailed'));
      setState('error');
      return;
    }
    // Si el arreglo creó una migración, la tarjeta de aplicar aparece abajo y
    // el re-chequeo llega al aplicarla; si sólo cambió código, se revisa ya.
    setState('idle');
    if (!ddl?.proposal) await run();
  };

  const fixAnyway = async (item: { finding: SecurityFinding; reason: string }) => {
    setAsk((prev) => prev.filter((a) => a !== item));
    await applyFix([{ finding: item.finding, note: '' }]);
  };
  const keepAsIs = async (item: { finding: SecurityFinding; reason: string }) => {
    if (!projectId) return;
    try {
      await platformService.ignoreSecurityFinding(projectId, findingKey(item.finding), item.reason, 'user');
      setAsk((prev) => prev.filter((a) => a !== item));
      await run();
    } catch {
      setError(t('security.ignoreFailed'));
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
  const busy = state === 'checking' || state === 'triaging' || state === 'fixing';
  const pending = ddl?.proposal ?? null;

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
          {result && result.findings.length > 0 && onFix && !pending && (
            <button
              type="button"
              onClick={fix}
              disabled={busy}
              className="px-4 py-2 border border-border hover:bg-accent disabled:opacity-50 rounded-lg text-sm font-medium transition-colors flex items-center gap-2"
            >
              {state === 'fixing' || state === 'triaging' ? <LoadingSquares size={16} /> : <Wrench size={16} />}
              {state === 'triaging' ? t('security.triaging') : state === 'fixing' ? t('security.fixing') : t('security.fix')}
            </button>
          )}
        </div>
        {state === 'fixing' && fixProgress && (
          <p className="mt-3 text-xs text-muted-foreground">
            {t('security.fixStep', { step: fixProgress.step, total: fixProgress.total })}
            {fixProgress.summary ? ` — ${fixProgress.summary}` : ''}
          </p>
        )}
      </div>

      {notices.length > 0 && (
        <div className="p-3 rounded-lg border border-border bg-background/50 text-sm space-y-2">
          <p className="font-medium text-foreground flex items-center gap-2"><Info size={14} /> {t('security.notices.title')}</p>
          {notices.map((n) => (
            <p key={findingKey(n.finding)} className="text-xs text-muted-foreground">
              <span className="text-foreground">{describe(n.finding)}.</span> {n.reason}
            </p>
          ))}
        </div>
      )}

      {ask.map((item) => (
        <div key={findingKey(item.finding)} className="p-4 rounded-lg border border-red-800/40 bg-red-950/30 text-sm space-y-2">
          <p className="font-medium text-red-300 flex items-center gap-2"><ShieldAlert size={14} /> {t('security.ask.title')}</p>
          <p className="text-foreground">{describe(item.finding)}.</p>
          <p className="text-muted-foreground text-xs">{item.reason}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" disabled={busy} onClick={() => void fixAnyway(item)}
              className="px-3 py-1.5 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white rounded-md text-xs font-medium">
              {t('security.ask.fix')}
            </button>
            <button type="button" disabled={busy} onClick={() => void keepAsIs(item)}
              className="px-3 py-1.5 border border-border hover:bg-accent disabled:opacity-50 rounded-md text-xs font-medium">
              {t('security.ask.keep')}
            </button>
          </div>
        </div>
      ))}

      {state === 'error' && error && (
        <div className="p-3 bg-red-950/60 border border-red-800/40 rounded-lg text-sm text-red-300">
          {error}
        </div>
      )}

      {pending && ddl && projectId && (
        <div className="p-4 rounded-lg border border-primary/40 bg-primary/5 text-sm">
          <p className="font-medium text-foreground flex items-center gap-2">
            <Database size={14} /> {t('security.applyTitle')}
          </p>
          <p className="mt-1 text-muted-foreground text-xs">
            {t('security.applyBody', { names: pending.paths.map((p) => p.split('/').pop()).join(', ') })}
          </p>
          <DDLApprovalButton
            proposal={pending}
            projectId={projectId}
            getMessages={ddl.getMessages}
            onOutcome={(content) => {
              ddl.onOutcome(content);
              void run();
            }}
            disabled={busy}
          />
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
            {beforeCount !== null ? ` · ${t('security.before', { count: beforeCount })}` : ''}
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
