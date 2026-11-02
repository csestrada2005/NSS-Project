import { useCallback, useEffect, useState } from 'react';
import { Zap, Infinity as InfinityIcon } from 'lucide-react';
import { CreditService } from '@/services/CreditService';
import { getMyProjectCredit, requestProjectCredits } from '@/services/data/supabaseData';
import { formatCredits } from '@/lib/creditDisplay';
import { useAuth } from '@/contexts/AuthContext';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

/** Por debajo de esto (1 crédito, en unidades internas) a un desarrollador se le ofrece «Pedir más». */
const LOW_PROJECT_UNITS = 100;

/**
 * CreditsBadge — el contador de créditos, arriba del todo (encima de
 * cualquier tarjeta de actividad y de la typebar), pedido explícito
 * 2026-09-20: antes vivía como texto plano en la pista bajo la typebar (ya
 * quitada), ahora es una píldora fija en la parte de arriba del modal —
 * mismo lugar visual que ocupaba, mismo patrón, en cada estado.
 *
 * Mismo dato que CreditBalance.tsx (CreditService.getBalance +
 * 'forge:credits-updated'), sin endpoint nuevo — sólo un render con la
 * paleta Nebu del chat (fc-*) en vez de las clases Tailwind ámbar/genéricas
 * del badge "Admin — Unlimited" original.
 *
 * CRM, créditos por proyecto (2026-11-02): un desarrollador (rol `dev`) no usa su cartera; ve el saldo de ESTE proyecto
 * (crm_project_credits) y, si queda poco, el botón «Pedir más» que avisa al admin.
 */
export function CreditsBadge({ projectId }: { projectId?: string | null }) {
  const { user, profile } = useAuth();
  const [balance, setBalance] = useState<number | null>(null);
  const { t } = useForgeLang();
  const [unlimited, setUnlimited] = useState(false);
  const [freePromptUsed, setFreePromptUsed] = useState(false);
  const [requested, setRequested] = useState(false);
  const isDev = profile?.role === 'dev';

  const fetchBalance = useCallback(async () => {
    if (!user?.id) return;
    try {
      if (isDev) {
        // Un desarrollador sólo cuenta con lo que el admin le dio para este proyecto (sin fila = 0).
        if (!projectId) return;
        const credit = await getMyProjectCredit(projectId, user.id);
        setBalance(credit?.balance ?? 0);
        return;
      }
      const data = await CreditService.getBalance(user.id);
      setBalance(data.balance);
      setUnlimited(data.unlimited ?? false);
      setFreePromptUsed(data.freePromptUsed);
    } catch {
      /* informativo — un fallo aquí no debe romper nada más del modal */
    }
  }, [user?.id, isDev, projectId]);

  useEffect(() => { fetchBalance(); }, [fetchBalance]);
  useEffect(() => {
    const handler = () => fetchBalance();
    window.addEventListener('forge:credits-updated', handler);
    return () => window.removeEventListener('forge:credits-updated', handler);
  }, [fetchBalance]);

  if (balance === null) return null;

  if (isDev && projectId) {
    const ask = async () => {
      if (await requestProjectCredits(projectId)) setRequested(true);
    };
    return (
      <div className="fc-creditos" style={{ alignSelf: 'flex-end', gap: 8 }}>
        <Zap size={12} />
        <span>{t('credits.project', { amount: formatCredits(balance) })}</span>
        {balance < LOW_PROJECT_UNITS && (requested
          ? <span>{t('credits.requested')}</span>
          : <button type="button" onClick={ask} style={{ textDecoration: 'underline', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}>{t('credits.request')}</button>)}
      </div>
    );
  }

  const label = unlimited
    ? t('chat.credits.unlimited')
    : !freePromptUsed
    ? t('credits.freeBuild')
    : t('credits.amount', { amount: formatCredits(balance) });

  return (
    <div className={`fc-creditos ${unlimited ? 'fc-ilimitado' : ''}`} style={{ alignSelf: 'flex-end' }}>
      {unlimited ? <InfinityIcon size={12} /> : <Zap size={12} />}
      <span>{label}</span>
    </div>
  );
}
