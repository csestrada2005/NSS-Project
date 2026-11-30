import { useEffect, useState } from 'react';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { SupabaseService } from '@/services/SupabaseService';

const input = 'w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none';
const btn = 'px-3 py-1.5 bg-secondary hover:bg-accent text-foreground border border-border rounded text-sm transition-colors disabled:opacity-50';

/** WN4 · Ajustes → Correo: el WhatsApp del negocio. El servidor valida el formato (400 = número no válido); vacío lo quita. */
export function WhatsappSection({ projectId }: { projectId: string }) {
  const { t } = useForgeLang();
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const url = `/api/projects/${projectId}/whatsapp`;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
        const r = await fetch(url, { headers: { Authorization } });
        if (r.ok && !cancelled) setNumber(String((await r.json()).number ?? ''));
      } catch { /* sin lectura: el campo queda vacío */ }
    })();
    return () => { cancelled = true; };
  }, [url]);

  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
      const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization }, body: JSON.stringify({ number }) });
      const body = await r.json().catch(() => ({}));
      if (r.ok) { setNumber(String(body.number ?? '')); setNote(t(body.number ? 'email.wa.saved' : 'email.wa.removed')); }
      else setNote(t(r.status === 400 ? 'email.wa.invalid' : 'email.wa.error'));
    } catch {
      setNote(t('email.wa.error'));
    }
    setBusy(false);
  };

  return (
    <div className="space-y-2 pt-4 border-t border-border">
      <p className="text-sm font-medium text-foreground">{t('email.wa.title')}</p>
      <p className="text-xs text-muted-foreground">{t('email.wa.hint')}</p>
      <label className="block space-y-1">
        <span className="text-xs font-medium text-muted-foreground">{t('email.wa.label')}</span>
        <input type="tel" inputMode="tel" autoComplete="off" placeholder="+52 55 1234 5678" className={input} value={number} onChange={(e) => setNumber(e.target.value)} data-testid="wa-number" />
      </label>
      <button onClick={save} disabled={busy} className={btn} data-testid="wa-save">{t('common.save')}</button>
      {note && <p role="status" className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
