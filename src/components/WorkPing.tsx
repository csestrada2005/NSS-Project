import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { pingWork } from '@/services/data/supabaseData';
import { contextFromPath, shouldPing, PING_EVERY_MS } from '@/utils/office';

const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'wheel'] as const;

/**
 * Oficina virtual: mientras alguien del equipo tiene Nebu/Wyrd a la vista y se mueve, avisa cada minuto «sigo aquí, en tal sitio».
 * No pinta nada. Los clientes y quien no tiene rol no se miden. Lo único que sale es el lugar (proyecto de Wyrd o sección del
 * CRM): nunca lo que se escribe ni capturas.
 */
export function WorkPing() {
  const { profile } = useAuth();
  const { pathname } = useLocation();
  const lastActivity = useRef(Date.now());
  const measured = !!profile?.role && profile.role !== 'cliente';

  useEffect(() => {
    if (!measured) return;
    const touch = () => { lastActivity.current = Date.now(); };
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    return () => ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, touch));
  }, [measured]);

  useEffect(() => {
    if (!measured) return;
    const ctx = contextFromPath(pathname);
    const tick = () => {
      if (shouldPing({ visible: document.visibilityState === 'visible', lastActivity: lastActivity.current, now: Date.now() })) void pingWork(ctx);
    };
    tick();                                   // al entrar y al cambiar de lugar
    const id = setInterval(tick, PING_EVERY_MS);
    return () => clearInterval(id);
  }, [measured, pathname]);

  return null;
}
