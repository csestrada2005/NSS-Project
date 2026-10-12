import { wyrdConfirm, wyrdPrompt } from '@/components/ui/wyrdDialog';
import { t } from '@/i18n/forge/lang';
import { wyrdToast as toast } from '@/utils/wyrdToast';

/**
 * Confirmación de borrado de un proyecto, la MISMA en el dashboard y en la
 * página del proyecto (2026-10-13: la del hub borraba la fila directo y dejaba
 * la base de Supabase viva y cobrando). Con base, hay que escribir el nombre.
 * Devuelve true si el usuario confirmó.
 */
export async function confirmProjectDelete(project: { name: string; supabase_project_ref?: string | null }): Promise<boolean> {
  if (project.supabase_project_ref) {
    const typed = await wyrdPrompt({
      title: t('dashboard.deleteWithDbTitle'),
      message: t('dashboard.deleteWithDb', { name: project.name }),
      placeholder: project.name,
      confirmLabel: t('dialog.delete'),
    });
    if (typed === null) return false;
    if (typed.trim() !== project.name.trim()) {
      toast.error(t('dashboard.deleteNameMismatch'));
      return false;
    }
    return true;
  }
  return wyrdConfirm({ message: t('dashboard.deleteConfirm'), confirmLabel: t('dialog.delete'), danger: true });
}
