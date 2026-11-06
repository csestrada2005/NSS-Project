import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { SupabaseService } from '@/services/SupabaseService';

type Lang = 'en' | 'es';

const t = {
  cardTitle: { en: 'Connect your Google to the project', es: 'Conecta tu Google al proyecto' },
  cardBody: { en: 'Connect your Google account once. When a meeting is confirmed it also appears in your Google Calendar with its Meet link. You can disconnect at any time.', es: 'Conecta tu cuenta de Google una sola vez. Cuando se confirme una junta, también aparece en tu Google Calendar con su enlace de Meet. Puedes desconectarla cuando quieras.' },
  connect: { en: 'Connect Google', es: 'Conectar Google' },
  opening: { en: 'Opening Google…', es: 'Abriendo Google…' },
  connectedAs: { en: 'Connected as', es: 'Conectado como' },
  disconnect: { en: 'Disconnect', es: 'Desconectar' },
  revoked: { en: 'Google access was removed from your Google account. Connect again to keep using it.', es: 'Quitaste el acceso desde tu cuenta de Google. Conéctalo de nuevo para seguir usándolo.' },
  error: { en: 'Something went wrong. Try again.', es: 'Algo salió mal. Intenta de nuevo.' },
  toggleTitle: { en: 'Client can connect Google', es: 'El cliente puede conectar su Google' },
  toggleHint: { en: 'When on, the client sees "Connect your Google" in their portal and is notified.', es: 'Si está prendido, el cliente ve «Conecta tu Google» en su portal y recibe un aviso.' },
  on: { en: 'On', es: 'Prendido' },
  off: { en: 'Off', es: 'Apagado' },
  turnOn: { en: 'Turn on', es: 'Prender' },
  turnOff: { en: 'Turn off', es: 'Apagar' },
};

async function call(url: string, init: RequestInit = {}): Promise<{ ok: boolean; body: any }> {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  const r = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', Authorization } });
  return { ok: r.ok, body: await r.json().catch(() => ({})) };
}

interface Connector { googleEnabled: boolean; canToggle: boolean }

/** Regreso de Google al portal: avisa el resultado (?google=ok|denied|scopes|…) y limpia la dirección. */
export function reportGoogleReturn(lang: Lang) {
  const url = new URL(window.location.href);
  const result = url.searchParams.get('google');
  if (!result) return;
  url.searchParams.delete('google');
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  const msg: Record<string, Record<Lang, string>> = {
    ok: { en: 'Google connected.', es: 'Google conectado.' },
    denied: { en: 'You cancelled the Google permission. Nothing was connected.', es: 'Cancelaste el permiso de Google. No se conectó nada.' },
    scopes: { en: 'Google needs all permissions checked. Nothing was connected; try again.', es: 'Google necesita todos los permisos marcados. No se conectó nada; intenta de nuevo.' },
    forbidden: { en: 'Your team has not turned this on for your project yet.', es: 'Tu equipo todavía no lo activó para tu proyecto.' },
  };
  const text = (msg[result] ?? { en: 'Google could not be connected. Try again.', es: 'No se pudo conectar Google. Intenta de nuevo.' })[lang];
  if (result === 'ok') toast.success(text); else toast.error(text);
}

function useConnector(groupId: string) {
  const [state, setState] = useState<Connector | null>(null);
  const load = useCallback(async () => {
    const r = await call(`/api/crm/connectors/${groupId}`).catch(() => null);
    if (r?.ok) setState(r.body);
  }, [groupId]);
  useEffect(() => { load(); }, [load]);
  return { state, load };
}

/** Portal del cliente: sólo aparece si el desarrollador prendió el interruptor de este proyecto. */
export const GoogleProjectCard = ({ groupId, lang }: { groupId: string; lang: Lang }) => {
  const { state } = useConnector(groupId);
  const [status, setStatus] = useState<{ connected: boolean; revoked?: boolean; email?: string; canConnect: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadStatus = useCallback(async () => {
    const r = await call('/api/google/status').catch(() => null);
    if (r?.ok) setStatus(r.body);
  }, []);
  useEffect(() => { if (state?.googleEnabled) loadStatus(); }, [state?.googleEnabled, loadStatus]);

  if (!state?.googleEnabled || !status) return null;

  const connect = async () => {
    if (busy) return;
    setBusy(true);
    const r = await call('/api/google/connect', { method: 'POST', body: JSON.stringify({ returnTo: window.location.pathname }) }).catch(() => null);
    if (!r?.ok || !r.body.url) { setBusy(false); return void toast.error(t.error[lang]); }
    window.location.assign(r.body.url);
  };
  const disconnect = async () => {
    if (busy) return;
    setBusy(true);
    const r = await call('/api/google/connection', { method: 'DELETE' }).catch(() => null);
    setBusy(false);
    if (!r?.ok) return void toast.error(t.error[lang]);
    loadStatus();
  };

  return (
    <div className="rounded-lg border border-border bg-card p-4 space-y-2">
      <p className="text-sm font-semibold text-foreground">{t.cardTitle[lang]}</p>
      <p className="text-xs text-muted-foreground">{t.cardBody[lang]}</p>
      {status.revoked && !status.connected && <p className="text-xs text-amber-600">{t.revoked[lang]}</p>}
      {status.connected ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-foreground">{t.connectedAs[lang]} {status.email}</span>
          <Button size="sm" variant="outline" onClick={disconnect} disabled={busy}>{t.disconnect[lang]}</Button>
        </div>
      ) : (
        <Button size="sm" onClick={connect} loading={busy} disabled={!status.canConnect}>{busy ? t.opening[lang] : t.connect[lang]}</Button>
      )}
    </div>
  );
};

/** Tarjeta del dev (y del admin): prende o apaga que el cliente conecte su Google. */
export const GoogleProjectToggle = ({ groupId, lang }: { groupId: string; lang: Lang }) => {
  const { state, load } = useConnector(groupId);
  const [busy, setBusy] = useState(false);
  if (!state?.canToggle) return null;

  const flip = async () => {
    setBusy(true);
    const r = await call(`/api/crm/connectors/${groupId}`, { method: 'POST', body: JSON.stringify({ googleEnabled: !state.googleEnabled }) }).catch(() => null);
    setBusy(false);
    if (!r?.ok) return void toast.error(t.error[lang]);
    load();
  };

  return (
    <div className="rounded-md border border-border bg-background p-3 flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground">{t.toggleTitle[lang]}: <span className={state.googleEnabled ? 'text-emerald-600' : 'text-muted-foreground'}>{state.googleEnabled ? t.on[lang] : t.off[lang]}</span></p>
        <p className="text-xs text-muted-foreground">{t.toggleHint[lang]}</p>
      </div>
      <Button size="sm" variant="outline" onClick={flip} loading={busy}>{state.googleEnabled ? t.turnOff[lang] : t.turnOn[lang]}</Button>
    </div>
  );
};
