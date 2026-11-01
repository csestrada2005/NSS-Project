import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AdminService } from '@/services/AdminService';
import { addGroupMember, getAllMemberProfiles, getProjectGroupLoad } from '@/services/data/supabaseData';
import { PROJECT_CAP, parseAxes, rankDevelopers, type Ranking } from '@/utils/personality';

type Lang = 'en' | 'es';

const t = {
  title: { en: 'Suggested developer', es: 'Desarrollador sugerido' },
  affinity: { en: 'match', es: 'afinidad' },
  projects: { en: 'projects', es: 'proyectos' },
  add: { en: 'Add to the group', es: 'Agregar al grupo' },
  added: { en: 'Developer added. They were notified.', es: 'Desarrollador agregado. Se le avisó.' },
  failed: { en: 'Something went wrong. Try again.', es: 'Algo salió mal. Intenta de nuevo.' },
  noSeller: { en: 'The seller has not answered the work questionnaire yet. Pick a developer by hand.', es: 'El vendedor aún no contesta el cuestionario de trabajo. Elige al desarrollador a mano.' },
  none: { en: `No developer is available (questionnaire answered and fewer than ${PROJECT_CAP} projects). Pick one by hand.`, es: `Ningún desarrollador está disponible (con cuestionario y menos de ${PROJECT_CAP} proyectos). Elige uno a mano.` },
};

/** Sugerencia para el admin dentro del grupo de un deal ganado: el desarrollador que más se parece al vendedor y tiene carga libre. El admin confirma con un clic. */
const DevSuggestion = ({ groupId, sellerId, adminId, lang, onAdded }: { groupId: string; sellerId: string; adminId: string; lang: Lang; onAdded: () => void }) => {
  const [ranking, setRanking] = useState<Ranking | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([AdminService.getTeam(), getAllMemberProfiles(), getProjectGroupLoad()]).then(([team, profiles, load]) => {
      if (!alive) return;
      const axesOf = (id: string) => parseAxes(profiles.find((p) => p.profile_id === id)?.personality);
      const devs = team.filter((p) => p.role === 'dev').map((p) => ({ id: p.id, name: p.full_name || p.email || '—', axes: axesOf(p.id), openProjects: load[p.id] ?? 0 }));
      setRanking(rankDevelopers(axesOf(sellerId), devs));
    }).catch(() => alive && setRanking({ status: 'none_available' }));
    return () => { alive = false; };
  }, [sellerId]);

  const add = async (devId: string) => {
    setBusy(true);
    const ok = await addGroupMember(groupId, devId, adminId);
    setBusy(false);
    if (!ok) return void toast.error(t.failed[lang]);
    toast.success(t.added[lang]);
    onAdded();
  };

  if (!ranking) return null;
  return (
    <div className="border-b border-border bg-primary/5 px-4 py-3 space-y-2">
      <p className="text-xs font-semibold text-foreground flex items-center gap-1.5"><Sparkles size={13} className="text-primary" />{t.title[lang]}</p>
      {ranking.status === 'no_seller_profile' && <p className="text-xs text-muted-foreground">{t.noSeller[lang]}</p>}
      {ranking.status === 'none_available' && <p className="text-xs text-muted-foreground">{t.none[lang]}</p>}
      {ranking.status === 'ranked' && ranking.list.slice(0, 3).map((d, i) => (
        <div key={d.id} className="flex items-center justify-between gap-3 text-sm">
          <span className="min-w-0 truncate text-foreground">{d.name} <span className="text-xs text-muted-foreground">· {d.score}% {t.affinity[lang]} · {d.openProjects} {t.projects[lang]}</span></span>
          <Button size="sm" variant={i === 0 ? 'default' : 'outline'} disabled={busy} onClick={() => add(d.id)}>{t.add[lang]}</Button>
        </div>
      ))}
    </div>
  );
};

export default DevSuggestion;
