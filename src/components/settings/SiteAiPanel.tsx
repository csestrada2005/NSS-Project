import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Plus } from 'lucide-react';
import { SupabaseService } from '@/services/SupabaseService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';

// Pestaña «IA» de un sitio importado (IA-1): crear/editar funciones de IA y copiar el código (UX1: sin «Probar» ni contador, decisión de Samuel).
interface Src { table: string; columns: string[] | null; limit: number; order_by: { column: string; dir: 'asc' | 'desc' } | null; by_id: boolean }
interface Fn { requires: 'anyone' | 'user' | 'admin'; data: Src[]; name: string; kind: 'chat' | 'generate' | 'extract'; instructions: string; knowledge: string | null; model: 'fast' | 'smart'; output_schema: unknown; accepts_images: boolean; enabled: boolean }
const BLANK: Fn = { requires: 'anyone', data: [], name: '', kind: 'chat', instructions: '', knowledge: '', model: 'fast', output_schema: null, accepts_images: false, enabled: true };

async function api(path: string, method = 'GET', body?: unknown) {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json', Authorization }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

/** ¿Está encendida la pasarela? (interruptor + llave propia). La usa Ajustes para mostrar u ocultar la pestaña. */
export async function siteAiEnabled(): Promise<boolean> {
  try { return (await api('/api/site-ai/config')).data?.enabled === true; } catch { return false; }
}

export function SiteAiPanel({ projectId }: { projectId: string | null }) {
  const { t, lang } = useForgeLang();
  const [fns, setFns] = useState<Fn[]>([]);
  const [form, setForm] = useState<Fn>(BLANK);
  const [schemaText, setSchemaText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) return;
    const l = await api(`/api/projects/${projectId}/site-ai`);
    if (l.ok) setFns(l.data.functions ?? []);
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);
  // Un retoque por chat creó, cambió o quitó una función: se recarga la lista (IA-2).
  useEffect(() => {
    const on = () => { void load(); };
    window.addEventListener('wyrd:site-ai-changed', on);
    return () => window.removeEventListener('wyrd:site-ai-changed', on);
  }, [load]);

  const pick = (f: Fn) => { setForm({ ...f, requires: f.requires ?? 'anyone', data: f.data ?? [], knowledge: f.knowledge ?? '' }); setSchemaText(f.output_schema ? JSON.stringify(f.output_schema, null, 2) : ''); setError(null); setSavedMsg(null); };
  const set = <K extends keyof Fn>(k: K, v: Fn[K]) => { setForm((f) => ({ ...f, [k]: v })); setSavedMsg(null); };

  const save = async () => {
    let output_schema: unknown = null;
    if (form.kind === 'extract') { try { output_schema = JSON.parse(schemaText); } catch { setError(t('siteai.saveFailed')); return; } }
    setBusy(true); setError(null); setSavedMsg(null);
    try {
      const { name, ...rest } = form;
      const r = await api(`/api/projects/${projectId}/site-ai/${name}`, 'PUT', { ...rest, output_schema });
      if (!r.ok) { setError(r.data?.error ?? t('siteai.saveFailed')); return; }
      await load();
      setSavedMsg(lang === 'es' ? 'Guardado.' : 'Saved.');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    const ok = await wyrdConfirm({
      message: lang === 'es' ? `¿Borrar la función "${form.name}"? El sitio dejará de poder usarla.` : `Delete the function "${form.name}"? The site will no longer be able to call it.`,
      confirmLabel: t('siteai.delete'),
      danger: true,
    });
    if (!ok) return;
    setBusy(true); setError(null); setSavedMsg(null);
    try {
      await api(`/api/projects/${projectId}/site-ai/${form.name}`, 'DELETE');
      pick(BLANK);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const setSrc = (i: number, p: Partial<Src>) => setForm((f) => ({ ...f, data: f.data.map((x, j) => (j === i ? { ...x, ...p } : x)) }));
  const isExisting = fns.some((f) => f.name === form.name);
  const url = `${window.location.origin}/api/public/site/${projectId}/ai/${form.name || 'nombre'}`;
  const snippet = `const r = await fetch("${url}", {\n  method: "POST",\n  headers: { "Content-Type": "application/json" },\n  body: JSON.stringify({ input: "..." })\n});\nconst { ${form.kind === 'extract' ? 'data' : 'text'}, error } = await r.json();`;
  const copySnippet = () => {
    void navigator.clipboard.writeText(snippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const field = 'w-full bg-muted border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-60';
  const label = 'block text-xs font-medium text-muted-foreground mb-1';

  return (
    <div className="space-y-4">
      {/* Selector de funciones */}
      <div className="flex flex-wrap items-center gap-2">
        {fns.map((f) => (
          <button
            key={f.name}
            type="button"
            onClick={() => pick(f)}
            className={`inline-flex items-center gap-2 h-8 px-3 text-xs font-medium border transition-colors ${
              form.name === f.name ? 'border-primary bg-accent text-foreground font-semibold' : 'border-border bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${f.enabled ? 'bg-[#4CC38A]' : 'bg-muted-foreground/40'}`} aria-hidden="true" />
            <span>{f.name}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => pick(BLANK)}
          className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium border border-dashed border-border text-muted-foreground hover:text-foreground hover:border-foreground/50 transition-colors"
        >
          <Plus size={13} />
          {t('siteai.new')}
        </button>
        {fns.length === 0 && <span className="text-xs text-muted-foreground">{t('siteai.empty')}</span>}
      </div>

      <div className="grid gap-4 lg:grid-cols-2 items-start">
        {/* Columna 1: Configuración */}
        <div className="space-y-4 bg-card p-5 border border-border">
          <div>
            <label className={label}>{t('siteai.name')}</label>
            <input className={field} value={form.name} disabled={isExisting} onChange={(e) => set('name', e.target.value)} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label}>{t('siteai.kind')}</label>
              <select className={field} value={form.kind} onChange={(e) => set('kind', e.target.value as Fn['kind'])}>
                {(['chat', 'generate', 'extract'] as const).map((k) => <option key={k} value={k}>{t(`siteai.kind.${k}`)}</option>)}
              </select>
            </div>
            <div>
              <label className={label}>{t('siteai.model')}</label>
              <select className={field} value={form.model} onChange={(e) => set('model', e.target.value as Fn['model'])}>
                <option value="fast">{t('siteai.model.fast')}</option>
                <option value="smart">{t('siteai.model.smart')}</option>
              </select>
            </div>
          </div>

          <div>
            <label className={label}>{t('siteai.requires')}</label>
            <select className={field} value={form.requires} onChange={(e) => set('requires', e.target.value as Fn['requires'])}>
              {(['anyone', 'user', 'admin'] as const).map((k) => <option key={k} value={k}>{t(`siteai.requires.${k}`)}</option>)}
            </select>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-border">
            <label className={label}>{t('siteai.data')}</label>
            {form.data.length === 0 && <p className="text-xs text-muted-foreground">{t('siteai.data.none')}</p>}
            {form.data.map((d, i) => (
              <div key={i} className="space-y-2 pb-3 border-b border-border/60 last:border-0 last:pb-0">
                <div className="grid grid-cols-2 gap-2">
                  <input className={field} placeholder={t('siteai.data.table')} value={d.table} onChange={(e) => setSrc(i, { table: e.target.value })} />
                  <input className={field} placeholder={t('siteai.data.columns')} key={`${form.name}-${i}`} defaultValue={(d.columns ?? []).join(', ')} onBlur={(e) => { const c = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); setSrc(i, { columns: c.length ? c : null }); }} />
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  <input className={`${field} w-24 tabular-nums`} type="number" min={1} max={200} title={t('siteai.data.limit')} value={d.limit} onChange={(e) => setSrc(i, { limit: Number(e.target.value) || 1 })} />
                  <label className="flex items-center gap-2 text-xs text-foreground flex-1">
                    <input type="checkbox" checked={d.by_id} onChange={(e) => setSrc(i, { by_id: e.target.checked })} />
                    {t('siteai.data.byId')}
                  </label>
                  <button type="button" onClick={() => set('data', form.data.filter((_, j) => j !== i))} className="text-xs text-muted-foreground hover:text-destructive transition-colors">
                    {t('siteai.data.remove')}
                  </button>
                </div>
              </div>
            ))}
            {form.data.length < 3 && (
              <button type="button" onClick={() => set('data', [...form.data, { table: '', columns: null, limit: 50, order_by: null, by_id: false }])} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors">
                <Plus size={12} />
                {t('siteai.data.add')}
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-5 pt-2 border-t border-border text-sm text-foreground">
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.accepts_images} onChange={(e) => set('accepts_images', e.target.checked)} />{t('siteai.images')}</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.enabled} onChange={(e) => set('enabled', e.target.checked)} />{t('siteai.enabled')}</label>
          </div>

          {error && <p role="alert" className="text-xs text-red-700 dark:text-red-400">{error}</p>}
          {savedMsg && !error && <p role="status" className="text-xs text-emerald-700 dark:text-[#4CC38A]">{savedMsg}</p>}

          <div className="flex items-center gap-2.5 flex-wrap pt-1">
            <button type="button" onClick={() => void save()} disabled={busy || !form.name || !form.instructions.trim()} className="nebu-cta h-9 px-4 text-sm font-semibold disabled:opacity-50">
              {busy ? t('common.saving') : t('siteai.save')}
            </button>
            {isExisting && (
              <button type="button" onClick={() => void remove()} disabled={busy} className="inline-flex items-center h-9 px-3.5 text-sm text-muted-foreground hover:text-destructive border border-border hover:border-destructive/50 transition-colors disabled:opacity-50">
                {t('siteai.delete')}
              </button>
            )}
          </div>
        </div>

        {/* Columna 2: Instrucciones y conocimiento */}
        <div className="space-y-4 bg-card p-5 border border-border">
          <div>
            <label className={label}>{t('siteai.instructions')}</label>
            <textarea className={`${field} resize-y leading-relaxed`} rows={5} value={form.instructions} onChange={(e) => set('instructions', e.target.value)} />
          </div>
          <div>
            <label className={label}>{t('siteai.knowledge')}</label>
            <textarea className={`${field} resize-y leading-relaxed`} rows={5} value={form.knowledge ?? ''} onChange={(e) => set('knowledge', e.target.value)} />
          </div>
          {form.kind === 'extract' && (
            <div>
              <label className={label}>{t('siteai.schema')}</label>
              <textarea className={`${field} font-mono resize-y`} rows={4} value={schemaText} onChange={(e) => setSchemaText(e.target.value)} />
            </div>
          )}
          {isExisting && (
            <details className="pt-3 border-t border-border">
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground select-none">
                {t('siteai.snippet')}
              </summary>
              <div className="mt-2.5 space-y-2">
                <div className="flex justify-end">
                  <button type="button" onClick={copySnippet} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors">
                    {copied ? <Check size={12} className="text-emerald-700 dark:text-[#4CC38A]" /> : <Copy size={12} />}
                    <span>{copied ? t('deploy.copied') : (lang === 'es' ? 'Copiar código' : 'Copy code')}</span>
                  </button>
                </div>
                <pre className="text-[11px] leading-relaxed bg-muted border border-border p-3 overflow-x-auto text-foreground">{snippet}</pre>
              </div>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}
