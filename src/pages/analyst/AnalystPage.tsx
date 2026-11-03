import { useCachedState } from '@/utils/dataCache';
import PageLoading from '@/components/brand/PageLoading';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import { getAnalystReports, getDismissedFindings, dismissFinding, reopenFinding, runAnalystRequest, type AnalystReport } from '@/services/data/supabaseData';
import { groupFindings, runsLeftClient, SECTION_TITLES, MAX_RUNS_PER_DAY } from '@/utils/analyst';

type Lang = 'en' | 'es';

const t = {
  title: { en: 'Analyst', es: 'Analista' },
  subtitle: { en: 'Reviews the whole CRM and tells you what needs attention. It only reads and recommends: it never changes anything.', es: 'Revisa todo el CRM y te dice qué necesita atención. Solo lee y recomienda: nunca cambia nada.' },
  run: { en: 'Analyze now', es: 'Analizar ahora' },
  running: { en: 'Analyzing… this can take up to a minute', es: 'Analizando… puede tardar hasta un minuto' },
  left: { en: 'runs left in the last 24 hours', es: 'corridas disponibles en las últimas 24 horas' },
  limitAt: { en: 'You reached the limit. You can run it again at', es: 'Llegaste al límite. Podrás volver a analizar a las' },
  empty: { en: 'No reports yet. Press “Analyze now”.', es: 'Aún no hay reportes. Pulsa «Analizar ahora».' },
  reading: { en: 'Analyst reading', es: 'Lectura del analista' },
  aiFailed: { en: 'The AI did not answer this time. Below are the findings from the fixed checks, which are complete.', es: 'La IA no respondió esta vez. Abajo están los hallazgos de las revisiones fijas, que están completos.' },
  cost: { en: 'Cost of this run', es: 'Costo de esta corrida' },
  nothing: { en: 'Nothing pending in this report.', es: 'Nada pendiente en este reporte.' },
  done: { en: 'Handled', es: 'Atendido' },
  reopen: { en: 'Reopen', es: 'Reabrir' },
  showHandled: { en: 'Show handled', es: 'Ver atendidos' },
  hideHandled: { en: 'Hide handled', es: 'Ocultar atendidos' },
  history: { en: 'Previous reports', es: 'Reportes anteriores' },
  findings: { en: 'findings', es: 'hallazgos' },
  loadFail: { en: 'Could not load the analyst.', es: 'No se pudo cargar el analista.' },
  runFail: { en: 'The analysis could not be completed. Nothing was changed.', es: 'No se pudo completar el análisis. No se cambió nada.' },
  error: { en: 'Something went wrong.', es: 'Algo salió mal.' },
};
const dot: Record<number, string> = { 3: 'bg-red-500', 2: 'bg-amber-500', 1: 'bg-muted-foreground' };

const when = (iso: string, lang: Lang) => new Date(iso).toLocaleString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const AnalystPage = () => {
  const { lang } = useLanguage();
  const [reports, setReports] = useCachedState<AnalystReport[] | null>('analyst:reports', null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [doing, setDoing] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [limitAt, setLimitAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [r, d] = await Promise.all([getAnalystReports(), getDismissedFindings()]);
    if (r === null || d === null) return void setFailed(true);
    setReports(r);
    setDismissed(new Set(d));
    setSelected((prev) => prev ?? r[0]?.id ?? null);
  }, []);
  useEffect(() => { load(); }, [load]);

  const current = reports?.find((r) => r.id === selected) ?? null;
  const grouped = useMemo(() => groupFindings(current?.findings ?? [], dismissed), [current, dismissed]);
  const runs = useMemo(() => runsLeftClient((reports ?? []).map((r) => r.created_at), new Date()), [reports]);

  const run = async () => {
    if (running) return;
    setRunning(true);
    const out = await runAnalystRequest();
    setRunning(false);
    if (out.ok) { setLimitAt(null); setReports((prev) => [out.report, ...(prev ?? [])]); setSelected(out.report.id); return; }
    if (out.reason === 'limit') return void setLimitAt(out.nextAt ?? 'later');
    toast.error(t.runFail[lang]);
  };

  const handle = async (key: string) => {
    setDismissed((prev) => new Set(prev).add(key));
    if (!(await dismissFinding(key))) { toast.error(t.error[lang]); load(); }
  };
  const reopen = async (key: string) => {
    setDismissed((prev) => { const n = new Set(prev); n.delete(key); return n; });
    if (!(await reopenFinding(key))) { toast.error(t.error[lang]); load(); }
  };

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!reports) return <PageLoading />;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.subtitle[lang]}</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={run} loading={running} disabled={runs.left === 0}>{running ? t.running[lang] : t.run[lang]}</Button>
        <span className="text-xs text-muted-foreground">{runs.left} / {MAX_RUNS_PER_DAY} {t.left[lang]}</span>
      </div>
      {(limitAt || runs.left === 0) && (
        <p className="text-sm text-amber-500">{t.limitAt[lang]} {limitAt && limitAt !== 'later' ? when(limitAt, lang) : runs.nextAt ? when(runs.nextAt.toISOString(), lang) : ''}.</p>
      )}

      {!current ? <p className="text-sm text-muted-foreground py-8 text-center">{t.empty[lang]}</p> : (
        <section className="space-y-5">
          <p className="text-xs text-muted-foreground">{when(current.created_at, lang)} · {t.cost[lang]}: US${current.cost_usd.toFixed(3)}</p>

          <div className="rounded-lg border border-border bg-card p-4 space-y-2">
            <h2 className="text-sm font-semibold text-foreground">{t.reading[lang]}</h2>
            {current.ai_status === 'failed' || !current.summary
              ? <p className="text-sm text-amber-500">{t.aiFailed[lang]}</p>
              : <p className="text-sm text-foreground whitespace-pre-wrap">{current.summary}</p>}
          </div>

          {grouped.sections.length === 0 && <p className="text-sm text-muted-foreground">{t.nothing[lang]}</p>}
          {grouped.sections.map(({ section, items }) => (
            <div key={section} className="space-y-2">
              <h2 className="text-sm font-semibold text-foreground">{SECTION_TITLES[section][lang]} <span className="text-xs font-normal text-muted-foreground">({items.length})</span></h2>
              {items.map((f) => (
                <div key={f.key} className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2">
                  <div className="flex gap-2 min-w-0">
                    <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${dot[f.severity] ?? dot[1]}`} aria-hidden />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{f.title}</p>
                      <p className="text-xs text-muted-foreground">{f.detail}</p>
                    </div>
                  </div>
                  <Button size="sm" variant="outline" loading={doing === f.key} disabled={doing !== null} onClick={async () => { setDoing(f.key); await handle(f.key); setDoing(null); }}>{t.done[lang]}</Button>
                </div>
              ))}
            </div>
          ))}

          {grouped.hidden.length > 0 && (
            <div className="space-y-2">
              <button className="text-xs text-primary hover:underline" onClick={() => setShowHidden((v) => !v)}>{showHidden ? t.hideHandled[lang] : `${t.showHandled[lang]} (${grouped.hidden.length})`}</button>
              {showHidden && grouped.hidden.map((f) => (
                <div key={f.key} className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-border px-3 py-2 opacity-70">
                  <p className="text-sm text-foreground line-through min-w-0 truncate">{f.title}</p>
                  <Button size="sm" variant="outline" onClick={() => reopen(f.key)}>{t.reopen[lang]}</Button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {reports.length > 1 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-foreground">{t.history[lang]}</h2>
          <div className="flex flex-wrap gap-2">
            {reports.map((r) => (
              <button key={r.id} onClick={() => setSelected(r.id)} className={`rounded-md border px-3 py-1.5 text-xs ${r.id === selected ? 'border-primary text-foreground' : 'border-border text-muted-foreground hover:text-foreground'}`}>
                {when(r.created_at, lang)} · {r.findings.length} {t.findings[lang]}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export default AnalystPage;
