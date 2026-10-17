import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { platformService, type ProjectAsset } from '../../services/PlatformService';
import LoadingSquares from '../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { useBusy } from '@/utils/busyRegistry';
import { readAsBase64 } from './AssetsPanel';

/**
 * El botón "Subir" de Archivos (bloque 1, 2026-10-05), suelto para usarlo
 * también donde se elige una imagen (logo en Datos del negocio, K3): sube al
 * mismo almacén, con la misma conversión a WebP, y aparece en Archivos.
 */
export const ASSET_ACCEPT = 'image/jpeg,image/png,image/webp,image/svg+xml,application/pdf';

export function AssetUploadButton({
  projectId, accept = ASSET_ACCEPT, multiple = true, label, onStart, onUploaded, onError,
}: {
  projectId?: string | null;
  accept?: string;
  multiple?: boolean;
  label?: string;
  onStart?: () => void;
  onUploaded: (asset: ProjectAsset) => void;
  onError: (message: string) => void;
}) {
  const { t } = useForgeLang();
  const [uploading, setUploading] = useState(false);
  useBusy('upload', uploading);
  const inputRef = useRef<HTMLInputElement>(null);

  const upload = async (files: FileList | null) => {
    if (!projectId || !files || files.length === 0) return;
    setUploading(true);
    onStart?.();
    try {
      for (const file of Array.from(files)) {
        const data = await readAsBase64(file);
        onUploaded(await platformService.uploadAsset(projectId, { name: file.name, type: file.type, data }));
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <>
      <input ref={inputRef} type="file" accept={accept} multiple={multiple} hidden onChange={(e) => upload(e.target.files)} />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={!projectId || uploading}
        className="flex items-center gap-1.5 px-3 py-1.5 bg-primary hover:bg-primary/90 text-white text-xs rounded disabled:opacity-50"
      >
        {uploading ? <LoadingSquares size={13} /> : <Upload size={13} />}
        {uploading ? t('assets.uploading') : label ?? t('assets.upload')}
      </button>
    </>
  );
}
