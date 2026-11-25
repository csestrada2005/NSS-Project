import { useState, useEffect, useRef } from "react";
import { AnimatePresence } from "framer-motion";
import LoadingSquares from "@/components/brand/LoadingSquares";
import { Layers, Flame, Plus, Search, Trash2, LayoutDashboard, Share2, ChevronLeft } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getGroupBrief, getClientFilesAsFiles } from "@/services/data/supabaseData";
import { SupabaseService } from "@/services/SupabaseService";
import { platformService } from "@/services/PlatformService";
import { useAuth } from "@/contexts/AuthContext";
import { ProjectMemoryService } from "@/services/ProjectMemoryService";
import { ShareProjectModal } from "@/components/forge/ShareProjectModal";
import CreditBalance from "@/components/forge/CreditBalance";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import EmptyState from "@/components/EmptyState";
import { LangToggle } from "@/components/forge/LangToggle";
import { ThemeToggle } from "@/components/ThemeToggle";
import NewProjectModal from "@/components/forge/NewProjectModal";
import NebuLoader from '../components/brand/NebuLoader';
import { useForgeLang } from "@/i18n/forge/useForgeLang";
import { t as tNow } from "@/i18n/forge/lang";
import { formatRelativeDate } from "@/i18n/forge/format";
import { useIsPhone } from "@/hooks/useIsPhone";
import { confirmProjectDelete } from '@/components/forge/confirmProjectDelete';
import { OrphanDatabasesCard } from '@/components/forge/OrphanDatabasesCard';
import { projectDBService } from '@/services/ProjectDBService';
import { wyrdToast as toast } from '@/utils/wyrdToast';
import { createPreviewLoader } from '@/utils/previewLoader';

interface ForgeProject {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
  deployment_url: string | null;
  /** N6: la lista llega SIN el HTML compilado (pesa mucho); cada tarjeta lo pide cuando entra en pantalla. */
  preview_html?: string | null;
  supabase_project_ref?: string | null;
  /** B6b: 'static' = sitio importado (no tiene HTML compilado; su miniatura es la vista previa viva). */
  kind?: string | null;
}

// N6: la lista ya cargada se recuerda mientras la pestaña de Wyrd siga abierta: al volver a /forge se ve al instante y se revalida
// en silencio (sin cargador). Un cierre de sesión recarga la página entera, así que la caché no cruza usuarios.
let listCache: { userId: string; projects: ForgeProject[] } | null = null;

const previewLoader = createPreviewLoader(async (projectId) => {
  const { data } = await SupabaseService.getInstance().client
    .from('forge_projects').select('preview_html').eq('id', projectId).maybeSingle();
  return (data?.preview_html as string | null | undefined) ?? null;
});

// B6b: sitios importados: la dirección de su vista previa viva (misma cola de 3 en 3). Sin dirección (apagada o fallo) → null → icono.
const staticLoader = createPreviewLoader(async (projectId) => {
  const r = await platformService.staticPreview(projectId);
  return r.available && r.url ? r.url : null;
});

/** La vista previa de una tarjeta: se pide solo cuando la tarjeta está (casi) en pantalla, y de tres en tres. */
function ProjectPreview({ project, title }: { project: ForgeProject; title: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(typeof IntersectionObserver === 'undefined');
  const [html, setHtml] = useState<string | null | undefined>(undefined); // undefined = aún no se pide (en un sitio importado, `html` es su dirección)
  const isStatic = project.kind === 'static';
  useEffect(() => {
    if (visible || !boxRef.current) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setVisible(true); io.disconnect(); }
    }, { rootMargin: '200px' });
    io.observe(boxRef.current);
    return () => io.disconnect();
  }, [visible]);
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    const loader = isStatic ? staticLoader : previewLoader;
    void loader.load(project.id, project.updated_at).then((value) => { if (!cancelled) setHtml(value); });
    return () => { cancelled = true; };
  }, [visible, project.id, project.updated_at, isStatic]);
  return (
    <div ref={boxRef} className="relative w-full aspect-video bg-muted overflow-hidden border-b border-border" data-testid="project-preview">
      {html ? (
        <iframe
          {...(isStatic ? { src: html } : { srcDoc: html })}
          sandbox="allow-scripts"
          tabIndex={-1}
          title={title}
          className="absolute top-0 left-0 origin-top-left pointer-events-none"
          style={{ width: '400%', height: '400%', transform: 'scale(0.25)' }}
        />
      ) : (
        <div className={`w-full h-full flex items-center justify-center text-muted-foreground/30 ${html === undefined && visible ? 'animate-pulse' : ''}`}>
          <Layers size={28} />
        </div>
      )}
    </div>
  );
}

const ForgeDashboard = () => {
  const [searchQuery, setSearchQuery] = useState("");
  // N2/1: proyectos que se están borrando (la tarjeta lo dice y no acepta clics hasta que termine).
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set());
  const [projects, setProjects] = useState<ForgeProject[]>(() => listCache?.projects ?? []);
  const [isLoadingProjects, setIsLoadingProjects] = useState(!listCache);
  const [error, setError] = useState<string | null>(null);
  const [shareProject, setShareProject] = useState<ForgeProject | null>(null);
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  // A4: con la bandera de importación encendida todo proyecto nuevo nace de un zip. Se pregunta al abrir el dashboard para que el modal ya lo sepa.
  const [staticOnly, setStaticOnly] = useState(() => platformService.staticImportEnabledCached() === true);
  useEffect(() => {
    let alive = true;
    void platformService.staticImportEnabled().then((on) => { if (alive) setStaticOnly(on); });
    return () => { alive = false; };
  }, []);
  const [projectSummaries, setProjectSummaries] = useState<Map<string, {
    componentCount: number;
    routeCount: number;
    techStack: string[];
  } | null>>(new Map());
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, profile, loading: authLoading } = useAuth();
  // Un dev no crea proyectos sueltos: nacen de la tarjeta del cliente en «Mis proyectos» (la base también lo impide).
  const isDev = profile?.role === 'dev';
  const { lang, t, tn } = useForgeLang();
  // En teléfono no se crea proyecto: el pedido inicial viaja sólo en la
  // navegación al editor, y el editor muestra el aviso de computadora (5.4).
  const isPhone = useIsPhone();

  const supabase = SupabaseService.getInstance().client;

  const loadProjects = async () => {
    if (!user) return;
    // N6: con lista a la vista se revalida en silencio (sin cargador, sin tirar la lista).
    const silent = listCache?.userId === user.id;
    if (!silent) setIsLoadingProjects(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from("forge_projects")
        .select("id, name, description, created_at, updated_at, deployment_url, supabase_project_ref, kind")
        .eq("user_id", user.id)
        .eq("kind", "static") // W1b: los generados (camino retirado) se ocultan; siguen en la base
        .order("updated_at", { ascending: false });
      if (fetchError) throw fetchError;
      if (data) {
        listCache = { userId: user.id, projects: data as ForgeProject[] };
        setProjects(data as ForgeProject[]);
      }
    } catch (err) {
      // Revalidando en silencio, un fallo no tira la lista que ya se ve.
      if (silent) console.warn('[Forge] no se pudo revalidar la lista de proyectos', err);
      else setError(err instanceof Error ? err.message : tNow('dashboard.loadFailed'));
    } finally {
      setIsLoadingProjects(false);
    }
  };

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setError(tNow('dashboard.notAuthenticated'));
      setIsLoadingProjects(false);
      return;
    }
    if (listCache && listCache.userId !== user.id) listCache = null;
    loadProjects();
    // N6: depende del id, no del objeto `user`: Supabase lo renueva al volver a la pestaña y eso recargaba todo.
  }, [user?.id, authLoading]);

  // «Crear en Forge» desde la tarjeta del cliente (CRM): /forge?crmGroup=<grupo>. Ya creado → abre el proyecto; si no, abre
  // «Nuevo proyecto» con el nombre de la compañía y los archivos del cliente.
  const crmGroup = searchParams.get('crmGroup');
  const [crm, setCrm] = useState<{ groupId: string; name: string; files: File[] } | null>(null);
  useEffect(() => {
    if (!crmGroup || authLoading || !user) return;
    let off = false;
    void (async () => {
      const brief = await getGroupBrief(crmGroup);
      if (off) return;
      if (!brief) { toast.error(tNow('dashboard.crmNoAccess')); setSearchParams({}, { replace: true }); return; }
      if (brief.forge_project_id) { navigate(`/studio/${brief.forge_project_id}`, { replace: true }); return; }
      const files = await getClientFilesAsFiles(crmGroup);
      if (off) return;
      setCrm({ groupId: crmGroup, name: brief.company ?? '', files });
      setShowNewProjectModal(true);
    })();
    return () => { off = true; };
  }, [crmGroup, authLoading, user?.id]);
  const closeNewProject = () => { setShowNewProjectModal(false); if (crm) { setCrm(null); setSearchParams({}, { replace: true }); } };

  // N6: los resúmenes («8 componentes · 3 rutas») en UNA petición, después de pintar la lista.
  const idsKey = projects.map((p) => p.id).join(',');
  useEffect(() => {
    if (!idsKey) return;
    let cancelled = false;
    ProjectMemoryService.getProjectSummaries(idsKey.split(',')).then((map) => { if (!cancelled) setProjectSummaries(map); });
    return () => { cancelled = true; };
  }, [idsKey]);

  const filteredProjects = projects.filter((p) =>
    p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (p.description ?? "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  const openProject = (project: ForgeProject) => {
    navigate(`/studio/${project.id}`);
  };

  const openHub = (e: React.MouseEvent, project: ForgeProject) => {
    e.stopPropagation();
    navigate(`/projects/${project.id}/hub`);
  };

  // 2026-10-12: el borrado pasa por el servidor, que borra también la base de
  // Supabase del proyecto (antes quedaba viva y cobrando). Con base de datos,
  // hay que escribir el nombre del proyecto para confirmar.
  const deleteProject = async (e: React.MouseEvent, projectId: string) => {
    e.stopPropagation();
    const project = projects.find((p) => p.id === projectId);
    if (!project || !(await confirmProjectDelete(project))) return;
    setDeletingIds((prev) => new Set(prev).add(projectId));
    try {
      const result = await projectDBService.deleteProject(projectId);
      if (result.ok) {
        setProjects((prev) => prev.filter((p) => p.id !== projectId));
        if (listCache) listCache = { ...listCache, projects: listCache.projects.filter((p) => p.id !== projectId) };
        toast.success(t('dashboard.deleted'));
      } else {
        toast.error(t('dashboard.deleteFailed'));
      }
    } finally {
      setDeletingIds((prev) => { const next = new Set(prev); next.delete(projectId); return next; });
    }
  };

  const shareProjectFn = (e: React.MouseEvent, project: ForgeProject) => {
    e.stopPropagation();
    setShareProject(project);
  };

  const formatDate = (iso: string) => formatRelativeDate(iso, lang);

  if (error) {
    return (
      <div className="nebu-modal flex flex-col h-screen bg-background items-center justify-center p-6">
        <div className="bg-red-500/10 border border-red-500/30 text-red-300 rounded-xl px-5 py-4 text-sm max-w-md w-full text-center">
          <p className="font-semibold mb-1">{t('dashboard.loadFailed')}</p>
          <p>{error}</p>
          <Button
            variant="outline"
            className="mt-4 border-red-500/30 hover:bg-red-500/10 text-red-300"
            onClick={() => {
              setError(null);
              loadProjects();
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="nebu-modal flex flex-col h-screen bg-background">
      <AnimatePresence>
        {shareProject && (
          <ShareProjectModal
            projectId={shareProject.id}
            projectName={shareProject.name}
            onClose={() => setShareProject(null)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showNewProjectModal && (
          <NewProjectModal
            crm={crm ?? undefined}
            onClose={closeNewProject}
            onImported={(projectId) => { setShowNewProjectModal(false); navigate(`/studio/${projectId}`); }}
            onCreated={(projectId, _, initialPrompt, designHints, material) => {
              setShowNewProjectModal(false);
              navigate(`/studio/${projectId}`, { state: { initialPrompt, designHints, ...(material && material.length > 0 ? { material } : {}) } });
            }}
          />
        )}
      </AnimatePresence>

      {/* Top header bar */}
      <header className="h-14 border-b border-border bg-background flex items-center justify-between gap-2 px-4 sm:px-6 shrink-0">
        <div className="flex items-center gap-2">
          <Flame size={20} className="text-primary" />
          <span className="font-bold text-foreground">Wyrd Forge</span>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <span className="hidden sm:inline text-xs text-muted-foreground">
            {tn('dashboard.projectCount', projects.length)}
          </span>
          <div className="hidden sm:block">
            <CreditBalance />
          </div>
          <ThemeToggle iconOnly className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent rounded-md transition-colors" />
          <LangToggle className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent rounded-md transition-colors" />
          <Button variant="ghost" size="sm" onClick={() => navigate('/')} aria-label={t('dashboard.backToNebu')}>
            <ChevronLeft size={16} />
            <span className="hidden sm:inline">{t('dashboard.backToNebu')}</span>
          </Button>
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 overflow-auto p-4 sm:p-6">
        {/* Header row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-semibold text-foreground">{t('dashboard.title')}</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              {tn('dashboard.projectCount', filteredProjects.length)}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="relative flex-1 sm:flex-none">
              <Search
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('dashboard.searchPlaceholder')}
                className="pl-9 w-full sm:w-56"
              />
            </div>
            {!isDev && (
              <Button
                onClick={() => setShowNewProjectModal(true)}
                size="sm"
                className="nebu-cta shrink-0"
                disabled={isPhone}
                title={isPhone ? t('phone.createDisabled') : undefined}
              >
                <Plus size={16} />
                {t('dashboard.newProject')}
              </Button>
            )}
          </div>
        </div>

        <OrphanDatabasesCard />

        {isPhone && (
          <p className="mb-4 text-xs text-muted-foreground border border-border rounded-md px-3 py-2">
            {t('phone.createDisabled')}
          </p>
        )}

        {isLoadingProjects ? (
          <div className="flex flex-col items-center justify-center py-16 text-muted-foreground gap-5">
            <NebuLoader size={140} />
            <span>{t('dashboard.loading')}</span>
          </div>
        ) : filteredProjects.length === 0 && !searchQuery ? (
          <EmptyState
            icon={Layers}
            title={t('dashboard.empty.title')}
            subtitle={isDev ? t('dashboard.empty.dev') : isPhone ? t('phone.createDisabled') : staticOnly ? t('dashboard.empty.subtitleZip') : t('dashboard.empty.subtitle')}
            ctaLabel={isPhone || isDev ? undefined : t('dashboard.newProject')}
            onCta={isPhone || isDev ? undefined : () => setShowNewProjectModal(true)}
          />
        ) : filteredProjects.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 text-center text-muted-foreground gap-3">
            <Layers size={32} className="text-muted-foreground/40" />
            <p className="text-sm">{t('dashboard.noMatches')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProjects.map((project, i) => (
              <div
                key={project.id}
                className="nebu-card relative text-left rounded-xl border border-border bg-card overflow-hidden transition-colors duration-200 hover:border-primary group cursor-pointer"
                onClick={() => openProject(project)}
                style={{ animationDelay: `${i * 60}ms` }}
              >
                {deletingIds.has(project.id) && (
                  <div
                    className="absolute inset-0 z-20 flex items-center justify-center gap-2 bg-background/80 backdrop-blur-sm text-sm text-foreground cursor-wait"
                    role="status"
                    data-testid="deleting-overlay"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <LoadingSquares size={16} />
                    {t('dashboard.deleting')}
                  </div>
                )}
                {/* Delete button */}
                <button
                  onClick={(e) => deleteProject(e, project.id)}
                  className="absolute top-3 right-3 z-10 p-1.5 rounded-md bg-background/80 text-muted-foreground hover:text-destructive hover:bg-destructive/10 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 focus-visible:opacity-100 transition-all"
                  title={t('dashboard.deleteProject')}
                  aria-label={t('dashboard.deleteProject')}
                >
                  <Trash2 size={14} />
                </button>

                {/* Thumbnail — última foto del preview compilado (guardada
                    automáticamente desde StudioEngine.tsx en cada compile
                    exitoso, sin depender de haber publicado el proyecto). */}
                <ProjectPreview project={project} title={t('dashboard.previewOf', { name: project.name })} />

                <div className="p-5">
                  <h3 className="text-sm font-semibold text-foreground truncate pr-8">{project.name}</h3>
                  <p className="text-xs text-muted-foreground mt-1">
                    {t('dashboard.updated', { when: formatDate(project.updated_at) })}
                  </p>
                  {(() => {
                    const summary = projectSummaries.get(project.id);
                    if (!summary) return <div className="h-4 mt-1" />;
                    return (
                      <p className="text-xs text-muted-foreground font-mono mt-1">
                        {tn('dashboard.componentCount', summary.componentCount)} · {tn('dashboard.routeCount', summary.routeCount)}
                      </p>
                    );
                  })()}

                  {/* Action buttons */}
                  <div className="flex gap-2 mt-4 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 transition-opacity">
                    <button
                      onClick={(e) => { e.stopPropagation(); openProject(project); }}
                      className="flex-1 py-1.5 text-xs font-medium bg-primary/10 text-primary hover:bg-primary/20 rounded-lg transition-colors"
                    >
                      {t('dashboard.open')}
                    </button>
                    <button
                      onClick={(e) => openHub(e, project)}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-accent text-muted-foreground hover:text-foreground rounded-lg transition-colors"
                    >
                      <LayoutDashboard size={11} />
                      Hub
                    </button>
                    <button
                      onClick={(e) => shareProjectFn(e, project)}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-accent text-muted-foreground hover:text-foreground rounded-lg transition-colors"
                      title={t('dashboard.shareProject')}
                      aria-label={t('dashboard.shareProject')}
                    >
                      <Share2 size={11} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};

export default ForgeDashboard;
