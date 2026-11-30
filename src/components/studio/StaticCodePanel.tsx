import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Download, FileCode2, FileText, Folder, Image as ImageIcon, Plug, X } from 'lucide-react';
import LoadingSquares from '../brand/LoadingSquares';
import { Button } from '@/components/ui/button';
import { downloadStaticSite, exportFiles, type ExportFiles } from '@/services/StaticExportService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { wyrdToast as toast } from '@/utils/wyrdToast';

const kb = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const IMG = /\.(png|jpe?g|webp|gif|avif|svg|ico)$/i;
const CODE = /\.(html?|css|m?js|json|xml|webmanifest)$/i;
const iconFor = (p: string) => (IMG.test(p) ? ImageIcon : CODE.test(p) ? FileCode2 : FileText);

/** «Descargar sitio actual» (WN7): el mismo botón en el panel Código y en Ajustes → Diseño. */
export function DownloadSiteButton({ projectId, name = '' }: { projectId: string; name?: string }) {
  const { t } = useForgeLang();
  const [working, setWorking] = useState(false);
  const run = async () => {
    setWorking(true);
    try { await downloadStaticSite(projectId, name); } catch (e) { toast.error(e instanceof Error && e.message ? e.message : t('code.exportFailed')); } finally { setWorking(false); }
  };
  return (
    <Button onClick={() => void run()} disabled={working} data-testid="download-site">
      {working ? <LoadingSquares size={14} /> : <Download size={14} />}
      <span className="ml-1.5">{working ? t('code.exporting') : t('code.downloadSite')}</span>
    </Button>
  );
}

/** `código` dentro de una línea de CONEXIONES.md → <code>. */
function inline(s: string): ReactNode[] {
  return s.split(/(`[^`]+`)/g).map((p, i) => (p.length > 1 && p.startsWith('`') && p.endsWith('`')
    ? <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.8em] text-foreground">{p.slice(1, -1)}</code>
    : p));
}

/** CONEXIONES.md lo escribe el servidor con forma fija (##, ###, «- », párrafos): basta con esto, sin librería de markdown. */
function Connections({ md }: { md: string }) {
  return (
    <div className="space-y-1.5 text-sm text-foreground" data-testid="static-code-connections">
      {md.split('\n').map((line, i) => {
        if (!line.trim() || line.startsWith('# ')) return null;
        if (line.startsWith('## ')) return <h4 key={i} className="!mt-5 border-b border-border pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground first:!mt-0">{line.slice(3)}</h4>;
        if (line.startsWith('### ')) return <p key={i} className="!mt-3 font-semibold">{inline(line.slice(4))}</p>;
        if (line.startsWith('- ')) return <p key={i} className="flex gap-2 pl-1"><span className="text-muted-foreground" aria-hidden>•</span><span>{inline(line.slice(2))}</span></p>;
        return <p key={i} className="text-muted-foreground">{inline(line)}</p>;
      })}
    </div>
  );
}

function Card({ icon, title, aside, children, testId }: { icon: ReactNode; title: string; aside?: string; children: ReactNode; testId?: string }) {
  return (
    <section className="flex min-h-0 flex-col rounded-lg border border-border bg-background/50" data-testid={testId}>
      <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">{icon}{title}</h3>
        {aside && <span className="text-xs text-muted-foreground">{aside}</span>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 custom-scrollbar">{children}</div>
    </section>
  );
}

/**
 * Panel «Código» de un sitio importado (WN7, opción B de Samuel): la lista de archivos que lleva la descarga (solo para ver) y CONEXIONES.md.
 * No edita: los cambios van por el chat o por «Reemplazar diseño». Mismo marco que Ajustes.
 */
export function StaticCodePanel({ projectId, name, onClose }: { projectId: string; name: string; onClose: () => void }) {
  const { t } = useForgeLang();
  const [data, setData] = useState<ExportFiles | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    exportFiles(projectId).then((d) => { if (live) setData(d); }, (e) => { if (live) setError(e instanceof Error && e.message ? e.message : t('code.exportFailed')); });
    return () => { live = false; };
  }, [projectId, t]);

  // Por carpeta, la raíz primero.
  const groups = useMemo(() => {
    const m = new Map<string, ExportFiles['files']>();
    for (const f of data?.files ?? []) {
      const at = f.path.lastIndexOf('/');
      const dir = at < 0 ? '' : f.path.slice(0, at);
      m.set(dir, [...(m.get(dir) ?? []), f]);
    }
    return [...m.entries()].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)));
  }, [data]);
  const total = data?.files.reduce((n, f) => n + f.size_bytes, 0) ?? 0;

  return (
    <div className="nebu-modal flex h-full w-full flex-col bg-card p-6" data-testid="static-code-panel">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-foreground">{t('code.title')}</h2>
          {data && <p className="text-xs text-muted-foreground">{t('code.summary', { n: String(data.files.length), size: kb(total) })}</p>}
        </div>
        <div className="flex items-center gap-3">
          <DownloadSiteButton projectId={projectId} name={name} />
          <button onClick={onClose} className="text-muted-foreground transition-colors hover:text-foreground" aria-label={t('code.back')} title={t('code.back')}>
            <X size={20} />
          </button>
        </div>
      </div>
      <p className="mb-6 max-w-3xl text-sm text-muted-foreground">{t('code.intro')}</p>

      {error ? <p className="m-auto max-w-md text-center text-sm text-foreground" role="alert">{error}</p>
        : !data ? <div className="m-auto flex items-center gap-2 text-sm text-muted-foreground" role="status"><LoadingSquares size={14} />{t('common.loading')}</div>
        : (
          <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[minmax(240px,340px)_1fr]">
            <Card icon={<Folder size={16} />} title={t('code.files')} aside={String(data.files.length)} testId="static-code-files">
              <div className="space-y-4">
                {groups.map(([dir, files]) => (
                  <div key={dir || '/'}>
                    <p className="mb-1 font-mono text-[11px] uppercase tracking-wide text-muted-foreground">{dir ? `${dir}/` : t('code.root')}</p>
                    <ul className="space-y-0.5">
                      {files.map((f) => {
                        const Icon = iconFor(f.path);
                        return (
                          <li key={f.path} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-accent/50">
                            <Icon size={14} className="shrink-0 text-muted-foreground" aria-hidden />
                            <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground" title={f.path}>{dir ? f.path.slice(dir.length + 1) : f.path}</span>
                            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{kb(f.size_bytes)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </Card>
            <Card icon={<Plug size={16} />} title={t('code.connections')} aside="CONEXIONES.md">
              <Connections md={data.connections} />
            </Card>
          </div>
        )}
    </div>
  );
}
