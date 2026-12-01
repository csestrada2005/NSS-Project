import { useCachedState } from '@/utils/dataCache';
import PageLoading from '@/components/brand/PageLoading';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/Skeleton';
import { FilePicker } from '@/components/ui/FilePicker';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { platformService } from '@/services/PlatformService';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import {
  getMyGroups, getProjectUpdates, getClientPreview, getChangeRequests, addChangeRequest, updateChangeRequest, deleteChangeRequest, addClientLink, uploadClientFile,
  CLIENT_FILE_MAX_BYTES, CLIENT_FILE_TYPES, CHANGE_STATUS,
  type CrmGroup, type ProjectUpdate, type ChangeRequest,
} from '@/services/data/supabaseData';
import { ClientFilesList } from '@/components/crm/ClientFilesList';
import { TranscriptsPanel } from '@/components/crm/TranscriptsPanel';
import { PlanPanel } from '@/components/crm/PlanPanel';
import { GoogleProjectCard, reportGoogleReturn } from '@/components/crm/GoogleProject';

type Lang = 'en' | 'es';

const t = {
  title: { en: 'My project', es: 'Mi proyecto' },
  empty: { en: 'You have no projects yet. When your project starts, it will appear here.', es: 'Aún no tienes proyectos. Cuando tu proyecto arranque, aparecerá aquí.' },
  loadFail: { en: 'Could not load your projects.', es: 'No se pudieron cargar tus proyectos.' },
  progress: { en: 'Progress', es: 'Avances' },
  noUpdates: { en: 'No updates yet.', es: 'Aún no hay avances.' },
  version: { en: 'Latest version', es: 'Última versión' },
  noVersion: { en: 'There is no version to review yet. You will see it here when the team publishes it.', es: 'Aún no hay versión para revisar. La verás aquí cuando el equipo la publique.' },
  openSite: { en: 'Open site', es: 'Abrir sitio' },
  siteNote: { en: 'This opens the site in a new tab, as a visitor would see it. It is a frozen copy: new changes appear only when the team publishes again. Anything saved in the browser (like the cart) empties when you reload.', es: 'Se abre el sitio en una pestaña nueva, tal como lo vería un visitante. Es una copia congelada: los cambios nuevos aparecen solo cuando el equipo publique otra vez. Lo que se guarda en el navegador (como el carrito) se vacía al recargar.' },
  siteUnavailable: { en: 'The site address is not available right now. Ask the team.', es: 'La dirección del sitio no está disponible por ahora. Pregunta al equipo.' },
  published: { en: 'Published', es: 'Publicada' },
  viewOnly: { en: 'View only: you can click around, but nothing here can be edited.', es: 'Solo para ver: puedes navegar, pero nada aquí se puede editar.' },
  testData: { en: 'Note: this is a test version. Anything you type or send here (forms, sign-ups) is test data and is not a real request.', es: 'Aviso: esta es una versión de prueba. Lo que escribas o envíes aquí (formularios, registros) son datos de prueba y no cuentan como una solicitud real.' },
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
  files: { en: 'Files', es: 'Archivos' },
  noFiles: { en: 'No files yet.', es: 'Aún no hay archivos.' },
  upload: { en: 'Choose file', es: 'Elegir archivo' },
  uploading: { en: 'Uploading', es: 'Subiendo' },
  uploaded: { en: 'File uploaded.', es: 'Archivo subido.' },
  uploadHint: { en: 'PDF, images or text, up to 10 MB.', es: 'PDF, imágenes o texto, hasta 10 MB.' },
  linkName: { en: 'Link name', es: 'Nombre del enlace' },
  linkUrl: { en: 'https://…', es: 'https://…' },
  addLink: { en: 'Add link', es: 'Agregar enlace' },
  badFile: { en: 'That file type or size is not allowed.', es: 'Ese tipo o tamaño de archivo no está permitido.' },
  badLink: { en: 'The link must start with http:// or https://', es: 'El enlace debe empezar con http:// o https://' },
  error: { en: 'Something went wrong. Your text is still here.', es: 'Algo salió mal. Tu texto sigue aquí.' },
};

const when = (iso: string, lang: Lang) => new Date(iso).toLocaleString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const ClientPortalPage = () => {
  const { lang } = useLanguage();
  const [projects, setProjects] = useCachedState<CrmGroup[] | null>('portal:projects', null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    reportGoogleReturn(lang);
    getMyGroups().then((rows) => (rows === null ? setFailed(true) : setProjects(rows.filter((g) => g.kind === 'project'))));
  }, []);

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!projects) return <PageLoading />;

  return (
    <div className="space-y-8 max-w-4xl">
      <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
      {projects.length === 0 && <p className="text-sm text-muted-foreground py-8 text-center">{t.empty[lang]}</p>}
      {projects.map((g) => <Project key={g.id} group={g} lang={lang} />)}
    </div>
  );
};

const Project = ({ group, lang }: { group: CrmGroup; lang: Lang }) => {
  const { user } = useAuth();
  const [updates, setUpdates] = useCachedState<ProjectUpdate[] | null>(`portal:upd:${group.id}`, null);
  const [preview, setPreview] = useCachedState<{ html: string; published_at: string; site_token?: string | null } | null | undefined>(`portal:prev:${group.id}`, undefined);
  const [requests, setRequests] = useCachedState<ChangeRequest[] | null>(`portal:req:${group.id}`, null);
  const [request, setRequest] = useState('');
  const [sending, setSending] = useState(false);
  const [linkName, setLinkName] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [filesKey, setFilesKey] = useState(0);
  const [previewHost, setPreviewHost] = useState<string | null>(null);   // CL-1: el servidor dice en qué host se abre la copia
  const [uploading, setUploading] = useState(false);

  const loadRequests = useCallback(() => { getChangeRequests(group.id).then((r) => r && setRequests(r)); }, [group.id]);
  useEffect(() => {
    getProjectUpdates(group.id).then((u) => u && setUpdates(u));
    getClientPreview(group.id).then(setPreview);
    void platformService.staticClientConfig().then((c) => setPreviewHost(c.previewHost));
    loadRequests();
  }, [group.id, loadRequests]);

  const saveRequest = async (id: string, body: string) => {
    const ok = await updateChangeRequest(id, body.trim());
    if (!ok) { toast.error(t.reqLocked[lang]); loadRequests(); return false; }
    toast.success(t.reqSaved[lang]);
    loadRequests();
    return true;
  };

  const cancelRequest = async (r: ChangeRequest) => {
    if (!(await wyrdConfirm({ message: t.reqConfirm[lang], confirmLabel: t.cancelRequest[lang], cancelLabel: t.keep[lang], danger: true }))) return;
    if (!(await deleteChangeRequest(r.id))) { toast.error(t.reqLocked[lang]); loadRequests(); return; }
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

  const pickFile = async (file: File | undefined) => {
    if (!file || !user || uploading) return;
    if (!CLIENT_FILE_TYPES.includes(file.type) || file.size > CLIENT_FILE_MAX_BYTES) return void toast.error(t.badFile[lang]);
    setUploading(true);
    const ok = await uploadClientFile(group.id, user.id, file);
    setUploading(false);
    if (!ok) return void toast.error(t.error[lang]);
    toast.success(t.uploaded[lang]);
    setFilesKey((k) => k + 1);
  };

  const addLink = async () => {
    const name = linkName.trim();
    const url = linkUrl.trim();
    if (!name || !user) return;
    if (!/^https?:\/\//i.test(url)) return void toast.error(t.badLink[lang]);
    if (!(await addClientLink(group.id, user.id, name, url))) return void toast.error(t.error[lang]);
    setLinkName(''); setLinkUrl('');
    setFilesKey((k) => k + 1);
  };

  return (
    <section className="rounded-lg border border-border bg-card p-4 space-y-6">
      <h2 className="text-lg font-semibold text-foreground">{group.name}</h2>

      <GoogleProjectCard groupId={group.id} lang={lang} />
      <PlanPanel groupId={group.id} lang={lang} />

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground">{t.progress[lang]}</h3>
        {updates === null && <Skeleton lines={2} />}
        {updates && updates.length === 0 && <p className="text-xs text-muted-foreground">{t.noUpdates[lang]}</p>}
        {updates?.map((u) => (
          <div key={u.id} className="border-t border-border pt-2">
            <p className="text-sm text-foreground whitespace-pre-wrap">{u.body}</p>
            <p className="text-xs text-muted-foreground">{when(u.created_at, lang)}</p>
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground">{t.version[lang]}</h3>
        {preview === undefined ? <Skeleton lines={2} /> : preview === null ? (
          <p className="text-xs text-muted-foreground">{t.noVersion[lang]}</p>
        ) : (
          <>
            {preview.site_token ? (
              <>
                <p className="text-xs text-muted-foreground">{t.published[lang]}: {when(preview.published_at, lang)}</p>
                <p className="text-xs text-amber-500">{t.testData[lang]} {t.siteNote[lang]}</p>
                {previewHost ? (
                  <a href={`https://${preview.site_token}.${previewHost}/`} target="_blank" rel="noopener noreferrer" className="inline-block rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">{t.openSite[lang]}</a>
                ) : <p className="text-xs text-muted-foreground">{t.siteUnavailable[lang]}</p>}
              </>
            ) : (
              <>
                <p className="text-xs text-muted-foreground">{t.published[lang]}: {when(preview.published_at, lang)} · {t.viewOnly[lang]}</p>
                {/* Sin allow-same-origin: la página publicada no puede tocar la sesión ni los datos del cliente. */}
                <p className="text-xs text-amber-500">{t.testData[lang]}</p>
                <iframe title={group.name} srcDoc={preview.html} sandbox="allow-scripts allow-modals" className="w-full h-[70vh] rounded-md border border-border bg-white" />
              </>
            )}
          </>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground">{t.change[lang]}</h3>
        <textarea aria-label={t.changePh[lang]} value={request} onChange={(e) => setRequest(e.target.value)} maxLength={4000} rows={3} placeholder={t.changePh[lang]} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm" />
        <Button size="sm" onClick={sendRequest} loading={sending} disabled={!request.trim()}>{t.send[lang]}</Button>
        {requests === null && <Skeleton lines={2} />}
        {requests && requests.length === 0 && <p className="text-xs text-muted-foreground">{t.noChanges[lang]}</p>}
        {requests?.map((r) => (
          <RequestRow key={r.id} r={r} lang={lang} mine={r.author_id === user?.id} open={!(updates ?? []).some((u) => u.created_at > r.created_at)} onSave={saveRequest} onCancel={() => cancelRequest(r)} />
        ))}
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground">{t.files[lang]}</h3>
        <ClientFilesList groupId={group.id} reloadKey={filesKey} empty={t.noFiles[lang]} />
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <FilePicker label={t.upload[lang]} busyLabel={t.uploading[lang]} hint={t.uploadHint[lang]} accept={CLIENT_FILE_TYPES.join(',')} busy={uploading} onPick={(fs) => pickFile(fs[0])} />
        </div>
        <div className="flex flex-wrap gap-2">
          <input value={linkName} onChange={(e) => setLinkName(e.target.value)} placeholder={t.linkName[lang]} aria-label={t.linkName[lang]} className="rounded-md border border-border bg-background px-2 py-1 text-sm" />
          <input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder={t.linkUrl[lang]} aria-label={t.linkUrl[lang]} className="flex-1 min-w-[12rem] rounded-md border border-border bg-background px-2 py-1 text-sm" />
          <Button size="sm" variant="outline" onClick={addLink} disabled={!linkName.trim() || !linkUrl.trim()}>{t.addLink[lang]}</Button>
        </div>
      </div>
      {user && <TranscriptsPanel groupId={group.id} userId={user.id} isAdmin={false} isClient lang={lang} />}
    </section>
  );
};

/** Una petición de cambio: el cliente la corrige o la cancela mientras el equipo no haya publicado un avance después. */
const RequestRow = ({ r, lang, mine, open, onSave, onCancel }: { r: ChangeRequest; lang: Lang; mine: boolean; open: boolean; onSave: (id: string, body: string) => Promise<boolean>; onCancel: () => void }) => {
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
    <div className="border-t border-border pt-2 space-y-1">
      {editing ? (
        <>
          <textarea aria-label={t.changePh[lang]} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} rows={3} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm" />
          <div className="flex gap-2">
            <Button size="sm" loading={saving} disabled={!text.trim()} onClick={save}>{t.saveEdit[lang]}</Button>
            <Button size="sm" variant="ghost" disabled={saving} onClick={() => { setEditing(false); setText(r.body); }}>{t.discard[lang]}</Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-foreground whitespace-pre-wrap">{r.body}</p>
          <p className="text-xs text-muted-foreground">{when(r.created_at, lang)}{r.edited_at ? ` · ${t.edited[lang]}` : ''}{r.status ? ` · ${CHANGE_STATUS[r.status][lang]}` : ''}</p>
          {mine && open && (
            <div className="flex gap-2">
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
