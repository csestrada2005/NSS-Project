/** Aviso corto de «vacío» o «no se pudo» en el panel del cliente: recuadro punteado recto 0px. */
export const EmptyNote = ({ children }: { children: React.ReactNode }) => (
  <p className="border border-dashed border-border px-4 py-4 text-center text-xs text-muted-foreground">{children}</p>
);
