import { useState, useEffect, useCallback } from 'react';
import { SupabaseService } from '@/services/SupabaseService';
import LoadingSquares from '../../brand/LoadingSquares';
import { Working } from '../Working';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';
import { Wrench } from 'lucide-react';
import { wyrdToast as toast } from '@/utils/wyrdToast';
import { isPhotoAudit, mergeIssues, PERF_WARN_ONLY, splitPerfIgnored, type PerfIgnored, type PerfIssue } from '@/utils/perfAudit.js';

interface LighthousePanelProps {
  projectId: string | null;
  /** B9b: solo en el editor (el chat vive ahí); en el hub la lista se ve sin botón. */
  onFixInChat?: (message: string) => void;
  /** B9d: el sitio tiene una escena 3D (lo calcula el editor con los archivos). */
  has3d?: boolean;
}

function scoreColor(score: number | null): string {
  if (score === null) return 'rgba(255,255,255,0.3)';
  if (score >= 90) return '#10b981';
  if (score >= 50) return '#f59e0b';
  return '#ef4444';
}

// UX2b: chico (40 px) y sin texto: el nombre de cada puntuación va arriba, en la tabla.
function ScoreGauge({ score }: { score: number | null }) {
  const r = 19;
  const circ = 2 * Math.PI * r;
  const pct = score !== null ? Math.min(score, 100) / 100 : 0;
  const color = scoreColor(score);
  return (
    <svg width="40" height="40" viewBox="0 0 48 48" className="mx-auto">
      <circle cx="24" cy="24" r={r} fill="none" stroke="currentColor" strokeOpacity={0.12} strokeWidth="5" />
      <circle cx="24" cy="24" r={r} fill="none" stroke={color} strokeWidth="5" strokeDasharray={circ} strokeDashoffset={circ * (1 - pct)} strokeLinecap="round" transform="rotate(-90 24 24)" />
      <text x="24" y="28" textAnchor="middle" fontSize="13" fontWeight="bold" fill={score === null ? 'currentColor' : color}>{score !== null ? score : '--'}</text>
    </svg>
  );
}

interface CWV {
  label: string;
  values: [number | null, number | null];
  unit: string;
  target: number;
  targetLabel: string;
}

function CWVRow({ label, values, unit, target, targetLabel }: CWV) {
  const { t } = useForgeLang();
  return (
    <div className="flex items-center justify-between gap-2 py-0.5 border-b border-border last:border-0">
      <span className="text-sm text-foreground">{label} <span className="text-xs text-muted-foreground">{t('audit.target')} &lt;{targetLabel}</span></span>
      <div className="flex items-center gap-4">
        {values.map((value, i) => (
          <span key={i} className={`w-20 text-right text-sm font-mono ${value === null ? 'text-muted-foreground' : value <= target ? 'text-emerald-500' : 'text-red-500'}`}>
            {value !== null ? `${value}${unit}` : '--'}
          </span>
        ))}
      </div>
    </div>
  );
}

// B7b-2: el servidor elige la dirección (dominio activo o Vercel) y mide celular y computadora a la vez en segundo plano.
// Mientras alguna dice «midiendo», se vuelve a preguntar cada 10 s; se puede cerrar y volver.
async function call(projectId: string, method: 'GET' | 'POST' | 'DELETE', path = 'lighthouse') {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  const res = await fetch(`/api/projects/${projectId}/${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization } });
  return { ok: res.ok, data: await res.json().catch(() => ({})) };
}

type Row = {
  status: 'running' | 'done' | 'failed'; error_code: string | null; measured_at: string | null;
  perf_score: number | null; a11y_score: number | null; best_practices_score: number | null; seo_score: number | null;
  lcp_ms: number | null; tbt_ms: number | null; cls: number | null; ttfb_ms: number | null;
  issues?: PerfIssue[] | null;
};
type Audit = { url: string | null; lastDeployedAt?: string | null; mobile: Row | null; desktop: Row | null; readFailed?: boolean; perfIgnored?: PerfIgnored[] };
const mb = (n: number) => (n / 1048576).toFixed(1);
const STRATS = ['mobile', 'desktop'] as const;
const ERR: Record<string, ForgeKey> = { QUOTA: 'audit.quota', TIMEOUT: 'audit.timeout', LIMIT: 'audit.limit', NOT_PUBLISHED: 'audit.unpublished', PSI_ERROR: 'audit.psiError', NO_FCP: 'audit.noFcp', RUNNING: 'audit.measuring' };

export function LighthousePanel({ projectId, onFixInChat, has3d }: LighthousePanelProps) {
  const [audit, setAudit] = useState<Audit | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fixing, setFixing] = useState(false);
  const [photoMsg, setPhotoMsg] = useState<string | null>(null);
  const [originals, setOriginals] = useState(0);   // fotos con su original guardado (para «Volver a las fotos originales»)
  const { lang, t } = useForgeLang();
  const measuring = STRATS.some((s) => audit?.[s]?.status === 'running');

  const load = useCallback(async () => {
    if (!projectId) return;
    const { ok, data } = await call(projectId, 'GET').catch(() => ({ ok: false, data: {} }));
    if (ok) setAudit(data as Audit);
    else setAudit((a) => a ?? { url: null, mobile: null, desktop: null, readFailed: true });   // sin datos: panel vacío con aviso, no carga eterna
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!projectId || !onFixInChat) return;
    void call(projectId, 'GET', 'photos').then(({ ok, data }) => { if (ok) setOriginals(Number(data.originals) || 0); }).catch(() => {});
  }, [projectId, onFixInChat]);

  // B9b: lo de celular y computadora junto, repartido entre quién lo arregla. B9b-2: solo cuenta el tipo cuya última medición salió bien;
  // lo de un tipo que falló se muestra aparte, gris y con su fecha, y no va al chat (igual que en el servidor, readAuditIssues).
  const issues = mergeIssues(...STRATS.map((s) => (audit?.[s]?.status === 'done' ? audit[s]?.issues ?? [] : [])));
  const oldOnes = STRATS.flatMap((s) => {
    const r = audit?.[s];
    const list = r && r.status === 'failed' ?(r.issues ?? []).filter((i) => !issues.some((x) => x.id === i.id)) : [];
    return list.length && r?.measured_at ? [{ s, when: new Date(r.measured_at).toLocaleString(lang), list }] : [];
  });
  const serverOnly = issues.filter((i) => PERF_WARN_ONLY.includes(i.id));
  // PI1: lo que la IA decidió no arreglar sale del botón y va gris abajo (vuelve si Google nombra algo nuevo en ese punto).
  const { active: notIgnored, hidden: ignored } = splitPerfIgnored(issues, audit?.perfIgnored);
  const forChat = notIgnored.filter((i) => !PERF_WARN_ONLY.includes(i.id) && !isPhotoAudit(i.id));
  const photos = notIgnored.filter((i) => isPhotoAudit(i.id));
  const lastMeasured = STRATS.map((s) => audit?.[s]?.measured_at).filter(Boolean).sort().pop() ?? null;
  const stale = !!lastMeasured && !!audit?.lastDeployedAt && audit.lastDeployedAt > lastMeasured;
  const saved = () => window.dispatchEvent(new CustomEvent('forge:file-saved', { detail: { projectId } }));   // la vista previa se recarga

  const fixAudited = async () => {
    if (!projectId || !onFixInChat) return;
    setFixing(true);
    setPhotoMsg(null);
    setError(null);
    try {
      if (photos.length) {
        const { ok, data } = await call(projectId, 'POST', 'photos/compress');
        if (!ok) { setError(data.error ?? t('audit.failed')); return; }
        setOriginals(Number(data.originals) || 0);
        const parts = [data.compressed ? t('audit.photosDone', { count: String(data.compressed), before: mb(data.before), after: mb(data.after) }) : t('audit.photosNone')];
        if (data.outside) parts.push(t('audit.photosOutside', { count: String(data.outside) }));
        setPhotoMsg(parts.join(' '));
        toast.message(parts.join(' '));   // el chat puede tapar el panel enseguida
        if (data.compressed) saved();
        if (data.ignored) await load();   // PI2: las fotos que ya no bajan pasan a Ignorados
      }
      if (forChat.length) onFixInChat(t('audit.fixMessage'));
    } catch {
      setError(t('audit.failed'));
    } finally {
      setFixing(false);
    }
  };

  const unignore = async (id: string) => {
    if (!projectId) return;
    const { ok, data } = await call(projectId, 'DELETE', `lighthouse/ignored/${encodeURIComponent(id)}`).catch(() => ({ ok: false, data: {} }));
    if (ok) setAudit((a) => (a ? { ...a, perfIgnored: data.perfIgnored ?? [] } : a));
    else setError(t('audit.failed'));
  };

  const restorePhotos = async () => {
    if (!projectId) return;
    setFixing(true);
    setError(null);
    try {
      const { ok, data } = await call(projectId, 'POST', 'photos/restore');
      if (!ok) { setError(data.error ?? t('audit.failed')); return; }
      setOriginals(0);
      setPhotoMsg(t('audit.photosRestored', { count: String(data.restored ?? 0) }));
      saved();
    } catch {
      setError(t('audit.failed'));
    } finally {
      setFixing(false);
    }
  };
  useEffect(() => {
    if (!measuring) return;
    const id = setInterval(() => void load(), 10_000);
    return () => clearInterval(id);
  }, [measuring, load]);

  const runAudit = async () => {
    if (!audit?.url || !projectId) return;
    setStarting(true);
    setError(null);
    try {
      const { ok, data } = await call(projectId, 'POST');
      if (!ok && data.code !== 'RUNNING') { setError(t(ERR[data.code] ?? 'audit.failed')); return; }
      await load();
    } catch {
      setError(t('audit.failed'));
    } finally {
      setStarting(false);
    }
  };

  const busy = starting || measuring;
  const v = (k: keyof Row) => STRATS.map((s) => (audit?.[s]?.[k] as number | null | undefined) ?? null) as [number | null, number | null];

  // UX2b: todo en una pantalla: a la izquierda puntuaciones y Core Web Vitals; a la derecha qué arreglar (la lista baja por dentro) y el 3D en un renglón.
  const LABELS = [t('hub.tab.performance'), t('audit.accessibility'), t('audit.bestPractices'), 'SEO'];
  const SCORES: (keyof Row)[] = ['perf_score', 'a11y_score', 'best_practices_score', 'seo_score'];
  const cls = v('cls').map((c) => (c !== null ? Math.round(Number(c) * 1000) / 1000 : null)) as [number | null, number | null];
  if (!audit) return <div className="flex justify-center py-6"><Working label={t('common.loading')} /></div>;
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          type="url"
          readOnly
          aria-label={t('audit.url')}
          placeholder={t('audit.unpublished')}
          value={audit?.url ?? ''}
          className="flex-1 min-w-0 bg-muted border border-border rounded-lg px-3 py-1 text-sm text-foreground placeholder:text-muted-foreground"
        />
        <button
          onClick={runAudit}
          disabled={busy || !audit?.url || !projectId}
          className="nebu-cta px-4 py-1 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white text-sm rounded-lg transition-colors flex items-center gap-2"
        >
          {busy ? <LoadingSquares size={14} /> : null}
          {busy ? t('audit.running') : t('audit.run')}
        </button>
      </div>

      {measuring && <p className="text-sm text-foreground">{t('audit.measuring')}</p>}
      {(error || audit.readFailed) && (
        <div className="bg-red-900/20 border border-red-700/40 rounded-lg p-2 text-sm text-red-500">{error ?? t('audit.failed')}</div>
      )}
      {/* Sin dirección publicada no hay nada que volver a medir (antes salía junto a «Publica el sitio…»). */}
      {stale && audit?.url && <p className="text-sm text-foreground">{t('audit.remeasure')}</p>}

      <div className="grid gap-2 lg:grid-cols-2 items-start">
        <div className="space-y-2">
          <div className="bg-background/50 border border-border border-l-4 border-l-primary rounded-xl px-3 py-2">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-muted-foreground">
                  <th />
                  {LABELS.map((l) => <th key={l} className="font-normal text-center">{l}</th>)}
                </tr>
              </thead>
              <tbody>
                {STRATS.map((s) => {
                  const r = audit?.[s] ?? null;
                  // Midiendo o falló: lo que se ve es la medición buena ANTERIOR, atenuada y con su fecha.
                  const old = !!r?.measured_at && r.status !== 'done';
                  const when = r?.measured_at ? new Date(r.measured_at).toLocaleString(lang) : '';
                  const note = r?.status === 'running' ? t('audit.running') : r?.measured_at && !old ? t('audit.lastRun', { when }) : '';
                  return (
                    <tr key={s}>
                      <td className="pr-2 align-middle">
                        <p className="text-sm font-medium text-foreground" title={note || undefined}>{t(s === 'mobile' ? 'audit.onMobile' : 'audit.onDesktop')}</p>
                        {r?.status === 'failed' && <p className="text-[11px] text-red-500">{t(ERR[r.error_code ?? ''] ?? 'audit.failed')}</p>}
                        {old && <p className="text-[11px] text-muted-foreground">{t('audit.previous', { when })}</p>}
                      </td>
                      {SCORES.map((k) => (
                        <td key={k} className={`text-center ${old ? 'opacity-40' : ''}`}>
                          <ScoreGauge score={(r?.[k] as number | null | undefined) ?? null} />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="bg-background/50 border border-border border-l-4 border-l-primary rounded-xl px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-foreground">Core Web Vitals</h3>
              <div className="flex gap-4 text-xs text-muted-foreground">
                <span className="w-20 text-right">{t('audit.mobile')}</span>
                <span className="w-20 text-right">{t('audit.desktop')}</span>
              </div>
            </div>
            <CWVRow label="LCP" values={v('lcp_ms')} unit="ms" target={2500} targetLabel="2500ms" />
            <CWVRow label={t('audit.tbt')} values={v('tbt_ms')} unit="ms" target={200} targetLabel="200ms" />
            <CWVRow label="CLS" values={cls} unit="" target={0.1} targetLabel="0.1" />
            <CWVRow label="TTFB" values={v('ttfb_ms')} unit="ms" target={800} targetLabel="800ms" />
          </div>
        </div>

        <div className="space-y-2">
          {(issues.length > 0 || oldOnes.length > 0) && (
            <div className="bg-background/50 border border-border border-l-4 border-l-primary rounded-xl px-3 py-2 space-y-1.5" data-testid="audit-issues">
              <h3 className="text-sm font-medium text-foreground">{t('audit.flagged')}</h3>
              <div className="max-h-28 overflow-y-auto custom-scrollbar space-y-1.5 pr-1">
                {oldOnes.map((o) => (
                  <div key={o.s} data-testid={`audit-old-${o.s}`}>
                    <p className="text-xs text-muted-foreground">{t('audit.oldIssues', { where: t(o.s === 'mobile' ? 'audit.onMobile' : 'audit.onDesktop'), when: o.when })}</p>
                    <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-0.5">{o.list.map((i) => <li key={i.id}>{i.title}</li>)}</ul>
                  </div>
                ))}
                {forChat.length > 0 && (
                  <ul className="list-disc pl-5 text-xs text-foreground space-y-0.5">
                    {forChat.map((i) => <li key={i.id}>{i.title}{i.display ? <span className="text-muted-foreground"> · {i.display}</span> : null}</li>)}
                  </ul>
                )}
                {photos.length > 0 && (
                  <>
                    <p className="text-xs text-muted-foreground">{t('audit.photosByWyrd')}</p>
                    <ul className="list-disc pl-5 text-xs text-foreground space-y-0.5">
                      {photos.map((i) => <li key={i.id}>{i.title}{i.display ? <span className="text-muted-foreground"> · {i.display}</span> : null}</li>)}
                    </ul>
                  </>
                )}
                {serverOnly.length > 0 && (
                  <>
                    <p className="text-xs text-muted-foreground">{t('audit.serverOnly')}</p>
                    <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-0.5">{serverOnly.map((i) => <li key={i.id}>{i.title}</li>)}</ul>
                  </>
                )}
                {ignored.length > 0 && (
                  <div data-testid="audit-ignored">
                    <p className="text-xs text-muted-foreground">{t('audit.ignored', { count: String(ignored.length) })}</p>
                    <ul className="pl-5 text-xs text-muted-foreground space-y-0.5 list-disc">
                      {ignored.map((i) => (
                        <li key={i.id}>
                          {i.title} — {i.ignored.reason} <span className="italic">({t(i.ignored.by === 'wyrd' ? 'audit.ignoredByWyrd' : 'audit.ignoredBy')})</span>{' '}
                          <button type="button" onClick={() => void unignore(i.id)} disabled={fixing} className="underline hover:text-foreground disabled:opacity-50">{t('audit.unignore')}</button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {onFixInChat && (forChat.length > 0 || photos.length > 0) && <p className="text-[11px] text-muted-foreground">{t('audit.fixHint')}</p>}
              </div>
              {onFixInChat ? (
                (forChat.length > 0 || photos.length > 0) && (
                  <button
                    type="button"
                    onClick={fixAudited}
                    disabled={fixing || busy}
                    className="nebu-cta px-3 py-1 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white text-sm rounded-lg transition-colors flex items-center gap-2"
                  >
                    {fixing ? <LoadingSquares size={14} /> : <Wrench size={16} />} {t('audit.fix')}
                  </button>
                )
              ) : (
                <p className="text-xs text-muted-foreground">{t('audit.openEditor')}</p>
              )}
              {photoMsg && <p className="text-sm text-foreground">{photoMsg}</p>}
            </div>
          )}
          {onFixInChat && has3d && (
            <div className="bg-background/50 border border-border border-l-4 border-l-primary rounded-xl px-3 py-2 flex items-center justify-between gap-2" data-testid="audit-3d">
              <h3 className="text-sm font-medium text-foreground" title={t('audit.scene3dHint')}>{t('audit.scene3d')}</h3>
              <button
                type="button"
                title={t('audit.scene3dHint')}
                onClick={() => onFixInChat(t('audit.scene3dMessage'))}
                disabled={fixing || busy}
                className="nebu-cta px-3 py-1 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white text-sm rounded-lg transition-colors flex items-center gap-2 shrink-0"
              >
                <Wrench size={16} /> {t('audit.scene3dFix')}
              </button>
            </div>
          )}
          {onFixInChat && originals > 0 && (
            <button type="button" onClick={restorePhotos} disabled={fixing} className="text-xs text-muted-foreground underline disabled:opacity-50">
              {t('audit.restorePhotos', { count: String(originals) })}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
