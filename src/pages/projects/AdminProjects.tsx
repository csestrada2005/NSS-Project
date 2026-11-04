import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useCachedState } from '@/utils/dataCache';
import PageLoading from '@/components/brand/PageLoading';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import { getMyGroups, getGroupBrief, type CrmGroup, type GroupBrief } from '@/services/data/supabaseData';
import { ProjectCard } from '../developer/MyProjectsPage';

const t = {
  title: { en: 'Projects', es: 'Proyectos' },
  subtitle: { en: 'Every sold project. Click one to open it as the developer and the client see it.', es: 'Todos los proyectos vendidos. Abre uno para verlo como lo ven el desarrollador y el cliente.' },
  empty: { en: 'No projects yet. They appear when a deal is won.', es: 'Aún no hay proyectos. Aparecen cuando se gana un deal.' },
  loadFail: { en: 'Could not load the projects.', es: 'No se pudieron cargar los proyectos.' },
  back: { en: 'Back to projects', es: 'Volver a proyectos' },
  inForge: { en: 'In Forge', es: 'En Forge' },
  toStart: { en: 'To start', es: 'Por iniciar' },
  created: { en: 'Created', es: 'Creado' },
};

const Card = ({ group, lang, onOpen }: { group: CrmGroup; lang: 'en' | 'es'; onOpen: () => void }) => {
  const [brief, setBrief] = useCachedState<GroupBrief | null>(`mp:brief:${group.id}`, null);
  useEffect(() => { getGroupBrief(group.id).then(setBrief); }, [group.id, setBrief]);
  return (
    <button type="button" onClick={onOpen} className="text-left rounded-lg border border-border bg-card p-4 space-y-1 hover:bg-muted/40 transition-colors">
      <p className="font-semibold text-foreground">{group.name}</p>
      {brief?.company && <p className="text-xs text-muted-foreground">{brief.company}</p>}
      <p className="text-xs text-muted-foreground">
        {brief ? (brief.forge_project_id ? t.inForge[lang] : t.toStart[lang]) : ''} · {t.created[lang]} {new Date(group.created_at).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US')}
      </p>
    </button>
  );
};

/** Proyectos del admin: tarjetas; al abrir una se ve completo, igual que lo ve el desarrollador. */
const AdminProjects = () => {
  const { lang } = useLanguage();
  const [groups, setGroups] = useCachedState<CrmGroup[] | null>('adminprojects:groups', null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    getMyGroups().then((rows) => (rows === null ? setFailed(true) : setGroups(rows.filter((g) => g.kind === 'project'))));
  }, [setGroups]);

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!groups) return <PageLoading />;

  const open = groups.find((g) => g.id === openId);
  if (open) {
    return (
      <div className="space-y-4 max-w-3xl">
        <Button size="sm" variant="outline" onClick={() => setOpenId(null)}><ArrowLeft size={14} className="mr-1" />{t.back[lang]}</Button>
        <ProjectCard group={open} lang={lang} isAdmin />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-0.5">{t.subtitle[lang]}</p>
      </div>
      {groups.length === 0 && <p className="text-sm text-muted-foreground py-8 text-center">{t.empty[lang]}</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {groups.map((g) => <Card key={g.id} group={g} lang={lang} onOpen={() => setOpenId(g.id)} />)}
      </div>
    </div>
  );
};

export default AdminProjects;
