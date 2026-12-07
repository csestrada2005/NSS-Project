import { useEffect, useState } from 'react';
import { Switch } from '@/components/ui/switch';
import { SupabaseService } from '@/services/SupabaseService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { wyrdToast as toast } from '@/utils/wyrdToast';

// B7a: interruptor «Contar visitas» de un sitio importado (forge_projects.count_visits). Se aplica en la próxima publicación.
export function CountVisitsToggle({ projectId, onChange, compact = false }: { projectId: string | null; onChange?: () => void; compact?: boolean }) {
  const { t } = useForgeLang();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    void SupabaseService.getInstance().client.from('forge_projects').select('count_visits').eq('id', projectId).maybeSingle()
      .then(({ data, error }) => setOn(error || typeof data?.count_visits !== 'boolean' ? null : data.count_visits));
  }, [projectId]);

  if (on === null || !projectId) return null;   // sin la columna (migración sin aplicar) no se muestra

  const toggle = async () => {
    setBusy(true);
    // Solo el dueño puede cambiarlo (regla de forge_projects): sin fila devuelta, no se guardó.
    const { data, error } = await SupabaseService.getInstance().client.from('forge_projects').update({ count_visits: !on }).eq('id', projectId).select('count_visits');
    setBusy(false);
    if (error || !data?.length) { toast.error(t('analytics.countError')); return; }
    setOn(!on);
    onChange?.();
  };

  if (compact) return (   // UX2b-fix: en Analíticas va en la fila de las fechas
    <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer" title={t('analytics.countHint')}>
      <Switch checked={on} onCheckedChange={() => void toggle()} disabled={busy} aria-label={t('analytics.count')} />
      {t('analytics.count')}
    </label>
  );
  return (
    <div className="border border-border rounded-xl px-3 py-2 space-y-1">
      <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
        <Switch checked={on} onCheckedChange={() => void toggle()} disabled={busy} aria-label={t('analytics.count')} />
        {t('analytics.count')}
      </label>
      <p className="text-xs text-muted-foreground">{t('analytics.countHint')}</p>
    </div>
  );
}
