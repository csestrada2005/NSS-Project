import { useCachedState } from '@/utils/dataCache';
import PageLoading from '@/components/brand/PageLoading';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLanguage } from '@/contexts/LanguageContext';
import { AdminService } from '@/services/AdminService';
import { getTeamBusiness, setMonthlyTarget, getAllMemberProfiles, type MemberProfileRow } from '@/services/data/supabaseData';
import { AXES, AXIS_POLES, parseAxes } from '@/utils/personality';
import { buildTeamRows, ago, type TeamBusiness, type TeamProfileLite, type TeamRow } from '@/utils/teamStats';
import InviteClient from '@/components/crm/InviteClient';

type Lang = 'en' | 'es';

const ROLE: Record<string, Record<Lang, string>> = {
  admin: { en: 'Admin', es: 'Admin' }, socio: { en: 'Partner', es: 'Socio' }, dev: { en: 'Dev', es: 'Dev' },
  vendedor: { en: 'Sales', es: 'Vendedor' }, marketing: { en: 'Marketing', es: 'Marketing' },
  disenadora: { en: 'Designer', es: 'Diseñadora' }, finanzas: { en: 'Finance', es: 'Finanzas' },
};

const t = {
  title: { en: 'Team', es: 'Equipo' },
  subtitle: { en: 'Who is on the team and how the sellers are doing this month.', es: 'Quién está en el equipo y cómo van los vendedores este mes.' },
  person: { en: 'Person', es: 'Persona' },
  lastSeen: { en: 'Last seen', es: 'Última conexión' },
  leads: { en: 'Leads', es: 'Leads' },
  deals: { en: 'Open deals', es: 'Deals abiertos' },
  closed: { en: 'Closed this month', es: 'Cerrado este mes' },
  goal: { en: 'Monthly goal (USD)', es: 'Meta del mes (USD)' },
  save: { en: 'Save', es: 'Guardar' },
  saved: { en: 'Goal saved.', es: 'Meta guardada.' },
  error: { en: 'Could not save. Try again.', es: 'No se pudo guardar. Intenta de nuevo.' },
  loadFail: { en: 'Could not load the team.', es: 'No se pudo cargar el equipo.' },
  empty: { en: 'No team members yet.', es: 'Aún no hay miembros del equipo.' },
  profile: { en: 'Profile', es: 'Perfil' },
  seeProfile: { en: 'View', es: 'Ver' },
  noSurvey: { en: 'No survey yet', es: 'Sin encuesta' },
  age: { en: 'Age', es: 'Edad' },
  noQuiz: { en: 'No work questionnaire', es: 'Sin cuestionario de trabajo' },
};

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

const TeamPage = () => {
  const { lang } = useLanguage();
  const [profiles, setProfiles] = useCachedState<TeamProfileLite[] | null>('team:profiles', null);
  const [biz, setBiz] = useState<TeamBusiness>({ leads: [], deals: [], targets: [] });
  const [failed, setFailed] = useState(false);
  const [memberProfiles, setMemberProfiles] = useState<MemberProfileRow[]>([]);

  const load = useCallback(async () => {
    try {
      const [team, business, extra] = await Promise.all([AdminService.getTeam(), getTeamBusiness(), getAllMemberProfiles()]);
      setProfiles(team);
      setBiz(business);
      setMemberProfiles(extra);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const now = useMemo(() => new Date(), [profiles]);
  const rows = useMemo(() => (profiles ? buildTeamRows(profiles, biz, now) : []), [profiles, biz, now]);

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!profiles) return <PageLoading />;

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.subtitle[lang]}</p>
      </div>

      <InviteClient lang={lang} />

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground py-10 text-center">{t.empty[lang]}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                {[t.person, t.lastSeen, t.leads, t.deals, t.closed, t.goal, t.profile].map((h) => <th key={h.en} className="px-3 py-2 font-medium">{h[lang]}</th>)}
              </tr>
            </thead>
            <tbody>{rows.map((r) => <Row key={r.id} row={r} now={now} lang={lang} onSaved={load} member={memberProfiles.find((m) => m.profile_id === r.id)} />)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
};

const Row = ({ row, now, lang, onSaved, member }: { row: TeamRow; now: Date; lang: Lang; onSaved: () => void; member?: MemberProfileRow }) => {
  const [showProfile, setShowProfile] = useState(false);
  const axes = parseAxes(member?.personality);
  const [goal, setGoal] = useState(row.target != null ? String(row.target) : '');
  const [saving, setSaving] = useState(false);
  const dash = <span className="text-muted-foreground">—</span>;

  const save = async () => {
    const n = Number(goal);
    if (!goal.trim() || !Number.isFinite(n) || n < 0) return void toast.error(t.error[lang]);
    setSaving(true);
    const ok = await setMonthlyTarget(row.id, n, new Date());
    setSaving(false);
    if (!ok) return void toast.error(t.error[lang]);
    toast.success(t.saved[lang]);
    onSaved();
  };

  return (
    <>
    <tr className="border-b border-border last:border-0">
      <td className="px-3 py-2.5">
        <p className="font-medium text-foreground">{row.name}</p>
        <p className="text-xs text-muted-foreground">{ROLE[row.role]?.[lang] ?? row.role}{row.email && row.name !== row.email ? ` · ${row.email}` : ''}</p>
      </td>
      <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{ago(row.lastSeen, now, lang)}</td>
      <td className="px-3 py-2.5">{row.isSeller ? row.leads : dash}</td>
      <td className="px-3 py-2.5">{row.isSeller ? row.openDeals : dash}</td>
      <td className="px-3 py-2.5">{row.isSeller ? money(row.closedThisMonth) : dash}</td>
      <td className="px-3 py-2.5">
        {row.isSeller ? (
          <div className="flex items-center gap-2">
            <Input type="number" min={0} value={goal} onChange={(e) => setGoal(e.target.value)} disabled={saving} className="w-28 h-8" aria-label={`${t.goal[lang]} ${row.name}`} />
            <Button size="sm" variant="outline" onClick={save} disabled={saving}>{t.save[lang]}</Button>
          </div>
        ) : dash}
      </td>
      <td className="px-3 py-2.5">
        {member?.completed_at ? (
          <button onClick={() => setShowProfile((v) => !v)} className="text-xs underline text-muted-foreground hover:text-foreground">{t.seeProfile[lang]}</button>
        ) : <span className="text-xs text-muted-foreground">{t.noSurvey[lang]}</span>}
      </td>
    </tr>
    {showProfile && member && (
      <tr className="border-b border-border bg-muted/30">
        <td colSpan={7} className="px-3 py-3 space-y-2">
          <p className="text-xs text-muted-foreground">{t.age[lang]}: <span className="text-foreground">{member.age ?? '—'}</span></p>
          {axes ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {AXES.map((a) => (
                <div key={a} className="text-xs">
                  <div className="flex justify-between text-muted-foreground"><span>{AXIS_POLES[a].low[lang]}</span><span className="text-foreground font-medium">{AXIS_POLES[a].name[lang]}</span><span>{AXIS_POLES[a].high[lang]}</span></div>
                  <div className="relative h-1.5 rounded bg-muted mt-1"><div className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-primary" style={{ left: `calc(${axes[a] * 100}% - 5px)` }} /></div>
                </div>
              ))}
            </div>
          ) : <p className="text-xs text-muted-foreground">{t.noQuiz[lang]}</p>}
        </td>
      </tr>
    )}
    </>
  );
};

export default TeamPage;
