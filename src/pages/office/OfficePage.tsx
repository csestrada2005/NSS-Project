import { useCachedState } from '@/utils/dataCache';
import PageLoading from '@/components/brand/PageLoading';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { getOfficeNow, getOfficeHours, runWorkRollup, type OfficePresence } from '@/services/data/supabaseData';
import { formatDuration, whereLabel, groupHours, localDay, type HourRow } from '@/utils/office';
import LoadingSquares from '@/components/brand/LoadingSquares';

type Lang = 'en' | 'es';
type Range = 'today' | 'week' | 'month';
const RANGE_DAYS: Record<Range, number> = { today: 0, week: 6, month: 29 };
const REFRESH_MS = 30_000;

const t = {
  title: { en: 'Office', es: 'Oficina' },
  subtitle: { en: 'Who is working right now and where. Hours are active time only (tab in view and moving).', es: 'Quién está trabajando ahora y dónde. Las horas son solo tiempo activo (pestaña a la vista y en movimiento).' },
  now: { en: 'Right now', es: 'Ahora' },
  nobody: { en: 'Nobody is connected right now.', es: 'Nadie está conectado ahora.' },
  since: { en: 'since', es: 'desde' },
  hours: { en: 'Hours', es: 'Horas' },
  hoursMine: { en: 'Your hours', es: 'Tus horas' },
  today: { en: 'Today', es: 'Hoy' },
  week: { en: 'Last 7 days', es: 'Últimos 7 días' },
  month: { en: 'Last 30 days', es: 'Últimos 30 días' },
  noHours: { en: 'No active time in this period.', es: 'Sin tiempo activo en este periodo.' },
  note: { en: 'The first minute of each session is not counted, so these numbers are a floor.', es: 'El primer minuto de cada sesión no se cuenta, así que estos números son un mínimo.' },
  loadFail: { en: 'Could not load the office.', es: 'No se pudo cargar la oficina.' },
};
const roleName: Record<string, { en: string; es: string }> = {
  admin: { en: 'Admin', es: 'Admin' }, dev: { en: 'Dev', es: 'Dev' }, vendedor: { en: 'Sales', es: 'Vendedor' }, marketing: { en: 'Marketing', es: 'Marketing' },
  disenadora: { en: 'Designer', es: 'Diseñadora' }, finanzas: { en: 'Finance', es: 'Finanzas' }, socio: { en: 'Partner', es: 'Socio' },
};

const clock = (iso: string, lang: Lang) => new Date(iso).toLocaleTimeString(lang === 'es' ? 'es-MX' : 'en-US', { hour: '2-digit', minute: '2-digit' });

const OfficePage = () => {
  const { lang } = useLanguage();
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [present, setPresent] = useCachedState<OfficePresence[] | null>('office:present', null);
  const [failed, setFailed] = useState(false);
  const [range, setRange] = useState<Range>('today');
  const [rows, setRows] = useCachedState<HourRow[] | null>(`office:rows:${range}`, null);

  const loadNow = useCallback(() => { getOfficeNow().then((p) => (p === null ? setFailed(true) : setPresent(p))); }, []);
  useEffect(() => {
    loadNow();
    const id = setInterval(loadNow, REFRESH_MS);
    return () => clearInterval(id);
  }, [loadNow]);

  useEffect(() => { if (isAdmin) void runWorkRollup(); }, [isAdmin]);   // retención de 90 días; el resultado no se espera

  useEffect(() => {
    const now = new Date();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Mexico_City';
    getOfficeHours(localDay(now, RANGE_DAYS[range]), localDay(now), tz).then((r) => setRows(r ?? []));
  }, [range]);

  const groups = useMemo(() => groupHours(rows ?? []), [rows]);

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!present) return <PageLoading />;

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.subtitle[lang]}</p>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{t.now[lang]}</h2>
        {present.length === 0 && <p className="text-xs text-muted-foreground">{t.nobody[lang]}</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          {present.map((p) => (
            <div key={p.user_id} className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0" aria-hidden />
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground truncate">{p.name ?? '—'} <span className="text-xs font-normal text-muted-foreground">{p.role ? roleName[p.role]?.[lang] ?? p.role : ''}</span></p>
                <p className="text-xs text-muted-foreground truncate">{whereLabel(p, lang)} · {t.since[lang]} {clock(p.since, lang)}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">{isAdmin ? t.hours[lang] : t.hoursMine[lang]}</h2>
        <div className="flex gap-1 border-b border-border">
          {(['today', 'week', 'month'] as Range[]).map((r) => (
            <button key={r} onClick={() => setRange(r)} className={`px-3 py-2 text-sm font-medium -mb-px border-b-2 transition-colors ${range === r ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{t[r][lang]}</button>
          ))}
        </div>
        {rows === null ? <div className="flex justify-center py-6"><LoadingSquares size={40} /></div> : groups.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t.noHours[lang]}</p>
        ) : groups.map((g) => (
          <div key={g.user_id} className="rounded-lg border border-border bg-card p-3 space-y-1">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-foreground">{g.name ?? '—'} <span className="text-xs font-normal text-muted-foreground">{g.role ? roleName[g.role]?.[lang] ?? g.role : ''}</span></p>
              <p className="text-sm font-bold text-foreground">{formatDuration(g.total)}</p>
            </div>
            {g.rows.map((r) => (
              <div key={`${r.kind}:${r.project_id ?? r.section}`} className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{whereLabel(r, lang)}</span><span>{formatDuration(r.seconds)}</span>
              </div>
            ))}
          </div>
        ))}
        <p className="text-[11px] text-muted-foreground">{t.note[lang]}</p>
      </section>
    </div>
  );
};

export default OfficePage;
