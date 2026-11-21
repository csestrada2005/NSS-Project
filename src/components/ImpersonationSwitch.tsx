import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { getMarker, getTestAccounts, startImpersonation, stopImpersonation, type TestAccount } from '@/services/impersonation';

const t = {
  label: { en: 'View as', es: 'Ver como' },
  me: { en: 'Me (admin)', es: 'Yo (admin)' },
  failed: { en: 'Could not switch account.', es: 'No se pudo cambiar de cuenta.' },
  banner: { en: 'You are inside the test account', es: 'Estás dentro de la cuenta de prueba' },
  back: { en: 'Back to Admin', es: 'Volver a Admin' },
};

/** Selector «Ver como» junto al nombre. Sólo existe para un admin real con la puerta abierta: si el servidor no da cuentas, no se pinta nada. */
export const ImpersonationSwitch = () => {
  const { isAdmin } = useAuth();
  const { lang } = useLanguage();
  const [accounts, setAccounts] = useState<TestAccount[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (isAdmin) getTestAccounts().then(setAccounts); }, [isAdmin]);
  if (!isAdmin || accounts.length === 0) return null;

  const change = async (email: string) => {
    if (!email) return;
    setBusy(true);
    if (!(await startImpersonation(email))) { setBusy(false); toast.error(t.failed[lang]); }
  };
  return (
    <label className="block px-1 text-[11px] text-muted-foreground">{t.label[lang]}
      <select aria-label={t.label[lang]} disabled={busy} value="" onChange={(e) => change(e.target.value)}
        className="mt-0.5 w-full rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground">
        <option value="">{t.me[lang]}</option>
        {accounts.map((a) => <option key={a.email} value={a.email}>{a.name || a.email} · {a.role}</option>)}
      </select>
    </label>
  );
};

/** Franja roja mientras se está dentro de una cuenta de prueba. Sólo si la sesión actual ES la cuenta guardada (si no, se ignora la marca). */
export const ImpersonationBanner = () => {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const marker = getMarker();
  if (!marker || !user?.email || user.email.toLowerCase() !== marker.as) return null;
  return (
    <div role="status" className="flex items-center justify-center gap-3 bg-red-600 px-3 py-1.5 text-xs font-medium text-white" data-testid="imp-banner">
      <span>{t.banner[lang]} {marker.as}</span>
      <button type="button" onClick={() => stopImpersonation()} className="rounded border border-white/70 px-2 py-0.5 underline">{t.back[lang]}</button>
    </div>
  );
};
