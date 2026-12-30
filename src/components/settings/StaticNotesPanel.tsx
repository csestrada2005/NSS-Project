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
  const { t, lang } = useForgeLang();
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

  if (!projectId) return null;
  if (failed) {
    return (
      <div className="bg-card border border-border p-5 space-y-3 text-sm" role="alert">
        <p className="text-red-700 dark:text-red-400">{t('notes.loadFailed')}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void load()}>{t('studio.static.retry')}</Button>
      </div>
    );
  }
  if (saved === null) {
    return (
      <div className="bg-card border border-border p-5 flex items-center gap-2.5 text-sm text-muted-foreground" role="status">
        <LoadingSquares size={14} />
        {t('notes.loading')}
      </div>
    );
  }
  const pct = Math.min(100, Math.round((bytes / max) * 100));
  return (
    <div className="bg-card border border-border p-5 space-y-4 text-foreground" data-testid="notes-panel">
      <p className="text-sm text-muted-foreground leading-relaxed">{t('notes.help')}</p>
      <textarea
        className="w-full bg-muted border border-border px-3.5 py-2.5 text-sm leading-relaxed text-foreground focus:border-primary focus:outline-none resize-y"
        rows={12}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label={t('notes.title')}
        placeholder={t('notes.placeholder')}
        data-testid="notes-text"
      />
      <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
        <div className="flex items-center gap-3 flex-wrap">
          <Button type="button" onClick={() => void save()} disabled={!dirty || saving || over} data-testid="notes-save">
            {saving ? t('notes.saving') : t('notes.save')}
          </Button>
          {dirty && !saving && (
            <>
              <button
                type="button"
                onClick={() => setText(saved)}
                className="text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                {lang === 'es' ? 'Descartar' : 'Discard'}
              </button>
              <span className="inline-flex items-center gap-1.5 text-xs text-amber-800 dark:text-amber-300">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                {lang === 'es' ? 'Cambios sin guardar' : 'Unsaved changes'}
              </span>
            </>
          )}
        </div>
        {(over || pct >= 70) && (
          <span className={`text-xs tabular-nums ${over ? 'text-red-700 dark:text-red-400 font-medium' : 'text-muted-foreground'}`}>
            {pct}% {lang === 'es' ? 'de espacio usado' : 'used'}
          </span>
        )}
      </div>
    </div>
  );
}
