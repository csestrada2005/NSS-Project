import { Link } from 'react-router-dom';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

/** W1b: un proyecto generado (camino retirado) ya no se abre; sigue en la base. */
export default function ArchivedProject() {
  const { t } = useForgeLang();
  return (
    <div className="flex h-screen items-center justify-center bg-background p-4" data-testid="archived-project">
      <div className="max-w-md text-center">
        <h1 className="mb-2 text-xl font-semibold text-foreground">{t('archived.title')}</h1>
        <p className="mb-6 text-sm text-muted-foreground">{t('archived.body')}</p>
        <Link to="/forge" className="inline-block rounded-md border border-border px-4 py-2 text-sm hover:bg-accent">{t('archived.back')}</Link>
      </div>
    </div>
  );
}
