import { useCallback, useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { platformService, type SiteIcon } from '../../services/PlatformService';
import { readAsBase64 } from '../studio/AssetsPanel';
import LoadingSquares from '../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { useBusy } from '@/utils/busyRegistry';

/**
 * UX2 (2026-12-07, opción A de Samuel): en un sitio importado, el ícono de la pestaña es el que trae su código.
 * Aquí se ve tal cual y «Cambiar ícono» lo pone en el sitio y actualiza todas las páginas (sin IA: no gasta créditos).
 */
const ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,image/vnd.microsoft.icon,.ico';

export function SiteIconPicker({ projectId }: { projectId: string }) {
  const { t } = useForgeLang();
  const [icon, setIcon] = useState<SiteIcon | null | undefined>(undefined);   // undefined = cargando
  const [src, setSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useBusy('upload', busy);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const i = await platformService.getSiteIcon(projectId).catch(() => null);
    setIcon(i);
    const url = i && 'path' in i && !i.missing ? await platformService.getSiteIconFile(projectId).catch(() => null)
      : i && 'url' in i ? i.url : i && 'data' in i ? i.data : null;
    setSrc((old) => { if (old?.startsWith('blob:')) URL.revokeObjectURL(old); return url; });
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setError(null); setDone(null);
    try {
      const type = file.type || (/\.ico$/i.test(file.name) ? 'image/x-icon' : '');
      const r = await platformService.setSiteIcon(projectId, { type, data: await readAsBase64(file) });
      setDone(r.pages);
      // UX2a-fix3: el estudio relee esas páginas y guarda una versión (así Deshacer/Restaurar no quitan el ícono sin avisar).
      window.dispatchEvent(new CustomEvent('wyrd:site-files-changed', { detail: { projectId, paths: r.paths ?? [], label: t('siteIcon.snapshot') } }));
      await load();
    } catch (e) {
      setError(t('favicon.failed', { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const label = icon === undefined ? '' : !icon ? t('siteIcon.none')
    : 'url' in icon ? t('siteIcon.external', { url: icon.url })
    : 'data' in icon ? t('siteIcon.inline')
    : icon.missing ? t('siteIcon.missing', { path: icon.path }) : t('siteIcon.fromSite', { path: icon.path });

  return (
    <div className="bg-card p-5 border border-border">
      <p className="text-sm font-semibold text-foreground mb-3">{t('favicon.title')}</p>
      <div className="flex items-center gap-3.5 flex-wrap">
        <div className="w-12 h-12 border border-border bg-muted flex items-center justify-center overflow-hidden shrink-0">
          {icon === undefined ? <LoadingSquares size={14} /> : src && <img src={src} alt="" className="max-w-full max-h-full object-contain" />}
        </div>
        <div className="flex-1 min-w-[12rem] text-xs text-muted-foreground space-y-1">
          <p className="text-foreground">{label}</p>
          <p>{t('siteIcon.hint')}</p>
        </div>
      </div>
      <input ref={inputRef} type="file" accept={ACCEPT} hidden onChange={(e) => void upload(e.target.files?.[0])} />
      <div className="flex items-center gap-3 mt-4 flex-wrap">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy || icon === undefined}
          className="inline-flex items-center gap-1.5 h-8 px-3 border border-border bg-secondary/40 hover:border-foreground/50 hover:bg-accent text-foreground text-xs font-medium transition-colors disabled:opacity-50"
        >
          {busy ? <LoadingSquares size={13} /> : <Upload size={13} />}
          {busy ? t('favicon.uploading') : t('favicon.change')}
        </button>
        {done !== null && !error && <p className="text-xs text-emerald-700 dark:text-[#4CC38A]">{done === 1 ? t('siteIcon.doneOne') : t('siteIcon.done', { pages: done })}</p>}
        {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
      </div>
    </div>
  );
}
