import { useState, useEffect, useCallback } from 'react';
import { Zap, Infinity as InfinityIcon } from 'lucide-react';
import { CreditService } from '../../services/CreditService';
import { formatCredits } from '../../lib/creditDisplay';
import { useAuth } from '../../contexts/AuthContext';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

export default function CreditBalance() {
  const { user, profile } = useAuth();
  const { t } = useForgeLang();
  const [balance, setBalance] = useState<number>(0);
  const [freePromptUsed, setFreePromptUsed] = useState<boolean>(false);
  const [unlimited, setUnlimited] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState(true);

  const fetchBalance = useCallback(async () => {
    if (!user?.id) return;
    try {
      const data = await CreditService.getBalance(user.id);
      setBalance(data.balance);
      setFreePromptUsed(data.freePromptUsed);
      setUnlimited(data.unlimited ?? false);
    } catch (e) {
      console.error('[CreditBalance] fetch error:', e);
    } finally {
      setIsLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    fetchBalance();
  }, [fetchBalance]);

  useEffect(() => {
    const handler = () => fetchBalance();
    window.addEventListener('forge:credits-updated', handler);
    return () => window.removeEventListener('forge:credits-updated', handler);
  }, [fetchBalance]);

  // Un dev gasta el saldo de CADA proyecto (se ve dentro del proyecto), no una cartera ni «1 construcción gratis».
  // Unlimited gana: un admin con rol dev sigue viendo su insignia.
  if (isLoading || !user || (profile?.role === 'dev' && !unlimited)) return null;

  // Admin unlimited badge
  if (unlimited) {
    return (
      <div className="flex items-center gap-1.5 bg-amber-950/80 border border-amber-600/50 rounded-full px-3 py-1.5 text-xs text-amber-400 font-medium">
        <InfinityIcon size={12} className="shrink-0" />
        <span>{t('credits.unlimited')}</span>
      </div>
    );
  }

  const isOutOfCredits = freePromptUsed && balance === 0;
  const showFreePrompt = !freePromptUsed;

  return (
    <>
      {/* Credit pill */}
      <div className="flex items-center gap-2">
        {showFreePrompt ? (
          <div className="flex items-center gap-1.5 bg-background/90 border border-border rounded-full px-3 py-1.5 text-xs text-amber-400 font-medium">
            <Zap size={12} className="shrink-0" />
            <span>{t('credits.freeBuild')}</span>
          </div>
        ) : isOutOfCredits ? (
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 bg-background/90 border border-primary/50 rounded-full px-3 py-1.5 text-xs text-primary font-medium">
              <Zap size={12} className="shrink-0" />
              <span>{t('credits.amount', { amount: formatCredits(0) })}</span>
            </div>
            {/* Bloque 4 (5.4): todavía no hay paquetes de créditos. Antes el botón
                mostraba un toast y saltaba a /forge (callejón sin salida); ahora
                se ve apagado con "Próximamente", sin acción. */}
            <button
              type="button"
              disabled
              className="text-xs text-muted-foreground cursor-not-allowed"
              title={t('common.comingSoon')}
            >
              {t('credits.buy')} · {t('common.comingSoon')}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 bg-background/90 border border-border rounded-full px-3 py-1.5 text-xs text-foreground font-medium">
            <Zap size={12} className="shrink-0 text-amber-400" />
            <span>{t('credits.amount', { amount: formatCredits(balance) })}</span>
          </div>
        )}
      </div>

    </>
  );
}
