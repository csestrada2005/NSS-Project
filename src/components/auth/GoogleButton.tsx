import { useEffect, useRef, useState } from 'react';
import { SupabaseService } from '@/services/SupabaseService';

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const GSI_SRC = 'https://accounts.google.com/gsi/client';

/**
 * Botón oficial de Google (Google Identity Services): la ventana de cuentas sale con NUESTRO dominio y no con el de Supabase.
 * El token que devuelve Google se canjea por sesión con signInWithIdToken. Sin VITE_GOOGLE_CLIENT_ID, o si el script de Google
 * no carga (bloqueador, red), se muestra el botón de siempre (`fallback`: el flujo que pasa por Supabase).
 * shortcut: sin nonce; se agrega si se exige reforzar contra reuso de tokens.
 */
export const GoogleButton = ({ fallback }: { fallback: () => void }) => {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!CLIENT_ID) return;
    const start = () => {
      const gid = (window as any).google?.accounts?.id;
      if (!gid || !box.current) return;
      gid.initialize({
        client_id: CLIENT_ID,
        callback: async (r: { credential: string }) => {
          const { error } = await SupabaseService.getInstance().client.auth.signInWithIdToken({ provider: 'google', token: r.credential });
          if (error) return setFailed(true);
          window.location.assign('/'); // recarga con la sesión ya guardada en este dominio
        },
      });
      gid.renderButton(box.current, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', locale: 'es' });
      setReady(true);
    };
    if ((window as any).google?.accounts?.id) return start();
    const s = document.createElement('script');
    s.src = GSI_SRC;
    s.async = true;
    s.onload = start;
    document.head.appendChild(s);
  }, []);

  return (
    <>
      <div ref={box} className={ready ? 'flex justify-center' : 'absolute opacity-0 pointer-events-none'} />
      {!ready && <button type="button" className="np-btn np-btn-primary" onClick={fallback}>Entrar con Google</button>}
      {failed && <p className="mt-3 text-xs text-red-500">No se pudo entrar con Google. Intenta de nuevo.</p>}
    </>
  );
};
