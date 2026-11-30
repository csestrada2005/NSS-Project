import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { AuthFrame, AuthSplash } from '@/components/auth/AuthFrame';
import NebuLoader, { NEBU_LOADER_FULL } from '@/components/brand/NebuLoader';
import { SupabaseService } from '@/services/SupabaseService';

// WN6: pantalla «Conectar con Claude». Claude manda aquí a la persona (OAuth); la sesión del navegador solo dice quién aprueba.
// Al permitir, el servidor le da a Claude SU PROPIA ficha (no esta sesión) y regresamos a Claude.
const SCOPE_LABELS: Record<string, string> = {
  'wyrd:read': 'Ver tus sitios de Wyrd',
  'wyrd:write': 'Subir diseños y pedir retoques en Wyrd (los retoques gastan créditos)',
  'crm:read': 'Ver leads, deals y tareas del CRM, según tu rol',
  'crm:write': 'Cargar y actualizar leads y tareas del CRM',
};

type Info = { clientName: string; nombre: string; puede: boolean; motivo: string | null; scopes: string[] };

async function call(path: string, method = 'GET') {
  const headers = await SupabaseService.getInstance().getAuthHeader();
  const r = await fetch(path, { method, headers });
  return { ok: r.ok, body: await r.json().catch(() => ({})) };
}

const ConnectClaudePage = () => {
  const { user, loading } = useAuth();
  const [params] = useSearchParams();
  const id = params.get('solicitud') ?? '';
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user || !id) return;
    call(`/api/mcp/solicitud/${encodeURIComponent(id)}`).then(({ ok, body }) => (ok ? setInfo(body) : setError(body.error ?? 'No se encontró el pedido.')));
  }, [user, id]);

  const answer = async (action: 'aprobar' | 'rechazar') => {
    setBusy(true);
    const { body } = await call(`/api/mcp/solicitud/${encodeURIComponent(id)}/${action}`, 'POST');
    if (body.redirect) { window.location.href = body.redirect; return; }
    setBusy(false);
    setError(body.error ?? 'No se pudo completar.');
  };

  if (loading) return <AuthSplash><NebuLoader size={NEBU_LOADER_FULL} /></AuthSplash>;

  return (
    <AuthFrame>
      <div className="flex flex-col items-center gap-4 max-w-md text-center">
        <h1 className="np-title np-title-md">Conectar con Claude</h1>
        {!user ? (
          <>
            <p className="np-lead">Entra a Wyrd en esta pestaña y después vuelve a conectar desde Claude.</p>
            <a className="np-btn" href="/login">Entrar</a>
          </>
        ) : error ? (
          <p className="np-lead" role="alert">{error}</p>
        ) : !info ? (
          <NebuLoader />
        ) : !info.puede ? (
          <>
            <p className="np-lead">{info.motivo}</p>
            <button type="button" className="np-btn np-btn-outline" disabled={busy} onClick={() => answer('rechazar')}>Volver a Claude</button>
          </>
        ) : (
          <>
            <p className="np-lead">{info.clientName} quiere usar Wyrd como <strong>{info.nombre}</strong>, con tus mismos permisos de la app. Podrá:</p>
            <ul className="text-left list-disc pl-5 space-y-1 text-sm">
              {info.scopes.map((s) => <li key={s}>{SCOPE_LABELS[s] ?? s}</li>)}
            </ul>
            <div className="flex gap-3">
              <button type="button" className="np-btn" disabled={busy} onClick={() => answer('aprobar')}>Permitir</button>
              <button type="button" className="np-btn np-btn-outline" disabled={busy} onClick={() => answer('rechazar')}>No permitir</button>
            </div>
          </>
        )}
      </div>
    </AuthFrame>
  );
};

export default ConnectClaudePage;
