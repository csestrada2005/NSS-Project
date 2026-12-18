import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { MiniMarkdown } from './MiniMarkdown';
import { StepsCollapse } from './StepsCollapse';
import type { CloseCard } from './types';

/**
 * E4: la tarjeta de cierre de un retoque de sitio importado. Lo que cambió en renglones «dónde · qué», lo de la base / IA / cuentas,
 * lo que la revisión de acomodo dejó mal y los botones Deshacer y «Probar el flujo». Si el retoque falló, dice qué pasó y que no se guardó
 * nada. Los pasos quedan plegados en una línea («8 pasos · 41 s»). Texto en blanco/negro del chat, como las demás tarjetas.
 */
export function RetoqueCard({ text, card, steps, kinds, seconds, disabled, onUndo, onProbe, onOpenHistory }: {
  text: string; card: CloseCard; steps: string[]; kinds?: string[]; seconds?: number; disabled?: boolean;
  onUndo?: () => void; onProbe?: (goal: string) => void; onOpenHistory?: () => void;
}) {
  const { t } = useForgeLang();
  if (card.failed) {
    return (
      <div className="fc-pieza" data-testid="retoque-card" data-failed="true">
        <div className="fc-accion-cuerpo fc-cuerpo-md"><MiniMarkdown text={card.failed} /></div>
        {onOpenHistory && <div className="fc-accion-fila" style={{ marginTop: 12 }}><button type="button" className="fc-accion-btn fc-secundario" onClick={onOpenHistory} data-testid="retoque-history">{t('chat.card.fullHistory')}</button></div>}
        {steps.length > 0 && <><div className="fc-sep" /><StepsCollapse steps={steps} kinds={kinds} completedCount={steps.length} label={stepsLabel(t, steps.length, seconds)} /></>}
      </div>
    );
  }
  const rows = [...card.changes.map((c) => ({ key: `c|${c.where}|${c.what}`, where: c.where, what: c.what })), ...card.extras.map((e) => ({ key: `e|${e}`, where: '', what: e }))];
  return (
    <div className="fc-pieza" data-testid="retoque-card">
      {text && <div className="fc-accion-cuerpo fc-cuerpo-md"><MiniMarkdown text={text} /></div>}
      {rows.length > 0 && (
        <ul className="fc-accion-cuerpo fc-cuerpo-md" style={{ margin: '8px 0 0', paddingLeft: 18 }} data-testid="retoque-changes">
          {rows.map((r) => <li key={r.key}>{r.where ? <><b>{r.where}</b> · </> : null}{r.what}</li>)}
        </ul>
      )}
      {card.layout.length > 0 && (
        <div className="fc-accion-cuerpo fc-cuerpo-md" style={{ marginTop: 10 }} data-testid="retoque-layout">
          <b>{t('chat.close.layoutTitle')}</b>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{card.layout.map((l) => <li key={l}>{l}</li>)}</ul>
        </div>
      )}
      {((card.canUndo && onUndo) || (card.testGoal && onProbe) || onOpenHistory) && (
        <div className="fc-accion-fila" style={{ marginTop: 12 }}>
          {card.canUndo && onUndo && <button type="button" className="fc-accion-btn fc-secundario" disabled={disabled} onClick={onUndo} data-testid="retoque-undo">{t('chat.close.undo')}</button>}
          {card.testGoal && onProbe && <button type="button" className="fc-accion-btn fc-secundario" disabled={disabled} onClick={() => onProbe(card.testGoal!)} data-testid="retoque-probe">{t('chat.close.probe')}</button>}
          {onOpenHistory && <button type="button" className="fc-accion-btn fc-secundario" onClick={onOpenHistory} data-testid="retoque-history">{t('chat.card.fullHistory')}</button>}
        </div>
      )}
      {steps.length > 0 && <><div className="fc-sep" /><StepsCollapse steps={steps} kinds={kinds} completedCount={steps.length} label={stepsLabel(t, steps.length, seconds)} /></>}
    </div>
  );
}

function stepsLabel(t: ReturnType<typeof useForgeLang>['t'], n: number, seconds?: number) {
  const base = n === 1 ? t('chat.close.step.one') : t('chat.close.step.many', { n });
  return `${t('chat.close.seeSteps')} · ${seconds != null && seconds > 0 ? `${base} · ${seconds} s` : base}`;   // UX3
}
