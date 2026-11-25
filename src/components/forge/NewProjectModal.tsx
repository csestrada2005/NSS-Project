import { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import { X, Paperclip } from 'lucide-react';
import { SupabaseService } from '@/services/SupabaseService';
import { formatBytes } from '@/components/studio/AssetsPanel';
import { createForgeProjectFromGroup } from '@/services/data/supabaseData';
import { readStaticZip, uploadStaticSite, abortStaticImport, type StaticZipPlan } from '@/services/StaticImportService';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { modalBackdropMotion, modalPanelMotion } from '@/components/ui/modalMotion';
import LoadingSquares from '../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

interface NewProjectModalProps {
  onClose: () => void;
  /** Viene de la tarjeta de un cliente del CRM: nombre prellenado y el proyecto nace ligado a ese grupo. */
  crm?: { groupId: string; name: string };
  /** El sitio importado del zip quedó listo. */
  onImported: (projectId: string) => void;
}

// Todo proyecto nuevo nace de un zip (A4; el camino «generar» se retiró en W1).
export default function NewProjectModal({ onClose, onImported, crm }: NewProjectModalProps) {
  const [projectName, setProjectName] = useState(crm?.name ?? '');
  const [zip, setZip] = useState<{ name: string; plan: StaticZipPlan } | null>(null);
  const [zipError, setZipError] = useState<string | null>(null);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const { t } = useForgeLang();

  useEffect(() => {
    nameInputRef.current?.focus();
  }, []);

  const pickZip = async (file: File | undefined) => {
    setZip(null);
    setZipError(null);
    if (!file) return;
    const r = await readStaticZip(file);
    if (r.ok) setZip({ name: file.name, plan: r.plan });
    else setZipError(r.error === 'readFailed' ? t('newProject.zip.readFailed') : r.error);
  };

  // Importar: el zip ya se validó al elegirlo. Orden: crear la fila (con la sesión del usuario) → subir → terminar.
  // Si algo falla después de crear la fila: se limpia lo subido y se borra el proyecto.
  const handleImport = async () => {
    if (!zip) return;
    setIsCreating(true);
    setError(null);
    let created: string | null = null;
    const supabase = SupabaseService.getInstance().client;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error(t('dashboard.notAuthenticated'));
      if (crm) {
        const made = await createForgeProjectFromGroup(crm.groupId, projectName.trim(), '');
        if ('error' in made) throw new Error(made.error.includes('ALREADY_LINKED') ? t('newProject.alreadyLinked') : t('newProject.createFailed'));
        created = made.id;
      } else {
        const { data: row, error: insertError } = await supabase
          .from('forge_projects')
          .insert({ user_id: user.id, name: projectName.trim(), initial_prompt: '' })
          .select('id')
          .single();
        if (insertError || !row) throw insertError ?? new Error(t('newProject.createFailed'));
        created = row.id;
      }
    } catch (e: any) {
      setError(e?.message ?? t('newProject.createFailed'));
      setIsCreating(false);
      return;
    }
    if (!created) return;
    const projectId = created;
    try {
      await uploadStaticSite(projectId, zip.plan, (done, total) => setZipProgress({ done, total }));
      onImported(projectId);
    } catch (e: any) {
      await abortStaticImport(projectId);
      // El vínculo con el cliente (CRM) no cae solo al borrar el proyecto: se quita primero; si no se pudo, el proyecto vacío se queda.
      let gone = true;
      if (crm) {
        const { data: link } = await supabase.from('crm_project_links').delete().eq('forge_project_id', projectId).select('forge_project_id');
        gone = (link ?? []).length > 0;
      }
      if (gone) await supabase.from('forge_projects').delete().eq('id', projectId);
      setError(t('newProject.zip.failed', { reason: e?.message ?? '' }));
      setZipProgress(null);
      setIsCreating(false);
    }
  };

  // N5: una sola tarjeta. Tres zonas: cabecera fija, centro con su propio desplazamiento y barra de botones fija.
  return (
    <motion.div
      {...modalBackdropMotion}
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
    >
      <motion.div
        {...modalPanelMotion}
        data-testid="new-project-card"
        className="nebu-modal bg-card border border-border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="flex shrink-0 items-center justify-between px-6 pt-5 pb-3">
          <h2 className="text-lg font-semibold text-foreground">{t('dashboard.newProject')}</h2>
          <button
            onClick={onClose}
            disabled={isCreating}
            className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-accent rounded-full transition-colors disabled:opacity-50"
            aria-label={t('common.close')}
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pb-4" data-testid="new-project-body">
          <div className="flex flex-col gap-2">
            <label htmlFor="new-project-name" className="text-sm font-medium text-foreground">{t('newProject.nameLabel')}</label>
            <Input
              id="new-project-name"
              ref={nameInputRef}
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder={t('newProject.namePlaceholder')}
            />
          </div>

          <div className="flex flex-col gap-2" data-testid="zip-section">
            <p className="text-sm text-muted-foreground">{t('newProject.zip.hint')}</p>
            <label className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent">
              <Paperclip size={14} aria-hidden="true" />
              {t('newProject.zip.pick')}
              <input
                type="file"
                accept=".zip,application/zip"
                className="sr-only"
                data-testid="zip-input"
                disabled={isCreating}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void pickZip(f); }}
              />
            </label>
            {zip && (
              <div className="flex flex-col gap-1 text-xs text-muted-foreground" data-testid="zip-summary">
                <span className="font-medium text-foreground">{t('newProject.zip.summary', { name: zip.name, count: zip.plan.files.length, size: formatBytes(zip.plan.totalBytes) })}</span>
                {zip.plan.discarded.length > 0 && (
                  <span>{t('newProject.zip.skipped', { names: zip.plan.discarded.slice(0, 5).map((d) => d.path).join(', ') + (zip.plan.discarded.length > 5 ? ` +${zip.plan.discarded.length - 5}` : '') })}</span>
                )}
              </div>
            )}
            {zipError && <p className="text-xs text-destructive" role="alert" data-testid="zip-error">{zipError}</p>}
          </div>
          {error && <p className="text-destructive text-sm">{error}</p>}
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-border px-6 py-4" data-testid="new-project-footer">
          <Button variant="ghost" onClick={onClose} disabled={isCreating}>
            {t('common.cancel')}
          </Button>
          <Button onClick={handleImport} disabled={!projectName.trim() || !zip || isCreating} className="nebu-cta" data-testid="zip-import">
            {isCreating && <LoadingSquares size={14} className="mr-1" />}
            {zipProgress ? t('newProject.zip.uploading', { done: zipProgress.done, total: zipProgress.total }) : <>{t('newProject.zip.start')} →</>}
          </Button>
        </div>
      </motion.div>
    </motion.div>
  );
}
