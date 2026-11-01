import { useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { getOwnMemberProfile } from '@/services/data/supabaseData';
import { surveyDone } from '@/utils/personality';
import NebuLoader, { NEBU_LOADER_FULL } from '@/components/brand/NebuLoader';
import OnboardingSurvey from './OnboardingSurvey';

/**
 * Puerta de la encuesta (CRM bloque 4a): todo el equipo (no el cliente) la contesta antes de usar el CRM.
 * Si la base falla o aún no tiene la tabla, DEJA PASAR (fail-open): un error nuestro no debe dejar fuera a nadie.
 */
const SurveyGate = ({ children }: { children: ReactNode }) => {
  const { user, profile } = useAuth();
  const role = profile?.role;
  const applies = !!user && !!role && role !== 'cliente';
  const [state, setState] = useState<'loading' | 'needed' | 'done'>(applies ? 'loading' : 'done');

  useEffect(() => {
    if (!applies || !user) { setState('done'); return; }
    let alive = true;
    getOwnMemberProfile(user.id).then((r) => {
      if (!alive) return;
      setState(!r.ok || surveyDone(r.row, role) ? 'done' : 'needed');
    });
    return () => { alive = false; };
  }, [applies, user, role]);

  if (state === 'loading') return <div className="nebu-crm h-screen flex items-center justify-center bg-background"><NebuLoader size={NEBU_LOADER_FULL} /></div>;
  if (state === 'needed' && user) return <OnboardingSurvey userId={user.id} role={role} initialName={profile?.full_name} onDone={() => setState('done')} />;
  return <>{children}</>;
};

export default SurveyGate;
