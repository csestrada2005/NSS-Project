import { useCallback, useEffect, useState } from 'react';
import LoadingSquares from '../brand/LoadingSquares';
import { Button } from '@/components/ui/button';
import { SupabaseService } from '@/services/SupabaseService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { useBusy } from '@/utils/busyRegistry';
import { wyrdToast as toast } from '@/utils/wyrdToast';

/**
 * E3: Ajustes → «Notas del proyecto» de un sitio importado. Es NOTAS.md completo: las reglas del dueño y del diseñador que el editor del chat
 * lee antes de cada cambio. Lo que el editor anota solo («de ahora en adelante…») aparece al final, bajo «Notas de Wyrd».
 */
async function call(projectId: string, method: 'GET' | 'PUT', body?: unknown) {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  const res = await fetch(`/api/projects/${projectId}/static-notes`, { method, headers: { 'Content-Type': 'application/json', Authorization }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

export function StaticNotesPanel({ projectId }: { projectId: string | null }) {
  const { t } = useForgeLang();
  const [saved, setSaved] = useState<string | null>(null);   // null = leyendo
  const [text, setText] = useState('');
  const [max, setMax] = useState(40 * 1024);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const dirty = saved !== null && text !== saved;
  useBusy('notes', saving);

  const load = useCallback(async () => {
    if (!projectId) return;
    setFailed(false);
    try {
      const r = await call(projectId, 'GET');
      if (!r.ok) throw new Error('load');
      setSaved(String(r.data.text ?? '')); setText(String(r.data.text ?? '')); if (typeof r.data.max === 'number') setMax(r.data.max);
    } catch { setFailed(true); }
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);

  const bytes = new TextEncoder().encode(text).length;
  const over = bytes > max;
  const save = async () => {
    if (!projectId || over) return;
    setSaving(true);
    try {
      const r = await call(projectId, 'PUT', { text });
      if (!r.ok) throw new Error(String(r.data?.error ?? ''));
      setSaved(text);
      toast.success(t('notes.saved'));
    } catch (e) { toast.error(e instanceof Error && e.message ? e.message : t('notes.saveFailed')); }
    finally { setSaving(false); }
  };

  if (failed) return <div className="space-y-3 text-sm text-foreground" role="alert"><p>{t('notes.loadFailed')}</p><Button type="button" onClick={() => void load()}>{t('studio.static.retry')}</Button></div>;
  if (saved === null) return <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><LoadingSquares size={14} />{t('notes.loading')}</div>;
  return (
    <div className="space-y-3 text-foreground" data-testid="notes-panel">
      <h3 className="text-lg font-semibold">{t('notes.title')}</h3>
      <p className="text-sm">{t('notes.help')}</p>
      <textarea
        className="w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground font-mono focus:border-primary focus:outline-none resize-y"
        rows={16} value={text} onChange={(e) => setText(e.target.value)} aria-label={t('notes.title')} placeholder={t('notes.placeholder')} data-testid="notes-text"
      />
      <div className="flex items-center gap-3">
        <Button type="button" onClick={() => void save()} disabled={!dirty || saving || over} data-testid="notes-save">{saving ? t('notes.saving') : t('notes.save')}</Button>
        <span className={`text-xs ${over ? 'text-destructive' : 'text-muted-foreground'}`}>{Math.round(bytes / 1024)} KB / {Math.round(max / 1024)} KB</span>
      </div>
    </div>
  );
}
