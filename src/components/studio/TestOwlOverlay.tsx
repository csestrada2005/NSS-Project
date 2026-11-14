import { useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { WyrdOwl } from '../brand/WyrdOwlLazy';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

// Durante «Prueba el flujo» (B4.1) el chat se quita de en medio y el búho flota en una esquina de la vista previa, con un globo de una línea
// (el paso actual) y «Detener». Un clic lo pasa a la otra esquina por si tapa algo. Fuera de una prueba no se monta.
export function TestOwlOverlay({ step, stopping, onStop }: { step: string; stopping: boolean; onStop: () => void }) {
  const { t } = useForgeLang();
  const [left, setLeft] = useState(false);
  return (
    <div
      className="absolute z-50 flex items-start gap-2"
      style={{ top: 56, [left ? 'left' : 'right']: 16, flexDirection: left ? 'row' : 'row-reverse', maxWidth: 'calc(100% - 32px)', pointerEvents: 'none' }}
      role="status"
      aria-live="polite"
      data-testid="test-owl"
      data-corner={left ? 'left' : 'right'}
    >
      <div style={{ flex: '0 0 auto' }}><WyrdOwl state="flying" size={56} /></div>
      <div className="rounded-lg border-2 bg-card px-3 py-2 text-sm text-foreground shadow-lg" style={{ maxWidth: 280, minWidth: 0, borderColor: '#D62828', pointerEvents: 'auto' }}>
        <div className="break-words" style={{ overflowWrap: 'anywhere' }} data-testid="test-owl-step">{stopping ? t('studio.test.stopping') : step || t('studio.test.working')}</div>
        <div className="mt-1 flex items-center gap-2">
          <button type="button" className="rounded border border-border px-2 py-0.5 text-xs font-semibold text-foreground disabled:opacity-60" disabled={stopping} onClick={onStop}>{t('studio.test.stop')}</button>
          <button type="button" className="rounded border border-border p-1 text-foreground" aria-label={t('studio.test.moveOwl')} title={t('studio.test.moveOwl')} onClick={() => setLeft((v) => !v)}>
            <ArrowLeftRight size={12} />
          </button>
        </div>
      </div>
    </div>
  );
}
