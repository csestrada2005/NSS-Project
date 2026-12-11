import { useEffect, useState } from 'react';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { SupabaseService } from '@/services/SupabaseService';

const input = 'w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none';
const btn = 'px-3 py-1.5 bg-secondary hover:bg-accent text-foreground border border-border rounded text-sm transition-colors disabled:opacity-50';

/** Ajustes → Correo: el correo del dueño al que llegan los mensajes del formulario del sitio. */
export function FormDestinationSection({ projectId }: { projectId: string }) {
  const { t } = useForgeLang();
  const [email, setEmail] = useState('');
  const [cc, setCc] = useState<string[]>(['', '']);   // CM2: hasta 2 correos más
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);   // Google conectado: es el destino por defecto (se puede cambiar)
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const url = `/api/projects/${projectId}/form-destination`;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
        const r = await fetch(url, { headers: { Authorization } });
        if (r.ok && !cancelled) {
          const body = await r.json();
          const g = typeof body.googleEmail === 'string' && body.googleEmail ? body.googleEmail : null;
          setGoogleEmail(g);
          setSaved(Boolean(body.email));
          setEmail(body.email || g || '');   // sin destino guardado, el campo muestra el correo de Google
          const extra: string[] = Array.isArray(body.cc) ? body.cc : [];
          setCc([extra[0] ?? '', extra[1] ?? '']);
        }
      } catch { /* sin lectura: el campo queda vacío */ }
    })();
    return () => { cancelled = true; };
  }, [url]);

  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
      const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization }, body: JSON.stringify({ email, cc }) });
      if (r.ok) setSaved(true);
      const code = r.ok ? '' : (await r.json().catch(() => ({}))).code;
      setNote(t(r.ok ? 'email.form.saved' : code === 'NO_MIGRATION' ? 'email.form.noMigration' : code === 'BAD_CC' ? 'email.form.badCc' : 'email.form.error'));
    } catch {
      setNote(t('email.form.error'));
    }
    setBusy(false);
  };

  return (
    <div className="space-y-2 pt-4 border-t border-border">
      <p className="text-sm font-medium text-foreground">{t('email.form.title')}</p>
      <p className="text-xs text-muted-foreground">{t('email.form.hint')}</p>
      <label className="block space-y-1">
        <span className="text-xs font-medium text-muted-foreground">{t('email.form.label')}</span>
        <input type="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <span className="block text-xs font-medium text-muted-foreground">{t('email.form.ccLabel')}</span>
      {cc.map((v, i) => (
        <input key={i} type="email" aria-label={`${t('email.form.ccLabel')} ${i + 1}`} className={input} value={v} placeholder={t('email.form.ccPlaceholder')}
          onChange={(e) => setCc(cc.map((x, j) => (j === i ? e.target.value : x)))} />
      ))}
      {googleEmail && <p className="text-xs text-muted-foreground">{t(saved ? 'email.form.googleOther' : 'email.form.googleDefault', { email: googleEmail })}</p>}
      <button onClick={save} disabled={busy || !email.trim()} className={btn}>{t('common.save')}</button>
      {note && <p role="status" className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
