import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import PageLoading from '@/components/brand/PageLoading';
import { useLanguage } from '@/contexts/LanguageContext';
import { getAdminFolders, type FolderProject } from '@/services/data/supabaseData';

type Lang = 'en' | 'es';
type View = 'dev' | 'seller';

const t = {
  title: { en: 'Folders', es: 'Carpetas' },
  subtitle: { en: 'Every project grouped by developer or by salesperson. Whoever has pending items comes first.', es: 'Cada proyecto agrupado por desarrollador o por vendedor. Quien tiene pendientes va primero.' },
  byDev: { en: 'By developer', es: 'Por desarrollador' },
  bySeller: { en: 'By salesperson', es: 'Por vendedor' },
  noDev: { en: 'No developer yet', es: 'Sin desarrollador' },
  noSeller: { en: 'No salesperson', es: 'Sin vendedor' },
  empty: { en: 'There are no projects yet.', es: 'Aún no hay proyectos.' },
  failed: { en: 'Could not load the folders.', es: 'No se pudieron cargar las carpetas.' },
  month: { en: 'Month', es: 'Mes' },
  lastUpdate: { en: 'Last client update', es: 'Último aviso al cliente' },
  never: { en: 'No updates yet', es: 'Sin avisos todavía' },
  requests: { en: 'Open change requests', es: 'Pedidos de cambio abiertos' },
  charges: { en: 'Pending charges', es: 'Cobros pendientes' },
  credits: { en: 'Credits spent', es: 'Créditos gastados' },
  projects: { en: 'projects', es: 'proyectos' },
  pending: { en: 'pending', es: 'pendientes' },
};

const money = (n: number | string) => `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
const day = (iso: string, lang: Lang) => new Date(iso).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });
const pendingOf = (p: FolderProject) => p.open_requests + p.pending_charges;

interface Folder { key: string; name: string; projects: FolderProject[]; pending: number }

/** Una carpeta por persona (un proyecto con 2 desarrolladores está en las dos); los sin persona van a una carpeta aparte, al final. */
export const buildFolders = (projects: FolderProject[], view: View, empty: string): Folder[] => {
  const map = new Map<string, Folder>();
  const add = (key: string, name: string, p: FolderProject) => {
    const f = map.get(key) ?? { key, name, projects: [], pending: 0 };
    f.projects.push(p);
    map.set(key, f);
  };
  for (const p of projects) {
    const people = view === 'dev' ? p.developers : p.seller ? [p.seller] : [];
    if (people.length === 0) add('none', empty, p);
    people.forEach((x) => add(x.id, x.name || '—', p));
  }
  const folders = [...map.values()].map((f) => ({ ...f, projects: [...f.projects].sort((a, b) => pendingOf(b) - pendingOf(a) || a.name.localeCompare(b.name)), pending: f.projects.reduce((s, p) => s + pendingOf(p), 0) }));
  return folders.sort((a, b) => (a.key === 'none' ? 1 : 0) - (b.key === 'none' ? 1 : 0) || b.pending - a.pending || a.name.localeCompare(b.name));
};

const FoldersPage = () => {
  const { lang } = useLanguage();
  const [rows, setRows] = useState<FolderProject[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>('dev');

  useEffect(() => { getAdminFolders().then((r) => { setFailed(r === null); setRows(r ?? []); }); }, []);
  const folders = useMemo(() => buildFolders(rows ?? [], view, view === 'dev' ? t.noDev[lang] : t.noSeller[lang]), [rows, view, lang]);

  if (rows === null) return <PageLoading />;
  return (
    <div className="space-y-6 max-w-4xl mx-auto w-full pb-10">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t.title[lang]}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{t.subtitle[lang]}</p>
      </div>
      <div className="flex gap-2">
        <Button size="sm" variant={view === 'dev' ? 'default' : 'outline'} aria-pressed={view === 'dev'} onClick={() => setView('dev')}>{t.byDev[lang]}</Button>
        <Button size="sm" variant={view === 'seller' ? 'default' : 'outline'} aria-pressed={view === 'seller'} onClick={() => setView('seller')}>{t.bySeller[lang]}</Button>
      </div>
      {failed ? <p className="text-sm text-muted-foreground">{t.failed[lang]}</p>
        : folders.length === 0 ? <p className="text-sm text-muted-foreground">{t.empty[lang]}</p>
        : folders.map((f) => (
          <details key={f.key} open className="rounded-lg border border-border bg-card" data-testid="folder">
            <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 py-3">
              <span className="font-semibold text-foreground">{f.name}</span>
              <span className="text-xs text-muted-foreground">{f.projects.length} {t.projects[lang]}{f.pending > 0 && <> · <strong className="text-foreground">{f.pending} {t.pending[lang]}</strong></>}</span>
            </summary>
            <ul className="divide-y divide-border border-t border-border">
              {f.projects.map((p) => (
                <li key={p.group_id} className="px-4 py-3 space-y-1">
                  <p className="font-medium text-foreground">{p.name} <span className="text-xs font-normal text-muted-foreground">· {t.month[lang]} {p.plan_month}</span></p>
                  <p className="text-xs text-muted-foreground">{t.lastUpdate[lang]}: {p.last_update_at ? day(p.last_update_at, lang) : t.never[lang]}</p>
                  <p className="text-xs text-muted-foreground flex flex-wrap gap-x-4">
                    <span className={p.open_requests > 0 ? 'text-foreground font-semibold' : ''}>{t.requests[lang]}: {p.open_requests}</span>
                    <span className={p.pending_charges > 0 ? 'text-foreground font-semibold' : ''}>{t.charges[lang]}: {p.pending_charges}{p.pending_charges > 0 && ` (${money(p.pending_amount)})`}</span>
                    <span>{t.credits[lang]}: {(Number(p.credits_units) / 100).toFixed(2)}</span>
                  </p>
                </li>
              ))}
            </ul>
          </details>
        ))}
    </div>
  );
};

export default FoldersPage;
