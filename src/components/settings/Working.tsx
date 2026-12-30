import LoadingSquares from '../brand/LoadingSquares';

/**
 * «Algo está pasando»: cuadritos animados + texto que late. Se usa en cualquier pestaña de Ajustes mientras una acción corre,
 * para que nunca parezca colgado (Samuel, 2026-10-25).
 */
export function Working({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-2 text-xs text-muted-foreground">
      <LoadingSquares size={14} />
      <span className="animate-pulse">{label}</span>
    </div>
  );
}
