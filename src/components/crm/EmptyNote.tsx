/** Aviso corto de «vacío» o «no se pudo» en el panel del cliente: recuadro punteado en lugar de texto suelto. */
export const EmptyNote = ({ children }: { children: React.ReactNode }) => (
  <p className="rounded-xl border border-dashed border-border px-3 py-3 text-center text-xs text-muted-foreground">{children}</p>
);
