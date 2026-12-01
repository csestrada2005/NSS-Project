import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SupabaseService } from '@/services/SupabaseService';

// WN6 M4: «Conexiones con Claude» en Ajustes. Cada conexión es un Claude que la persona conectó con Wyrd; revocar la corta al instante.
const SCOPES: Record<string, string> = { 'wyrd:read': 'ver sitios', 'wyrd:write': 'cambiar sitios', 'crm:read': 'ver CRM', 'crm:write': 'escribir en CRM' };
type Conn = { id: string; cliente: string; scopes: string[]; created_at: string; last_used_at: string | null };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : 'nunca');

async function call(path: string, method = 'GET') {
  const headers = await SupabaseService.getInstance().getAuthHeader();
  const r = await fetch(path, { method, headers });
  return { ok: r.ok, body: await r.json().catch(() => ({})) };
}

export function ClaudeConnections() {
  const [list, setList] = useState<Conn[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    call('/api/mcp/conexiones').then(({ ok, body }) => (ok ? setList(body.conexiones ?? []) : setError(body.error ?? 'No se pudieron leer tus conexiones.')));
  }, []);
  useEffect(load, [load]);

  const revoke = async (c: Conn) => {
    setBusy(c.id);
    const { ok, body } = await call(`/api/mcp/conexiones/${encodeURIComponent(c.id)}/revocar`, 'POST');
    setBusy(null);
    if (!ok) return void toast.error(body.error ?? 'No se pudo revocar.');
    toast.success('Conexión revocada. Ese Claude tendrá que volver a conectar.');
    setList((l) => (l ?? []).filter((x) => x.id !== c.id));
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Conexiones con Claude</CardTitle>
        <CardDescription>Cada Claude que conectaste con Wyrd. Revocar una la corta al instante; ese Claude tendrá que volver a conectar.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p>
          : list === null ? <p className="text-sm text-muted-foreground">Cargando…</p>
          : list.length === 0 ? <p className="text-sm text-muted-foreground">No tienes ninguna conexión activa.</p>
          : list.map((c) => (
            <div key={c.id} className="flex flex-col gap-3 rounded-lg border border-border p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <p className="font-medium text-foreground">{c.cliente}</p>
                <p className="text-sm text-muted-foreground">Conectada: {when(c.created_at)} · Último uso: {when(c.last_used_at)}</p>
                <p className="text-sm text-muted-foreground">Permisos: {c.scopes.map((s) => SCOPES[s] ?? s).join(', ')}</p>
              </div>
              <Button variant="outline" disabled={busy === c.id} onClick={() => revoke(c)}>{busy === c.id ? 'Revocando…' : 'Revocar'}</Button>
            </div>
          ))}
      </CardContent>
    </Card>
  );
}
