import { useEffect, useState } from 'react';
import { ArrowLeft, Download } from 'lucide-react';
import LoadingSquares from '../brand/LoadingSquares';
import { Button } from '@/components/ui/button';
import { downloadStaticSite, exportFiles, type ExportFiles } from '@/services/StaticExportService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { wyrdToast as toast } from '@/utils/wyrdToast';

const kb = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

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

/**
 * Panel «Código» de un sitio importado (WN7, opción B de Samuel): la lista de archivos que lleva la descarga (solo para ver) y CONEXIONES.md.
 * No edita: los cambios van por el chat o por «Reemplazar diseño».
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
  const total = data?.files.reduce((n, f) => n + f.size_bytes, 0) ?? 0;

  return (
    <div className="flex h-full w-full flex-col bg-background text-foreground" data-testid="static-code-panel">
      <div className="flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-2">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" onClick={onClose}><ArrowLeft size={14} /><span className="ml-1">{t('code.back')}</span></Button>
          <h2 className="text-sm font-semibold">{t('code.title')}</h2>
          {data && <span className="text-xs text-muted-foreground">{t('code.summary', { n: String(data.files.length), size: kb(total) })}</span>}
        </div>
        <DownloadSiteButton projectId={projectId} name={name} />
      </div>
      <p className="border-b border-border px-4 py-2 text-xs text-muted-foreground">{t('code.intro')}</p>
      {error ? <p className="m-auto max-w-md px-6 text-center text-sm" role="alert">{error}</p>
        : !data ? <div className="m-auto"><LoadingSquares size={16} /></div>
        : (
          <div className="flex min-h-0 flex-1">
            <ul className="w-72 shrink-0 overflow-auto border-r border-border py-2 font-mono text-xs" data-testid="static-code-files">
              {data.files.map((f) => (
                <li key={f.path} className="flex justify-between gap-2 px-4 py-0.5"><span className="truncate">{f.path}</span><span className="shrink-0 text-muted-foreground">{kb(f.size_bytes)}</span></li>
              ))}
            </ul>
            <pre className="min-w-0 flex-1 overflow-auto whitespace-pre-wrap p-4 font-mono text-xs" data-testid="static-code-connections">{data.connections}</pre>
          </div>
        )}
    </div>
  );
}
