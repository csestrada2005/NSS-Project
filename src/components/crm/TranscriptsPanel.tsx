import { useCallback, useEffect, useState } from 'react';
import { DatePicker } from '@/components/ui/DatePicker';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useCachedState } from '@/utils/dataCache';
import { Skeleton } from '@/components/ui/Skeleton';
import { useBusyKey } from '@/hooks/useBusyKey';
import { FilePicker } from '@/components/ui/FilePicker';
import {
  getTranscripts, createTranscript, updateTranscript, deleteTranscript, getTranscriptFileUrl, getGroupPeople,
  type Transcript, type GroupPerson,
} from '@/services/data/supabaseData';
import { transcriptMime, TRANSCRIPT_ACCEPT } from '@/utils/transcripts';

type Lang = 'en' | 'es';

const t = {
  title: { en: 'Call transcripts', es: 'Transcripts de llamadas' },
  empty: { en: 'No transcripts yet.', es: 'Aún no hay transcripts.' },
  add: { en: 'Add transcript', es: 'Agregar transcript' },
  name: { en: 'Call title', es: 'Título de la llamada' },
  date: { en: 'Call date', es: 'Fecha de la llamada' },
  text: { en: 'Paste the transcript here (optional if you attach a file)', es: 'Pega aquí el transcript (opcional si adjuntas un archivo)' },
  file: { en: 'Choose file', es: 'Elegir archivo' },
  noFile: { en: 'PDF, TXT, MD or VTT, up to 10 MB.', es: 'PDF, TXT, MD o VTT, hasta 10 MB.' },
  share: { en: 'Share with the client', es: 'Compartir con el cliente' },
  save: { en: 'Save', es: 'Guardar' },
  cancel: { en: 'Cancel', es: 'Cancelar' },
  edit: { en: 'Edit', es: 'Editar' },
  del: { en: 'Delete', es: 'Borrar' },
  show: { en: 'Read', es: 'Leer' },
  hide: { en: 'Hide', es: 'Ocultar' },
  openFile: { en: 'Open file', es: 'Abrir archivo' },
  saved: { en: 'Saved.', es: 'Guardado.' },
  you: { en: 'You', es: 'Tú' },
  team: { en: 'Team', es: 'Equipo' },
  sharedBadge: { en: 'shared with the client', es: 'compartido con el cliente' },
  needSomething: { en: 'Add the text or attach a file.', es: 'Agrega el texto o adjunta un archivo.' },
  badFile: { en: 'Only PDF, TXT, MD or VTT files, up to 10 MB.', es: 'Solo archivos PDF, TXT, MD o VTT de hasta 10 MB.' },
  loadFail: { en: 'Could not load the transcripts.', es: 'No se pudieron cargar los transcripts.' },
  error: { en: 'Something went wrong. Your text is still here.', es: 'Algo salió mal. Tu texto sigue aquí.' },
};

const today = () => new Date().toISOString().slice(0, 10);
const field = 'rounded-md border border-border bg-background px-3 py-1.5 text-sm';

/**
 * Transcripts de las videollamadas de un proyecto. Lo usan el equipo (Grupos y Mis proyectos) y el cliente (su panel).
 * El cliente no marca «compartir» (lo que sube ya lo ve él y el equipo); y no sabe quién del equipo subió cada uno.
 */
export const TranscriptsPanel = ({ groupId, userId, isAdmin, isClient, lang }: { groupId: string; userId: string; isAdmin: boolean; isClient: boolean; lang: Lang }) => {
  const [items, setItems] = useCachedState<Transcript[] | null>(`crm:transcripts:${groupId}`, null);
  const [failed, setFailed] = useState(false);
  const [people, setPeople] = useCachedState<GroupPerson[]>(`crm:tpeople:${groupId}`, []);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<Transcript | 'new' | null>(null);

  const load = useCallback(() => { getTranscripts(groupId).then((r) => (r === null ? setFailed(true) : setItems(r))); }, [groupId, setItems]);
  useEffect(() => { load(); if (!isClient) getGroupPeople(groupId).then(setPeople); }, [groupId, isClient, load, setPeople]);

  const who = (id: string) => (id === userId ? t.you[lang] : isClient ? t.team[lang] : people.find((p) => p.profile_id === id)?.full_name || people.find((p) => p.profile_id === id)?.email || '—');

  const { busy, run } = useBusyKey();
  const remove = async (tr: Transcript) => {
    if (!(await deleteTranscript(tr))) return void toast.error(t.error[lang]);
    load();
  };
  const openFile = async (path: string) => {
    const url = await getTranscriptFileUrl(path);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  };

  if (failed) return <p className="text-xs text-muted-foreground">{t.loadFail[lang]}</p>;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">{t.title[lang]}</h3>
        {editing === null && <Button size="sm" variant="outline" onClick={() => setEditing('new')}>{t.add[lang]}</Button>}
      </div>

      {editing !== null && (
        <TranscriptForm key={editing === 'new' ? 'new' : editing.id} groupId={groupId} userId={userId} isClient={isClient} lang={lang} existing={editing === 'new' ? null : editing}
          onDone={() => { setEditing(null); load(); }} onCancel={() => setEditing(null)} />
      )}

      {items === null && <Skeleton lines={2} />}
      {items && items.length === 0 && editing === null && <p className="text-xs text-muted-foreground">{t.empty[lang]}</p>}
      {(items ?? []).map((tr) => {
        const mine = tr.uploaded_by === userId;
        const expanded = open === tr.id;
        return (
          <div key={tr.id} className="rounded-lg border border-border bg-card px-3 py-2 space-y-1">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">{tr.title}</p>
                <p className="text-xs text-muted-foreground">{tr.call_date} · {who(tr.uploaded_by)}{!isClient && tr.shared_with_client ? ` · ${t.sharedBadge[lang]}` : ''}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {tr.body && <Button size="sm" variant="outline" onClick={() => setOpen(expanded ? null : tr.id)}>{expanded ? t.hide[lang] : t.show[lang]}</Button>}
                {tr.file_path && <Button size="sm" variant="outline" loading={busy === 'o' + tr.id} disabled={busy !== null} onClick={() => run('o' + tr.id, () => openFile(tr.file_path!))}>{t.openFile[lang]}{tr.file_name ? `: ${tr.file_name}` : ''}</Button>}
                {(mine || isAdmin) && <Button size="sm" variant="outline" onClick={() => setEditing(tr)}>{t.edit[lang]}</Button>}
                {(mine || isAdmin) && <Button size="sm" variant="outline" loading={busy === 'd' + tr.id} disabled={busy !== null} onClick={() => run('d' + tr.id, () => remove(tr))}>{t.del[lang]}</Button>}
              </div>
            </div>
            {expanded && tr.body && <p className="text-sm text-foreground whitespace-pre-wrap max-h-72 overflow-y-auto border-t border-border pt-2">{tr.body}</p>}
          </div>
        );
      })}
    </div>
  );
};

const TranscriptForm = ({ groupId, userId, isClient, lang, existing, onDone, onCancel }: { groupId: string; userId: string; isClient: boolean; lang: Lang; existing: Transcript | null; onDone: () => void; onCancel: () => void }) => {
  const [title, setTitle] = useState(existing?.title ?? '');
  const [date, setDate] = useState(existing?.call_date ?? today());
  const [body, setBody] = useState(existing?.body ?? '');
  const [shared, setShared] = useState(existing?.shared_with_client ?? false);
  const [file, setFile] = useState<{ file: File; mime: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const pick = (f: File | undefined) => {
    if (!f) return;
    const mime = transcriptMime(f);
    if (!mime) return void toast.error(t.badFile[lang]);
    setFile({ file: f, mime });
  };

  const save = async () => {
    const name = title.trim();
    const text = body.trim() || null;
    if (!name || saving) return;
    if (!text && !file && !existing?.file_path) return void toast.error(t.needSomething[lang]);
    setSaving(true);
    const fields = { title: name, call_date: date, body: text, shared };
    const ok = existing ? await updateTranscript(existing.id, fields) : await createTranscript(groupId, userId, fields, file);
    setSaving(false);
    if (!ok) return void toast.error(t.error[lang]);
    toast.success(t.saved[lang]);
    onDone();
  };

  return (
    <div className="rounded-lg border border-border bg-card p-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        <input aria-label={t.name[lang]} placeholder={t.name[lang]} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={`${field} flex-1 min-w-[10rem]`} />
        <DatePicker aria-label={t.date[lang]} lang={lang} value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <textarea aria-label={t.text[lang]} placeholder={t.text[lang]} value={body} onChange={(e) => setBody(e.target.value)} maxLength={200000} rows={6} className={`${field} w-full`} />
      {!existing && (
        <div className="flex flex-wrap items-center gap-2">
          <FilePicker label={t.file[lang]} accept={TRANSCRIPT_ACCEPT} chosen={file ? `${file.file.name} ✓` : undefined} hint={t.noFile[lang]} disabled={saving} onPick={(fs) => pick(fs[0])} />
        </div>
      )}
      {!isClient && (
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />{t.share[lang]}
        </label>
      )}
      <div className="flex gap-2">
        <Button size="sm" onClick={save} loading={saving} disabled={!title.trim()}>{t.save[lang]}</Button>
        <Button size="sm" variant="outline" onClick={onCancel}>{t.cancel[lang]}</Button>
      </div>
    </div>
  );
};
