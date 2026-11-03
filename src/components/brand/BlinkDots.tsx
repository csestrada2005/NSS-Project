/** Tres puntitos que parpadean en cadena: «Redactando…», «Subiendo…». Decorativos (el estado lo anuncia aria-busy del botón). */
export default function BlinkDots() {
  return (
    <span className="np-dots" aria-hidden="true">
      <span>.</span><span>.</span><span>.</span>
    </span>
  );
}
