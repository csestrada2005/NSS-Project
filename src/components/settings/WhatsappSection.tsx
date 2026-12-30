import { useEffect, useState } from 'react';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { SupabaseService } from '@/services/SupabaseService';

const input = 'w-full bg-muted border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none';

/** WN4 · Ajustes → Correo: el WhatsApp del negocio. El servidor valida el formato (400 = número no válido); vacío lo quita. */
export function WhatsappSection({ projectId }: { projectId: string }) {
  const { t } = useForgeLang();
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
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
      if (r.ok) { setNumber(String(body.number ?? '')); setNote({ text: t(body.number ? 'email.wa.saved' : 'email.wa.removed'), ok: true }); }
      else setNote({ text: t(r.status === 400 ? 'email.wa.invalid' : 'email.wa.error'), ok: false });
    } catch {
      setNote({ text: t('email.wa.error'), ok: false });
    }
    setBusy(false);
  };

  return (
    <div className="bg-card border border-border p-5 space-y-4">
      <div>
        <p className="text-sm font-semibold text-foreground">{t('email.wa.title')}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{t('email.wa.hint')}</p>
      </div>
      <label className="block space-y-1 max-w-sm">
        <span className="text-xs font-medium text-muted-foreground">{t('email.wa.label')}</span>
        <input type="tel" inputMode="tel" autoComplete="off" placeholder="+52 55 1234 5678" className={input} value={number} onChange={(e) => setNumber(e.target.value)} data-testid="wa-number" />
      </label>
      <div className="flex items-center gap-3 flex-wrap pt-1">
        <button type="button" onClick={save} disabled={busy} className="nebu-cta h-9 px-4 text-sm font-semibold disabled:opacity-50" data-testid="wa-save">
          {t('common.save')}
        </button>
        {note && (
          <p role="status" className={`text-xs ${note.ok ? 'text-emerald-700 dark:text-[#4CC38A]' : 'text-red-700 dark:text-red-400'}`}>
            {note.text}
          </p>
        )}
      </div>
    </div>
  );
}
