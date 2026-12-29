import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, FolderOpen } from 'lucide-react';
import { toast } from 'sonner';
import { useCachedState } from '@/utils/dataCache';
import PageLoading from '@/components/brand/PageLoading';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/Skeleton';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { platformService } from '@/services/PlatformService';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import {
  getMyGroups,
  getProjectUpdates,
  getClientPreview,
  getChangeRequests,
  addChangeRequest,
  updateChangeRequest,
  deleteChangeRequest,
  getCharges,
  ensurePlanCharges,
  CHANGE_STATUS,
  type CrmGroup,
  type ProjectUpdate,
  type ChangeRequest,
  type ChargeRow,
} from '@/services/data/supabaseData';
import { EmptyNote } from '@/components/crm/EmptyNote';
import { StatusPill } from '@/components/crm/StatusPill';
import { ClientWarehouse } from '@/components/crm/ClientWarehouse';
import { ClientSales } from '@/components/crm/ClientSales';
import { ClientOverview, useClientFeatures, type Tab } from '@/components/crm/ClientOverview';
import { GoogleProjectCard, reportGoogleReturn } from '@/components/crm/GoogleProject';
import {
  PendingPaymentsBanner,
  VisitsChartCard,
  UpdatesFeedCard,
  TrafficSourcesCard,
  SiteScoreCard,
  useClientVisits,
  RANGES,
  type DayRange,
} from '@/components/crm/ClientBentoWidgets';

type Lang = 'en' | 'es';

const t = {
  title: { en: 'My project', es: 'Mi proyecto' },
  empty: { en: 'You have no projects yet. When your project starts, it will appear here.', es: 'Aún no tienes proyectos. Cuando tu proyecto arranque, aparecerá aquí.' },
  loadFail: { en: 'Could not load your projects.', es: 'No se pudieron cargar tus proyectos.' },
  tabs: { en: 'Sections', es: 'Secciones' },
  tabSite: { en: 'My site', es: 'Mi sitio' },
  tabShop: { en: 'Sales', es: 'Ventas' },
  tabBox: { en: 'Warehouse', es: 'Almacén' },
  published: { en: 'Published', es: 'Publicado' },
  preparing: { en: 'In progress', es: 'En preparación' },
  version: { en: 'Latest version', es: 'Última versión' },
  noVersion: { en: 'There is no version to review yet. You will see it here when the team publishes it.', es: 'Aún no hay versión para revisar. La verás aquí cuando el equipo la publique.' },
  openSite: { en: 'Open site', es: 'Abrir sitio' },
  siteUnavailable: { en: 'The site address is not available right now. Ask the team.', es: 'La dirección del sitio no está disponible por ahora. Pregunta al equipo.' },
  publishedAt: { en: 'Published', es: 'Publicada' },
  viewOnly: { en: 'View only: you can click around, but nothing here can be edited.', es: 'Solo para ver: puedes navegar, pero nada aquí se puede editar.' },
  change: { en: 'Ask for a change', es: 'Pedir un cambio' },
  changePh: { en: 'Describe what you would like to change…', es: 'Describe qué te gustaría cambiar…' },
  send: { en: 'Send request', es: 'Enviar petición' },
  sent: { en: 'Request sent. The team was notified.', es: 'Petición enviada. Se avisó al equipo.' },
  edit: { en: 'Edit', es: 'Editar' },
  cancelRequest: { en: 'Cancel request', es: 'Cancelar petición' },
  saveEdit: { en: 'Save', es: 'Guardar' },
  discard: { en: 'Discard', es: 'Descartar' },
  edited: { en: 'edited', es: 'editada' },
  reqSaved: { en: 'Request updated.', es: 'Petición actualizada.' },
  reqGone: { en: 'Request canceled.', es: 'Petición cancelada.' },
  reqLocked: { en: 'The team already worked on this request, so it can no longer be changed.', es: 'El equipo ya trabajó en esta petición, así que ya no se puede cambiar.' },
  reqConfirm: { en: 'Cancel this request? The team will no longer see it.', es: '¿Cancelar esta petición? El equipo ya no la verá.' },
  keep: { en: 'Keep it', es: 'Conservarla' },
  noChanges: { en: 'No requests yet.', es: 'Aún no has pedido cambios.' },
  showAllReq: { en: 'See all requests', es: 'Ver todas las peticiones' },
  showLess: { en: 'Show less', es: 'Ver menos' },
  error: { en: 'Something went wrong. Your text is still here.', es: 'Algo salió mal. Tu texto sigue aquí.' },
  days: { en: 'days', es: 'días' },
};

const when = (iso: string, lang: Lang) =>
  new Date(iso).toLocaleString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const ClientPortalPage = () => {
  const { lang } = useLanguage();
  const navigate = useNavigate();
  const [projects, setProjects] = useCachedState<CrmGroup[] | null>('portal:projects', null);
  const [charges, setCharges] = useCachedState<ChargeRow[] | null>('clientdash:charges', null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    reportGoogleReturn(lang);
    getMyGroups().then(async (rows) => {
      if (rows === null) {
        setFailed(true);
        getCharges?.()?.then((c) => c && setCharges(c));
        return;
      }
      const mine = rows.filter((g) => g.kind === 'project');
      setFailed(false);
      setProjects(mine);
      if (ensurePlanCharges) await Promise.all(mine.map((g) => ensurePlanCharges(g.id)));
      getCharges?.()?.then((c) => c && setCharges(c));
    });
  }, [lang, setProjects, setCharges]);

  if (failed && !projects) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!projects) return <PageLoading />;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <PendingPaymentsBanner charges={charges} lang={lang} onOpenFinance={() => navigate('/finance')} />

      {projects.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3 text-center">
          <div className="w-14 h-14 rounded-xl flex items-center justify-center bg-card border border-border">
            <FolderOpen size={24} className="text-muted-foreground" />
          </div>
          <h1 className="text-2xl text-foreground">{t.title[lang]}</h1>
          <p className="text-sm text-muted-foreground max-w-sm">{t.empty[lang]}</p>
        </div>
      ) : (
        <div className="space-y-10">
          {projects.map((g) => (
            <ProjectBento key={g.id} group={g} lang={lang} />
          ))}
        </div>
      )}
    </div>
  );
};

const ProjectBento = ({ group, lang }: { group: CrmGroup; lang: Lang }) => {
  const { user } = useAuth();
  const [updates, setUpdates] = useCachedState<ProjectUpdate[] | null>(`portal:upd:${group.id}`, null);
  const [preview, setPreview] = useCachedState<{ html: string; published_at: string; site_token?: string | null } | null | undefined>(`portal:prev:${group.id}`, undefined);
  const [requests, setRequests] = useCachedState<ChangeRequest[] | null>(`portal:req:${group.id}`, null);
  const [request, setRequest] = useState('');
  const [sending, setSending] = useState(false);
  const [showAllRequests, setShowAllRequests] = useState(false);
  const [previewHost, setPreviewHost] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('site');
  const [days, setDays] = useState<DayRange>(30);
  const { shop, box } = useClientFeatures(group.id);
  const visits = useClientVisits(group.id, days);

  const loadRequests = useCallback(() => {
    getChangeRequests(group.id).then((r) => r && setRequests(r));
  }, [group.id, setRequests]);

  useEffect(() => {
    getProjectUpdates(group.id).then((u) => u && setUpdates(u));
    getClientPreview(group.id).then(setPreview);
    void platformService.staticClientConfig().then((c) => setPreviewHost(c.previewHost));
    loadRequests();
  }, [group.id, loadRequests, setUpdates, setPreview]);

  const saveRequest = async (id: string, body: string) => {
    const ok = await updateChangeRequest(id, body.trim());
    if (!ok) {
      toast.error(t.reqLocked[lang]);
      loadRequests();
      return false;
    }
    toast.success(t.reqSaved[lang]);
    loadRequests();
    return true;
  };

  const cancelRequest = async (r: ChangeRequest) => {
    if (!(await wyrdConfirm({ message: t.reqConfirm[lang], confirmLabel: t.cancelRequest[lang], cancelLabel: t.keep[lang], danger: true }))) return;
    if (!(await deleteChangeRequest(r.id))) {
      toast.error(t.reqLocked[lang]);
      loadRequests();
      return;
    }
    toast.success(t.reqGone[lang]);
    loadRequests();
  };

  const sendRequest = async () => {
    const body = request.trim();
    if (!body || !user || sending) return;
    setSending(true);
    const ok = await addChangeRequest(group.id, user.id, body);
    setSending(false);
    if (!ok) return void toast.error(t.error[lang]);
    toast.success(t.sent[lang]);
    setRequest('');
    loadRequests();
  };

  // Una sola fila de pestañas (Mi sitio / Ventas / Almacén) solo si el proyecto tiene tienda o almacén.
  const tabs: [Tab, string][] = [['site', t.tabSite[lang]]];
  if (shop) tabs.push(['shop', t.tabShop[lang]]);
  if (box) tabs.push(['box', t.tabBox[lang]]);

  const isPublished = Boolean(preview);
  const siteUrl = preview?.site_token && previewHost ? `https://${preview.site_token}.${previewHost}/` : null;
  const visibleRequests = showAllRequests ? (requests ?? []) : (requests ?? []).slice(0, 3);

  return (
    <div className="space-y-5">
      {/* Encabezado del negocio (estilo nebustudio.com/como-trabajamos.html#panel) */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <h1 className="text-2xl sm:text-3xl text-foreground truncate">{group.name}</h1>
          {preview !== undefined && (
            isPublished
              ? <StatusPill tone="ok" pulse>{t.published[lang]}</StatusPill>
              : <StatusPill tone="idle">{t.preparing[lang]}</StatusPill>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {siteUrl && (
            <Button size="sm" variant="outline" asChild>
              <a href={siteUrl} target="_blank" rel="noopener noreferrer">
                {t.openSite[lang]}
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            </Button>
          )}

          {tab === 'site' && (
            <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-card p-1" role="group" aria-label="Rango de días">
              {RANGES.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setDays(n)}
                  aria-pressed={n === days}
                  className={`px-2.5 py-1 rounded-md text-sm font-semibold transition-colors ${
                    n === days
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  }`}
                >
                  {n} {t.days[lang]}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      {/* Pestañas principales (solo si hay Tienda o Almacén) */}
      {tabs.length > 1 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label={t.tabs[lang]}>
          {tabs.map(([id, label]) => (
            <Button
              key={id}
              size="sm"
              role="tab"
              aria-selected={id === tab}
              variant={id === tab ? 'default' : 'outline'}
              onClick={() => setTab(id)}
            >
              {label}
            </Button>
          ))}
        </div>
      )}

      {tab === 'site' && (
        <div className="space-y-4">
          {/* Resumen rápido de Tienda / Almacén cuando existen */}
          <ClientOverview groupId={group.id} lang={lang} shop={shop} box={box} onTab={setTab} />

          {/* Avisos puntuales de versión o dirección faltante */}
          {preview === null && <EmptyNote>{t.noVersion[lang]}</EmptyNote>}
          {preview?.site_token && !previewHost && <EmptyNote>{t.siteUnavailable[lang]}</EmptyNote>}

          {/* Conector Google (solo si el equipo lo prendió para este proyecto) */}
          <GoogleProjectCard groupId={group.id} lang={lang} />

          {/* Fila 1 del Bento: Visitas (2/3) + Avances (1/3) */}
          <div className="grid gap-4 lg:grid-cols-3 items-stretch">
            <div className="lg:col-span-2 flex flex-col [&>section]:flex-1">
              <VisitsChartCard visits={visits} lang={lang} />
            </div>
            <div className="lg:col-span-1 flex flex-col [&>section]:flex-1">
              <UpdatesFeedCard updates={updates} lang={lang} />
            </div>
          </div>

          {/* Fila 2 del Bento: De dónde llegan + Calificación del sitio + Pedir un cambio */}
          <div className="grid gap-4 md:grid-cols-3 items-stretch">
            <TrafficSourcesCard visits={visits} lang={lang} />
            <SiteScoreCard groupId={group.id} lang={lang} />

            <section data-testid="bento-changes" className="rounded-xl border border-border bg-card p-5 flex flex-col gap-3">
              <h2 className="text-base font-semibold text-foreground">{t.change[lang]}</h2>
              <textarea
                aria-label={t.changePh[lang]}
                value={request}
                onChange={(e) => setRequest(e.target.value)}
                maxLength={4000}
                rows={3}
                placeholder={t.changePh[lang]}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm resize-none"
              />
              <div>
                <Button size="sm" onClick={sendRequest} loading={sending} disabled={!request.trim()}>
                  {t.send[lang]}
                </Button>
              </div>

              {requests === null && <Skeleton lines={2} />}
              {requests && requests.length === 0 && <EmptyNote>{t.noChanges[lang]}</EmptyNote>}
              {requests && requests.length > 0 && (
                <div className="space-y-2 pt-1">
                  {visibleRequests.map((r) => (
                    <RequestRow
                      key={r.id}
                      r={r}
                      lang={lang}
                      mine={r.author_id === user?.id}
                      open={!(updates ?? []).some((u) => u.created_at > r.created_at)}
                      onSave={saveRequest}
                      onCancel={() => cancelRequest(r)}
                    />
                  ))}
                  {requests.length > 3 && (
                    <button
                      type="button"
                      onClick={() => setShowAllRequests((v) => !v)}
                      className="text-sm font-medium text-primary hover:underline pt-1"
                    >
                      {showAllRequests ? t.showLess[lang] : `${t.showAllReq[lang]} (${requests.length})`}
                    </button>
                  )}
                </div>
              )}
            </section>
          </div>

          {/* Vista previa embebida solo para proyectos antiguos sin site_token */}
          {preview && !preview.site_token && (
            <section className="rounded-xl border border-border bg-card p-5 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-semibold text-foreground">{t.version[lang]}</h2>
                <p className="text-sm text-muted-foreground">
                  {t.publishedAt[lang]}: {when(preview.published_at, lang)} · {t.viewOnly[lang]}
                </p>
              </div>
              {/* Sin allow-same-origin: la página publicada no puede tocar la sesión ni los datos del cliente. */}
              <iframe
                title={group.name}
                srcDoc={preview.html}
                sandbox="allow-scripts allow-modals"
                className="w-full h-[65vh] rounded-lg border border-border bg-white"
              />
            </section>
          )}
        </div>
      )}

      {tab === 'shop' && (
        <section className="rounded-xl border border-border bg-card p-5">
          <ClientSales groupId={group.id} lang={lang} />
        </section>
      )}

      {tab === 'box' && (
        <section className="rounded-xl border border-border bg-card p-5">
          <ClientWarehouse groupId={group.id} lang={lang} />
        </section>
      )}
    </div>
  );
};

/** Una petición de cambio: el cliente la corrige o la cancela mientras el equipo no haya publicado un avance después. */
const RequestRow = ({
  r,
  lang,
  mine,
  open,
  onSave,
  onCancel,
}: {
  r: ChangeRequest;
  lang: Lang;
  mine: boolean;
  open: boolean;
  onSave: (id: string, body: string) => Promise<boolean>;
  onCancel: () => void;
}) => {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(r.body);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!text.trim() || saving) return;
    setSaving(true);
    const ok = await onSave(r.id, text);
    setSaving(false);
    if (ok) setEditing(false);
  };

  return (
    <div className="border-t border-border pt-2.5 space-y-1.5">
      {editing ? (
        <>
          <textarea
            aria-label={t.changePh[lang]}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={4000}
            rows={3}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          <div className="flex gap-2">
            <Button size="sm" loading={saving} disabled={!text.trim()} onClick={save}>{t.saveEdit[lang]}</Button>
            <Button size="sm" variant="ghost" disabled={saving} onClick={() => { setEditing(false); setText(r.body); }}>{t.discard[lang]}</Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-foreground whitespace-pre-wrap">{r.body}</p>
          <p className="text-sm text-muted-foreground">
            {when(r.created_at, lang)}
            {r.edited_at ? ` · ${t.edited[lang]}` : ''}
            {r.status ? ` · ${CHANGE_STATUS[r.status][lang]}` : ''}
          </p>
          {mine && open && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setEditing(true)}>{t.edit[lang]}</Button>
              <Button size="sm" variant="outline" onClick={onCancel}>{t.cancelRequest[lang]}</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default ClientPortalPage;
