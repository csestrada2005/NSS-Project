import { useCallback, useEffect, useState } from 'react';
import { SupabaseService } from '@/services/SupabaseService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

// Pestaña «IA» de un sitio importado (IA-1): crear/editar funciones de IA, probarlas contra la dirección pública real y copiar el código.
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
  const { t } = useForgeLang();
  const [fns, setFns] = useState<Fn[]>([]);
  const [form, setForm] = useState<Fn>(BLANK);
  const [schemaText, setSchemaText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [usage, setUsage] = useState<{ calls: number; cap: number } | null>(null);
  const [testInput, setTestInput] = useState('');
  const [testOut, setTestOut] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!projectId) return;
    const [l, u] = await Promise.all([api(`/api/projects/${projectId}/site-ai`), api(`/api/projects/${projectId}/site-ai-usage`)]);
    if (l.ok) setFns(l.data.functions ?? []);
    if (u.ok) setUsage({ calls: u.data.today?.calls ?? 0, cap: u.data.dailyCap });
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);
  // Un retoque por chat creó, cambió o quitó una función: se recarga la lista (IA-2).
  useEffect(() => {
    const on = () => { void load(); };
    window.addEventListener('wyrd:site-ai-changed', on);
    return () => window.removeEventListener('wyrd:site-ai-changed', on);
  }, [load]);

  const pick = (f: Fn) => { setForm({ ...f, requires: f.requires ?? 'anyone', data: f.data ?? [], knowledge: f.knowledge ?? '' }); setSchemaText(f.output_schema ? JSON.stringify(f.output_schema, null, 2) : ''); setError(null); setTestOut(null); };
  const set = <K extends keyof Fn>(k: K, v: Fn[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    let output_schema: unknown = null;
    if (form.kind === 'extract') { try { output_schema = JSON.parse(schemaText); } catch { setError(t('siteai.saveFailed')); return; } }
    const { name, ...rest } = form;
    const r = await api(`/api/projects/${projectId}/site-ai/${name}`, 'PUT', { ...rest, output_schema });
    if (!r.ok) { setError(r.data?.error ?? t('siteai.saveFailed')); return; }
    setError(null); await load();
  };
  const remove = async () => { await api(`/api/projects/${projectId}/site-ai/${form.name}`, 'DELETE'); pick(BLANK); await load(); };

  const setSrc = (i: number, p: Partial<Src>) => setForm((f) => ({ ...f, data: f.data.map((x, j) => (j === i ? { ...x, ...p } : x)) }));
  const url = `${window.location.origin}/api/public/site/${projectId}/ai/${form.name || 'nombre'}`;
  const test = async () => {
    setTestOut('…');
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input: testInput }) });
      const d = await res.json();
      setTestOut(d.error ?? (d.data !== undefined ? JSON.stringify(d.data, null, 2) : d.text));
    } catch { setTestOut(t('siteai.saveFailed')); }
    void load();
  };
  const snippet = `const r = await fetch("${url}", {\n  method: "POST",\n  headers: { "Content-Type": "application/json" },\n  body: JSON.stringify({ input: "..." })\n});\nconst { ${form.kind === 'extract' ? 'data' : 'text'}, error } = await r.json();`;
  const field = 'w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none';
  const label = 'block text-xs font-medium text-muted-foreground mb-1';

  return (
    <div className="space-y-4 max-w-3xl">
      <p className="text-sm text-muted-foreground">{t('siteai.intro')}</p>
      {usage && <p className="text-xs text-muted-foreground">{t('siteai.usage', { calls: usage.calls, cap: usage.cap })}</p>}
      <div className="flex flex-wrap gap-2">
        {fns.map((f) => (
          <button key={f.name} onClick={() => pick(f)} className={`px-3 py-1 text-xs rounded border ${form.name === f.name ? 'border-primary text-foreground' : 'border-border text-muted-foreground'}`}>{f.name}{f.enabled ? '' : ' ⏸'}</button>
        ))}
        <button onClick={() => pick(BLANK)} className="px-3 py-1 text-xs rounded border border-dashed border-border text-muted-foreground">+ {t('siteai.new')}</button>
      </div>
      {fns.length === 0 && <p className="text-xs text-muted-foreground">{t('siteai.empty')}</p>}
      <div className="space-y-3 bg-background/50 rounded-lg p-4 border border-border">
        <div><label className={label}>{t('siteai.name')}</label>
          <input className={field} value={form.name} disabled={fns.some((f) => f.name === form.name)} onChange={(e) => set('name', e.target.value)} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className={label}>{t('siteai.kind')}</label>
            <select className={field} value={form.kind} onChange={(e) => set('kind', e.target.value as Fn['kind'])}>
              {(['chat', 'generate', 'extract'] as const).map((k) => <option key={k} value={k}>{t(`siteai.kind.${k}`)}</option>)}
            </select></div>
          <div><label className={label}>{t('siteai.model')}</label>
            <select className={field} value={form.model} onChange={(e) => set('model', e.target.value as Fn['model'])}>
              <option value="fast">{t('siteai.model.fast')}</option><option value="smart">{t('siteai.model.smart')}</option>
            </select></div>
        </div>
        <div><label className={label}>{t('siteai.instructions')}</label>
          <textarea className={field} rows={4} value={form.instructions} onChange={(e) => set('instructions', e.target.value)} /></div>
        <div><label className={label}>{t('siteai.knowledge')}</label>
          <textarea className={field} rows={5} value={form.knowledge ?? ''} onChange={(e) => set('knowledge', e.target.value)} /></div>
        {form.kind === 'extract' && (
          <div><label className={label}>{t('siteai.schema')}</label>
            <textarea className={`${field} font-mono`} rows={5} value={schemaText} onChange={(e) => setSchemaText(e.target.value)} /></div>
        )}
        <div><label className={label}>{t('siteai.requires')}</label>
          <select className={field} value={form.requires} onChange={(e) => set('requires', e.target.value as Fn['requires'])}>
            {(['anyone', 'user', 'admin'] as const).map((k) => <option key={k} value={k}>{t(`siteai.requires.${k}`)}</option>)}
          </select></div>
        <div className="space-y-2"><label className={label}>{t('siteai.data')}</label>
          {form.data.length === 0 && <p className="text-xs text-muted-foreground">{t('siteai.data.none')}</p>}
          {form.data.map((d, i) => (
            <div key={i} className="grid grid-cols-6 gap-2 items-center">
              <input className={`${field} col-span-2`} placeholder={t('siteai.data.table')} value={d.table} onChange={(e) => setSrc(i, { table: e.target.value })} />
              <input className={`${field} col-span-2`} placeholder={t('siteai.data.columns')} key={`${form.name}-${i}`} defaultValue={(d.columns ?? []).join(', ')} onBlur={(e) => { const c = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); setSrc(i, { columns: c.length ? c : null }); }} />
              <input className={field} type="number" min={1} max={200} title={t('siteai.data.limit')} value={d.limit} onChange={(e) => setSrc(i, { limit: Number(e.target.value) || 1 })} />
              <button type="button" onClick={() => set('data', form.data.filter((_, j) => j !== i))} className="text-xs text-muted-foreground">{t('siteai.data.remove')}</button>
              <label className="col-span-6 flex items-center gap-2 text-xs text-foreground"><input type="checkbox" checked={d.by_id} onChange={(e) => setSrc(i, { by_id: e.target.checked })} />{t('siteai.data.byId')}</label>
            </div>
          ))}
          {form.data.length < 3 && <button type="button" onClick={() => set('data', [...form.data, { table: '', columns: null, limit: 50, order_by: null, by_id: false }])} className="text-xs text-muted-foreground">{t('siteai.data.add')}</button>}
        </div>
        <div className="flex gap-4 text-sm text-foreground">
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.accepts_images} onChange={(e) => set('accepts_images', e.target.checked)} />{t('siteai.images')}</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.enabled} onChange={(e) => set('enabled', e.target.checked)} />{t('siteai.enabled')}</label>
        </div>
        {error && <p className="text-sm text-red-400">{error}</p>}
        <div className="flex gap-2">
          <button onClick={save} disabled={!form.name || !form.instructions.trim()} className="nebu-cta px-4 py-2 text-sm rounded-lg border border-border disabled:opacity-50">{t('siteai.save')}</button>
          {fns.some((f) => f.name === form.name) && <button onClick={remove} className="px-4 py-2 text-sm rounded-lg border border-border text-muted-foreground">{t('siteai.delete')}</button>}
        </div>
      </div>
      {fns.some((f) => f.name === form.name) && (
        <div className="space-y-3 bg-background/50 rounded-lg p-4 border border-border">
          <h3 className="text-sm font-semibold text-foreground">{t('siteai.test')}</h3>
          {form.requires !== 'anyone' || form.data.length > 0 ? <p className="text-sm text-muted-foreground">{t('siteai.testRestricted')}</p> : <div className="flex gap-2">
            <input className={field} placeholder={t('siteai.testPlaceholder')} value={testInput} onChange={(e) => setTestInput(e.target.value)} />
            <button onClick={test} disabled={!testInput.trim()} className="px-4 py-2 text-sm rounded-lg border border-border disabled:opacity-50">{t('siteai.testRun')}</button>
          </div>}
          {testOut && <pre className="text-sm whitespace-pre-wrap text-foreground">{testOut}</pre>}
          <h3 className="text-sm font-semibold text-foreground">{t('siteai.snippet')}</h3>
          <pre className="text-xs bg-muted rounded p-3 overflow-x-auto text-foreground">{snippet}</pre>
        </div>
      )}
    </div>
  );
}
