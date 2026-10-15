import { useRef, useState } from 'react';
import { X, ImagePlus } from 'lucide-react';
import { platformService } from '@/services/PlatformService';
import { readAsBase64 } from './AssetsPanel';
import { PHOTO_ROLES, heroWarning, type ClientUpload, type PhotoRole } from '@/utils/clientPhotos.js';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';

/**
 * "¿Tienes fotos relevantes?" en la pantalla de elección (2026-10-15, diseño de
 * Samuel). Por foto: chips de papel (selección múltiple) + nota libre; varias
 * fotos a la vez con la barra de selección. La subida no bloquea la elección:
 * el contador viaja al padre, que hace esperar a la generación.
 */
export function ClientPhotosPanel({
  projectId,
  uploads,
  onUploadsChange,
  onProgress,
  screenshotHints,
}: {
  projectId: string;
  uploads: ClientUpload[];
  onUploadsChange: (next: ClientUpload[]) => void;
  onProgress: (p: { done: number; total: number }) => void;
  /** Fotos sin chip que la lectura cree capturas de pantalla (sólo sugerencia). */
  screenshotHints: Set<string>;
}) {
  const { t } = useForgeLang();
  const inputRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  // La lista más reciente: varias subidas seguidas no se pisan.
  const latest = useRef(uploads);
  latest.current = uploads;
  const commit = (next: ClientUpload[]) => { latest.current = next; onUploadsChange(next); };

  const upload = async (files: FileList | null) => {
    const list = Array.from(files ?? []).filter((f) => f.type.startsWith('image/'));
    if (list.length === 0) return;
    setError(null);
    let done = 0;
    onProgress({ done, total: list.length });
    for (const file of list) {
      try {
        const data = await readAsBase64(file);
        const asset = await platformService.uploadAsset(projectId, { name: file.name, type: file.type, data });
        commit([...latest.current, {
          assetId: asset.id, url: asset.public_url, name: asset.original_name,
          width: asset.width, height: asset.height, roles: [], note: '',
        }]);
      } catch (e) {
        setError(t('photos.uploadFailed', { name: file.name }));
        console.warn('[Fotos] no se pudo subir', file.name, e);
      }
      done++;
      onProgress({ done, total: list.length });
    }
    if (inputRef.current) inputRef.current.value = '';
  };

  const patch = (ids: string[], fn: (u: ClientUpload) => ClientUpload) =>
    commit(latest.current.map((u) => (ids.includes(u.assetId) ? fn(u) : u)));
  const toggleRole = (ids: string[], role: PhotoRole) => {
    const allHave = ids.every((id) => latest.current.find((u) => u.assetId === id)?.roles.includes(role));
    patch(ids, (u) => ({ ...u, roles: allHave ? u.roles.filter((r) => r !== role) : [...new Set([...u.roles, role])] }));
  };
  const chip = (active: boolean) =>
    `px-2 py-0.5 rounded-full text-[11px] border transition-colors ${active ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`;

  return (
    <div className="rounded-xl border border-border bg-card p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-foreground">{t('photos.title')}</div>
          <div className="text-xs text-muted-foreground">{t('photos.hint')}</div>
        </div>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs text-foreground hover:border-primary"
        >
          <ImagePlus size={14} /> {t('photos.add')}
        </button>
        <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={(e) => void upload(e.target.files)} />
      </div>
      {error && <div className="text-xs text-destructive">{error}</div>}

      {selected.size > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-md bg-muted/50 px-2 py-1.5">
          <span className="text-[11px] text-muted-foreground mr-1">{t('photos.applyTo', { count: selected.size })}</span>
          {PHOTO_ROLES.map((r) => (
            <button key={r} type="button" className={chip(false)} onClick={() => toggleRole([...selected], r)}>
              {t(`photos.role.${r}` as ForgeKey)}
            </button>
          ))}
        </div>
      )}

      {uploads.length > 0 && (
        <div className="flex flex-col gap-2">
          {uploads.map((u) => {
            const warn = u.roles.includes('hero') ? heroWarning(u) : null;
            return (
              <div key={u.assetId} className="flex gap-3 items-start">
                <label className="relative shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    className="absolute left-1 top-1 z-10"
                    checked={selected.has(u.assetId)}
                    onChange={() => setSelected((s) => { const n = new Set(s); if (n.has(u.assetId)) n.delete(u.assetId); else n.add(u.assetId); return n; })}
                    aria-label={u.name}
                  />
                  <img src={u.url} alt={u.name} className="h-16 w-16 rounded-md object-cover border border-border" />
                </label>
                <div className="min-w-0 flex-1 flex flex-col gap-1.5">
                  <div className="flex flex-wrap gap-1">
                    {PHOTO_ROLES.map((r) => (
                      <button key={r} type="button" className={chip(u.roles.includes(r))} onClick={() => toggleRole([u.assetId], r)}>
                        {t(`photos.role.${r}` as ForgeKey)}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={u.note}
                    maxLength={300}
                    placeholder={t('photos.notePlaceholder')}
                    onChange={(e) => patch([u.assetId], (x) => ({ ...x, note: e.target.value }))}
                    className="w-full rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                  {warn && <div className="text-[11px] text-amber-500">{t(`photos.hero.${warn}` as ForgeKey)}</div>}
                  {!u.roles.includes('screenshot') && screenshotHints.has(u.assetId) && (
                    <div className="text-[11px] text-muted-foreground">{t('photos.looksLikeScreenshot')}</div>
                  )}
                  {u.reading && u.roles.length === 0 && !u.note && (
                    <div className="text-[11px] text-muted-foreground italic">{u.reading}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => commit(latest.current.filter((x) => x.assetId !== u.assetId))}
                  aria-label={t('common.close')}
                  className="p-1 text-muted-foreground hover:text-foreground"
                >
                  <X size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
