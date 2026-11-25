import { useForgeLang } from '@/i18n/forge/useForgeLang';

// W1b: la vista pública compilaba un proyecto generado (camino retirado). Lo publicado en Vercel o en un dominio sigue funcionando.
export function PublicPreviewPage() {
  const { t } = useForgeLang();
  return (
    <div className="flex h-screen items-center justify-center bg-gray-950 p-4 text-white" data-testid="preview-unavailable">
      <p className="text-center text-gray-300">{t('preview.unavailable')}</p>
    </div>
  );
}
