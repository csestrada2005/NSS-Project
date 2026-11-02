import { useCachedState } from '@/utils/dataCache';
import { Select } from '@/components/ui/Select';
import PageLoading from '@/components/brand/PageLoading';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import {
  getContentItems, createContentItem, updateContentItem, deleteContentItem, getContentImageUrl,
  CONTENT_IMAGE_TYPES, CONTENT_MAX_IMAGES, CLIENT_FILE_MAX_BYTES,
  type ContentItem, type ContentKind,
} from '@/services/data/supabaseData';

type Lang = 'en' | 'es';
const KINDS: ContentKind[] = ['carrusel', 'plan', 'idea', 'publicado'];

const t = {
  title: { en: 'Content', es: 'Contenido' },
  subtitle: { en: 'Proposed carousels, plans, ideas and what is already published. Marketing and design share this space.', es: 'Carruseles propuestos, planes, ideas y lo ya publicado. Marketing y diseño comparten este espacio.' },
  all: { en: 'All', es: 'Todo' },
  carrusel: { en: 'Carousel', es: 'Carrusel' },
  plan: { en: 'Plan', es: 'Plan' },
  idea: { en: 'Idea', es: 'Idea' },
  publicado: { en: 'Published', es: 'Ya publicado' },
  kind: { en: 'Type', es: 'Tipo' },
  name: { en: 'Title', es: 'Título' },
  text: { en: 'Text', es: 'Texto' },
  link: { en: 'Link (https://…)', es: 'Enlace (https://…)' },
  metrics: { en: 'Metrics (free text)', es: 'Métricas (texto libre)' },
  images: { en: 'Images', es: 'Imágenes' },
  imagesHint: { en: 'Up to 10 images, 10 MB each.', es: 'Hasta 10 imágenes, 10 MB cada una.' },
  save: { en: 'Save', es: 'Guardar' },
  edit: { en: 'Edit', es: 'Editar' },
  cancel: { en: 'Cancel', es: 'Cancelar' },
  editing: { en: 'Editing (type and images stay as they are)', es: 'Editando (el tipo y las imágenes se quedan igual)' },
  saved: { en: 'Saved.', es: 'Guardado.' },
  del: { en: 'Delete', es: 'Borrar' },
  empty: { en: 'Nothing here yet.', es: 'Aún no hay nada aquí.' },
  loadFail: { en: 'Could not load the content.', es: 'No se pudo cargar el contenido.' },
  error: { en: 'Something went wrong. Your text is still here.', es: 'Algo salió mal. Tu texto sigue aquí.' },
  badImage: { en: 'Only images (PNG, JPG, WEBP, GIF) up to 10 MB, 10 per entry.', es: 'Solo imágenes (PNG, JPG, WEBP, GIF) de hasta 10 MB, máximo 10 por entrada.' },
  badLink: { en: 'The link must start with http:// or https://', es: 'El enlace debe empezar con http:// o https://' },
};

const when = (iso: string, lang: Lang) => new Date(iso).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });

const ContentPage = () => {
  const { lang } = useLanguage();
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const isDesigner = profile?.role === 'disenadora';
  const allowedKinds = isDesigner ? (['idea'] as ContentKind[]) : KINDS;   // la diseñadora sólo crea ideas (lo exige también la base)
  const [items, setItems] = useCachedState<ContentItem[] | null>('content:items', null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<'all' | ContentKind>('all');
  const [kind, setKind] = useState<ContentKind>(allowedKinds[0]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [link, setLink] = useState('');
  const [metrics, setMetrics] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const rows = await getContentItems();
    if (rows === null) setFailed(true); else setItems(rows);
  }, []);
  useEffect(() => { load(); }, [load]);

  const pick = (list: FileList | null) => {
    const chosen = Array.from(list ?? []);
    if (fileInput.current) fileInput.current.value = '';
    if (chosen.length > CONTENT_MAX_IMAGES || chosen.some((f) => !CONTENT_IMAGE_TYPES.includes(f.type) || f.size > CLIENT_FILE_MAX_BYTES)) return void toast.error(t.badImage[lang]);
    setFiles(chosen);
  };

  const startEdit = (i: ContentItem) => {
    setEditingId(i.id); setKind(i.kind); setTitle(i.title); setBody(i.body ?? ''); setLink(i.link ?? ''); setMetrics(i.metrics ?? ''); setFiles([]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const reset = () => { setEditingId(null); setTitle(''); setBody(''); setLink(''); setMetrics(''); setFiles([]); setKind(allowedKinds[0]); };

  const save = async () => {
    const name = title.trim();
    const url = link.trim();
    if (!name || !user || saving) return;
    if (url && !/^https?:\/\//i.test(url)) return void toast.error(t.badLink[lang]);
    setSaving(true);
    const fields = { title: name, body: body.trim() || null, link: url || null, metrics: kind === 'publicado' ? metrics.trim() || null : null };
    const ok = editingId ? await updateContentItem(editingId, fields) : await createContentItem(user.id, { kind, ...fields }, files);
    setSaving(false);
    if (!ok) return void toast.error(t.error[lang]);
    toast.success(t.saved[lang]);
    reset();
    load();
  };

  const remove = async (item: ContentItem) => {
    if (!(await deleteContentItem(item))) return void toast.error(t.error[lang]);
    setItems((prev) => (prev ?? []).filter((x) => x.id !== item.id));
  };

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!items || !user) return <PageLoading />;

  const visible = items.filter((i) => filter === 'all' || i.kind === filter);
  const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm';

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.subtitle[lang]}</p>
      </div>

      <div className="rounded-lg border border-border bg-card p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          <Select aria-label={t.kind[lang]} disabled={!!editingId} value={kind} onChange={(e) => setKind(e.target.value as ContentKind)} className="rounded-md border border-border bg-background px-2 py-1.5 text-sm">
            {allowedKinds.map((k) => <option key={k} value={k}>{t[k][lang]}</option>)}
          </Select>
          <input aria-label={t.name[lang]} placeholder={t.name[lang]} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className="flex-1 min-w-[12rem] rounded-md border border-border bg-background px-3 py-1.5 text-sm" />
        </div>
        <textarea aria-label={t.text[lang]} placeholder={t.text[lang]} value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} rows={3} className={field} />
        <input aria-label={t.link[lang]} placeholder={t.link[lang]} value={link} onChange={(e) => setLink(e.target.value)} className={field} />
        {kind === 'publicado' && <textarea aria-label={t.metrics[lang]} placeholder={t.metrics[lang]} value={metrics} onChange={(e) => setMetrics(e.target.value)} maxLength={2000} rows={2} className={field} />}
        {editingId && <p className="text-xs text-muted-foreground">{t.editing[lang]}</p>}
        {!editingId && <div className="flex flex-wrap items-center gap-2">
          <input ref={fileInput} type="file" multiple accept={CONTENT_IMAGE_TYPES.join(',')} aria-label={t.images[lang]} className="text-xs" onChange={(e) => pick(e.target.files)} />
          <span className="text-xs text-muted-foreground">{files.length ? `${files.length} ✓` : t.imagesHint[lang]}</span>
        </div>}
        <div className="flex gap-2">
          <Button size="sm" onClick={save} disabled={saving || !title.trim()}>{t.save[lang]}</Button>
          {editingId && <Button size="sm" variant="outline" onClick={reset}>{t.cancel[lang]}</Button>}
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-border">
        {(['all', ...KINDS] as const).map((k) => (
          <button key={k} onClick={() => setFilter(k)} className={`px-3 py-2 text-sm font-medium -mb-px border-b-2 transition-colors ${filter === k ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{t[k][lang]}</button>
        ))}
      </div>

      {visible.length === 0 && <p className="text-sm text-muted-foreground py-6 text-center">{t.empty[lang]}</p>}
      <div className="space-y-3">
        {visible.map((i) => (
          <article key={i.id} className="rounded-lg border border-border bg-card p-4 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium text-foreground">{i.title}</p>
                <p className="text-xs text-muted-foreground">{t[i.kind][lang]} · {when(i.created_at, lang)}</p>
              </div>
              {(isAdmin || i.created_by === user.id) && <div className="flex gap-2 shrink-0"><Button size="sm" variant="outline" onClick={() => startEdit(i)}>{t.edit[lang]}</Button><Button size="sm" variant="outline" onClick={() => remove(i)}>{t.del[lang]}</Button></div>}
            </div>
            {i.body && <p className="text-sm text-foreground whitespace-pre-wrap">{i.body}</p>}
            {i.link && <a href={i.link} target="_blank" rel="noopener noreferrer" className="text-sm text-primary hover:underline break-all">{i.link}</a>}
            {i.metrics && <p className="text-xs text-muted-foreground whitespace-pre-wrap">{i.metrics}</p>}
            {i.images.length > 0 && <div className="flex flex-wrap gap-2">{i.images.map((p) => <Thumb key={p} path={p} />)}</div>}
          </article>
        ))}
      </div>
    </div>
  );
};

const Thumb = ({ path }: { path: string }) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { getContentImageUrl(path).then(setUrl); }, [path]);
  if (!url) return <div className="h-24 w-24 rounded-md bg-muted" />;
  return <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt="" className="h-24 w-24 rounded-md object-cover border border-border" /></a>;
};

export default ContentPage;
