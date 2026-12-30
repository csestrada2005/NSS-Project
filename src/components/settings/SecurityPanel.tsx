import { useEffect, useMemo, useState } from 'react';
import { ShieldAlert, ShieldCheck, AlertTriangle, RefreshCw, EyeOff, Wrench } from 'lucide-react';
import { platformService, type SecurityFinding, type SecurityCheckResult } from '../../services/PlatformService';
import LoadingSquares from '../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';
import { filesFingerprint, findingKey, NEVER_IGNORE, chatFixMessage, SECURITY_STORAGE_PREFIX } from '@/utils/securityFix.js';
import { useBusy } from '@/utils/busyRegistry';
import { CreditService } from '../../services/CreditService';

/**
 * Agente de seguridad (decisiones de Samuel, 2026-10-01).
 *  S1 — "Chequeo de seguridad": base REAL + código, reglas fijas, sólo lee
 *       (server/securityCheck.js).
 *  S2 — el último chequeo se guarda (en este navegador) con la huella de los
 *       archivos: si el proyecto cambió después, se avisa. "Arreglar" usa el
 *       mismo mecanismo que "Arreglar ahora" en Publicar; si el arreglo crea
 *       una migración, se aplica AQUÍ mismo y se vuelve a revisar solo.
 *  B8a (2026-11-26): «Revisar» pasa por la IA (server/securityTriage.js) si
 *       hay créditos. Avisos a propósito → Ignorados solos; graves a propósito →
 *       sugerencia que confirma una persona; «Es a propósito» a mano con nota.
 *       «Arreglar» vuelve en B8b/B8c.
 */
const STORAGE_PREFIX = SECURITY_STORAGE_PREFIX;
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
  onFixInChat,
}: {
  projectId?: string | null;
  files?: Map<string, string>;
  /** B8b: manda el pedido al chat del sitio (sin él, no hay botón). */
  onFixInChat?: (message: string) => void;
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

  // B8a: lo que pasó con la revisión de la IA en ESTE «Revisar» (no se guarda).
  const [aiNote, setAiNote] = useState<string | null>(null);

  const store = (next: SecurityCheckResult) => {
    if (!projectId) return;
    const entry = { result: next, fingerprint };
    saveResult(projectId, entry);
    setSaved(entry);
  };

  // «Revisar»: chequeo + revisión con IA (cobrada como un retoque chico). Sin créditos: sólo el chequeo.
  const run = async () => {
    if (!projectId) return;
    setState('checking');
    setError(null);
    setAiNote(null);
    try {
      const credit = await CreditService.canMakeCall(projectId);
      let next: SecurityCheckResult;
      if (credit.allowed) {
        const aiBefore = new Set((saved?.result.ignored ?? []).filter((i) => i.by === 'ai').map((i) => i.key));
        platformService.beginIntent({ projectId });
        try { next = await platformService.securityTriage(projectId); } finally { void platformService.closeIntent(); }
        const aiNew = (next.ignored ?? []).filter((i) => i.by === 'ai' && !aiBefore.has(i.key)).length;
        if (next.triage === 'failed') setAiNote(t('security.triageFailed'));
        else if (aiNew > 0) setAiNote(t('security.notices.title', { count: aiNew }));
      } else {
        next = await platformService.securityCheck(projectId);
        if (next.findings.length > 0) setAiNote(t('security.triageNoCredits'));
      }
      store(next);
      setState('idle');
    } catch (e) {
      setError(t('security.failed', { message: e instanceof Error ? e.message : String(e) }));
      setState('error');
    }
  };

  // Después de marcar o desmarcar: chequeo sin IA (no se cobra otra vez); las sugerencias que quedan se conservan.
  const refresh = async (dropKey?: string) => {
    if (!projectId) return;
    const next = await platformService.securityCheck(projectId);
    const live = new Set(next.findings.map(findingKey));
    store({ ...next, suggestions: (saved?.result.suggestions ?? []).filter((s) => s.key !== dropKey && live.has(s.key)), triage: saved?.result.triage });
  };

  const guarded = async (fn: () => Promise<void>) => {
    setState('checking');
    setError(null);
    try {
      await fn();
      setState('idle');
    } catch {
      setError(t('security.ignoreFailed'));
      setState('error');
    }
  };

  const unignore = (key: string) => guarded(async () => {
    if (!projectId) return;
    await platformService.unignoreSecurityFinding(projectId, key);
    await refresh();
  });

  const keep = (key: string, reason: string) => guarded(async () => {
    if (!projectId) return;
    await platformService.ignoreSecurityFinding(projectId, key, reason);
    await refresh(key);
  });

  // «No, hay que arreglarlo»: sólo se quita la sugerencia; el problema sigue en la lista (B8b/B8c lo arreglan).
  const dismiss = (key: string) => {
    if (!projectId || !saved) return;
    store({ ...saved.result, suggestions: (saved.result.suggestions ?? []).filter((s) => s.key !== key) });
  };

  const graves = result?.findings.filter((f) => f.severity === 'grave') ?? [];
  const avisos = result?.findings.filter((f) => f.severity === 'aviso') ?? [];
  const busy = state === 'checking';
  // Sin botón con un chequeo viejo (se pagaría un arreglo ya hecho) ni para lo que la IA cree a propósito y nadie decidió aún.
  const undecided = new Set((result?.suggestions ?? []).map((s) => s.key));
  const chatFix = onFixInChat && result && !stale
    ? chatFixMessage(result.findings.filter((f) => !undecided.has(findingKey(f))), (k, p) => t(k as ForgeKey, p))
    : '';

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-card p-5 border border-border space-y-3">
        {!result && (
          <p className="text-sm text-muted-foreground">
            {lang === 'es'
              ? 'Revisa las páginas y los permisos de la base de datos en busca de claves expuestas o accesos abiertos.'
              : 'Checks your pages and database permissions for exposed keys or open access.'}
          </p>
        )}
        <div className="flex items-center gap-2.5 flex-wrap">
          {chatFix && (
            <button
              type="button"
              onClick={() => onFixInChat?.(chatFix)}
              disabled={busy}
              className="nebu-cta h-9 px-4 disabled:opacity-50 text-sm font-semibold transition-colors inline-flex items-center gap-2"
            >
              <Wrench size={14} /> {t('security.chatFix.button')}
            </button>
          )}
          <button
            type="button"
            onClick={run}
            disabled={!projectId || busy}
            className={chatFix
              ? 'inline-flex items-center gap-2 h-9 px-3.5 text-sm font-medium text-foreground border border-border bg-secondary/40 hover:border-foreground/50 hover:bg-accent disabled:opacity-50 transition-colors'
              : 'nebu-cta h-9 px-4 disabled:opacity-50 disabled:cursor-not-allowed text-sm font-semibold transition-colors inline-flex items-center gap-2'}
          >
            {state === 'checking' ? <LoadingSquares size={15} /> : result ? <RefreshCw size={15} /> : <ShieldCheck size={15} />}
            {state === 'checking' ? t('security.checking') : result ? t('security.recheck') : t('security.check')}
          </button>
        </div>
        {chatFix && <p className="text-xs text-muted-foreground">{t('security.chatFix.hint')}</p>}
      </div>

      {aiNote && <p className="text-xs text-muted-foreground flex items-center gap-2" data-testid="security-ai-note"><EyeOff size={12} /> {aiNote}</p>}

      {state === 'error' && error && (
        <div role="alert" className="p-3.5 bg-destructive/[0.08] border border-destructive/40 text-sm text-red-800 dark:text-red-300">
          {error}
        </div>
      )}

      {result && (
        <div className="flex flex-col gap-3">
          {stale && (
            <p className="text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
              <AlertTriangle size={12} /> {t('security.stale')}
            </p>
          )}
          {result.database !== 'checked' && (
            <p className="text-xs text-muted-foreground">
              {t(result.database === 'none' ? 'security.db.none' : 'security.db.unreadable')}
            </p>
          )}
          {result.findings.length === 0 ? (
            <div className="p-3.5 bg-emerald-600/[0.08] dark:bg-[#4CC38A]/[0.08] border border-emerald-600/35 dark:border-[#4CC38A]/35 text-sm text-emerald-800 dark:text-[#4CC38A] flex items-center gap-2">
              <ShieldCheck size={15} /> {t('security.clean')}
            </div>
          ) : (
            <>
              <p className="text-sm font-medium text-foreground">
                {t('security.summary', { graves: graves.length, avisos: avisos.length })}
              </p>
              <ul className="flex flex-col gap-2.5">
                {[...graves, ...avisos].map((f) => {
                  const key = findingKey(f);
                  return (
                    <FindingRow key={key} finding={f} t={t} busy={busy}
                      suggestion={result.suggestions?.find((s) => s.key === key)?.reason}
                      onKeep={(reason) => void keep(key, reason)}
                      onDismiss={() => dismiss(key)} />
                  );
                })}
              </ul>
            </>
          )}
          {(result.ignored?.length ?? 0) > 0 && (
            <details className="bg-card border border-border p-4 text-sm">
              <summary className="cursor-pointer text-muted-foreground hover:text-foreground flex items-center gap-2 select-none">
                <EyeOff size={14} /> {t('security.ignored.title', { count: result.ignored!.length })}
              </summary>
              <ul className="mt-3 pt-3 border-t border-border divide-y divide-border">
                {result.ignored!.map((i) => (
                  <li key={i.key} className="flex flex-wrap items-start gap-2 py-2.5 first:pt-0 last:pb-0 text-xs">
                    <div className="mr-auto min-w-0 space-y-0.5">
                      <p className="text-foreground">{t(`security.kind.${i.kind}` as ForgeKey, findingParams(i))}</p>
                      <p className="text-muted-foreground">{i.reason}</p>
                      <p className="text-muted-foreground/75">
                        {t(i.by === 'ai' ? 'security.ignored.byAi' : 'security.ignored.byUser')} · {new Date(i.at).toLocaleDateString(lang)}
                      </p>
                    </div>
                    <button type="button" disabled={busy} onClick={() => void unignore(i.key)}
                      className="h-7 px-2.5 text-xs border border-border bg-secondary/40 hover:bg-accent text-foreground disabled:opacity-50 transition-colors">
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

function FindingRow({ finding, t, busy, suggestion, onKeep, onDismiss }: {
  finding: SecurityFinding;
  t: (k: ForgeKey, p?: Record<string, string | number>) => string;
  busy: boolean;
  /** B8a: la IA cree que es a propósito (grave): la persona confirma. */
  suggestion?: string;
  onKeep: (reason: string) => void;
  onDismiss: () => void;
}) {
  const grave = finding.severity === 'grave';
  const params = findingParams(finding);
  const key = `security.kind.${finding.kind}` as ForgeKey;
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState('');
  const canIgnore = !NEVER_IGNORE.includes(finding.kind);
  return (
    <li className={`p-4 bg-card border border-border border-l-2 text-sm ${grave ? 'border-l-destructive' : 'border-l-amber-500'}`}>
      <div className={`flex items-center gap-2 font-medium ${grave ? 'text-red-700 dark:text-red-400' : 'text-amber-800 dark:text-amber-300'}`}>
        {grave ? <ShieldAlert size={14} className="shrink-0" /> : <AlertTriangle size={14} className="shrink-0" />}
        <span>{t(grave ? 'security.grave' : 'security.aviso')} · {t(key, params)}</span>
      </div>
      <p className="mt-1.5 text-muted-foreground text-xs leading-relaxed">{t(`${key}.why` as ForgeKey, params)}</p>
      <p className="mt-1 font-mono text-xs text-muted-foreground">
        {finding.path ?? (finding.policy ? `${finding.table} · "${finding.policy}"` : finding.table)}
      </p>
      {canIgnore && suggestion && (
        <div className="mt-3 pt-2.5 border-t border-border text-xs space-y-2" data-testid="security-suggestion">
          <p className="text-foreground"><span className="font-semibold">{t('security.ask.title')}</span> {suggestion}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => onKeep(suggestion)}
              className="h-8 px-3 border border-border bg-secondary/40 hover:border-foreground/50 hover:bg-accent disabled:opacity-50 text-foreground font-medium transition-colors">
              {t('security.ask.keep')}
            </button>
            <button type="button" disabled={busy} onClick={onDismiss}
              className="h-8 px-3 border border-border text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-50 font-medium transition-colors">
              {t('security.ask.fix')}
            </button>
          </div>
        </div>
      )}
      {canIgnore && !suggestion && !writing && (
        <button type="button" disabled={busy} onClick={() => setWriting(true)}
          className="mt-2.5 h-7 px-2.5 border border-border bg-secondary/40 hover:bg-accent text-muted-foreground hover:text-foreground disabled:opacity-50 text-xs transition-colors">
          {t('security.onPurpose')}
        </button>
      )}
      {canIgnore && !suggestion && writing && (
        <div className="mt-3 pt-2.5 border-t border-border flex flex-col gap-2">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} rows={2}
            aria-label={t('security.onPurpose')} placeholder={t('security.onPurpose.placeholder')}
            className="w-full border border-border bg-muted px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none" />
          <div className="flex gap-2">
            <button type="button" disabled={busy || !note.trim()} onClick={() => onKeep(note.trim())}
              className="nebu-cta h-8 px-3 disabled:opacity-50 text-xs font-semibold">
              {t('security.onPurpose.save')}
            </button>
            <button type="button" disabled={busy} onClick={() => { setWriting(false); setNote(''); }}
              className="h-8 px-3 border border-border bg-secondary/40 hover:bg-accent text-foreground disabled:opacity-50 text-xs transition-colors">
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
